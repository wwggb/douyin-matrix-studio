import type { AccountRecord, PublishTaskRecord } from '@douyin-matrix/shared';
import {
  getAccountById,
  listAccounts,
  updateAccount,
  updatePublishTask,
  upsertDailySnapshot,
} from '../db/repo.js';
import { eventBus } from '../events/bus.js';
import { DOUYIN_CREATOR_HOME, executeDouyinPublish, inspectCreatorSession } from './douyin-ops.js';
import { closeEgoAccountSpace, openEgoAccountSpace } from './ego-adapter.js';
import { FingerprintBrowserAdapter } from './fingerprint-adapter.js';
import { PlaywrightIsolatedAdapter } from './playwright-adapter.js';
import type { BrowserSessionHandle } from './types.js';

function formatShortTime(): string {
  const now = new Date();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mi = String(now.getMinutes()).padStart(2, '0');
  return `${mm}/${dd} ${hh}:${mi}`;
}

export class AccountSpaceManager {
  private playwrightAdapter = new PlaywrightIsolatedAdapter();
  private fingerprintAdapter = new FingerprintBrowserAdapter();
  private openSessions = new Map<string, BrowserSessionHandle>();
  private accountLocks = new Map<string, Promise<unknown>>();

  private getAdapter(account: AccountRecord) {
    return account.browserConfig.engine === 'playwright'
      ? this.playwrightAdapter
      : this.fingerprintAdapter;
  }

  /** 单账号互斥锁，避免并发操作同一浏览器空间 */
  private async withAccountLock<T>(accountId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.accountLocks.get(accountId) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    const chain = prev.then(() => next);
    this.accountLocks.set(accountId, chain);

    await prev.catch(() => {});
    try {
      return await fn();
    } finally {
      release();
      if (this.accountLocks.get(accountId) === chain) {
        this.accountLocks.delete(accountId);
      }
    }
  }

  private emitAccountUpdate(account: AccountRecord) {
    eventBus.emitEvent('account.updated', { account }, account.id);
  }

  /** 打开账号专属独立空间（有头模式，用于扫码登录或人工接管） */
  async openInteractiveSpace(accountId: string): Promise<AccountRecord> {
    return this.withAccountLock(accountId, async () => {
      const account = getAccountById(accountId);
      if (!account) throw new Error(`账号不存在: ${accountId}`);

      if (this.openSessions.has(accountId)) {
        return account;
      }

      // 原生 Ego Lite 浏览器空间（直接复用已登录的 Ego Profile，免重新扫码）
      if (account.browserConfig.engine === 'ego') {
        const opening = updateAccount(accountId, {
          spaceState: 'opening',
          spaceMessage: `正在通过 Ego 浏览器唤起已登录 Profile (${account.browserConfig.egoProfileId || '默认'})...`,
        })!;
        this.emitAccountUpdate(opening);

        try {
          const res = await openEgoAccountSpace(account);
          const opened = updateAccount(accountId, {
            spaceState: 'open',
            browserConfig: {
              ...account.browserConfig,
              egoSpaceId: res.spaceId,
            },
            spaceMessage: `已通过 Ego 浏览器打开复用空间 (Space #${res.spaceId})，保留原有登录态。`,
          })!;
          this.emitAccountUpdate(opened);
          return opened;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          const failed = updateAccount(accountId, {
            spaceState: 'closed',
            spaceMessage: `Ego 空间启动失败：${msg}`,
          })!;
          this.emitAccountUpdate(failed);
          throw err;
        }
      }

      const opening = updateAccount(accountId, {
        spaceState: 'opening',
        spaceMessage: '正在启动账号独立空间...',
      })!;
      this.emitAccountUpdate(opening);

      try {
        const adapter = this.getAdapter(account);
        const session = await adapter.open(account, {
          headless: false,
          initialUrl: DOUYIN_CREATOR_HOME,
        });

        this.openSessions.set(accountId, session);

        session.context.on('close', () => {
          this.openSessions.delete(accountId);
          const closedAcc = updateAccount(accountId, {
            spaceState: 'closed',
            spaceMessage: '专属空间已关闭，本地登录资料已安全持久化保留。',
          });
          if (closedAcc) this.emitAccountUpdate(closedAcc);
        });

        const opened = updateAccount(accountId, {
          spaceState: 'open',
          spaceVerifiedAt: formatShortTime(),
          spaceMessage: '专属空间已打开，可在独立浏览器窗口中扫码登录或人工管理。',
        })!;
        this.emitAccountUpdate(opened);
        return opened;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const failed = updateAccount(accountId, {
          spaceState: 'closed',
          spaceMessage: `启动空间失败：${msg}`,
        })!;
        this.emitAccountUpdate(failed);
        throw err;
      }
    });
  }

  /** 关闭已打开的交互空间 */
  async closeInteractiveSpace(accountId: string): Promise<AccountRecord> {
    const existing = getAccountById(accountId);
    if (existing?.browserConfig.engine === 'ego' && existing.browserConfig.egoSpaceId) {
      await closeEgoAccountSpace(existing.browserConfig.egoSpaceId);
    }

    const session = this.openSessions.get(accountId);
    if (session) {
      await session.close();
      this.openSessions.delete(accountId);
    }
    const updated = updateAccount(accountId, {
      spaceState: 'closed',
      spaceMessage: '专属空间已关闭，登录资料已保留。',
    });
    if (!updated) throw new Error(`账号不存在: ${accountId}`);
    this.emitAccountUpdate(updated);
    return updated;
  }

  /** 同步单个账号数据（真实打开空间检测；如果未配置远程指纹服务则提供清晰状态反馈） */
  async syncAccount(accountId: string): Promise<AccountRecord> {
    return this.withAccountLock(accountId, async () => {
      const account = getAccountById(accountId);
      if (!account) throw new Error(`账号不存在: ${accountId}`);

      const syncing = updateAccount(accountId, {
        spaceState: 'syncing',
        spaceMessage: '正在后台打开独立空间并采集创作者中心数据...',
      })!;
      this.emitAccountUpdate(syncing);

      let ephemeralSession: BrowserSessionHandle | null = null;
      try {
        const existingSession = this.openSessions.get(accountId);
        const session =
          existingSession ??
          (ephemeralSession = await this.getAdapter(account).open(account, {
            headless: true,
          }));

        const scraped = await inspectCreatorSession(session.page);
        const nowIso = new Date().toISOString();
        const statsDate = new Date().toISOString().slice(0, 10);

        if (!scraped.loggedIn) {
          const pending = updateAccount(accountId, {
            status: 'pending_login',
            spaceState: existingSession ? 'open' : 'closed',
            spaceMessage: scraped.message,
          })!;
          this.emitAccountUpdate(pending);
          return pending;
        }

        const followers = scraped.followers ?? account.followers;
        const delta =
          scraped.dailyFollowerDelta ??
          (account.followers > 0 ? Math.max(0, followers - account.followers) : 0);
        const dailyViews = scraped.dailyViews ?? account.dailyViews;
        const worksCount = scraped.worksCount ?? account.worksCount;
        const nextName = scraped.nickname || account.name;

        upsertDailySnapshot(accountId, statsDate, {
          followers,
          dailyFollowerDelta: delta,
          dailyViews,
          worksCount,
        });

        const updated = updateAccount(accountId, {
          status: 'connected',
          name: nextName,
          avatarText: nextName.slice(0, 1) || account.avatarText,
          avatarUrl: scraped.avatarUrl || account.avatarUrl,
          douyinId: scraped.douyinId || account.douyinId,
          followers,
          dailyFollowerDelta: delta,
          dailyViews,
          worksCount,
          lastSyncedAt: nowIso,
          statsDate,
          spaceVerifiedAt: formatShortTime(),
          spaceState: existingSession ? 'open' : 'closed',
          spaceMessage: scraped.message,
        })!;
        this.emitAccountUpdate(updated);
        return updated;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const errored = updateAccount(accountId, {
          spaceState: this.openSessions.has(accountId) ? 'open' : 'closed',
          spaceMessage: `同步未完成：${msg}`,
        })!;
        this.emitAccountUpdate(errored);
        return errored;
      } finally {
        if (ephemeralSession) {
          await ephemeralSession.close();
        }
      }
    });
  }

  /** 批量错峰同步所有非暂停账号 */
  async syncAllAccounts(): Promise<{ total: number; syncedIds: string[] }> {
    const accounts = listAccounts().filter((a) => a.status !== 'paused');
    const syncedIds: string[] = [];
    for (const acc of accounts) {
      await this.syncAccount(acc.id);
      syncedIds.push(acc.id);
    }
    return { total: accounts.length, syncedIds };
  }

  /** 在账号独立空间内执行作品发布任务 */
  async executePublishTask(task: PublishTaskRecord): Promise<PublishTaskRecord> {
    return this.withAccountLock(task.accountId, async () => {
      const account = getAccountById(task.accountId);
      if (!account) throw new Error(`账号不存在: ${task.accountId}`);

      const emitTask = (t: PublishTaskRecord | null) => {
        if (t) eventBus.emitEvent('task.updated', { task: t }, t.accountId);
      };

      const runningTask = updatePublishTask(task.id, {
        status: 'running',
        progressText: '正在启动账号独立空间...',
      })!;
      emitTask(runningTask);

      const busyAcc = updateAccount(account.id, {
        spaceState: 'publishing',
        spaceMessage: `正在执行作品发布：${task.title}`,
      })!;
      this.emitAccountUpdate(busyAcc);

      let ephemeralSession: BrowserSessionHandle | null = null;
      try {
        const existingSession = this.openSessions.get(account.id);
        const session =
          existingSession ??
          (ephemeralSession = await this.getAdapter(account).open(account, {
            headless: task.headless,
          }));

        const res = await executeDouyinPublish(session.page, task, (progressText) => {
          const t = updatePublishTask(task.id, { progressText });
          emitTask(t);
        });

        const doneTask = updatePublishTask(task.id, {
          status: 'succeeded',
          progressText: res.summary,
          screenshotPath: res.screenshotPath,
        })!;
        emitTask(doneTask);

        const idleAcc = updateAccount(account.id, {
          spaceState: existingSession ? 'open' : 'closed',
          spaceMessage: `最近发布完成：${task.title}`,
          worksCount: task.dryRun ? account.worksCount : account.worksCount + 1,
        })!;
        this.emitAccountUpdate(idleAcc);
        return doneTask;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const failTask = updatePublishTask(task.id, {
          status: 'failed',
          progressText: '发布失败',
          errorMessage: msg,
        })!;
        emitTask(failTask);

        const idleAcc = updateAccount(account.id, {
          spaceState: this.openSessions.has(account.id) ? 'open' : 'closed',
          spaceMessage: `发布异常：${msg}`,
        })!;
        this.emitAccountUpdate(idleAcc);
        return failTask;
      } finally {
        if (ephemeralSession) {
          await ephemeralSession.close();
        }
      }
    });
  }
}

export const spaceManager = new AccountSpaceManager();
