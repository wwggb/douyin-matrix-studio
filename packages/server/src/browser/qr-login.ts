import type { AccountRecord } from '@douyin-matrix/shared';
import { getAccountById, updateAccount, upsertDailySnapshot } from '../db/repo.js';
import { eventBus } from '../events/bus.js';
import { DOUYIN_CREATOR_HOME, inspectCreatorSession, type ScrapedMetrics } from './douyin-ops.js';
import { PlaywrightIsolatedAdapter } from './playwright-adapter.js';
import type { BrowserSessionHandle } from './types.js';

export interface QrLoginStatus {
  accountId: string;
  state: 'loading' | 'ready' | 'scanned' | 'succeeded' | 'failed' | 'cancelled';
  qrImageBase64: string | null;
  message: string;
  updatedAt: string;
  account?: AccountRecord | null;
}

interface ActiveQrSession {
  status: QrLoginStatus;
  handle: BrowserSessionHandle | null;
  cancelled: boolean;
}

const adapter = new PlaywrightIsolatedAdapter();
const activeQrSessions = new Map<string, ActiveQrSession>();

function formatShortTime(): string {
  const now = new Date();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mi = String(now.getMinutes()).padStart(2, '0');
  return `${mm}/${dd} ${hh}:${mi}`;
}

async function captureQrFromAllFrames(page: import('playwright-core').Page): Promise<string | null> {
  // 遍历主文档与所有 iframe，精准查找近正方形二维码 <img> / <canvas>
  for (const frame of page.frames()) {
    try {
      const found = await frame.evaluate(() => {
        const candidates: Array<{
          src?: string;
          rect: { x: number; y: number; width: number; height: number };
          score: number;
        }> = [];

        const els = Array.from(document.querySelectorAll('img, canvas'));
        for (const el of els) {
          const rect = el.getBoundingClientRect();
          if (rect.width < 95 || rect.height < 95 || rect.width > 320 || rect.height > 320) continue;
          const ratio = rect.width / rect.height;
          if (ratio < 0.85 || ratio > 1.15) continue;

          let score = 10;
          let src = '';
          if (el.tagName === 'IMG') {
            const img = el as HTMLImageElement;
            src = img.currentSrc || img.src || '';
            if (src.startsWith('data:image/')) score += 60;
            if (/qr|qrcode|passport|login/i.test(src + ' ' + img.alt + ' ' + img.className)) score += 30;
          } else {
            try {
              const dataUrl = (el as HTMLCanvasElement).toDataURL('image/png');
              if (dataUrl.startsWith('data:image/')) {
                src = dataUrl;
                score += 45;
              }
            } catch {
              score += 20;
            }
          }

          const nearText = el.parentElement?.parentElement?.innerText || '';
          if (nearText.includes('扫码') || nearText.includes('扫一扫')) score += 40;

          candidates.push({
            src: src.startsWith('data:image/') ? src : undefined,
            rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
            score,
          });
        }

        candidates.sort((a, b) => b.score - a.score);
        return candidates[0] || null;
      });

      if (found) {
        if (found.src) return found.src;
        // 若在 iframe 内，使用 frame locator 直接截图元素
        const qrEl = frame.locator('img, canvas').filter({ has: frame.locator('xpath=self::*') });
        const count = await qrEl.count();
        for (let i = 0; i < Math.min(count, 20); i++) {
          const box = await qrEl.nth(i).boundingBox().catch(() => null);
          if (
            box &&
            Math.abs(box.width - found.rect.width) < 6 &&
            Math.abs(box.height - found.rect.height) < 6
          ) {
            const buf = await qrEl.nth(i).screenshot({ type: 'png' });
            return `data:image/png;base64,${buf.toString('base64')}`;
          }
        }
      }
    } catch {
      // ignore detached or cross-origin frame errors
    }
  }
  return null;
}

export function getQrLoginStatus(accountId: string): QrLoginStatus {
  const existing = activeQrSessions.get(accountId);
  if (existing) return existing.status;
  return {
    accountId,
    state: 'cancelled',
    qrImageBase64: null,
    message: '未启动扫码会话',
    updatedAt: new Date().toISOString(),
  };
}

export async function cancelQrLogin(accountId: string): Promise<void> {
  const existing = activeQrSessions.get(accountId);
  if (!existing) return;
  existing.cancelled = true;
  existing.status = {
    ...existing.status,
    state: 'cancelled',
    message: '已取消扫码登录',
    updatedAt: new Date().toISOString(),
  };
  if (existing.handle) {
    await existing.handle.close().catch(() => {});
    existing.handle = null;
  }
  activeQrSessions.delete(accountId);
}

export async function startQrLogin(accountId: string): Promise<QrLoginStatus> {
  const account = getAccountById(accountId);
  if (!account) throw new Error(`账号不存在: ${accountId}`);

  // 若已有旧扫码会话，先清理
  await cancelQrLogin(accountId);

  const session: ActiveQrSession = {
    cancelled: false,
    handle: null,
    status: {
      accountId,
      state: 'loading',
      qrImageBase64: null,
      message: '正在获取二维码...',
      updatedAt: new Date().toISOString(),
    },
  };
  activeQrSessions.set(accountId, session);

  // 后台异步运行无窗登录与状态轮询
  void (async () => {
    try {
      const handle = await adapter.open(account, {
        headless: true,
      });
      if (session.cancelled) {
        await handle.close().catch(() => {});
        return;
      }
      session.handle = handle;
      const { page } = handle;

      // 拦截登录阶段不需要的静态大资源（视频/字体/背景图），大幅加快出码速度
      await page.route('**/*', (route) => {
        const type = route.request().resourceType();
        const url = route.request().url();
        if (type === 'media' || type === 'font') {
          return route.abort();
        }
        if (type === 'image' && !url.includes('qr') && !url.includes('passport') && !url.includes('sso')) {
          return route.abort();
        }
        return route.continue();
      });

      // 优先监听抖音 get_qrcode 接口，毫秒级拿到无损纯二维码原图
      let interceptedQrBase64: string | null = null;
      const onQrResponse = async (res: import('playwright-core').Response) => {
        try {
          const url = res.url();
          if (!url.includes('get_qrcode') && !url.includes('qrcode')) return;
          const ct = res.headers()['content-type'] || '';
          if (!ct.includes('json')) return;
          const json = (await res.json().catch(() => null)) as {
            data?: { qrcode?: string; qr_code?: string };
          } | null;
          const raw = json?.data?.qrcode || json?.data?.qr_code;
          if (typeof raw === 'string' && raw.length > 100) {
            interceptedQrBase64 = raw.startsWith('data:image/')
              ? raw
              : `data:image/png;base64,${raw}`;
            if (!session.cancelled && session.status.state !== 'succeeded') {
              session.status = {
                accountId,
                state: 'ready',
                qrImageBase64: interceptedQrBase64,
                message: '请使用抖音 App 扫一扫',
                updatedAt: new Date().toISOString(),
              };
            }
          }
        } catch {
          // ignore
        }
      };
      page.on('response', onQrResponse);

      await page.goto('https://creator.douyin.com/', { waitUntil: 'domcontentloaded', timeout: 25000 });

      // 若页面先出现「我是创作者」入口按钮，一出现立刻点击进入登录框（零固定死等）
      const creatorEntry = page.getByText('我是创作者', { exact: false }).first();
      await creatorEntry.waitFor({ state: 'visible', timeout: 2200 }).catch(() => {});
      if ((await creatorEntry.count()) > 0 && (await creatorEntry.isVisible().catch(() => false))) {
        await creatorEntry.click().catch(() => {});
      }

      // 若还未拿到二维码，检查是否需要切到「扫码登录」Tab
      if (!interceptedQrBase64) {
        const qrTab = page.getByText('扫码登录', { exact: false }).first();
        await qrTab.waitFor({ state: 'visible', timeout: 1500 }).catch(() => {});
        if (!interceptedQrBase64 && (await qrTab.count()) > 0 && (await qrTab.isVisible().catch(() => false))) {
          await qrTab.click().catch(() => {});
        }
      }

      const deadline = Date.now() + 120_000;
      let lastCaptureAt = 0;

      while (!session.cancelled && Date.now() < deadline) {
        const currentUrl = page.url();
        const bodyText = await page.evaluate(() => document.body?.innerText || '').catch(() => '');

        const isLoggedIn =
          currentUrl.includes('/creator-micro/') &&
          !currentUrl.includes('login') &&
          !bodyText.includes('扫码登录') &&
          !bodyText.includes('手机号登录');

        if (isLoggedIn) {
          page.off('response', onQrResponse);
          await page.unroute('**/*').catch(() => {});
          session.status = {
            ...session.status,
            state: 'scanned',
            message: '扫码登录成功！正在自动同步抖音网名、头像与核心数据...',
            updatedAt: new Date().toISOString(),
          };

          const scraped: ScrapedMetrics = await inspectCreatorSession(page).catch(() => ({
            loggedIn: true,
            message: '扫码登录成功，独立空间凭证已持久化保留。',
          }));

          const nowIso = new Date().toISOString();
          const statsDate = nowIso.slice(0, 10);
          const freshAcc = getAccountById(accountId) ?? account;
          const nextName = scraped.nickname || freshAcc.name;
          const followers = scraped.followers ?? freshAcc.followers;
          const delta = scraped.dailyFollowerDelta ?? 0;
          const dailyViews = scraped.dailyViews ?? freshAcc.dailyViews;
          const worksCount = scraped.worksCount ?? freshAcc.worksCount;

          upsertDailySnapshot(accountId, statsDate, {
            followers,
            dailyFollowerDelta: delta,
            dailyViews,
            worksCount,
          });

          const updated = updateAccount(accountId, {
            status: 'connected',
            name: nextName,
            avatarText: nextName.slice(0, 1) || freshAcc.avatarText,
            avatarUrl: scraped.avatarUrl || freshAcc.avatarUrl,
            douyinId: scraped.douyinId || freshAcc.douyinId,
            followers,
            dailyFollowerDelta: delta,
            dailyViews,
            worksCount,
            lastSyncedAt: nowIso,
            statsDate,
            spaceVerifiedAt: formatShortTime(),
            spaceState: 'closed',
            spaceMessage: '后台静默扫码登录成功，凭证已持久化保留。',
          });

          if (updated) {
            eventBus.emitEvent('account.updated', { account: updated }, accountId);
          }

          session.status = {
            accountId,
            state: 'succeeded',
            qrImageBase64: null,
            message: `登录成功！已同步「${nextName}」的账号资料与数据。`,
            updatedAt: new Date().toISOString(),
            account: updated,
          };

          await handle.close().catch(() => {});
          session.handle = null;
          return;
        }

        // 检查二维码是否过期，自动点击刷新
        if (bodyText.includes('二维码已失效') || bodyText.includes('点击刷新')) {
          const refreshBtn = page.getByText(/刷新|重新加载/).first();
          if ((await refreshBtn.count()) > 0) {
            await refreshBtn.click().catch(() => {});
            await page.waitForTimeout(1000);
          }
          lastCaptureAt = 0;
        }

        const isScanned =
          bodyText.includes('扫描成功') ||
          bodyText.includes('请在手机') ||
          bodyText.includes('确认登录');

        // 若接口已拦截到纯二维码直接用；否则全 frame 扫描兜底
        if (interceptedQrBase64 && !session.status.qrImageBase64) {
          session.status = {
            accountId,
            state: isScanned ? 'scanned' : 'ready',
            qrImageBase64: interceptedQrBase64,
            message: isScanned ? '已扫码，请在手机端确认' : '请使用抖音 App 扫一扫',
            updatedAt: new Date().toISOString(),
          };
        } else if (!session.status.qrImageBase64 || Date.now() - lastCaptureAt > 5000) {
          const img = interceptedQrBase64 || (await captureQrFromAllFrames(page));
          lastCaptureAt = Date.now();
          if (img) {
            session.status = {
              accountId,
              state: isScanned ? 'scanned' : 'ready',
              qrImageBase64: img,
              message: isScanned ? '已扫码，请在手机端确认' : '请使用抖音 App 扫一扫',
              updatedAt: new Date().toISOString(),
            };
          }
        } else if (isScanned && session.status.state !== 'scanned') {
          session.status = {
            ...session.status,
            state: 'scanned',
            message: '已扫码，请在手机端确认',
            updatedAt: new Date().toISOString(),
          };
        }

        await page.waitForTimeout(1000);
      }

      if (!session.cancelled) {
        session.status = {
          accountId,
          state: 'failed',
          qrImageBase64: null,
          message: '扫码超时，请点击「重新获取二维码」再试。',
          updatedAt: new Date().toISOString(),
        };
      }
      await handle.close().catch(() => {});
      session.handle = null;
    } catch (err) {
      if (!session.cancelled) {
        session.status = {
          accountId,
          state: 'failed',
          qrImageBase64: null,
          message: `获取二维码失败：${err instanceof Error ? err.message : String(err)}`,
          updatedAt: new Date().toISOString(),
        };
      }
      if (session.handle) {
        await session.handle.close().catch(() => {});
        session.handle = null;
      }
    }
  })();

  return session.status;
}

// 导出以备外部跳转校验
export { DOUYIN_CREATOR_HOME };
