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
import {
  beginDouyinCliLogin,
  completeDouyinCliLogin,
  extractDouyinVideoText,
  getDouyinCliStatus,
  installDouyinCli,
  runDouyinCliCommand,
} from '../cli/douyin-cli.js';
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
      scheduleTime: z
        .string()
        .optional()
        .describe(
          '可选：抖音创作者中心原生定时发布时间（需在当前时间2小时后至14天内，如 "2026-12-17 18:30"），会在发布页勾选「定时发布」并直接提交给抖音官方定时'
        ),
      dryRun: z.boolean().default(true).describe('是否存草稿模式（填完自动存草稿并关闭）'),
      headless: z.boolean().default(true).describe('是否后台静默执行（true 不弹窗口，false 前台显示窗口）'),
      executeNow: z
        .boolean()
        .default(true)
        .describe('是否立即拉起独立空间提交给抖音（含原生定时发布设置），默认 true'),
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
          if (args.executeNow) {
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

  // --- 抖音官方 douyin-open-cli 按账号隔离自动安装、扫码授权与爆款逐字稿工具 ---
  server.tool(
    'cli_ensure_installed',
    '检查本机是否安装抖音官方 douyin-open-cli；若未安装则自动下载安装并返回指定账号（或全局）授权状态',
    {
      accountId: z.string().optional(),
      sessionToken: z.string().optional(),
    },
    async ({ accountId, sessionToken }) => {
      const token = sessionToken || defaultSessionToken;
      const resolvedId = token ? getAccountBySessionToken(token)?.id : accountId;
      const result = await runWithAudit('cli_ensure_installed', resolvedId ?? null, null, resolvedId || 'global', null, async () => {
        const inst = await installDouyinCli();
        const status = await getDouyinCliStatus(resolvedId);
        return { ...inst, status };
      });
      return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
    }
  );

  server.tool(
    'cli_auth_login_begin',
    '为指定账号（或全局）发起抖音官方 CLI 非阻塞扫码登录（按账号隔离凭证，未安装自动安装）',
    {
      accountId: z.string().optional(),
      sessionToken: z.string().optional(),
      force: z.boolean().default(false).describe('是否强制重新授权'),
    },
    async ({ accountId, sessionToken, force }) => {
      const token = sessionToken || defaultSessionToken;
      const resolvedId = token ? getAccountBySessionToken(token)?.id : accountId;
      const result = await runWithAudit('cli_auth_login_begin', resolvedId ?? null, null, `acc=${resolvedId || 'global'} force=${force}`, null, async () =>
        beginDouyinCliLogin(resolvedId, force)
      );
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                accountId: result.accountId,
                status: result.status,
                newlyInstalled: result.newlyInstalled,
                qrImagePath: result.qrImagePath,
                verificationUrl: result.verificationUrl,
                expiresAt: result.expiresAt,
                message: result.message,
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  server.tool(
    'cli_auth_login_complete',
    '核对指定账号（或全局）的抖音官方 CLI 扫码授权是否完成',
    {
      accountId: z.string().optional(),
      sessionToken: z.string().optional(),
    },
    async ({ accountId, sessionToken }) => {
      const token = sessionToken || defaultSessionToken;
      const resolvedId = token ? getAccountBySessionToken(token)?.id : accountId;
      const result = await runWithAudit('cli_auth_login_complete', resolvedId ?? null, null, resolvedId || 'global', null, async () =>
        completeDouyinCliLogin(resolvedId)
      );
      return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
    }
  );

  server.tool(
    'cli_video_text',
    '通过抖音官方 CLI 提取任意抖音爆款视频的完整口播逐字稿（支持分享短链 v.douyin.com 或数字视频 ID）',
    {
      videoInput: z.string().min(1).describe('抖音分享链接、分享文案或 19 位数字视频 ID'),
      accountId: z.string().optional().describe('可选：使用指定账号的隔离 CLI 凭证，不传则用全局 CLI'),
      sessionToken: z.string().optional(),
    },
    async ({ videoInput, accountId, sessionToken }) => {
      const token = sessionToken || defaultSessionToken;
      const resolvedId = token ? getAccountBySessionToken(token)?.id : accountId;
      const result = await runWithAudit('cli_video_text', resolvedId ?? null, null, videoInput.slice(0, 48), null, async () =>
        extractDouyinVideoText(videoInput, resolvedId)
      );
      return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
    }
  );

  server.tool(
    'cli_video_list',
    '通过抖音官方 CLI 查询指定账号（或全局）已授权的作品列表',
    {
      accountId: z.string().optional(),
      sessionToken: z.string().optional(),
    },
    async ({ accountId, sessionToken }) => {
      const token = sessionToken || defaultSessionToken;
      const resolvedId = token ? getAccountBySessionToken(token)?.id : accountId;
      const result = await runWithAudit('cli_video_list', resolvedId ?? null, null, resolvedId || 'global', null, async () =>
        runDouyinCliCommand(['video', 'list', '--count', '20', '--output', 'json'], resolvedId)
      );
      return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
    }
  );

  return server;
}
