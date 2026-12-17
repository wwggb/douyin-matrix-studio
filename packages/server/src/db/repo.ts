import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AccountBrowserConfig,
  AccountRecord,
  AccountStatus,
  CreateAccountInput,
  CreatePublishTaskInput,
  DailyMetricPoint,
  InteractionKind,
  InteractionRecord,
  McpAuditLog,
  OverviewSummary,
  PublishTaskRecord,
  PublishTaskStatus,
  SpaceRuntimeState,
} from '@douyin-matrix/shared';
import { db, PROFILES_DIR } from './client.js';

const AVATAR_COLORS = ['#8b5cf6', '#6366f1', '#a855f7', '#ec4899', '#06b6d4', '#10b981', '#f59e0b'];

function rowToAccount(row: Record<string, unknown>): AccountRecord {
  return {
    id: String(row.id),
    name: String(row.name),
    platform: String(row.platform || '抖音'),
    category: String(row.category || '综合内容'),
    avatarText: String(row.avatar_text || '抖'),
    avatarUrl: row.avatar_url ? String(row.avatar_url) : null,
    avatarColor: String(row.avatar_color || '#8b5cf6'),
    douyinId: String(row.douyin_id || ''),
    phoneMasked: String(row.phone_masked || ''),
    strategy: String(row.strategy || '按每天固定时段运营'),
    notes: String(row.notes || ''),
    starred: Boolean(row.starred),
    status: row.status as AccountStatus,
    spaceState: row.space_state as SpaceRuntimeState,
    spaceVerifiedAt: row.space_verified_at ? String(row.space_verified_at) : null,
    spaceMessage: String(row.space_message || ''),
    browserConfig: JSON.parse(String(row.browser_config_json || '{"engine":"playwright"}')) as AccountBrowserConfig,
    followers: Number(row.followers || 0),
    dailyFollowerDelta: Number(row.daily_follower_delta || 0),
    dailyViews: Number(row.daily_views || 0),
    worksCount: Number(row.works_count || 0),
    unreadComments: Number(row.unread_comments || 0),
    unreadMessages: Number(row.unread_messages || 0),
    lastSyncedAt: row.last_synced_at ? String(row.last_synced_at) : null,
    statsDate: row.stats_date ? String(row.stats_date) : null,
    mcpSessionToken: row.mcp_session_token ? String(row.mcp_session_token) : null,
    mcpSessionName: row.mcp_session_name ? String(row.mcp_session_name) : null,
    activeMcpAction: row.active_mcp_action ? String(row.active_mcp_action) : null,
    deletedAt: row.deleted_at ? String(row.deleted_at) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function rowToTask(row: Record<string, unknown>): PublishTaskRecord {
  return {
    id: String(row.id),
    accountId: String(row.account_id),
    accountName: String(row.account_name),
    type: row.type as 'video' | 'image',
    title: String(row.title),
    description: String(row.description || ''),
    tags: JSON.parse(String(row.tags_json || '[]')),
    mediaPaths: JSON.parse(String(row.media_paths_json || '[]')),
    coverPath: row.cover_path ? String(row.cover_path) : null,
    visibility: (row.visibility as 'public' | 'friends' | 'private') || 'public',
    scheduleTime: row.schedule_time ? String(row.schedule_time) : null,
    dryRun: Boolean(row.dry_run),
    headless: Boolean(row.headless),
    status: row.status as PublishTaskStatus,
    source: (row.source as 'web' | 'mcp') || 'web',
    progressText: String(row.progress_text || ''),
    errorMessage: row.error_message ? String(row.error_message) : null,
    screenshotPath: row.screenshot_path ? String(row.screenshot_path) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function listAccounts(): AccountRecord[] {
  const rows = db
    .prepare('SELECT * FROM accounts WHERE deleted_at IS NULL ORDER BY starred DESC, created_at ASC')
    .all() as Record<string, unknown>[];
  return rows.map(rowToAccount);
}

export function listDeletedAccounts(): AccountRecord[] {
  const rows = db
    .prepare('SELECT * FROM accounts WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC')
    .all() as Record<string, unknown>[];
  return rows.map(rowToAccount);
}

export function getAccountById(id: string): AccountRecord | null {
  const row = db.prepare('SELECT * FROM accounts WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined;
  return row ? rowToAccount(row) : null;
}

export function getAccountBySessionToken(token: string): AccountRecord | null {
  const row = db
    .prepare('SELECT * FROM accounts WHERE mcp_session_token = ?')
    .get(token) as Record<string, unknown> | undefined;
  return row ? rowToAccount(row) : null;
}

export function createAccount(input: CreateAccountInput): AccountRecord {
  const id = `acc_${crypto.randomBytes(5).toString('hex')}`;
  const now = new Date().toISOString();
  const avatarText = input.name.trim().slice(0, 1) || '抖';
  const avatarColor = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];
  const browserConfig: AccountBrowserConfig = {
    ...input.browserConfig,
    profileDir:
      input.browserConfig.engine === 'playwright'
        ? path.join(PROFILES_DIR, id)
        : undefined,
  };

  const mcpSessionToken = `dy_sess_${crypto.randomBytes(6).toString('hex')}`;
  const mcpSessionName = `运营会话 · ${input.name.trim()}`;

  db.prepare(`
    INSERT INTO accounts (
      id, name, platform, category, avatar_text, avatar_color, douyin_id, phone_masked,
      strategy, notes, starred, status, space_state, space_message, browser_config_json,
      mcp_session_token, mcp_session_name, created_at, updated_at
    ) VALUES (?, ?, '抖音', ?, ?, ?, ?, ?, ?, ?, 0, 'pending_login', 'closed', ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    input.name.trim(),
    input.category.trim(),
    avatarText,
    avatarColor,
    input.douyinId.trim(),
    input.phoneMasked.trim(),
    input.strategy.trim(),
    input.notes.trim(),
    browserConfig.engine === 'playwright'
      ? 'Playwright 独立空间已初始化，点击扫码登录。'
      : `已配置 ${browserConfig.engine.toUpperCase()} 接管，点击测试连接。`,
    JSON.stringify(browserConfig),
    mcpSessionToken,
    mcpSessionName,
    now,
    now
  );

  return getAccountById(id)!;
}

export function updateAccount(
  id: string,
  patch: Partial<{
    name: string;
    category: string;
    avatarText: string;
    avatarUrl: string | null;
    douyinId: string;
    phoneMasked: string;
    strategy: string;
    notes: string;
    starred: boolean;
    status: AccountStatus;
    spaceState: SpaceRuntimeState;
    spaceVerifiedAt: string | null;
    spaceMessage: string;
    browserConfig: AccountBrowserConfig;
    followers: number;
    dailyFollowerDelta: number;
    dailyViews: number;
    worksCount: number;
    unreadComments: number;
    unreadMessages: number;
    lastSyncedAt: string | null;
    statsDate: string | null;
    mcpSessionToken: string | null;
    mcpSessionName: string | null;
    activeMcpAction: string | null;
  }>
): AccountRecord | null {
  const existing = getAccountById(id);
  if (!existing) return null;

  const sets: string[] = [];
  const values: unknown[] = [];

  const map: Array<[keyof typeof patch, string, (v: unknown) => unknown]> = [
    ['name', 'name', (v) => v],
    ['category', 'category', (v) => v],
    ['avatarText', 'avatar_text', (v) => v],
    ['avatarUrl', 'avatar_url', (v) => v],
    ['douyinId', 'douyin_id', (v) => v],
    ['phoneMasked', 'phone_masked', (v) => v],
    ['strategy', 'strategy', (v) => v],
    ['notes', 'notes', (v) => v],
    ['starred', 'starred', (v) => (v ? 1 : 0)],
    ['status', 'status', (v) => v],
    ['spaceState', 'space_state', (v) => v],
    ['spaceVerifiedAt', 'space_verified_at', (v) => v],
    ['spaceMessage', 'space_message', (v) => v],
    ['browserConfig', 'browser_config_json', (v) => JSON.stringify(v)],
    ['followers', 'followers', (v) => v],
    ['dailyFollowerDelta', 'daily_follower_delta', (v) => v],
    ['dailyViews', 'daily_views', (v) => v],
    ['worksCount', 'works_count', (v) => v],
    ['unreadComments', 'unread_comments', (v) => v],
    ['unreadMessages', 'unread_messages', (v) => v],
    ['lastSyncedAt', 'last_synced_at', (v) => v],
    ['statsDate', 'stats_date', (v) => v],
    ['mcpSessionToken', 'mcp_session_token', (v) => v],
    ['mcpSessionName', 'mcp_session_name', (v) => v],
    ['activeMcpAction', 'active_mcp_action', (v) => v],
  ];

  for (const [key, col, transform] of map) {
    if (key in patch && patch[key] !== undefined) {
      sets.push(`${col} = ?`);
      values.push(transform(patch[key]));
    }
  }

  if (sets.length === 0) return existing;

  sets.push('updated_at = ?');
  values.push(new Date().toISOString());
  values.push(id);

  db.prepare(`UPDATE accounts SET ${sets.join(', ')} WHERE id = ?`).run(...(values as (string | number | null)[]));
  return getAccountById(id);
}

export function deleteAccount(id: string): boolean {
  const now = new Date().toISOString();
  const res = db
    .prepare('UPDATE accounts SET deleted_at = ?, space_state = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL')
    .run(now, 'closed', now, id);
  return res.changes > 0;
}

export function restoreAccount(id: string): AccountRecord | null {
  const now = new Date().toISOString();
  const res = db
    .prepare('UPDATE accounts SET deleted_at = NULL, updated_at = ? WHERE id = ? AND deleted_at IS NOT NULL')
    .run(now, id);
  if (res.changes === 0) return null;
  return getAccountById(id);
}

export function permanentDeleteAccount(id: string): boolean {
  const acc = getAccountById(id);
  const res = db.prepare('DELETE FROM accounts WHERE id = ?').run(id);
  if (res.changes > 0 && acc?.browserConfig.profileDir) {
    const resolved = path.resolve(acc.browserConfig.profileDir);
    const profilesRoot = path.resolve(PROFILES_DIR);
    if (resolved.startsWith(profilesRoot + path.sep)) {
      fs.rmSync(resolved, { recursive: true, force: true });
    }
  }
  return res.changes > 0;
}

export function ensureAllAccountsHaveMcpToken(): void {
  const rows = db
    .prepare('SELECT id, name FROM accounts WHERE deleted_at IS NULL AND (mcp_session_token IS NULL OR mcp_session_token = \'\')')
    .all() as Array<{ id: string; name: string }>;
  const now = new Date().toISOString();
  const stmt = db.prepare(
    'UPDATE accounts SET mcp_session_token = ?, mcp_session_name = ?, updated_at = ? WHERE id = ?'
  );
  for (const r of rows) {
    const token = `dy_sess_${crypto.randomBytes(6).toString('hex')}`;
    stmt.run(token, `运营会话 · ${r.name}`, now, r.id);
  }
}

export function bindAccountMcpSession(id: string): AccountRecord | null {
  const acc = getAccountById(id);
  if (!acc) return null;
  const token = `dy_sess_${crypto.randomBytes(6).toString('hex')}`;
  return updateAccount(id, {
    mcpSessionToken: token,
    mcpSessionName: `运营会话 · ${acc.name}`,
  });
}

export function unbindAccountMcpSession(id: string): AccountRecord | null {
  return updateAccount(id, {
    mcpSessionToken: null,
    mcpSessionName: null,
    activeMcpAction: null,
  });
}

export function upsertDailySnapshot(
  accountId: string,
  statsDate: string,
  metrics: {
    followers: number;
    dailyFollowerDelta: number;
    dailyViews: number;
    worksCount: number;
  }
) {
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO account_daily_metrics (
      account_id, stats_date, followers, daily_follower_delta, daily_views, works_count, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(account_id, stats_date) DO UPDATE SET
      followers = excluded.followers,
      daily_follower_delta = excluded.daily_follower_delta,
      daily_views = excluded.daily_views,
      works_count = excluded.works_count,
      created_at = excluded.created_at
  `).run(
    accountId,
    statsDate,
    metrics.followers,
    metrics.dailyFollowerDelta,
    metrics.dailyViews,
    metrics.worksCount,
    now
  );
}

export function getOverviewSummary(): OverviewSummary {
  const accounts = listAccounts();
  const connected = accounts.filter((a) => a.status === 'connected');
  const loggedInCount = accounts.filter((a) => a.status === 'connected' || a.status === 'syncing').length;
  const pendingCount = accounts.filter((a) => a.status === 'pending_login' || a.status === 'error').length;
  const pausedCount = accounts.filter((a) => a.status === 'paused').length;
  const starredCount = accounts.filter((a) => a.starred).length;

  const totalFollowers = accounts.reduce((sum, a) => sum + a.followers, 0);
  const totalWorks = accounts.reduce((sum, a) => sum + a.worksCount, 0);

  const statDates = new Set(connected.map((a) => a.statsDate).filter(Boolean));
  const statsDatesAligned = statDates.size === 1;
  const latestStatsDate =
    connected
      .map((a) => a.statsDate)
      .filter((d): d is string => Boolean(d))
      .sort()
      .at(-1) ?? null;

  const lastSuccessSyncAt =
    accounts
      .map((a) => a.lastSyncedAt)
      .filter((d): d is string => Boolean(d))
      .sort()
      .at(-1) ?? null;

  const dailyViews = statsDatesAligned
    ? connected.reduce((sum, a) => sum + a.dailyViews, 0)
    : null;
  const dailyFollowerDelta = statsDatesAligned
    ? connected.reduce((sum, a) => sum + a.dailyFollowerDelta, 0)
    : null;

  const trendRows = db
    .prepare(`
      SELECT
        m.stats_date as date,
        SUM(m.daily_views) as views,
        SUM(m.daily_follower_delta) as followerDelta,
        SUM(m.followers) as followers
      FROM account_daily_metrics m
      INNER JOIN accounts a ON a.id = m.account_id
      WHERE a.deleted_at IS NULL
      GROUP BY m.stats_date
      ORDER BY m.stats_date DESC
      LIMIT 30
    `)
    .all() as Array<{ date: string; views: number; followerDelta: number; followers: number }>;

  const trend30d: DailyMetricPoint[] = trendRows.reverse().map((r) => ({
    date: r.date,
    views: Number(r.views || 0),
    followerDelta: Number(r.followerDelta || 0),
    followers: Number(r.followers || 0),
  }));

  const trend7d = trend30d.slice(-7);

  return {
    totalAccounts: accounts.length,
    loggedInCount,
    connectedCount: connected.length,
    pendingCount,
    pausedCount,
    starredCount,
    totalFollowers,
    totalWorks,
    dailyViews,
    dailyFollowerDelta,
    statsDatesAligned,
    latestStatsDate,
    lastSuccessSyncAt,
    trend7d,
    trend30d,
  };
}

export function listPublishTasks(accountId?: string): PublishTaskRecord[] {
  const rows = accountId
    ? (db
        .prepare('SELECT * FROM publish_tasks WHERE account_id = ? ORDER BY created_at DESC LIMIT 100')
        .all(accountId) as Record<string, unknown>[])
    : (db
        .prepare('SELECT * FROM publish_tasks ORDER BY created_at DESC LIMIT 100')
        .all() as Record<string, unknown>[]);
  return rows.map(rowToTask);
}

export function createPublishTask(input: CreatePublishTaskInput): PublishTaskRecord {
  const acc = getAccountById(input.accountId);
  if (!acc) throw new Error(`账号不存在: ${input.accountId}`);

  const id = `task_${crypto.randomBytes(5).toString('hex')}`;
  const now = new Date().toISOString();
  const initialStatus: PublishTaskStatus = 'queued';

  db.prepare(`
    INSERT INTO publish_tasks (
      id, account_id, account_name, type, title, description, tags_json, media_paths_json,
      cover_path, visibility, schedule_time, dry_run, headless, status, source, progress_text,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    acc.id,
    acc.name,
    input.type,
    input.title.trim(),
    input.description.trim(),
    JSON.stringify(input.tags),
    JSON.stringify(input.mediaPaths),
    input.coverPath ?? null,
    input.visibility,
    input.scheduleTime ?? null,
    input.dryRun ? 1 : 0,
    input.headless ? 1 : 0,
    initialStatus,
    input.source,
    input.scheduleTime ? `已排期至 ${input.scheduleTime}` : '已进入账号独立空间队列',
    now,
    now
  );

  const row = db.prepare('SELECT * FROM publish_tasks WHERE id = ?').get(id) as Record<string, unknown>;
  return rowToTask(row);
}

export function updatePublishTask(
  id: string,
  patch: Partial<{
    status: PublishTaskStatus;
    dryRun: boolean;
    headless: boolean;
    progressText: string;
    errorMessage: string | null;
    screenshotPath: string | null;
  }>
): PublishTaskRecord | null {
  const sets: string[] = [];
  const values: Array<string | number | null> = [];
  if (patch.status !== undefined) {
    sets.push('status = ?');
    values.push(patch.status);
  }
  if (patch.dryRun !== undefined) {
    sets.push('dry_run = ?');
    values.push(patch.dryRun ? 1 : 0);
  }
  if (patch.headless !== undefined) {
    sets.push('headless = ?');
    values.push(patch.headless ? 1 : 0);
  }
  if (patch.progressText !== undefined) {
    sets.push('progress_text = ?');
    values.push(patch.progressText);
  }
  if (patch.errorMessage !== undefined) {
    sets.push('error_message = ?');
    values.push(patch.errorMessage);
  }
  if (patch.screenshotPath !== undefined) {
    sets.push('screenshot_path = ?');
    values.push(patch.screenshotPath);
  }
  if (sets.length === 0) return null;
  sets.push('updated_at = ?');
  values.push(new Date().toISOString());
  values.push(id);

  db.prepare(`UPDATE publish_tasks SET ${sets.join(', ')} WHERE id = ?`).run(...values);
  const row = db.prepare('SELECT * FROM publish_tasks WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined;
  return row ? rowToTask(row) : null;
}

export function deletePublishTask(id: string): boolean {
  const res = db.prepare('DELETE FROM publish_tasks WHERE id = ?').run(id);
  return res.changes > 0;
}

export function recordMcpAuditLog(entry: {
  accountId?: string | null;
  accountName?: string | null;
  toolName: string;
  argsSummary: string;
  status: 'running' | 'succeeded' | 'failed';
  resultSummary: string;
  durationMs?: number | null;
}): McpAuditLog {
  const id = `log_${crypto.randomBytes(5).toString('hex')}`;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO mcp_audit_logs (
      id, account_id, account_name, tool_name, args_summary, status, result_summary, duration_ms, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    entry.accountId ?? null,
    entry.accountName ?? null,
    entry.toolName,
    entry.argsSummary,
    entry.status,
    entry.resultSummary,
    entry.durationMs ?? null,
    now
  );

  return {
    id,
    accountId: entry.accountId ?? null,
    accountName: entry.accountName ?? null,
    toolName: entry.toolName,
    argsSummary: entry.argsSummary,
    status: entry.status,
    resultSummary: entry.resultSummary,
    durationMs: entry.durationMs ?? null,
    createdAt: now,
  };
}

export function listMcpAuditLogs(limit = 50): McpAuditLog[] {
  const rows = db
    .prepare('SELECT * FROM mcp_audit_logs ORDER BY created_at DESC LIMIT ?')
    .all(limit) as Record<string, unknown>[];
  return rows.map((r) => ({
    id: String(r.id),
    accountId: r.account_id ? String(r.account_id) : null,
    accountName: r.account_name ? String(r.account_name) : null,
    toolName: String(r.tool_name),
    argsSummary: String(r.args_summary || ''),
    status: r.status as 'running' | 'succeeded' | 'failed',
    resultSummary: String(r.result_summary || ''),
    durationMs: r.duration_ms !== null && r.duration_ms !== undefined ? Number(r.duration_ms) : null,
    createdAt: String(r.created_at),
  }));
}

function rowToInteraction(row: Record<string, unknown>): InteractionRecord {
  return {
    id: String(row.id),
    accountId: String(row.account_id),
    accountName: String(row.account_name),
    kind: row.kind as InteractionKind,
    authorName: String(row.author_name),
    authorAvatar: row.author_avatar ? String(row.author_avatar) : null,
    content: String(row.content),
    mediaUrl: row.media_url ? String(row.media_url) : null,
    workTitle: row.work_title ? String(row.work_title) : null,
    timeLabel: String(row.time_label || ''),
    isUnread: Boolean(row.is_unread),
    repliedText: row.replied_text ? String(row.replied_text) : null,
    repliedAt: row.replied_at ? String(row.replied_at) : null,
    createdAt: String(row.created_at),
  };
}

export function upsertInteractions(
  accountId: string,
  accountName: string,
  items: Array<{
    kind: InteractionKind;
    authorName: string;
    authorAvatar?: string | null;
    content: string;
    mediaUrl?: string | null;
    workTitle?: string | null;
    timeLabel?: string;
    isUnread?: boolean;
  }>
): number {
  const now = new Date().toISOString();
  const stmt = db.prepare(`
    INSERT INTO interactions (
      id, account_id, account_name, kind, author_name, author_avatar,
      content, media_url, work_title, time_label, is_unread, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      account_name = excluded.account_name,
      author_avatar = COALESCE(excluded.author_avatar, interactions.author_avatar),
      media_url = COALESCE(excluded.media_url, interactions.media_url),
      time_label = COALESCE(NULLIF(excluded.time_label, ''), interactions.time_label)
  `);

  let count = 0;
  for (const item of items) {
    if (!item.content.trim() && !item.authorName.trim()) continue;
    const hash = crypto
      .createHash('sha1')
      .update(`${accountId}|${item.kind}|${item.authorName}|${item.content.slice(0, 80)}`)
      .digest('hex')
      .slice(0, 16);
    const id = `int_${hash}`;
    stmt.run(
      id,
      accountId,
      accountName,
      item.kind,
      item.authorName.trim() || '抖音用户',
      item.authorAvatar ?? null,
      item.content.trim() || '(媒体消息)',
      item.mediaUrl ?? null,
      item.workTitle ?? null,
      item.timeLabel || '',
      item.isUnread === false ? 0 : 1,
      now
    );
    count++;
  }
  return count;
}

export function listInteractions(opts?: {
  accountId?: string;
  kind?: InteractionKind;
  unreadOnly?: boolean;
}): InteractionRecord[] {
  const clauses = ['a.deleted_at IS NULL'];
  const params: Array<string | number> = [];
  if (opts?.accountId) {
    clauses.push('i.account_id = ?');
    params.push(opts.accountId);
  }
  if (opts?.kind) {
    clauses.push('i.kind = ?');
    params.push(opts.kind);
  }
  if (opts?.unreadOnly) {
    clauses.push('i.is_unread = 1');
  }

  const sql = `
    SELECT i.* FROM interactions i
    INNER JOIN accounts a ON a.id = i.account_id
    WHERE ${clauses.join(' AND ')}
    ORDER BY i.is_unread DESC, i.created_at DESC
    LIMIT 150
  `;
  const rows = db.prepare(sql).all(...params) as Record<string, unknown>[];
  return rows.map(rowToInteraction);
}

export function getInteractionById(id: string): InteractionRecord | null {
  const row = db.prepare('SELECT * FROM interactions WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined;
  return row ? rowToInteraction(row) : null;
}

export function markInteractionRead(id: string, repliedText?: string): InteractionRecord | null {
  const now = new Date().toISOString();
  if (repliedText !== undefined) {
    db.prepare(
      'UPDATE interactions SET is_unread = 0, replied_text = ?, replied_at = ? WHERE id = ?'
    ).run(repliedText, now, id);
  } else {
    db.prepare('UPDATE interactions SET is_unread = 0 WHERE id = ?').run(id);
  }
  return getInteractionById(id);
}
