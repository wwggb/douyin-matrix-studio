import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  CheckCheck,
  MessageCircle,
  RefreshCw,
  Reply,
  Send,
} from 'lucide-react';
import type { AccountRecord, InteractionRecord } from '@douyin-matrix/shared';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Input } from './ui/input';

interface InboxViewProps {
  accounts: AccountRecord[];
  interactions: InteractionRecord[];
  initialAccountFilter?: string;
  onSync: (accountId?: string) => Promise<void>;
  onMarkRead: (id: string) => Promise<void>;
  onReply: (id: string, replyText: string) => Promise<void>;
}

type CommentFilter = 'all' | 'unread' | 'replied';

export function InboxView({
  accounts,
  interactions,
  initialAccountFilter = '',
  onSync,
  onMarkRead,
  onReply,
}: InboxViewProps) {
  const [filter, setFilter] = useState<CommentFilter>('all');
  const [accountFilter, setAccountFilter] = useState<string>(initialAccountFilter);
  const [syncing, setSyncing] = useState(false);
  const [replyingId, setReplyingId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState('');
  const [sendingReply, setSendingReply] = useState(false);

  const commentsOnly = useMemo(
    () => interactions.filter((i) => i.kind === 'comment'),
    [interactions]
  );

  const totalUnreadComments = accounts.reduce((s, a) => s + (a.unreadComments || 0), 0);

  const filtered = useMemo(() => {
    return commentsOnly.filter((item) => {
      if (accountFilter && item.accountId !== accountFilter) return false;
      if (filter === 'unread' && !item.isUnread) return false;
      if (filter === 'replied' && !item.repliedText) return false;
      return true;
    });
  }, [commentsOnly, filter, accountFilter]);

  async function handleSyncClick() {
    setSyncing(true);
    try {
      await onSync(accountFilter || undefined);
    } finally {
      setSyncing(false);
    }
  }

  async function handleSendReply(id: string) {
    if (!replyDraft.trim()) return;
    setSendingReply(true);
    try {
      await onReply(id, replyDraft.trim());
      setReplyingId(null);
      setReplyDraft('');
    } finally {
      setSendingReply(false);
    }
  }

  const tabs: Array<{ key: CommentFilter; label: string }> = [
    { key: 'all', label: `全部评论 (${commentsOnly.length})` },
    { key: 'unread', label: `未读 (${commentsOnly.filter((c) => c.isUnread).length})` },
    { key: 'replied', label: `已回复 (${commentsOnly.filter((c) => Boolean(c.repliedText)).length})` },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h2 className="text-lg font-semibold text-[var(--text-primary)]">评论区监控</h2>
          <Badge variant="warning">未读评论 {totalUnreadComments}</Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={accountFilter}
            onChange={(e) => setAccountFilter(e.target.value)}
            className="h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] outline-none cursor-pointer"
          >
            <option value="">全部账号</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>

          <Button size="sm" variant="secondary" disabled={syncing} onClick={() => void handleSyncClick()}>
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? '拉取中...' : '刷新评论'}
          </Button>
        </div>
      </div>

      {/* 筛选胶囊 */}
      <div className="flex flex-wrap items-center gap-1">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            onClick={() => setFilter(tab.key)}
            className={`relative rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
              filter === tab.key
                ? 'text-[var(--bg-canvas)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            {filter === tab.key && (
              <motion.span
                layoutId="comment-filter-pill"
                transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                className="absolute inset-0 rounded-lg bg-[var(--text-primary)]"
              />
            )}
            <span className="relative z-10">{tab.label}</span>
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="surface-card flex flex-col items-center justify-center rounded-2xl py-16 text-center">
          <MessageCircle className="h-10 w-10 text-[var(--text-muted)]" />
          <p className="mt-3 text-sm font-medium text-[var(--text-primary)]">暂无评论</p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            点击右上角「刷新评论」即可拉取已登录账号的最新作品评论
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2.5">
          {filtered.map((item, idx) => {
            const isReplying = replyingId === item.id;
            return (
              <motion.div
                key={item.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: Math.min(idx * 0.025, 0.15) }}
                className="surface-card rounded-xl p-4 space-y-2.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {item.isUnread && (
                        <span className="h-2 w-2 rounded-full bg-amber-500 shrink-0" />
                      )}
                      <Badge variant="default">{item.accountName}</Badge>
                      {item.authorAvatar && (
                        <img
                          src={item.authorAvatar}
                          alt={item.authorName}
                          referrerPolicy="no-referrer"
                          className="h-5 w-5 rounded-full object-cover"
                        />
                      )}
                      <span className="text-xs font-semibold text-[var(--text-primary)]">
                        {item.authorName}
                      </span>
                      {item.timeLabel && (
                        <span className="font-mono text-[11px] text-[var(--text-muted)]">
                          {item.timeLabel}
                        </span>
                      )}
                    </div>

                    <p className="text-sm text-[var(--text-primary)] leading-relaxed">
                      {item.content}
                    </p>

                    {item.mediaUrl && (
                      <a
                        href={item.mediaUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-block pt-1"
                      >
                        <img
                          src={item.mediaUrl}
                          alt="评论图片"
                          referrerPolicy="no-referrer"
                          className="max-h-32 max-w-[200px] rounded-lg border border-[var(--border-subtle)] object-cover hover:opacity-90 transition-opacity"
                        />
                      </a>
                    )}

                    {item.workTitle && (
                      <p className="text-[11px] text-[var(--text-muted)] truncate">
                        作品：{item.workTitle}
                      </p>
                    )}

                    {item.repliedText && (
                      <div className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500/10 px-2.5 py-1 text-xs text-emerald-600 dark:text-emerald-400">
                        <CheckCheck className="h-3.5 w-3.5" />
                        已回复：{item.repliedText}
                      </div>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button
                      size="xs"
                      variant="secondary"
                      onClick={() => {
                        setReplyingId(isReplying ? null : item.id);
                        setReplyDraft('');
                      }}
                    >
                      <Reply className="h-3 w-3" />
                      回复
                    </Button>
                    {item.isUnread && (
                      <Button
                        size="xs"
                        variant="ghost"
                        title="标为已读"
                        onClick={() => void onMarkRead(item.id)}
                      >
                        <Check className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>

                <AnimatePresence>
                  {isReplying && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      className="flex items-center gap-2 pt-2 border-t border-[var(--border-subtle)]"
                    >
                      <Input
                        value={replyDraft}
                        onChange={(e) => setReplyDraft(e.target.value)}
                        placeholder={`回复 ${item.authorName}...`}
                        className="h-8 text-xs"
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            void handleSendReply(item.id);
                          }
                        }}
                      />
                      <Button
                        size="xs"
                        disabled={sendingReply || !replyDraft.trim()}
                        onClick={() => void handleSendReply(item.id)}
                      >
                        <Send className="h-3 w-3" />
                        {sendingReply ? '发送中' : '发送'}
                      </Button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            );
          })}
        </div>
      )}
    </div>
  );
}
