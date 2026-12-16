import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { AccountRecord } from '@douyin-matrix/shared';
import { DOUYIN_CREATOR_HOME } from './douyin-ops.js';

const execFileAsync = promisify(execFile);

function resolveEgoBinary(): string {
  const candidates = [
    process.env.EGO_BROWSER_BIN,
    path.join(os.homedir(), '.local', 'bin', 'ego-browser'),
    '/opt/homebrew/bin/ego-browser',
    '/usr/local/bin/ego-browser',
  ].filter((p): p is string => Boolean(p));

  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return 'ego-browser';
}

export interface EgoProfileInfo {
  id: string;
  name: string;
  isDefault: boolean;
}

async function runEgoScript<T>(script: string, timeoutMs = 25000): Promise<T> {
  const bin = resolveEgoBinary();
  const { stdout, stderr } = await execFileAsync(bin, ['nodejs', '-e', script], {
    timeout: timeoutMs,
    maxBuffer: 1024 * 1024 * 4,
  });
  const combined = `${stdout || ''}\n${stderr || ''}`;
  const lines = combined
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const lastJsonLine = [...lines].reverse().find((l) => l.startsWith('{') || l.startsWith('['));
  if (!lastJsonLine) {
    throw new Error(`ego-browser 未返回有效 JSON: ${combined.slice(0, 200)}`);
  }
  return JSON.parse(lastJsonLine) as T;
}

export async function listEgoProfiles(): Promise<EgoProfileInfo[]> {
  try {
    return await runEgoScript<EgoProfileInfo[]>('console.log(JSON.stringify(await profiles()))', 10000);
  } catch {
    return [];
  }
}

export async function openEgoAccountSpace(account: AccountRecord): Promise<{ spaceId: number; url: string; userControlled?: boolean }> {
  const existingSpaceId = account.browserConfig.egoSpaceId ?? null;
  const profileId = account.browserConfig.egoProfileId || null;
  const fallbackName = `douyin-${account.id}`;

  const script = `
    const existingSpaceId = ${JSON.stringify(existingSpaceId)};
    const profileId = ${JSON.stringify(profileId)};
    const fallbackName = ${JSON.stringify(fallbackName)};
    const targetUrl = ${JSON.stringify(DOUYIN_CREATOR_HOME)};
    let task;
    if (existingSpaceId) {
      try {
        task = await taskSpace(existingSpaceId);
      } catch {
        task = null;
      }
    }
    if (!task) {
      task = profileId
        ? await taskSpace(fallbackName, { profileId })
        : await taskSpace(fallbackName);
    }
    if (task.ownership === 'user') {
      console.log(JSON.stringify({ spaceId: task.spaceId, url: targetUrl, userControlled: true }));
    } else {
      try {
        const pages = await task.pages();
        const page = pages[0] || await task.newPage();
        const currentUrl = await page.url().catch(() => '');
        if (!currentUrl || currentUrl === 'about:blank' || !currentUrl.includes('douyin.com')) {
          await page.goto(targetUrl).catch(() => {});
        }
        await task.handOff().catch(() => {});
        console.log(JSON.stringify({ spaceId: task.spaceId, url: await page.url().catch(() => targetUrl), userControlled: false }));
      } catch (e) {
        const msg = String(e && e.message || e || '');
        if (msg.includes('Control of this task space is with the user')) {
          console.log(JSON.stringify({ spaceId: task.spaceId, url: targetUrl, userControlled: true }));
        } else {
          throw e;
        }
      }
    }
  `;

  const result = await runEgoScript<{ spaceId: number; url: string; userControlled?: boolean }>(script, 30000);
  // 尝试将 Ego 浏览器窗口唤起到前台
  await execFileAsync('open', ['-a', 'Ego']).catch(() =>
    execFileAsync('open', ['-a', 'Ego Lite']).catch(() => {})
  );
  return result;
}

export async function closeEgoAccountSpace(spaceId: number): Promise<void> {
  const script = `
    const task = await taskSpace(${JSON.stringify(spaceId)});
    await task.finish({ keep: false });
    console.log(JSON.stringify({ ok: true }));
  `;
  await runEgoScript<{ ok: boolean }>(script, 15000).catch(() => {});
}
