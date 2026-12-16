import path from 'node:path';
import type { AccountStatus, SpaceRuntimeState } from '@douyin-matrix/shared';
import { db, PROFILES_DIR } from '../db/client.js';
import { upsertDailySnapshot } from '../db/repo.js';
import { eventBus } from '../events/bus.js';

export const DEFAULT_UPSTREAM_URL = process.env.UPSTREAM_CONSOLE_URL || 'http://127.0.0.1:19827';

interface UpstreamAccount {
  key: string;
  name: string;
  douyin?: string;
  phone?: string;
  group?: string;
  note?: string;
  star?: boolean;
  status?: string;
  connection?: string;
  operationLabel?: string;
  avatar?: string;
  avatarUrl?: string | null;
  lastSyncedAt?: string | null;
  metricsDate?: string | null;
  fans?: number | null;
  growth?: number | null;
  views?: number | null;
  works?: number | null;
  profileId?: string | null;
  spaceId?: number | null;
  browser?: {
    provider?: string;
    label?: string;
    manualBrowser?: string;
    status?: string;
    lastVerifiedAt?: string | null;
    message?: string;
  };
  operator?: {
    id?: string;
    conversationId?: string;
    conversationLabel?: string;
  } | null;
}

interface UpstreamDaily {
  date: string;
  views: number;
  growth: number;
  accountKey: string;
}

interface UpstreamState {
  accounts?: UpstreamAccount[];
  daily?: UpstreamDaily[];
}

function maskPhone(raw?: string): string {
  if (!raw) return '';
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 11) {
    return `${digits.slice(0, 3)}****${digits.slice(7)}`;
  }
  return raw;
}

function mapStatus(acc: UpstreamAccount): AccountStatus {
  if (acc.connection === 'connected') return 'connected';
  if (acc.status === 'paused') return 'paused';
  if (acc.connection === 'error') return 'error';
  return 'pending_login';
}

function mapSpaceState(raw?: string): SpaceRuntimeState {
  if (raw === 'open' || raw === 'opened') return 'open';
  if (raw === 'opening') return 'opening';
  if (raw === 'syncing') return 'syncing';
  return 'closed';
}

function formatVerifiedAt(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${mm}/${dd} ${hh}:${mi}`;
}

export async function syncFromUpstreamConsole(
  baseUrl = DEFAULT_UPSTREAM_URL
): Promise<{ importedAccounts: number; importedDailyPoints: number; source: string }> {
  const url = `${baseUrl.replace(/\/$/, '')}/api/state`;
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) {
    throw new Error(`上游服务返回 ${res.status}`);
  }
  const state = (await res.json()) as UpstreamState;
  const upstreamAccounts = state.accounts || [];
  if (upstreamAccounts.length === 0) {
    return { importedAccounts: 0, importedDailyPoints: 0, source: url };
  }

  // 移除初始演示占位账号，避免与真实数据混杂
  const demoIds = [
    'acc_tech_lab',
    'acc_film_walk',
    'acc_coffee_lab',
    'acc_indie_log',
    'acc_taste_atlas',
    'acc_three_meals',
    'acc_stove_side',
    'acc_midnight_snack',
  ];
  const delStmt = db.prepare('DELETE FROM accounts WHERE id = ?');
  for (const id of demoIds) {
    delStmt.run(id);
  }

  const now = new Date().toISOString();
  const upsertAcc = db.prepare(`
    INSERT INTO accounts (
      id, name, platform, category, avatar_text, avatar_url, avatar_color,
      douyin_id, phone_masked, strategy, notes, starred, status, space_state,
      space_verified_at, space_message, browser_config_json,
      followers, daily_follower_delta, daily_views, works_count,
      last_synced_at, stats_date, mcp_session_token, mcp_session_name,
      created_at, updated_at
    ) VALUES (
      @id, @name, '抖音', @category, @avatar_text, @avatar_url, @avatar_color,
      @douyin_id, @phone_masked, @strategy, @notes, @starred, @status, @space_state,
      @space_verified_at, @space_message, @browser_config_json,
      @followers, @daily_follower_delta, @daily_views, @works_count,
      @last_synced_at, @stats_date, @mcp_session_token, @mcp_session_name,
      @now, @now
    )
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      category = excluded.category,
      avatar_text = excluded.avatar_text,
      avatar_url = excluded.avatar_url,
      douyin_id = excluded.douyin_id,
      phone_masked = excluded.phone_masked,
      strategy = excluded.strategy,
      notes = excluded.notes,
      starred = excluded.starred,
      status = excluded.status,
      space_state = 'closed',
      space_verified_at = excluded.space_verified_at,
      space_message = excluded.space_message,
      browser_config_json = excluded.browser_config_json,
      followers = excluded.followers,
      daily_follower_delta = excluded.daily_follower_delta,
      daily_views = excluded.daily_views,
      works_count = excluded.works_count,
      last_synced_at = excluded.last_synced_at,
      stats_date = excluded.stats_date,
      mcp_session_token = COALESCE(accounts.mcp_session_token, excluded.mcp_session_token),
      mcp_session_name = COALESCE(accounts.mcp_session_name, excluded.mcp_session_name),
      updated_at = excluded.updated_at
  `);

  const validKeys = new Set<string>();
  const fansByKey = new Map<string, number>();
  const worksByKey = new Map<string, number>();

  for (const acc of upstreamAccounts) {
    validKeys.add(acc.key);
    const fans = Number(acc.fans ?? 0);
    const works = Number(acc.works ?? 0);
    fansByKey.set(acc.key, fans);
    worksByKey.set(acc.key, works);

    const hasEgoProfile = Boolean(acc.profileId);
    const browserConfig = hasEgoProfile
      ? {
          engine: 'ego' as const,
          egoProfileId: acc.profileId || undefined,
          egoSpaceId: acc.spaceId ?? undefined,
          profileDir: path.join(PROFILES_DIR, acc.key),
        }
      : {
          engine: 'playwright' as const,
          profileDir: path.join(PROFILES_DIR, acc.key),
        };

    upsertAcc.run({
      id: acc.key,
      name: acc.name,
      category: acc.group || '综合内容',
      avatar_text: acc.avatar || acc.name.slice(0, 1) || '抖',
      avatar_url: acc.avatarUrl || null,
      avatar_color: '#10b981',
      douyin_id: acc.douyin || '',
      phone_masked: maskPhone(acc.phone),
      strategy: acc.operationLabel || '按每天固定时段运营',
      notes: acc.note || '',
      starred: acc.star ? 1 : 0,
      status: mapStatus(acc),
      space_state: 'closed',
      space_verified_at: formatVerifiedAt(acc.browser?.lastVerifiedAt),
      space_message:
        acc.browser?.message ||
        (acc.connection === 'connected'
          ? '数据已连接，独立空间登录资料已保留。'
          : '待登录 / 待核验'),
      browser_config_json: JSON.stringify(browserConfig),
      followers: fans,
      daily_follower_delta: Number(acc.growth ?? 0),
      daily_views: Number(acc.views ?? 0),
      works_count: works,
      last_synced_at: acc.lastSyncedAt || now,
      stats_date: acc.metricsDate || null,
      mcp_session_token: acc.operator?.id ? `dy_sess_${acc.operator.id.slice(0, 12)}` : null,
      mcp_session_name: acc.operator?.conversationLabel
        ? `运营会话 · ${acc.operator.conversationLabel}`
        : null,
      now,
    });
  }

  let importedDailyPoints = 0;
  for (const row of state.daily || []) {
    if (!validKeys.has(row.accountKey)) continue;
    upsertDailySnapshot(row.accountKey, row.date, {
      followers: fansByKey.get(row.accountKey) ?? 0,
      dailyFollowerDelta: Number(row.growth ?? 0),
      dailyViews: Number(row.views ?? 0),
      worksCount: worksByKey.get(row.accountKey) ?? 0,
    });
    importedDailyPoints++;
  }

  eventBus.emitEvent('account.updated', { importedFrom: url, count: upstreamAccounts.length });
  return {
    importedAccounts: upstreamAccounts.length,
    importedDailyPoints,
    source: url,
  };
}
