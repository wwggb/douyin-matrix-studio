import type { BrowserContext, Page } from 'playwright-core';
import type { AccountRecord } from '@douyin-matrix/shared';

export interface OpenBrowserOptions {
  headless?: boolean;
  initialUrl?: string;
}

export interface BrowserSessionHandle {
  accountId: string;
  engine: AccountRecord['browserConfig']['engine'];
  context: BrowserContext;
  page: Page;
  close: () => Promise<void>;
}

export interface BrowserAdapter {
  open(account: AccountRecord, options?: OpenBrowserOptions): Promise<BrowserSessionHandle>;
}
