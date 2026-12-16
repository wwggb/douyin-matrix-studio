import { motion } from 'motion/react';
import { RotateCcw, Trash2 } from 'lucide-react';
import type { AccountRecord } from '@douyin-matrix/shared';
import { formatCompactNumber, formatShortDateTime } from '@/lib/utils';
import { Badge } from './ui/badge';
import { Button } from './ui/button';

interface AccountTrashViewProps {
  accounts: AccountRecord[];
  onRestore: (account: AccountRecord) => void;
  onPermanentDelete: (account: AccountRecord) => void;
}

export function AccountTrashView({
  accounts,
  onRestore,
  onPermanentDelete,
}: AccountTrashViewProps) {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-[var(--text-primary)]">账号回收站</h2>
        <Badge variant="default">共 {accounts.length} 个已移除账号</Badge>
      </div>

      {accounts.length === 0 ? (
        <div className="surface-card flex flex-col items-center justify-center rounded-2xl py-16 text-center">
          <Trash2 className="h-10 w-10 text-[var(--text-muted)]" />
          <p className="mt-3 text-sm font-medium text-[var(--text-primary)]">回收站为空</p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            删除的账号会暂存到这里，可随时一键恢复或永久清理
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {accounts.map((acc, idx) => (
            <motion.div
              key={acc.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: Math.min(idx * 0.03, 0.15) }}
              className="surface-card flex flex-col gap-3 rounded-xl p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-sm font-bold text-[var(--text-primary)]">
                  {acc.avatarUrl ? (
                    <img
                      src={acc.avatarUrl}
                      alt={acc.name}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover opacity-75"
                    />
                  ) : (
                    acc.avatarText
                  )}
                </div>

                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-semibold text-[var(--text-primary)]">
                      {acc.name}
                    </span>
                    <Badge variant="neutral">{acc.category}</Badge>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2.5 text-[11px] text-[var(--text-muted)]">
                    <span className="font-mono">{acc.douyinId || '无抖音号'}</span>
                    <span>· 粉丝 {acc.followers.toLocaleString('zh-CN')}</span>
                    <span>· 播放 {formatCompactNumber(acc.dailyViews)}</span>
                    <span>· 删除于 {formatShortDateTime(acc.deletedAt ?? null)}</span>
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <Button size="xs" variant="secondary" onClick={() => onRestore(acc)}>
                  <RotateCcw className="h-3 w-3 text-emerald-500" />
                  恢复账号
                </Button>
                <Button size="xs" variant="destructive" onClick={() => onPermanentDelete(acc)}>
                  <Trash2 className="h-3 w-3" />
                  永久删除
                </Button>
              </div>
            </motion.div>
          ))}
        </div>
      )}
    </div>
  );
}
