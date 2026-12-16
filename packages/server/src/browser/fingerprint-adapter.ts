import { chromium } from 'playwright-core';
import type { AccountRecord } from '@douyin-matrix/shared';
import type { BrowserAdapter, BrowserSessionHandle, OpenBrowserOptions } from './types.js';

interface AdsPowerStartResp {
  code: number;
  msg?: string;
  data?: {
    ws?: { puppeteer?: string; selenium?: string };
  };
}

interface BitBrowserOpenResp {
  success: boolean;
  msg?: string;
  data?: {
    ws?: string;
    http?: string;
  };
}

/**
 * 第三方指纹浏览器适配器：
 * - AdsPower Local API (默认 http://local.adspower.net:50325)
 * - BitBrowser Local API (默认 http://127.0.0.1:54345)
 * - Custom CDP Endpoint (兼容 Ego 浏览器 / HubStudio / Multilogin / 远程调试端口)
 */
export class FingerprintBrowserAdapter implements BrowserAdapter {
  async open(account: AccountRecord, options: OpenBrowserOptions = {}): Promise<BrowserSessionHandle> {
    const cfg = account.browserConfig;
    let cdpUrl = cfg.cdpEndpoint?.trim() || '';
    let stopRemoteProfile: (() => Promise<void>) | null = null;

    if (cfg.engine === 'adspower') {
      const apiBase = (cfg.fingerprintProviderApi || 'http://local.adspower.net:50325').replace(/\/$/, '');
      const profileId = cfg.fingerprintProfileId?.trim();
      if (!profileId) {
        throw new Error('AdsPower 缺少环境 Profile ID (user_id)');
      }
      const res = await fetch(`${apiBase}/api/v1/browser/start?user_id=${encodeURIComponent(profileId)}&open_tabs=1`);
      const json = (await res.json()) as AdsPowerStartResp;
      if (json.code !== 0 || !json.data?.ws?.puppeteer) {
        throw new Error(`AdsPower 启动失败: ${json.msg || '未返回 CDP WebSocket 地址'}`);
      }
      cdpUrl = json.data.ws.puppeteer;
      stopRemoteProfile = async () => {
        await fetch(`${apiBase}/api/v1/browser/stop?user_id=${encodeURIComponent(profileId)}`).catch(() => {});
      };
    } else if (cfg.engine === 'bitbrowser') {
      const apiBase = (cfg.fingerprintProviderApi || 'http://127.0.0.1:54345').replace(/\/$/, '');
      const profileId = cfg.fingerprintProfileId?.trim();
      if (!profileId) {
        throw new Error('BitBrowser 缺少窗口 ID');
      }
      const res = await fetch(`${apiBase}/browser/open`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: profileId }),
      });
      const json = (await res.json()) as BitBrowserOpenResp;
      if (!json.success || !json.data?.ws) {
        throw new Error(`BitBrowser 启动失败: ${json.msg || '未返回 CDP WebSocket 地址'}`);
      }
      cdpUrl = json.data.ws;
      stopRemoteProfile = async () => {
        await fetch(`${apiBase}/browser/close`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: profileId }),
        }).catch(() => {});
      };
    } else if (cfg.engine === 'custom_cdp') {
      if (!cdpUrl) {
        throw new Error('自定义 CDP 模式需要填写 ws:// 或 http:// 调试地址');
      }
    }

    const browser = await chromium.connectOverCDP(cdpUrl);
    const context = browser.contexts()[0] ?? (await browser.newContext());
    const page = context.pages()[0] ?? (await context.newPage());

    if (options.initialUrl) {
      await page.goto(options.initialUrl, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
    }

    return {
      accountId: account.id,
      engine: cfg.engine,
      context,
      page,
      close: async () => {
        await browser.close().catch(() => {});
        if (stopRemoteProfile) {
          await stopRemoteProfile();
        }
      },
    };
  }
}
