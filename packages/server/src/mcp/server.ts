import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  createPublishTask,
  getAccountById,
  getAccountBySessionToken,
  getOverviewSummary,
  listAccounts,
  listInteractions,
  listPublishTasks,
  recordMcpAuditLog,
  updateAccount,
  updatePublishTask,
} from '../db/repo.js';
import { spaceManager } from '../browser/manager.js';
import { eventBus } from '../events/bus.js';

function resolveTargetAccount(accountId?: string, sessionToken?: string) {
  if (sessionToken) {
    const bound = getAccountBySessionToken(sessionToken);
    if (!bound) {
      throw new Error(`无效的运营会话绑定 Token: ${sessionToken}`);
    }
    if (accountId && accountId !== bound.id) {
      throw new Error(
        `安全拦截：当前 MCP 会话已绑定至账号「${bound.name}」(${bound.id})，禁止越权操作账号 ${accountId}`
      );
    }
    return bound;
  }
  if (!accountId) {
    throw new Error('请传入 accountId 或已绑定的 sessionToken');
  }
  const acc = getAccountById(accountId);
  if (!acc) throw new Error(`未找到账号: ${accountId}`);
  return acc;
}

async function runWithAudit<T>(
  toolName: string,
  accountId: string | null,
  accountName: string | null,
  argsSummary: string,
  actionLabel: string | null,
  fn: () => Promise<T>
): Promise<T> {
  const started = Date.now();
  if (accountId && actionLabel) {
    const busy = updateAccount(accountId, { activeMcpAction: actionLabel });
    if (busy) eventBus.emitEvent('account.updated', { account: busy }, accountId);
  }

  try {
    const result = await fn();
    const durationMs = Date.now() - started;
    const log = recordMcpAuditLog({
      accountId,
      accountName,
      toolName,
      argsSummary,
      status: 'succeeded',
      resultSummary: '执行成功',
      durationMs,
    });
    eventBus.emitEvent('mcp.log', { log }, accountId ?? undefined);
    return result;
  } catch (err) {
    const durationMs = Date.now() - started;
    const msg = err instanceof Error ? err.message : String(err);
    const log = recordMcpAuditLog({
      accountId,
      accountName,
      toolName,
      argsSummary,
      status: 'failed',
      resultSummary: msg,
      durationMs,
    });
    eventBus.emitEvent('mcp.log', { log }, accountId ?? undefined);
    throw err;
  } finally {
    if (accountId && actionLabel) {
      const idle = updateAccount(accountId, { activeMcpAction: null });
      if (idle) eventBus.emitEvent('account.updated', { account: idle }, accountId);
    }
  }
}

export function createDouyinMcpServer(defaultSessionToken?: string): McpServer {
  const server = new McpServer({
    name: 'douyin-matrix-mcp',
    version: '0.1.0',
  });

  server.tool(
    'list_accounts',
    '列出所有抖音矩阵账号及其数据快照、隔离空间引擎和会话绑定状态',
    {
      sessionToken: z.string().optional().describe('可选：若传入运营会话绑定 Token，仅返回绑定账号'),
    },
    async ({ sessionToken }) => {
      const token = sessionToken || defaultSessionToken;
      const data = await runWithAudit('list_accounts', null, null, token ? 'scoped' : 'all', null, async () => {
        if (token) {
          const acc = getAccountBySessionToken(token);
          return acc ? [acc] : [];
        }
        return listAccounts();
      });
      return {
        content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
      };
    }
  );

  server.tool(
    'get_overview_metrics',
    '获取抖音账号矩阵总览指标（总粉丝、日播放、作品数、7天/30天趋势数据）',
    {},
    async () => {
      const summary = await runWithAudit('get_overview_metrics', null, null, 'overview', null, async () =>
        getOverviewSummary()
      );
      return {
        content: [{ type: 'text', text: JSON.stringify(summary, null, 2) }],
      };
    }
  );

  server.tool(
    'sync_account_data',
    '在指定账号的独立浏览器空间内同步最新粉丝数、播放量与作品数',
    {
      accountId: z.string().optional().describe('账号 ID'),
      sessionToken: z.string().optional().describe('单账号运营会话绑定 Token'),
    },
    async ({ accountId, sessionToken }) => {
      const acc = resolveTargetAccount(accountId, sessionToken || defaultSessionToken);
      const updated = await runWithAudit(
        'sync_account_data',
        acc.id,
        acc.name,
        `account=${acc.id}`,
        'AI Agent 正在同步账号数据...',
        async () => spaceManager.syncAccount(acc.id)
      );
      return {
        content: [{ type: 'text', text: JSON.stringify(updated, null, 2) }],
      };
    }
  );

  server.tool(
    'open_account_space',
    '打开指定抖音账号的独立隔离浏览器窗口（用于人工扫码或验证）',
    {
      accountId: z.string().optional(),
      sessionToken: z.string().optional(),
    },
    async ({ accountId, sessionToken }) => {
      const acc = resolveTargetAccount(accountId, sessionToken || defaultSessionToken);
      const updated = await runWithAudit(
        'open_account_space',
        acc.id,
        acc.name,
        `account=${acc.id}`,
        'AI Agent 正在唤起独立空间...',
        async () => spaceManager.openInteractiveSpace(acc.id)
      );
      return {
        content: [{ type: 'text', text: JSON.stringify(updated, null, 2) }],
      };
    }
  );

  server.tool(
    'publish_work',
    '通过指定账号的独立隔离空间发布抖音视频或图文作品（支持定时排期与 Dry-Run 安全演练）',
    {
      accountId: z.string().optional().describe('目标账号 ID（若已绑定 sessionToken 可省略）'),
      sessionToken: z.string().optional().describe('单账号运营会话绑定 Token'),
      type: z.enum(['video', 'image']).default('video').describe('作品类型：video 或 image'),
      title: z.string().min(1).describe('作品标题'),
      description: z.string().default('').describe('作品正文描述'),
      tags: z.array(z.string()).default([]).describe('话题标签数组，如 ["家常菜", "美食教程"]'),
      mediaPaths: z.array(z.string()).default([]).describe('本机视频或图片绝对路径数组'),
      visibility: z.enum(['public', 'friends', 'private']).default('public'),
      scheduleTime: z.string().optional().describe('可选定时发布时间 ISO 字符串'),
      dryRun: z.boolean().default(true).describe('是否存草稿模式（填完自动存草稿并关闭）'),
      headless: z.boolean().default(true).describe('是否后台静默执行（true 不弹窗口，false 前台显示窗口）'),
      executeNow: z.boolean().default(false).describe('是否立即拉起浏览器执行，false 则仅加入队列'),
    },
    async (args) => {
      const acc = resolveTargetAccount(args.accountId, args.sessionToken || defaultSessionToken);
      const result = await runWithAudit(
        'publish_work',
        acc.id,
        acc.name,
        `title="${args.title.slice(0, 28)}" dryRun=${args.dryRun}`,
        `AI Agent 正在发布：${args.title.slice(0, 18)}`,
        async () => {
          const task = createPublishTask({
            accountId: acc.id,
            type: args.type,
            title: args.title,
            description: args.description,
            tags: args.tags,
            mediaPaths: args.mediaPaths,
            visibility: args.visibility,
            scheduleTime: args.scheduleTime ?? null,
            dryRun: args.dryRun,
            headless: args.headless,
            source: 'mcp',
          });
          eventBus.emitEvent('task.updated', { task }, acc.id);
          if (args.executeNow && !args.scheduleTime) {
            return spaceManager.executePublishTask(task);
          }
          return task;
        }
      );
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    }
  );

  server.tool(
    'list_publish_tasks',
    '查询抖音作品发布队列、定时排期与历史执行结果',
    {
      accountId: z.string().optional(),
      sessionToken: z.string().optional(),
    },
    async ({ accountId, sessionToken }) => {
      const token = sessionToken || defaultSessionToken;
      let resolvedId = accountId;
      if (token) {
        const bound = getAccountBySessionToken(token);
        if (bound) resolvedId = bound.id;
      }
      const tasks = await runWithAudit(
        'list_publish_tasks',
        resolvedId ?? null,
        null,
        resolvedId ? `account=${resolvedId}` : 'all',
        null,
        async () => listPublishTasks(resolvedId)
      );
      return {
        content: [{ type: 'text', text: JSON.stringify(tasks, null, 2) }],
      };
    }
  );

  server.tool(
    'publish_draft',
    '将已保存的草稿任务转为正式发布并立即在后台静默执行',
    {
      taskId: z.string().min(1).describe('草稿任务 ID'),
      sessionToken: z.string().optional(),
      headless: z.boolean().default(true),
    },
    async ({ taskId, sessionToken, headless }) => {
      const existing = listPublishTasks().find((t) => t.id === taskId);
      if (!existing) throw new Error(`未找到草稿任务: ${taskId}`);
      const acc = resolveTargetAccount(existing.accountId, sessionToken || defaultSessionToken);
      const res = await runWithAudit(
        'publish_draft',
        acc.id,
        acc.name,
        `taskId=${taskId}`,
        `AI Agent 正在正式发布草稿：${existing.title.slice(0, 16)}`,
        async () => {
          const promoted = updatePublishTask(taskId, {
            dryRun: false,
            headless,
            status: 'queued',
            errorMessage: null,
            progressText: 'MCP 已将草稿转为正式发布...',
          })!;
          eventBus.emitEvent('task.updated', { task: promoted }, acc.id);
          return spaceManager.executePublishTask(promoted);
        }
      );
      return {
        content: [{ type: 'text', text: JSON.stringify(res, null, 2) }],
      };
    }
  );

  server.tool(
    'list_interactions',
    '查询抖音账号收到的最新作品评论与私信消息（支持按账号、类型、未读筛选）',
    {
      accountId: z.string().optional(),
      sessionToken: z.string().optional(),
      kind: z.enum(['comment', 'message']).optional().describe('comment=评论, message=私信'),
      unreadOnly: z.boolean().default(false),
    },
    async ({ accountId, sessionToken, kind, unreadOnly }) => {
      const token = sessionToken || defaultSessionToken;
      let resolvedId = accountId;
      if (token) {
        const bound = getAccountBySessionToken(token);
        if (bound) resolvedId = bound.id;
      }
      const items = await runWithAudit(
        'list_interactions',
        resolvedId ?? null,
        null,
        `kind=${kind || 'all'} unreadOnly=${unreadOnly}`,
        null,
        async () => listInteractions({ accountId: resolvedId, kind, unreadOnly })
      );
      return { content: [{ type: 'text', text: JSON.stringify(items, null, 2) }] };
    }
  );

  server.tool(
    'sync_interactions',
    '后台静默抓取指定抖音账号的最新作品评论与私信列表',
    {
      accountId: z.string().optional(),
      sessionToken: z.string().optional(),
    },
    async ({ accountId, sessionToken }) => {
      const acc = resolveTargetAccount(accountId, sessionToken || defaultSessionToken);
      const count = await runWithAudit(
        'sync_interactions',
        acc.id,
        acc.name,
        `account=${acc.id}`,
        'AI Agent 正在拉取评论与私信...',
        async () => spaceManager.syncAccountInteractions(acc.id)
      );
      return { content: [{ type: 'text', text: JSON.stringify({ accountId: acc.id, syncedCount: count }) }] };
    }
  );

  server.tool(
    'reply_interaction',
    '在指定账号的独立隔离空间内后台静默回复某条作品评论或私信',
    {
      interactionId: z.string().min(1).describe('来自 list_interactions 的互动消息 ID'),
      replyText: z.string().min(1).max(300).describe('回复文案'),
      sessionToken: z.string().optional(),
      headless: z.boolean().default(true),
    },
    async ({ interactionId, replyText, sessionToken, headless }) => {
      const items = listInteractions();
      const target = items.find((i) => i.id === interactionId);
      if (!target) throw new Error(`未找到互动消息: ${interactionId}`);
      const acc = resolveTargetAccount(target.accountId, sessionToken || defaultSessionToken);
      const summary = await runWithAudit(
        'reply_interaction',
        acc.id,
        acc.name,
        `kind=${target.kind} to="${target.authorName}"`,
        `AI Agent 正在回复 ${target.authorName}...`,
        async () => spaceManager.replyToInteraction(interactionId, replyText, headless)
      );
      return { content: [{ type: 'text', text: JSON.stringify({ ok: true, summary }) }] };
    }
  );

  return server;
}
