import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { getRequestListener } from '@hono/node-server';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import {
  CreateAccountInputSchema,
  CreatePublishTaskInputSchema,
} from '@douyin-matrix/shared';
import {
  bindAccountMcpSession,
  createAccount,
  createPublishTask,
  deleteAccount,
  deletePublishTask,
  ensureAllAccountsHaveMcpToken,
  getAccountById,
  getOverviewSummary,
  listAccounts,
  listDeletedAccounts,
  listInteractions,
  listMcpAuditLogs,
  listPublishTasks,
  markInteractionRead,
  permanentDeleteAccount,
  restoreAccount,
  unbindAccountMcpSession,
  updateAccount,
  updatePublishTask,
} from './db/repo.js';
import { spaceManager } from './browser/manager.js';
import { DOUYIN_MAIN_HOME } from './browser/douyin-ops.js';
import { listEgoProfiles } from './browser/ego-adapter.js';
import { cancelQrLogin, getQrLoginStatus, startQrLogin } from './browser/qr-login.js';
import {
  beginDouyinCliLogin,
  completeDouyinCliLogin,
  extractDouyinVideoText,
  getDouyinCliStatus,
  installDouyinCli,
  logoutDouyinCli,
  runDouyinCliCommand,
} from './cli/douyin-cli.js';
import { UPLOADS_DIR } from './db/client.js';
import { eventBus } from './events/bus.js';
import { createDouyinMcpServer } from './mcp/server.js';
import { syncFromUpstreamConsole } from './sync/upstream-19827.js';

const PORT = Number(process.env.PORT || 3788);
const HOST = process.env.HOST || '0.0.0.0';
const app = new Hono();

app.use('/api/*', cors());

app.get('/api/health', (c) =>
  c.json({
    ok: true,
    service: 'douyin-matrix-server',
    mcpEndpoint: `http://127.0.0.1:${PORT}/mcp`,
    timestamp: new Date().toISOString(),
  })
);

app.get('/api/overview', (c) => {
  return c.json({
    summary: getOverviewSummary(),
    accounts: listAccounts(),
  });
});

app.get('/api/accounts', (c) => c.json({ accounts: listAccounts() }));

app.get('/api/accounts/trash', (c) => c.json({ accounts: listDeletedAccounts() }));

app.get('/api/ego/profiles', async (c) => {
  const profiles = await listEgoProfiles();
  return c.json({ profiles });
});

app.post('/api/accounts', async (c) => {
  const body = await c.req.json();
  const parsed = CreateAccountInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || '参数校验失败' }, 400);
  }
  const account = createAccount(parsed.data);
  eventBus.emitEvent('account.updated', { account }, account.id);
  return c.json({ account }, 201);
});

app.patch('/api/accounts/:id', async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json();
  const updated = updateAccount(id, body);
  if (!updated) return c.json({ error: '账号不存在' }, 404);
  eventBus.emitEvent('account.updated', { account: updated }, id);
  return c.json({ account: updated });
});

app.delete('/api/accounts/:id', async (c) => {
  const id = c.req.param('id');
  await spaceManager.closeInteractiveSpace(id).catch(() => {});
  const ok = deleteAccount(id);
  if (!ok) return c.json({ error: '账号不存在' }, 404);
  eventBus.emitEvent('account.updated', { trashedId: id }, id);
  return c.json({ ok: true });
});

app.post('/api/accounts/:id/restore', (c) => {
  const id = c.req.param('id');
  const account = restoreAccount(id);
  if (!account) return c.json({ error: '回收站中未找到该账号' }, 404);
  eventBus.emitEvent('account.updated', { account }, id);
  return c.json({ account });
});

app.delete('/api/accounts/:id/permanent', async (c) => {
  const id = c.req.param('id');
  await spaceManager.closeInteractiveSpace(id).catch(() => {});
  const ok = permanentDeleteAccount(id);
  if (!ok) return c.json({ error: '账号不存在' }, 404);
  eventBus.emitEvent('account.updated', { deletedId: id }, id);
  return c.json({ ok: true });
});

app.post('/api/accounts/:id/space/open', async (c) => {
  const id = c.req.param('id');
  try {
    const account = await spaceManager.openInteractiveSpace(id);
    return c.json({ account });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});

app.post('/api/accounts/:id/space/open-douyin', async (c) => {
  const id = c.req.param('id');
  try {
    const account = await spaceManager.openInteractiveSpace(id, DOUYIN_MAIN_HOME);
    return c.json({ account });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});

app.post('/api/accounts/:id/space/close', async (c) => {
  const id = c.req.param('id');
  try {
    const account = await spaceManager.closeInteractiveSpace(id);
    return c.json({ account });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});

app.post('/api/accounts/:id/qr-login/start', async (c) => {
  const id = c.req.param('id');
  try {
    const status = await startQrLogin(id);
    return c.json({ status });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});

app.get('/api/accounts/:id/qr-login/status', (c) => {
  const id = c.req.param('id');
  return c.json({ status: getQrLoginStatus(id) });
});

app.post('/api/accounts/:id/qr-login/cancel', async (c) => {
  const id = c.req.param('id');
  await cancelQrLogin(id);
  return c.json({ ok: true });
});

app.post('/api/accounts/:id/sync', async (c) => {
  const id = c.req.param('id');
  // 异步后台执行，立刻返回，进度通过 SSE 推送
  void spaceManager.syncAccount(id);
  return c.json({ ok: true, message: '已触发后台同步' });
});

app.post('/api/sync/all', async (c) => {
  void spaceManager.syncAllAccounts();
  return c.json({ ok: true, message: '已启动全量账号错峰同步' });
});

let autoSyncIntervalMinutes = 5;
let autoSyncTimer: ReturnType<typeof setInterval> | null = null;
let autoSyncRunning = false;

function resetAutoSyncTimer() {
  if (autoSyncTimer) {
    clearInterval(autoSyncTimer);
    autoSyncTimer = null;
  }
  if (autoSyncIntervalMinutes <= 0) return;

  autoSyncTimer = setInterval(async () => {
    if (autoSyncRunning) return;
    autoSyncRunning = true;
    try {
      const targets = listAccounts().filter(
        (a) => a.status === 'connected' && a.browserConfig.engine === 'playwright'
      );
      for (const acc of targets) {
        await spaceManager.syncAccount(acc.id).catch(() => {});
        await spaceManager.syncAccountInteractions(acc.id).catch(() => {});
      }
    } finally {
      autoSyncRunning = false;
    }
  }, autoSyncIntervalMinutes * 60_000);
}

resetAutoSyncTimer();

// 定时发布调度器：每 20 秒检查一次到期的 scheduled 任务，到点自动拉起独立空间执行
const triggeringScheduledIds = new Set<string>();
setInterval(() => {
  const nowMs = Date.now();
  const dueTasks = listPublishTasks().filter((t) => {
    if (t.status !== 'scheduled' || !t.scheduleTime) return false;
    if (triggeringScheduledIds.has(t.id)) return false;
    const targetMs = new Date(t.scheduleTime).getTime();
    return Number.isFinite(targetMs) && targetMs <= nowMs;
  });

  for (const task of dueTasks) {
    triggeringScheduledIds.add(task.id);
    void spaceManager
      .executePublishTask(task)
      .finally(() => {
        triggeringScheduledIds.delete(task.id);
      });
  }
}, 20_000);

app.get('/api/settings/auto-sync', (c) => {
  return c.json({ intervalMinutes: autoSyncIntervalMinutes });
});

app.post('/api/settings/auto-sync', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const next = Number(body.intervalMinutes);
  if (!Number.isFinite(next) || next < 0 || next > 1440) {
    return c.json({ error: '无效的同步间隔' }, 400);
  }
  autoSyncIntervalMinutes = Math.round(next);
  resetAutoSyncTimer();
  return c.json({ ok: true, intervalMinutes: autoSyncIntervalMinutes });
});

app.post('/api/import/upstream', async (c) => {
  try {
    const body = await c.req.json().catch(() => ({}));
    const result = await syncFromUpstreamConsole(body.url || undefined);
    return c.json({ ok: true, ...result });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 502);
  }
});

app.post('/api/accounts/:id/mcp-session/bind', (c) => {
  const id = c.req.param('id');
  const account = bindAccountMcpSession(id);
  if (!account) return c.json({ error: '账号不存在' }, 404);
  eventBus.emitEvent('account.updated', { account }, id);
  return c.json({ account });
});

app.post('/api/accounts/:id/mcp-session/unbind', (c) => {
  const id = c.req.param('id');
  const account = unbindAccountMcpSession(id);
  if (!account) return c.json({ error: '账号不存在' }, 404);
  eventBus.emitEvent('account.updated', { account }, id);
  return c.json({ account });
});

app.get('/api/tasks', (c) => {
  const accountId = c.req.query('accountId');
  return c.json({ tasks: listPublishTasks(accountId || undefined) });
});

app.post('/api/media/upload', async (c) => {
  try {
    const formData = await c.req.formData();
    const uploaded: Array<{ name: string; path: string; size: number; type: string }> = [];
    for (const [, value] of formData.entries()) {
      if (value instanceof File) {
        const ext = path.extname(value.name) || '';
        const safeBase = path
          .basename(value.name, ext)
          .replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]/g, '_')
          .slice(0, 48);
        const filename = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}_${safeBase}${ext}`;
        const destPath = path.join(UPLOADS_DIR, filename);
        const buf = Buffer.from(await value.arrayBuffer());
        await fs.writeFile(destPath, buf);
        uploaded.push({
          name: value.name,
          path: destPath,
          size: buf.length,
          type: value.type || 'application/octet-stream',
        });
      }
    }
    if (uploaded.length === 0) {
      return c.json({ error: '未收到有效文件' }, 400);
    }
    return c.json({ files: uploaded });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : '上传失败' }, 500);
  }
});

app.post('/api/tasks', async (c) => {
  const body = await c.req.json();
  const parsed = CreatePublishTaskInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || '发布参数校验失败' }, 400);
  }
  const executeNow = body.executeNow !== undefined ? Boolean(body.executeNow) : true;
  const task = createPublishTask(parsed.data);
  eventBus.emitEvent('task.updated', { task }, task.accountId);
  if (executeNow) {
    void spaceManager.executePublishTask(task);
  }
  return c.json({ task }, 201);
});

app.post('/api/tasks/:id/run', async (c) => {
  const id = c.req.param('id');
  const task = listPublishTasks().find((t) => t.id === id);
  if (!task) return c.json({ error: '任务不存在' }, 404);
  void spaceManager.executePublishTask(task);
  return c.json({ ok: true, message: '已开始在账号独立空间执行发布' });
});

app.post('/api/tasks/:id/cancel', (c) => {
  const id = c.req.param('id');
  const updated = updatePublishTask(id, {
    status: 'cancelled',
    progressText: '已手动取消',
  });
  if (!updated) return c.json({ error: '任务不存在' }, 404);
  eventBus.emitEvent('task.updated', { task: updated }, updated.accountId);
  return c.json({ task: updated });
});

app.post('/api/tasks/:id/publish-now', async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => ({}));
  const existing = listPublishTasks().find((t) => t.id === id);
  if (!existing) return c.json({ error: '草稿/任务不存在' }, 404);

  const updated = updatePublishTask(id, {
    dryRun: false,
    headless: body.headless !== undefined ? Boolean(body.headless) : existing.headless,
    status: 'queued',
    errorMessage: null,
    progressText: '草稿已转为正式发布，正在拉起独立空间...',
  })!;
  eventBus.emitEvent('task.updated', { task: updated }, updated.accountId);
  void spaceManager.executePublishTask(updated);
  return c.json({ ok: true, task: updated });
});

app.delete('/api/tasks/:id', (c) => {
  const id = c.req.param('id');
  const ok = deletePublishTask(id);
  if (!ok) return c.json({ error: '任务不存在' }, 404);
  eventBus.emitEvent('task.updated', { deletedId: id });
  return c.json({ ok: true });
});

app.get('/api/mcp/logs', (c) => {
  return c.json({ logs: listMcpAuditLogs(80) });
});

// 抖音官方 douyin-open-cli 按账号隔离自动安装、网页端扫码授权与爆款逐字稿提取
app.get('/api/cli/status', async (c) => {
  const accountId = c.req.query('accountId') || undefined;
  const status = await getDouyinCliStatus(accountId);
  return c.json({ status });
});

app.post('/api/cli/install', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  try {
    const res = await installDouyinCli();
    const status = await getDouyinCliStatus(body.accountId || undefined, true);
    return c.json({ ok: true, ...res, status });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});

app.post('/api/cli/login/begin', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  try {
    const result = await beginDouyinCliLogin(body.accountId || undefined, Boolean(body.force));
    return c.json({ result });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});

app.post('/api/cli/login/complete', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  try {
    const result = await completeDouyinCliLogin(body.accountId || undefined);
    return c.json({ result });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});

app.post('/api/cli/logout', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  await logoutDouyinCli(body.accountId || undefined);
  const status = await getDouyinCliStatus(body.accountId || undefined, true);
  return c.json({ ok: true, status });
});

app.post('/api/cli/video/text', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const videoInput = String(body.videoInput || '').trim();
  if (!videoInput) return c.json({ error: '请粘贴抖音视频分享链接或视频 ID' }, 400);
  try {
    const result = await extractDouyinVideoText(videoInput, body.accountId || undefined);
    if (!result.ok) {
      return c.json({ error: result.errorMessage || '提取失败', itemId: result.itemId }, 400);
    }
    return c.json({ result });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});

app.get('/api/cli/video/list', async (c) => {
  const accountId = c.req.query('accountId') || undefined;
  try {
    const result = await runDouyinCliCommand(['video', 'list', '--count', '20', '--output', 'json'], accountId);
    return c.json({ result });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});

app.get('/api/interactions', (c) => {
  const accountId = c.req.query('accountId') || undefined;
  const kind = c.req.query('kind') as 'comment' | 'message' | undefined;
  const unreadOnly = c.req.query('unreadOnly') === 'true';
  return c.json({ interactions: listInteractions({ accountId, kind, unreadOnly }) });
});

app.post('/api/interactions/sync', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const targetId = body.accountId as string | undefined;
  try {
    if (targetId) {
      const count = await spaceManager.syncAccountInteractions(targetId);
      return c.json({ ok: true, syncedCount: count, message: `已同步 ${count} 条最新评论` });
    }
    const connected = listAccounts().filter(
      (a) => a.status === 'connected' && a.browserConfig.engine === 'playwright'
    );
    if (connected.length === 0) {
      return c.json({ ok: true, syncedCount: 0, message: '暂无已登录的 Playwright 独立空间账号可同步' });
    }
    let total = 0;
    for (const acc of connected) {
      total += await spaceManager.syncAccountInteractions(acc.id).catch(() => 0);
    }
    return c.json({
      ok: true,
      syncedCount: total,
      message: `已完成 ${connected.length} 个账号评论同步（共获取 ${total} 条）`,
    });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : '同步评论失败' }, 500);
  }
});

app.post('/api/interactions/:id/read', (c) => {
  const id = c.req.param('id');
  const updated = markInteractionRead(id);
  if (!updated) return c.json({ error: '消息不存在' }, 404);
  eventBus.emitEvent('interaction.updated', { interaction: updated }, updated.accountId);
  return c.json({ interaction: updated });
});

app.post('/api/interactions/:id/reply', async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => ({}));
  const replyText = String(body.replyText || '').trim();
  if (!replyText) return c.json({ error: '请输入回复内容' }, 400);
  try {
    const summary = await spaceManager.replyToInteraction(id, replyText, body.headless ?? true);
    return c.json({ ok: true, summary });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});

app.get('/api/mcp/config', (c) => {
  ensureAllAccountsHaveMcpToken();
  const accounts = listAccounts();
  return c.json({
    httpUrl: `http://127.0.0.1:${PORT}/mcp`,
    stdioCommand: 'pnpm',
    stdioArgs: ['--dir', process.cwd(), 'mcp:stdio'],
    boundSessions: accounts
      .filter((a) => a.mcpSessionToken)
      .map((a) => ({
        accountId: a.id,
        accountName: a.name,
        sessionToken: a.mcpSessionToken,
        scopedUrl: `http://127.0.0.1:${PORT}/mcp?sessionToken=${a.mcpSessionToken}`,
      })),
  });
});

// SSE 实时推送流
app.get('/api/events', (c) => {
  const encoder = new TextEncoder();
  let unsubscribe: (() => void) | null = null;
  let heartbeat: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`));
      unsubscribe = eventBus.subscribe((event) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          // client disconnected
        }
      });
      heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(': heartbeat\n\n'));
        } catch {
          // ignore
        }
      }, 20000);
    },
    cancel() {
      if (unsubscribe) unsubscribe();
      if (heartbeat) clearInterval(heartbeat);
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    },
  });
});

// 包装原生 Node HTTP Server，同时承接 Hono API 与 Streamable HTTP MCP (/mcp)
const honoListener = getRequestListener(app.fetch);

const httpServer = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);

  if (url.pathname === '/mcp') {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, mcp-session-id, x-douyin-session-token');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    try {
      const sessionToken =
        (req.headers['x-douyin-session-token'] as string | undefined) ||
        url.searchParams.get('sessionToken') ||
        undefined;

      const mcpServer = createDouyinMcpServer(sessionToken);
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
      });

      res.on('close', () => {
        void transport.close();
        void mcpServer.close();
      });

      await mcpServer.connect(transport);
      await transport.handleRequest(req, res);
    } catch (err) {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
      }
    }
    return;
  }

  return honoListener(req, res);
});

httpServer.listen(PORT, HOST, () => {
  ensureAllAccountsHaveMcpToken();
  console.log(`[douyin-matrix-server] REST & SSE listening on http://${HOST}:${PORT}`);
  console.log(`[douyin-matrix-server] MCP Streamable HTTP ready at http://${HOST}:${PORT}/mcp`);
});
