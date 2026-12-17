import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { Bot, CheckCircle2, Copy, LogOut, QrCode, Terminal, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import type { McpAuditLog } from '@douyin-matrix/shared';
import { api } from '@/lib/api';
import { formatShortDateTime } from '@/lib/utils';
import { CliLoginDialog } from './CliLoginDialog';
import { Badge } from './ui/badge';
import { Button } from './ui/button';

interface McpConsoleViewProps {
  logs: McpAuditLog[];
}

export function McpConsoleView({ logs }: McpConsoleViewProps) {
  const [config, setConfig] = useState<{
    httpUrl: string;
    stdioCommand: string;
    stdioArgs: string[];
    boundSessions: Array<{
      accountId: string;
      accountName: string;
      sessionToken: string;
      scopedUrl: string;
    }>;
  } | null>(null);

  const [cliStatus, setCliStatus] = useState<{
    installed: boolean;
    version: string | null;
    loggedIn: boolean;
    expiresAt: string | null;
  } | null>(() => {
    try {
      const saved = localStorage.getItem('dm-cli-status');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [cliLoginOpen, setCliLoginOpen] = useState(false);

  const refreshCliStatus = () => {
    api
      .getCliStatus()
      .then((res) => {
        setCliStatus(res.status);
        try {
          localStorage.setItem('dm-cli-status', JSON.stringify(res.status));
        } catch {
          // ignore
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    api.getMcpConfig().then(setConfig).catch(() => {});
    refreshCliStatus();
  }, [logs.length]);

  const httpJson = JSON.stringify(
    {
      mcpServers: {
        'douyin-matrix': {
          url: config?.httpUrl || 'http://127.0.0.1:3788/mcp',
        },
      },
    },
    null,
    2
  );

  const stdioJson = JSON.stringify(
    {
      mcpServers: {
        'douyin-matrix': {
          command: config?.stdioCommand || 'pnpm',
          args: config?.stdioArgs || ['mcp:stdio'],
        },
      },
    },
    null,
    2
  );

  function copyText(text: string, label: string) {
    navigator.clipboard.writeText(text);
    toast.success(`已复制 ${label}`);
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold text-[var(--text-primary)]">
          MCP 托管控制台
        </h2>
      </div>

      {/* 抖音官方 CLI 一键安装与扫码授权卡片 */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className="surface-card flex flex-wrap items-center justify-between gap-4 rounded-2xl p-5"
      >
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <Terminal className="h-4 w-4 text-emerald-500" />
            <span className="text-sm font-semibold text-[var(--text-primary)]">
              抖音官方 CLI（douyin-open-cli）
            </span>
            <Badge variant={cliStatus === null ? 'neutral' : cliStatus.installed ? 'success' : 'warning'}>
              {cliStatus === null
                ? '检测中...'
                : cliStatus.installed
                  ? `已安装 ${cliStatus.version || ''}`.trim()
                  : '未安装（点击自动安装）'}
            </Badge>
            <Badge variant={cliStatus?.loggedIn ? 'success' : 'neutral'}>
              {cliStatus === null ? '状态同步中' : cliStatus.loggedIn ? '已扫码授权' : '未授权'}
            </Badge>
          </div>
          <p className="text-xs text-[var(--text-muted)]">
            已内置到 MCP（<code>cli_ensure_installed</code>、<code>cli_auth_login_begin</code>、<code>cli_video_text</code>、<code>cli_video_list</code>），支持自动安装与提取视频逐字稿。
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button size="sm" variant="default" disabled={cliStatus === null} onClick={() => setCliLoginOpen(true)}>
            <QrCode className="h-3.5 w-3.5" />
            {cliStatus === null
              ? '检测中...'
              : cliStatus.installed
                ? cliStatus.loggedIn
                  ? '重新扫码授权'
                  : 'CLI 扫码登录'
                : '自动安装并扫码登录'}
          </Button>
          {cliStatus?.loggedIn && (
            <Button
              size="sm"
              variant="secondary"
              onClick={async () => {
                await api.logoutCli();
                toast.success('已退出官方 CLI 授权');
                refreshCliStatus();
              }}
            >
              <LogOut className="h-3.5 w-3.5" />
              退出
            </Button>
          )}
        </div>
      </motion.div>

      <CliLoginDialog
        open={cliLoginOpen}
        installed={Boolean(cliStatus?.installed)}
        onOpenChange={setCliLoginOpen}
        onSuccess={() => {
          toast.success('抖音官方 CLI 授权成功！');
          refreshCliStatus();
        }}
      />

      {/* 连接配置卡片 */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="surface-card rounded-2xl p-5 space-y-3"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
              <Bot className="h-4 w-4 text-emerald-500" />
              Streamable HTTP 接入（推荐）
            </div>
            <Button size="xs" variant="secondary" onClick={() => copyText(httpJson, 'HTTP MCP 配置')}>
              <Copy className="h-3 w-3" />
              复制配置
            </Button>
          </div>
          <pre className="overflow-x-auto rounded-xl border border-zinc-800 bg-zinc-950 p-3.5 text-xs font-mono text-emerald-300 shadow-inner">
            {httpJson}
          </pre>
          <p className="text-[11px] text-[var(--text-muted)]">
            开放工具：<code>list_accounts</code>、<code>get_overview_metrics</code>、<code>sync_account_data</code>、<code>open_account_space</code>、<code>publish_work</code>、<code>list_publish_tasks</code>（同步与发布默认均采用 <strong>后台静默模式</strong>，不弹浏览器窗口）
          </p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.06 }}
          className="surface-card rounded-2xl p-5 space-y-3"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
              <Terminal className="h-4 w-4 text-sky-500" />
              Stdio 本地进程接入
            </div>
            <Button size="xs" variant="secondary" onClick={() => copyText(stdioJson, 'Stdio MCP 配置')}>
              <Copy className="h-3 w-3" />
              复制配置
            </Button>
          </div>
          <pre className="overflow-x-auto rounded-xl border border-zinc-800 bg-zinc-950 p-3.5 text-xs font-mono text-sky-300 shadow-inner">
            {stdioJson}
          </pre>
          <p className="text-[11px] text-[var(--text-muted)]">
            支持通过环境变量 <code>DOUYIN_SESSION_TOKEN</code> 锁定单账号权限，防止跨号误操作。
          </p>
        </motion.div>
      </div>

      {/* 单账号 Scoped 会话列表 */}
      {config && config.boundSessions.length > 0 && (
        <div className="surface-card rounded-2xl p-5 space-y-3">
          <div className="text-sm font-semibold text-[var(--text-primary)]">
            已绑定的单账号安全会话（防发错号隔离）
          </div>
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {config.boundSessions.map((s) => (
              <div
                key={s.accountId}
                className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[var(--text-primary)]">
                    {s.accountName}
                  </div>
                  <div className="truncate font-mono text-[11px] text-[var(--text-muted)]">
                    {s.scopedUrl}
                  </div>
                </div>
                <Button
                  size="xs"
                  variant="secondary"
                  onClick={() => copyText(s.scopedUrl, `${s.accountName} 专属 MCP 地址`)}
                >
                  <Copy className="h-3 w-3" />
                  复制 URL
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* MCP 实时审计日志 */}
      <div className="surface-card rounded-2xl p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="text-sm font-semibold text-[var(--text-primary)]">
            MCP 调用实时审计日志
          </div>
          <Badge variant="default">{logs.length} 条记录</Badge>
        </div>

        <div className="space-y-2">
          {logs.map((log) => (
            <div
              key={log.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-xs"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                {log.status === 'succeeded' ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                ) : (
                  <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                )}
                <code className="rounded bg-emerald-500/12 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                  {log.toolName}
                </code>
                {log.accountName && <Badge variant="neutral">{log.accountName}</Badge>}
                <span className="truncate text-[var(--text-muted)]">{log.argsSummary}</span>
              </div>

              <div className="flex items-center gap-3 text-[11px] text-[var(--text-muted)]">
                <span>{log.resultSummary}</span>
                {log.durationMs !== null && <span className="font-mono">{log.durationMs}ms</span>}
                <span>{formatShortDateTime(log.createdAt)}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
