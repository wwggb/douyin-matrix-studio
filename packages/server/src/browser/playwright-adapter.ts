import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import type { AccountRecord } from '@douyin-matrix/shared';
import { PROFILES_DIR } from '../db/client.js';
import type { BrowserAdapter, BrowserSessionHandle, OpenBrowserOptions } from './types.js';

function resolveChromiumExecutable(): string | undefined {
  if (process.env.CHROME_EXECUTABLE_PATH && fs.existsSync(process.env.CHROME_EXECUTABLE_PATH)) {
    return process.env.CHROME_EXECUTABLE_PATH;
  }
  const macCandidates = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
  ];
  for (const candidate of macCandidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return undefined;
}

export class PlaywrightIsolatedAdapter implements BrowserAdapter {
  async open(account: AccountRecord, options: OpenBrowserOptions = {}): Promise<BrowserSessionHandle> {
    const profileDir = account.browserConfig.profileDir || path.join(PROFILES_DIR, account.id);
    fs.mkdirSync(profileDir, { recursive: true });

    const executablePath = resolveChromiumExecutable();
    const context = await chromium.launchPersistentContext(profileDir, {
      executablePath,
      headless: options.headless ?? false,
      viewport: { width: 1366, height: 860 },
      locale: 'zh-CN',
      timezoneId: 'Asia/Shanghai',
      userAgent: account.browserConfig.userAgent || undefined,
      proxy: account.browserConfig.proxyUrl
        ? { server: account.browserConfig.proxyUrl }
        : undefined,
      args: [
        '--disable-blink-features=AutomationControlled',
        '--no-first-run',
        '--no-default-browser-check',
      ],
    });

    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'webdriver', {
        get: () => undefined,
      });
    });

    const page = context.pages()[0] ?? (await context.newPage());
    if (options.initialUrl) {
      await page.goto(options.initialUrl, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
    }

    return {
      accountId: account.id,
      engine: 'playwright',
      context,
      page,
      close: async () => {
        await context.close().catch(() => {});
      },
    };
  }
}
