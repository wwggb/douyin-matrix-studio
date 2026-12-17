import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { PROFILES_DIR } from '../db/client.js';

const execFileAsync = promisify(execFile);

const OFFICIAL_INSTALL_URL =
  'https://lf-aihub.douyinpic.com/obj/developer/douyin-open-cli/install.sh';

export function resolveDouyinCliBinary(): string | null {
  const candidates = [
    process.env.DOUYIN_OPEN_CLI_BIN,
    path.join(os.homedir(), '.local', 'bin', 'douyin-open-cli'),
    '/opt/homebrew/bin/douyin-open-cli',
    '/usr/local/bin/douyin-open-cli',
  ].filter((p): p is string => Boolean(p));

  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

/** 为每个账号分配独立的 DOUYIN_OPEN_CLI_AUTH_DIR，实现多号 CLI 登录态完全隔离 */
function getCliEnvForAccount(accountId?: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    METRICS_LOG_LEVEL: 'none',
  };
  if (accountId && accountId !== 'global') {
    const authDir = path.join(PROFILES_DIR, accountId, 'cli-auth');
    fs.mkdirSync(authDir, { recursive: true });
    env.DOUYIN_OPEN_CLI_AUTH_DIR = authDir;
  }
  return env;
}

export interface DouyinCliStatus {
  accountId: string;
  installed: boolean;
  binaryPath: string | null;
  version: string | null;
  loggedIn: boolean;
  credentialStatus: string;
  expiresAt: string | null;
}

async function execCliJson(
  args: string[],
  accountId?: string,
  timeoutMs = 25000
): Promise<Record<string, unknown>> {
  const bin = resolveDouyinCliBinary();
  if (!bin) {
    throw new Error('douyin-open-cli 尚未安装');
  }
  try {
    const { stdout, stderr } = await execFileAsync(bin, args, {
      timeout: timeoutMs,
      maxBuffer: 1024 * 1024 * 8,
      env: getCliEnvForAccount(accountId),
    });
    const raw = (stdout || stderr || '').trim();
    const lastJson = raw
      .split('\n')
      .map((l) => l.trim())
      .reverse()
      .find((l) => l.startsWith('{'));
    if (lastJson) return JSON.parse(lastJson) as Record<string, unknown>;
    return { ok: true, raw };
  } catch (err: unknown) {
    const e = err as { stdout?: string; stderr?: string; message?: string };
    const raw = (e.stdout || e.stderr || '').trim();
    const lastJson = raw
      .split('\n')
      .map((l) => l.trim())
      .reverse()
      .find((l) => l.startsWith('{'));
    if (lastJson) {
      try {
        return JSON.parse(lastJson) as Record<string, unknown>;
      } catch {
        // fall through
      }
    }
    throw new Error(e.message || '执行 douyin-open-cli 失败');
  }
}

export async function installDouyinCli(): Promise<{
  installed: boolean;
  newlyInstalled: boolean;
  binaryPath: string;
}> {
  const existing = resolveDouyinCliBinary();
  if (existing) {
    return { installed: true, newlyInstalled: false, binaryPath: existing };
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'douyin-cli-install-'));
  const scriptPath = path.join(tmpDir, 'install.sh');
  try {
    const res = await fetch(OFFICIAL_INSTALL_URL, { signal: AbortSignal.timeout(30000) });
    if (!res.ok) {
      throw new Error(`下载官方安装脚本失败 (${res.status})`);
    }
    const scriptContent = await res.text();
    fs.writeFileSync(scriptPath, scriptContent, 'utf8');

    await execFileAsync('sh', [scriptPath], {
      timeout: 120000,
      maxBuffer: 1024 * 1024 * 8,
      env: {
        ...process.env,
        PATH: `${path.join(os.homedir(), '.local', 'bin')}:${process.env.PATH || ''}`,
      },
    });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const installedBin = resolveDouyinCliBinary();
  if (!installedBin) {
    throw new Error('安装脚本执行完成，但未找到 douyin-open-cli 可执行文件');
  }
  return { installed: true, newlyInstalled: true, binaryPath: installedBin };
}

const statusCache = new Map<string, { data: DouyinCliStatus; expiresAtMs: number }>();

export function invalidateDouyinCliStatusCache(accountId?: string) {
  if (accountId) {
    statusCache.delete(accountId);
  } else {
    statusCache.clear();
  }
}

export async function getDouyinCliStatus(
  accountId?: string,
  forceRefresh = false
): Promise<DouyinCliStatus> {
  const cacheKey = accountId || 'global';
  const cached = statusCache.get(cacheKey);
  if (!forceRefresh && cached && Date.now() < cached.expiresAtMs) {
    return cached.data;
  }

  const bin = resolveDouyinCliBinary();
  if (!bin) {
    const notInstalled: DouyinCliStatus = {
      accountId: cacheKey,
      installed: false,
      binaryPath: null,
      version: null,
      loggedIn: false,
      credentialStatus: 'not_installed',
      expiresAt: null,
    };
    statusCache.set(cacheKey, { data: notInstalled, expiresAtMs: Date.now() + 15_000 });
    return notInstalled;
  }

  let version: string | null = null;
  try {
    const { stdout } = await execFileAsync(bin, ['--version'], { timeout: 5000 });
    version = stdout.trim() || null;
  } catch {
    // ignore
  }

  try {
    const res = await execCliJson(['auth', 'status', '--output', 'json'], accountId, 12000);
    const data = (res.data || res) as Record<string, unknown>;
    const status: DouyinCliStatus = {
      accountId: cacheKey,
      installed: true,
      binaryPath: bin,
      version,
      loggedIn: Boolean(data.logged_in),
      credentialStatus: String(data.credential_status || (data.logged_in ? 'valid' : 'missing')),
      expiresAt: data.expires_at ? String(data.expires_at) : null,
    };
    statusCache.set(cacheKey, { data: status, expiresAtMs: Date.now() + 60_000 });
    return status;
  } catch {
    const fallback: DouyinCliStatus = {
      accountId: cacheKey,
      installed: true,
      binaryPath: bin,
      version,
      loggedIn: false,
      credentialStatus: 'unknown',
      expiresAt: null,
    };
    statusCache.set(cacheKey, { data: fallback, expiresAtMs: Date.now() + 15_000 });
    return fallback;
  }
}

export async function beginDouyinCliLogin(
  accountId?: string,
  force = false
): Promise<{
  accountId: string;
  status: 'success' | 'pending' | 'failed';
  newlyInstalled: boolean;
  qrImageBase64: string | null;
  qrImagePath: string | null;
  verificationUrl: string | null;
  expiresAt: string | null;
  retryAfterSeconds: number;
  message: string;
}> {
  const cacheKey = accountId || 'global';
  const inst = await installDouyinCli();
  const args = ['auth', 'login', '--begin', '--output', 'json'];
  if (force) args.push('--force');

  const res = await execCliJson(args, accountId, 30000);
  const data = (res.data || {}) as Record<string, unknown>;
  const errObj = (res.error || {}) as Record<string, unknown>;
  const statusStr = String(data.status || '');

  if (statusStr === 'success' || (res.ok === true && data.logged_in === true)) {
    invalidateDouyinCliStatusCache(cacheKey);
    return {
      accountId: cacheKey,
      status: 'success',
      newlyInstalled: inst.newlyInstalled,
      qrImageBase64: null,
      qrImagePath: null,
      verificationUrl: null,
      expiresAt: data.expires_at ? String(data.expires_at) : null,
      retryAfterSeconds: 2,
      message: '已复用有效登录态，无需重新扫码',
    };
  }

  const qrPath = data.qr_image_path ? String(data.qr_image_path) : null;
  let qrImageBase64: string | null = null;
  if (qrPath && fs.existsSync(qrPath)) {
    const buf = fs.readFileSync(qrPath);
    qrImageBase64 = `data:image/png;base64,${buf.toString('base64')}`;
  }

  if (statusStr === 'pending' || qrImageBase64 || data.verification_url) {
    return {
      accountId: cacheKey,
      status: 'pending',
      newlyInstalled: inst.newlyInstalled,
      qrImageBase64,
      qrImagePath: qrPath,
      verificationUrl: data.verification_url ? String(data.verification_url) : null,
      expiresAt: data.expires_at ? String(data.expires_at) : null,
      retryAfterSeconds: Number(data.retry_after_seconds || 2),
      message: '请使用抖音 App 扫一扫完成官方 CLI 授权',
    };
  }

  return {
    accountId: cacheKey,
    status: 'failed',
    newlyInstalled: inst.newlyInstalled,
    qrImageBase64: null,
    qrImagePath: null,
    verificationUrl: null,
    expiresAt: null,
    retryAfterSeconds: 2,
    message: String(errObj.message || '获取 CLI 登录二维码失败'),
  };
}

const completeInFlightSet = new Set<string>();

export async function completeDouyinCliLogin(accountId?: string): Promise<{
  status: 'success' | 'pending' | 'failed';
  message: string;
}> {
  const cacheKey = accountId || 'global';
  if (completeInFlightSet.has(cacheKey)) {
    return { status: 'pending', message: '正在核对扫码结果...' };
  }
  completeInFlightSet.add(cacheKey);
  try {
    const res = await execCliJson(['auth', 'login', '--complete', '--output', 'json'], accountId, 15000);
    const data = (res.data || {}) as Record<string, unknown>;
    const errObj = (res.error || {}) as Record<string, unknown>;
    const statusStr = String(data.status || '');

    if (res.ok === true && (statusStr === 'success' || statusStr === '' || data.logged_in === true)) {
      invalidateDouyinCliStatusCache(cacheKey);
      return { status: 'success', message: '官方 CLI 扫码授权成功' };
    }
    if (statusStr === 'pending' || String(errObj.code || '').includes('PENDING')) {
      return { status: 'pending', message: '等待手机端扫码确认...' };
    }
    return {
      status: 'failed',
      message: String(errObj.message || '授权未完成或二维码已过期'),
    };
  } finally {
    completeInFlightSet.delete(cacheKey);
  }
}

export async function logoutDouyinCli(accountId?: string): Promise<void> {
  const cacheKey = accountId || 'global';
  invalidateDouyinCliStatusCache(cacheKey);
  if (!resolveDouyinCliBinary()) return;
  await execCliJson(['auth', 'logout', '--output', 'json'], accountId, 10000).catch(() => {});
}

/** 从抖音分享文案、短链 (v.douyin.com) 或完整链接中提取数字作品 item_id */
export async function resolveDouyinVideoId(rawInput: string): Promise<string> {
  const trimmed = rawInput.trim();
  const directDigits = trimmed.match(/\b(\d{15,22})\b/);
  if (directDigits) return directDigits[1];

  const urlMatch = trimmed.match(/https?:\/\/[^\s"'<>]+/);
  if (urlMatch) {
    const targetUrl = urlMatch[0];
    const inUrl = targetUrl.match(/\/(?:video|note|slides)\/(\d{15,22})/) || targetUrl.match(/modal_id=(\d{15,22})/);
    if (inUrl) return inUrl[1];

    // 跟踪 v.douyin.com 短链重定向获取真实 video ID
    try {
      const resp = await fetch(targetUrl, {
        method: 'GET',
        redirect: 'follow',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
        },
        signal: AbortSignal.timeout(10000),
      });
      const finalUrl = resp.url || '';
      const fromRedirect =
        finalUrl.match(/\/(?:video|note|slides)\/(\d{15,22})/) ||
        finalUrl.match(/modal_id=(\d{15,22})/) ||
        finalUrl.match(/\b(\d{15,22})\b/);
      if (fromRedirect) return fromRedirect[1];
    } catch {
      // fall through
    }
  }

  throw new Error('未能从输入中解析出抖音视频 ID，请粘贴抖音分享链接（如 https://v.douyin.com/...）或 19 位数字视频 ID');
}

export async function extractDouyinVideoText(
  videoInput: string,
  accountId?: string
): Promise<{
  itemId: string;
  text: string;
  ok: boolean;
  raw: Record<string, unknown>;
  errorMessage?: string;
}> {
  await installDouyinCli();
  const itemId = await resolveDouyinVideoId(videoInput);
  const raw = await execCliJson(
    ['video', 'text', '--data', JSON.stringify({ item_id: itemId }), '--output', 'json'],
    accountId,
    30000
  );

  const data = (raw.data || {}) as Record<string, unknown>;
  const errObj = (raw.error || {}) as Record<string, unknown>;

  // 兼容多层级返回字段提取 high_quality_text / text
  const findText = (obj: unknown, depth = 0): string => {
    if (!obj || typeof obj !== 'object' || depth > 5) return '';
    const rec = obj as Record<string, unknown>;
    for (const key of ['high_quality_text', 'text', 'transcript', 'content']) {
      if (typeof rec[key] === 'string' && rec[key].trim().length > 0) {
        return rec[key].trim();
      }
    }
    for (const v of Object.values(rec)) {
      if (v && typeof v === 'object') {
        const nested = findText(v, depth + 1);
        if (nested) return nested;
      }
    }
    return '';
  };

  const extracted = findText(data);
  if (raw.ok === false && !extracted) {
    return {
      itemId,
      text: '',
      ok: false,
      raw,
      errorMessage: String(errObj.message || data.message || '提取逐字稿失败，请确认 CLI 已扫码授权'),
    };
  }

  return {
    itemId,
    text: extracted,
    ok: true,
    raw,
  };
}

export async function runDouyinCliCommand(
  args: string[],
  accountId?: string
): Promise<Record<string, unknown>> {
  await installDouyinCli();
  return execCliJson(args, accountId, 30000);
}
