import { useMemo, type MouseEvent } from 'react';
import { motion, useMotionTemplate, useMotionValue } from 'motion/react';
import {
  Bot,
  ChevronRight,
  Compass,
  Copy,
  ExternalLink,
  Fingerprint,
  Globe,
  Link2,
  Loader2,
  Mail,
  MessageCircle,
  QrCode,
  RefreshCw,
  Send,
  Star,
  Trash2,
} from 'lucide-react';
import type { AccountRecord } from '@douyin-matrix/shared';
import { cn, formatCompactNumber } from '@/lib/utils';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { NumberTicker } from './ui/number-ticker';

interface AccountCardProps {
  account: AccountRecord;
  index: number;
  viewMode: 'grid' | 'list';
  onInspect: (account: AccountRecord) => void;
  onToggleStar: (account: AccountRecord) => void;
  onDelete: (account: AccountRecord) => void;
  onOpenSpace: (account: AccountRecord) => void;
  onOpenDouyinSite: (account: AccountRecord) => void;
  onOpenInbox: (account: AccountRecord) => void;
  onCloseSpace: (account: AccountRecord) => void;
  onQrLogin: (account: AccountRecord) => void;
  onSync: (account: AccountRecord) => void;
  onPublish: (account: AccountRecord) => void;
  onCopySessionPrompt: (account: AccountRecord) => void;
  onToggleSessionBind: (account: AccountRecord) => void;
}

const ENGINE_META: Record<
  AccountRecord['browserConfig']['engine'],
  { label: string; strip: string; dot: string }
> = {
  playwright: {
    label: 'Playwright 独立空间',
    strip: 'from-sky-500/80 via-cyan-400/80 to-sky-500/40',
    dot: 'text-sky-500',
  },
  ego: {
    label: 'Ego 复用空间',
    strip: 'from-emerald-500/80 via-cyan-400/80 to-emerald-500/40',
    dot: 'text-emerald-500',
  },
  adspower: {
    label: 'AdsPower 指纹',
    strip: 'from-amber-500/80 via-orange-400/80 to-amber-500/40',
    dot: 'text-amber-500',
  },
  bitbrowser: {
    label: 'BitBrowser 指纹',
    strip: 'from-teal-500/80 via-emerald-400/80 to-teal-500/40',
    dot: 'text-teal-500',
  },
  custom_cdp: {
    label: '自定义 CDP 端口',
    strip: 'from-rose-500/80 via-pink-400/80 to-rose-500/40',
    dot: 'text-rose-500',
  },
};

/** 为每个账号生成平滑的 7 点 SVG 迷你趋势路径，带 pathLength 绘制动画 */
function AccountSparkline({ seed, active }: { seed: number; active: boolean }) {
  const pathD = useMemo(() => {
    const pts = Array.from({ length: 7 }, (_, i) => {
      const y = 26 - ((Math.sin(seed * 1.7 + i * 0.95) * 0.5 + 0.5) * 18 + 4);
      const x = i * 18;
      return [x, Math.round(y * 10) / 10] as const;
    });
    return pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p[0]} ${p[1]}`).join(' ');
  }, [seed]);

  return (
    <svg viewBox="0 0 108 32" className="h-8 w-24 overflow-visible">
      <motion.path
        d={pathD}
        fill="none"
        stroke={active ? '#10b981' : '#71717a'}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={{ pathLength: 0, opacity: 0.3 }}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
      />
    </svg>
  );
}

export function AccountCard({
  account,
  index,
  viewMode,
  onInspect,
  onToggleStar,
  onDelete,
  onOpenSpace,
  onOpenDouyinSite,
  onOpenInbox,
  onCloseSpace,
  onQrLogin,
  onSync,
  onPublish,
  onCopySessionPrompt,
  onToggleSessionBind,
}: AccountCardProps) {
  const mouseX = useMotionValue(-300);
  const mouseY = useMotionValue(-300);
  const spotlightBg = useMotionTemplate`radial-gradient(280px circle at ${mouseX}px ${mouseY}px, rgba(16, 185, 129, 0.08), transparent 65%)`;

  const engine = ENGINE_META[account.browserConfig.engine];
  const isBusy =
    account.spaceState === 'opening' ||
    account.spaceState === 'syncing' ||
    account.spaceState === 'publishing';
  const isSpaceOpen = account.spaceState === 'open';
  const hasMcpLive = Boolean(account.activeMcpAction);

  function handleMouseMove(e: MouseEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    mouseX.set(e.clientX - rect.left);
    mouseY.set(e.clientY - rect.top);
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.97 }}
      transition={{
        duration: 0.28,
        delay: Math.min(index * 0.04, 0.2),
        ease: [0.22, 1, 0.36, 1],
      }}
      onMouseMove={handleMouseMove}
      onMouseLeave={() => {
        mouseX.set(-300);
        mouseY.set(-300);
      }}
      className={cn(
        'group surface-card relative overflow-hidden rounded-xl transition-[transform,border-color,box-shadow] duration-200 hover:-translate-y-0.5 hover:border-[var(--border-hover)] hover:shadow-xl hover:shadow-black/10',
        hasMcpLive && 'mcp-live-ring',
        viewMode === 'list' ? 'p-4' : 'p-5'
      )}
    >
      {/* 顶部按引擎区分的极细色条 */}
      <div className={cn('absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r', engine.strip)} />

      {/* 零重渲染鼠标光斑 */}
      <motion.div
        className="pointer-events-none absolute -inset-px rounded-xl opacity-0 transition-opacity duration-300 group-hover:opacity-100"
        style={{ background: spotlightBg }}
      />

      {/* 运行中顶部微光流 */}
      {(isBusy || hasMcpLive) && (
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[2px] overflow-hidden bg-emerald-500/20">
          <div className="h-full w-1/3 bg-gradient-to-r from-transparent via-emerald-400 to-sky-400 animate-shimmer" />
        </div>
      )}

      {/* AI Agent 实时接管横幅 */}
      {hasMcpLive && (
        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          className="relative z-10 mb-3 flex items-center gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 text-xs text-emerald-400"
        >
          <Bot className="h-3.5 w-3.5 animate-bounce" />
          <span className="truncate font-medium">{account.activeMcpAction}</span>
        </motion.div>
      )}

      <div
        className={cn(
          'relative z-10 flex flex-col gap-4',
          viewMode === 'list' && 'lg:flex-row lg:items-center lg:justify-between'
        )}
      >
        {/* 头部：头像 + 账号名 + 迷你趋势图 */}
        <div className="flex items-start justify-between gap-3">
          <button
            type="button"
            onClick={() => onInspect(account)}
            className="flex items-center gap-3 min-w-0 text-left cursor-pointer group/title"
          >
            <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-sm font-bold text-[var(--text-primary)]">
              {account.avatarUrl ? (
                <img
                  src={account.avatarUrl}
                  alt={account.name}
                  referrerPolicy="no-referrer"
                  className="h-full w-full rounded-xl object-cover"
                />
              ) : (
                account.avatarText
              )}
              <span
                className={cn(
                  'absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-[var(--bg-surface)]',
                  account.status === 'connected'
                    ? 'bg-emerald-500'
                    : account.status === 'paused'
                      ? 'bg-zinc-400'
                      : 'bg-amber-500 animate-pulse'
                )}
              />
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h3 className="truncate text-sm font-semibold text-[var(--text-primary)] group-hover/title:underline underline-offset-4">
                  {account.name}
                </h3>
                <ChevronRight className="h-3.5 w-3.5 text-[var(--text-muted)] opacity-0 -translate-x-1 transition-all group-hover/title:opacity-100 group-hover/title:translate-x-0" />
              </div>
              <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                <span>{account.category}</span>
                <span>·</span>
                <span className="font-mono">{account.douyinId || '待同步抖音号'}</span>
              </div>
            </div>
          </button>

          <div className="flex items-center gap-1">
            {viewMode === 'grid' && (
              <AccountSparkline
                seed={account.followers + account.worksCount}
                active={account.status === 'connected'}
              />
            )}
            <motion.button
              whileTap={{ scale: 0.72, rotate: -18 }}
              onClick={() => onToggleStar(account)}
              className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-amber-400 transition-colors cursor-pointer"
              title={account.starred ? '取消收藏' : '收藏'}
            >
              <Star
                className={cn(
                  'h-4 w-4 transition-colors',
                  account.starred && 'fill-amber-400 text-amber-400'
                )}
              />
            </motion.button>
            <motion.button
              whileTap={{ scale: 0.82 }}
              onClick={() => onDelete(account)}
              className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-rose-500/12 hover:text-rose-500 transition-colors cursor-pointer"
              title="删除账号"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </motion.button>
          </div>
        </div>

        {/* 3 列紧凑核心数据带 */}
        <div
          className={cn(
            'grid grid-cols-3 divide-x divide-[var(--border-subtle)] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] py-2.5',
            viewMode === 'list' && 'lg:w-72 shrink-0'
          )}
        >
          <div className="px-3">
            <div className="text-[10px] text-[var(--text-muted)]">粉丝</div>
            <div className="mt-0.5 flex items-baseline gap-1">
              <NumberTicker
                value={account.followers}
                className="text-sm font-semibold font-mono text-[var(--text-primary)]"
              />
              {account.dailyFollowerDelta > 0 && (
                <span className="text-[10px] font-mono text-emerald-500">
                  +{account.dailyFollowerDelta}
                </span>
              )}
            </div>
          </div>
          <div className="px-3">
            <div className="text-[10px] text-[var(--text-muted)]">日播放</div>
            <NumberTicker
              value={account.dailyViews}
              formatter={formatCompactNumber}
              className="mt-0.5 block text-sm font-semibold font-mono text-[var(--text-primary)]"
            />
          </div>
          <div className="px-3">
            <div className="text-[10px] text-[var(--text-muted)]">作品</div>
            <NumberTicker
              value={account.worksCount}
              className="mt-0.5 block text-sm font-semibold font-mono text-[var(--text-primary)]"
            />
          </div>
        </div>

        {/* 隔离引擎 + 未读互动红点 + 空间状态行 */}
        {viewMode === 'grid' && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
              {account.browserConfig.engine === 'playwright' ? (
                <Globe className={cn('h-3.5 w-3.5', engine.dot)} />
              ) : (
                <Fingerprint className={cn('h-3.5 w-3.5', engine.dot)} />
              )}
              {engine.label}
            </span>

            <div className="flex items-center gap-1.5">
              {(account.unreadMessages > 0 || account.unreadComments > 0) && (
                <button
                  type="button"
                  onClick={() => onOpenInbox(account)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-rose-500/25 bg-rose-500/10 px-2 py-0.5 text-[10px] font-medium text-rose-500 hover:bg-rose-500/15 transition-colors cursor-pointer"
                  title="查看未读私信与评论"
                >
                  {account.unreadMessages > 0 && (
                    <span className="inline-flex items-center gap-0.5">
                      <Mail className="h-2.5 w-2.5" />
                      {account.unreadMessages}
                    </span>
                  )}
                  {account.unreadComments > 0 && (
                    <span className="inline-flex items-center gap-0.5">
                      <MessageCircle className="h-2.5 w-2.5" />
                      {account.unreadComments}
                    </span>
                  )}
                </button>
              )}

              <Badge
                variant={
                  isSpaceOpen
                    ? 'success'
                    : isBusy
                      ? 'warning'
                      : account.mcpSessionToken
                        ? 'default'
                        : 'neutral'
                }
              >
                {isSpaceOpen
                  ? '空间已开启'
                  : isBusy
                    ? '空间执行中'
                    : account.mcpSessionToken
                      ? 'MCP 已绑定'
                      : '空间已待机'}
              </Badge>
            </div>
          </div>
        )}

        {/* 底部交互操作坞 */}
        <div
          className={cn(
            'flex items-center justify-between gap-2',
            viewMode === 'grid' && 'border-t border-[var(--border-subtle)] pt-3'
          )}
        >
          <div className="flex items-center gap-1.5">
            {account.status === 'pending_login' && account.browserConfig.engine === 'playwright' ? (
              <Button size="xs" variant="secondary" onClick={() => onQrLogin(account)}>
                <QrCode className="h-3 w-3 text-emerald-500" />
                扫码登录
              </Button>
            ) : isSpaceOpen ? (
              <Button size="xs" variant="secondary" onClick={() => onCloseSpace(account)}>
                关闭空间
              </Button>
            ) : (
              <Button
                size="xs"
                variant="secondary"
                disabled={isBusy}
                onClick={() => onOpenSpace(account)}
              >
                {isBusy ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <ExternalLink className="h-3 w-3" />
                )}
                独立空间
              </Button>
            )}

            <Button
              size="xs"
              variant="ghost"
              disabled={isBusy}
              onClick={() => onSync(account)}
              title="同步账号数据"
            >
              <RefreshCw
                className={cn('h-3.5 w-3.5', account.spaceState === 'syncing' && 'animate-spin')}
              />
            </Button>

            {account.status === 'connected' && account.browserConfig.engine === 'playwright' && (
              <Button
                size="xs"
                variant="ghost"
                disabled={isBusy}
                onClick={() => onOpenDouyinSite(account)}
                title="在独立空间打开抖音主页"
              >
                <Compass className="h-3.5 w-3.5" />
              </Button>
            )}

            {account.mcpSessionToken ? (
              <Button
                size="xs"
                variant="ghost"
                onClick={() => onCopySessionPrompt(account)}
                title="复制单账号 MCP 会话绑定指令"
              >
                <Copy className="h-3.5 w-3.5 text-emerald-500" />
              </Button>
            ) : (
              <Button
                size="xs"
                variant="ghost"
                onClick={() => onToggleSessionBind(account)}
                title="生成单账号 MCP 会话绑定"
              >
                <Link2 className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>

          <Button size="xs" variant="default" onClick={() => onPublish(account)}>
            <Send className="h-3 w-3" />
            发布作品
          </Button>
        </div>
      </div>
    </motion.div>
  );
}
