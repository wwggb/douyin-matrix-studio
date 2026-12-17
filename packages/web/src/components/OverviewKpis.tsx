import { useState } from 'react';
import { motion } from 'motion/react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  ArrowUpRight,
  Bot,
  CheckCircle2,
  Eye,
  Film,
  Users,
  XCircle,
} from 'lucide-react';
import type { McpAuditLog, OverviewSummary } from '@douyin-matrix/shared';
import { formatCompactNumber, formatShortDateTime } from '@/lib/utils';
import { Badge } from './ui/badge';
import { NumberTicker } from './ui/number-ticker';

interface OverviewKpisProps {
  summary: OverviewSummary;
  recentLogs: McpAuditLog[];
  onOpenMcpConsole: () => void;
}

export function OverviewKpis({
  summary,
  recentLogs,
  onOpenMcpConsole,
}: OverviewKpisProps) {
  const [range, setRange] = useState<'7d' | '30d'>('7d');
  const [metric, setMetric] = useState<'views' | 'followerDelta'>('views');

  const chartData = range === '7d' ? summary.trend7d : summary.trend30d;
  const totalInRange = chartData.reduce(
    (sum, p) => sum + (metric === 'views' ? p.views : p.followerDelta),
    0
  );
  const totalViewsInRange = chartData.reduce((sum, p) => sum + p.views, 0);

  const ribbonCards = [
    {
      label: '矩阵总粉丝',
      value: summary.totalFollowers,
      badge: summary.dailyFollowerDelta !== null ? `+${summary.dailyFollowerDelta} 今日` : '多统计日',
      sub: `${summary.connectedCount}/${summary.totalAccounts} 账号在线`,
      icon: Users,
      accent: 'text-emerald-500',
    },
    {
      label: summary.dailyViews !== null ? '近 24h 播放' : range === '7d' ? '近 7 天播放' : '近 30 天播放',
      value: summary.dailyViews ?? totalViewsInRange,
      compact: true,
      badge: summary.statsDatesAligned ? summary.latestStatsDate || '已对齐' : '区间累计',
      sub: '来自各独立空间快照',
      icon: Eye,
      accent: 'text-sky-500',
    },
    {
      label: '累计作品数',
      value: summary.totalWorks,
      badge: '全矩阵归档',
      sub: `${summary.pendingCount} 个待核验账号`,
      icon: Film,
      accent: 'text-amber-500',
    },
    {
      label: '独立隔离空间',
      value: summary.totalAccounts,
      suffix: ' 个',
      badge: 'MCP 就绪',
      sub: 'Playwright + 指纹浏览器',
      icon: Activity,
      accent: 'text-rose-500',
    },
  ];

  return (
    <div className="space-y-4">
      {/* 顶部 4 格极简 Bento 指标条 */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {ribbonCards.map((card, idx) => {
          const Icon = card.icon;
          return (
            <motion.div
              key={card.label}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, delay: idx * 0.05, ease: [0.22, 1, 0.36, 1] }}
              whileHover={{ y: -2 }}
              className="group surface-card relative overflow-hidden rounded-xl p-4 transition-colors hover:border-[var(--border-hover)]"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--text-muted)]">{card.label}</span>
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-subtle)] transition-transform duration-200 group-hover:scale-110">
                  <Icon className={`h-3.5 w-3.5 ${card.accent}`} />
                </div>
              </div>

              <div className="mt-3 flex items-baseline justify-between gap-2">
                <div className="flex items-baseline gap-1">
                  <NumberTicker
                    value={card.value}
                    formatter={card.compact ? formatCompactNumber : undefined}
                    className="text-2xl font-semibold tracking-tight text-[var(--text-primary)] font-mono"
                  />
                  {card.suffix && (
                    <span className="text-xs text-[var(--text-muted)]">{card.suffix}</span>
                  )}
                </div>
                <Badge variant="default" className="font-mono text-[10px]">
                  {card.badge}
                </Badge>
              </div>

              <div className="mt-2 text-[11px] text-[var(--text-muted)]">{card.sub}</div>
            </motion.div>
          );
        })}
      </div>

      {/* 下方双栏：左侧 8 列趋势分析 + 右侧 4 列 MCP 实时脉搏 */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.36, delay: 0.12 }}
          className="surface-card rounded-xl p-5 xl:col-span-8"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div>
                <div className="text-xs font-medium text-[var(--text-muted)]">矩阵流量趋势</div>
                <div className="mt-0.5 flex items-baseline gap-2">
                  <NumberTicker
                    value={totalInRange}
                    formatter={formatCompactNumber}
                    className="text-xl font-semibold font-mono text-[var(--text-primary)]"
                  />
                  <span className="text-[11px] text-emerald-500">
                    {range === '7d' ? '近 7 天合计' : '近 30 天合计'}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-0.5">
                {(
                  [
                    { key: 'views', label: '播放量' },
                    { key: 'followerDelta', label: '净增粉' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.key}
                    onClick={() => setMetric(opt.key)}
                    className={`relative rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                      metric === opt.key
                        ? 'text-[var(--bg-canvas)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {metric === opt.key && (
                      <motion.span
                        layoutId="matrix-metric-pill"
                        transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                        className="absolute inset-0 rounded-md bg-[var(--text-primary)]"
                      />
                    )}
                    <span className="relative z-10">{opt.label}</span>
                  </button>
                ))}
              </div>

              <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-0.5">
                {(
                  [
                    { key: '7d', label: '7D' },
                    { key: '30d', label: '30D' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.key}
                    onClick={() => setRange(opt.key)}
                    className={`relative rounded-md px-2 py-1 text-[11px] font-mono font-medium transition-colors cursor-pointer ${
                      range === opt.key
                        ? 'text-[var(--bg-canvas)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {range === opt.key && (
                      <motion.span
                        layoutId="matrix-range-pill"
                        transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                        className="absolute inset-0 rounded-md bg-[var(--text-primary)]"
                      />
                    )}
                    <span className="relative z-10">{opt.label}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-4 h-[176px] w-full min-w-0 overflow-hidden">
            <ResponsiveContainer width="100%" height={176} minWidth={0}>
              <AreaChart data={chartData} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <defs>
                  <linearGradient id="emeraldTrendFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(161,161,170,0.12)" vertical={false} />
                <XAxis
                  dataKey="date"
                  tickFormatter={(d: string) => d.slice(5)}
                  tick={{ fontSize: 10, fill: '#71717a' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tickFormatter={(v: number) => formatCompactNumber(v)}
                  tick={{ fontSize: 10, fill: '#71717a' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    background: '#18181b',
                    border: '1px solid #3f3f46',
                    borderRadius: 10,
                    fontSize: 12,
                    color: '#fafafa',
                  }}
                  formatter={(val: number) => [
                    formatCompactNumber(val),
                    metric === 'views' ? '播放量' : '净增粉丝',
                  ]}
                />
                <Area
                  type="monotone"
                  dataKey={metric}
                  stroke="#10b981"
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#emeraldTrendFill)"
                  dot={false}
                  activeDot={{ r: 4.5, fill: '#10b981', stroke: '#fff', strokeWidth: 1.5 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </motion.div>

        {/* 右侧 MCP Agent 实时活动面板 */}
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.36, delay: 0.18 }}
          className="surface-card flex flex-col justify-between rounded-xl p-5 xl:col-span-4"
        >
          <div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                <Bot className="h-4 w-4 text-emerald-500" />
                MCP Agent 实时动态
              </div>
              <button
                onClick={onOpenMcpConsole}
                className="inline-flex items-center gap-0.5 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                控制台
                <ArrowUpRight className="h-3 w-3" />
              </button>
            </div>

            <div className="mt-3 space-y-2">
              {recentLogs.slice(0, 4).map((log) => (
                <div
                  key={log.id}
                  className="flex items-start justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      {log.status === 'succeeded' ? (
                        <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-500" />
                      ) : (
                        <XCircle className="h-3 w-3 shrink-0 text-rose-500" />
                      )}
                      <span className="font-mono text-[11px] font-medium text-[var(--text-primary)]">
                        {log.toolName}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-[var(--text-muted)]">
                      {log.accountName ? `[${log.accountName}] ` : ''}
                      {log.resultSummary}
                    </p>
                  </div>
                  <span className="shrink-0 font-mono text-[10px] text-[var(--text-muted)]">
                    {formatShortDateTime(log.createdAt).slice(6)}
                  </span>
                </div>
              ))}
              {recentLogs.length === 0 && (
                <div className="rounded-lg border border-dashed border-[var(--border-subtle)] py-8 text-center text-xs text-[var(--text-muted)]">
                  等待 AI Agent 通过 MCP 连接...
                </div>
              )}
            </div>
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-[var(--border-subtle)] pt-3 text-[11px] text-[var(--text-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
              HTTP Endpoint :3788/mcp
            </span>
            <span className="font-mono">6 Tools</span>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
