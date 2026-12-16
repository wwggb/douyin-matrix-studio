import {
  Copy,
  ExternalLink,
  Fingerprint,
  Globe,
  Link2,
  Link2Off,
  Pencil,
  RefreshCw,
  Send,
  Trash2,
} from 'lucide-react';
import type { AccountRecord } from '@douyin-matrix/shared';
import { formatCompactNumber, formatShortDateTime } from '@/lib/utils';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { BaseModal } from './ui/dialog';

interface AccountDetailSheetProps {
  account: AccountRecord | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEdit: (account: AccountRecord) => void;
  onDelete: (account: AccountRecord) => void;
  onOpenSpace: (account: AccountRecord) => void;
  onSync: (account: AccountRecord) => void;
  onPublish: (account: AccountRecord) => void;
  onCopySessionPrompt: (account: AccountRecord) => void;
  onToggleSessionBind: (account: AccountRecord) => void;
}

export function AccountDetailSheet({
  account,
  open,
  onOpenChange,
  onEdit,
  onDelete,
  onOpenSpace,
  onSync,
  onPublish,
  onCopySessionPrompt,
  onToggleSessionBind,
}: AccountDetailSheetProps) {
  if (!account) return null;

  return (
    <BaseModal
      mode="sheet"
      open={open}
      onOpenChange={onOpenChange}
      title={account.name}
      description={`${account.platform} · ${account.category} · 独立空间与 MCP 详情`}
    >
      <div className="space-y-5">
        {/* 状态与快捷操作 */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Badge variant={account.status === 'connected' ? 'success' : 'warning'}>
              {account.status === 'connected' ? '数据已连接' : '待登录 / 待核验'}
            </Badge>
            <Badge variant="default">{account.browserConfig.engine.toUpperCase()}</Badge>
          </div>
          <div className="flex items-center gap-1.5">
            <Button size="xs" variant="secondary" onClick={() => onEdit(account)}>
              <Pencil className="h-3 w-3" />
              编辑配置
            </Button>
            <Button
              size="xs"
              variant="destructive"
              onClick={() => {
                onOpenChange(false);
                onDelete(account);
              }}
            >
              <Trash2 className="h-3 w-3" />
              删除
            </Button>
          </div>
        </div>

        {/* 指标网格 */}
        <div className="grid grid-cols-2 gap-3">
          {[
            { label: '粉丝总数', val: account.followers.toLocaleString('zh-CN') },
            { label: '日净增粉丝', val: `+${account.dailyFollowerDelta}` },
            { label: '日播放量', val: formatCompactNumber(account.dailyViews) },
            { label: '作品总数', val: String(account.worksCount) },
          ].map((m) => (
            <div
              key={m.label}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3.5"
            >
              <div className="text-[11px] text-[var(--text-muted)]">{m.label}</div>
              <div className="mt-1 text-lg font-semibold font-mono text-[var(--text-primary)]">
                {m.val}
              </div>
            </div>
          ))}
        </div>

        {/* 独立空间与指纹配置 */}
        <div className="rounded-xl border border-[var(--border-subtle)] p-4 space-y-2.5 text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
            {account.browserConfig.engine === 'playwright' ? (
              <Globe className="h-4 w-4 text-sky-500" />
            ) : (
              <Fingerprint className="h-4 w-4 text-amber-500" />
            )}
            独立空间隔离信息
          </div>
          <div className="space-y-1.5 text-[var(--text-muted)]">
            <div className="flex justify-between">
              <span>抖音号</span>
              <span className="font-mono text-[var(--text-primary)]">{account.douyinId || '—'}</span>
            </div>
            <div className="flex justify-between">
              <span>手机号备注</span>
              <span className="font-mono text-[var(--text-primary)]">{account.phoneMasked || '—'}</span>
            </div>
            <div className="flex justify-between">
              <span>最近同步</span>
              <span className="font-mono text-[var(--text-primary)]">
                {formatShortDateTime(account.lastSyncedAt)}
              </span>
            </div>
            <div className="flex justify-between">
              <span>运营策略</span>
              <span className="text-[var(--text-primary)]">{account.strategy}</span>
            </div>
          </div>
          <p className="rounded-lg bg-[var(--bg-subtle)] p-2.5 text-[11px] text-[var(--text-muted)]">
            {account.spaceMessage}
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            <Button size="xs" variant="secondary" onClick={() => onOpenSpace(account)}>
              <ExternalLink className="h-3 w-3" />
              打开独立空间
            </Button>
            <Button size="xs" variant="secondary" onClick={() => onSync(account)}>
              <RefreshCw className="h-3 w-3" />
              立即同步
            </Button>
            <Button
              size="xs"
              variant="default"
              onClick={() => {
                onOpenChange(false);
                onPublish(account);
              }}
            >
              <Send className="h-3 w-3" />
              发布作品
            </Button>
          </div>
        </div>

        {/* AI 人设备注 */}
        {account.notes && (
          <div className="rounded-xl border border-[var(--border-subtle)] p-4 space-y-1.5">
            <div className="text-xs font-semibold text-[var(--text-primary)]">
              人设与运营备注（MCP 可读）
            </div>
            <p className="text-xs leading-relaxed text-[var(--text-muted)]">{account.notes}</p>
          </div>
        )}

        {/* 单账号 MCP 会话安全绑定 */}
        <div className="rounded-xl border border-[var(--border-subtle)] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-xs font-semibold text-[var(--text-primary)]">
              单账号 MCP 安全会话绑定
            </div>
            <Badge variant={account.mcpSessionToken ? 'success' : 'neutral'}>
              {account.mcpSessionToken ? '已绑定' : '未绑定'}
            </Badge>
          </div>
          {account.mcpSessionToken ? (
            <div className="rounded-lg bg-[var(--bg-subtle)] p-2.5 font-mono text-[11px] text-[var(--text-secondary)] break-all">
              Token: {account.mcpSessionToken}
            </div>
          ) : (
            <p className="text-xs text-[var(--text-muted)]">
              生成绑定 Token 后，可限制指定 AI Agent 会话仅操作当前账号，防止发错号。
            </p>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Button
              size="xs"
              variant="secondary"
              disabled={!account.mcpSessionToken}
              onClick={() => onCopySessionPrompt(account)}
            >
              <Copy className="h-3 w-3" />
              复制绑定指令
            </Button>
            <Button size="xs" variant="secondary" onClick={() => onToggleSessionBind(account)}>
              {account.mcpSessionToken ? (
                <>
                  <Link2Off className="h-3 w-3 text-rose-500" />
                  解除绑定
                </>
              ) : (
                <>
                  <Link2 className="h-3 w-3 text-emerald-500" />
                  生成绑定
                </>
              )}
            </Button>
          </div>
        </div>
      </div>
    </BaseModal>
  );
}
