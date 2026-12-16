import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  Bot,
  CalendarClock,
  CheckCircle2,
  Film,
  Play,
  Send,
  Trash2,
  XCircle,
} from 'lucide-react';
import type { PublishTaskRecord } from '@douyin-matrix/shared';
import { formatShortDateTime } from '@/lib/utils';
import { Badge } from './ui/badge';
import { Button } from './ui/button';

interface WorksScheduleViewProps {
  tasks: PublishTaskRecord[];
  onRunTask: (id: string) => void;
  onPublishDraft: (id: string) => void;
  onCancelTask: (id: string) => void;
  onDeleteTask: (id: string) => void;
}

type TaskFilter = 'all' | 'drafts' | 'queue' | 'published';

const STATUS_MAP: Record<
  PublishTaskRecord['status'],
  { label: string; variant: 'default' | 'success' | 'warning' | 'danger' | 'neutral' }
> = {
  queued: { label: '排队中', variant: 'default' },
  scheduled: { label: '已排期', variant: 'warning' },
  running: { label: '执行中', variant: 'default' },
  succeeded: { label: '已完成', variant: 'success' },
  failed: { label: '执行失败', variant: 'danger' },
  cancelled: { label: '已取消', variant: 'neutral' },
};

export function WorksScheduleView({
  tasks,
  onRunTask,
  onPublishDraft,
  onCancelTask,
  onDeleteTask,
}: WorksScheduleViewProps) {
  const [filter, setFilter] = useState<TaskFilter>('all');

  const counts = useMemo(() => {
    const drafts = tasks.filter((t) => t.dryRun && t.status !== 'cancelled').length;
    const queue = tasks.filter(
      (t) => t.status === 'queued' || t.status === 'scheduled' || t.status === 'running'
    ).length;
    const published = tasks.filter((t) => !t.dryRun && t.status === 'succeeded').length;
    return { all: tasks.length, drafts, queue, published };
  }, [tasks]);

  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (filter === 'drafts') return t.dryRun && t.status !== 'cancelled';
      if (filter === 'queue')
        return t.status === 'queued' || t.status === 'scheduled' || t.status === 'running';
      if (filter === 'published') return !t.dryRun && t.status === 'succeeded';
      return true;
    });
  }, [tasks, filter]);

  const tabs: Array<{ key: TaskFilter; label: string; count: number }> = [
    { key: 'all', label: '全部', count: counts.all },
    { key: 'drafts', label: '草稿箱', count: counts.drafts },
    { key: 'queue', label: '排期与队列', count: counts.queue },
    { key: 'published', label: '已发布', count: counts.published },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-[var(--text-primary)]">作品与发布安排</h2>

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
                  layoutId="works-filter-pill"
                  transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                  className="absolute inset-0 rounded-lg bg-[var(--text-primary)]"
                />
              )}
              <span className="relative z-10">
                {tab.label} <span className="opacity-70 font-mono">{tab.count}</span>
              </span>
            </button>
          ))}
        </div>
      </div>

      {filteredTasks.length === 0 ? (
        <div className="surface-card flex flex-col items-center justify-center rounded-2xl py-16 text-center">
          <Film className="h-10 w-10 text-[var(--text-muted)]" />
          <p className="mt-3 text-sm font-medium text-[var(--text-primary)]">暂无记录</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {filteredTasks.map((task, idx) => {
            const st = STATUS_MAP[task.status];
            const isDraftReadyToPublish =
              task.dryRun && (task.status === 'succeeded' || task.status === 'failed');

            return (
              <motion.div
                key={task.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: Math.min(idx * 0.03, 0.15) }}
                className="surface-card flex flex-col gap-3 rounded-xl p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={st.variant}>
                      {task.dryRun && task.status === 'succeeded' ? '已存草稿' : st.label}
                    </Badge>
                    <Badge variant="neutral">{task.accountName}</Badge>
                    {task.source === 'mcp' && (
                      <Badge variant="default">
                        <Bot className="h-3 w-3" />
                        MCP Agent
                      </Badge>
                    )}
                    {task.dryRun && <Badge variant="warning">草稿</Badge>}
                    <Badge variant="neutral">{task.headless ? '后台静默' : '前台可视'}</Badge>
                  </div>

                  <div className="text-sm font-semibold text-[var(--text-primary)] truncate">
                    {task.title}
                  </div>
                  {task.description && (
                    <p className="text-xs text-[var(--text-muted)] line-clamp-1">
                      {task.description}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-muted)]">
                    <span className="inline-flex items-center gap-1">
                      <CalendarClock className="h-3 w-3" />
                      {task.scheduleTime
                        ? `排期 ${task.scheduleTime}`
                        : `创建于 ${formatShortDateTime(task.createdAt)}`}
                    </span>
                    <span>· {task.progressText}</span>
                    {task.errorMessage && (
                      <span className="text-rose-400">错误：{task.errorMessage}</span>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {isDraftReadyToPublish && (
                    <Button size="xs" variant="default" onClick={() => onPublishDraft(task.id)}>
                      <Send className="h-3 w-3" />
                      正式发布
                    </Button>
                  )}

                  {!isDraftReadyToPublish &&
                    (task.status === 'queued' ||
                      task.status === 'scheduled' ||
                      task.status === 'failed') && (
                      <Button size="xs" variant="default" onClick={() => onRunTask(task.id)}>
                        <Play className="h-3 w-3" />
                        立即执行
                      </Button>
                    )}

                  {(task.status === 'queued' || task.status === 'scheduled') && (
                    <Button size="xs" variant="secondary" onClick={() => onCancelTask(task.id)}>
                      <XCircle className="h-3 w-3" />
                      取消
                    </Button>
                  )}

                  {!task.dryRun && task.status === 'succeeded' && (
                    <span className="inline-flex items-center gap-1 text-xs text-emerald-500">
                      <CheckCircle2 className="h-4 w-4" />
                      已发布
                    </span>
                  )}

                  {task.status !== 'running' && (
                    <Button
                      size="icon"
                      variant="ghost"
                      title="删除记录"
                      onClick={() => onDeleteTask(task.id)}
                      className="h-7 w-7 hover:bg-rose-500/12 hover:text-rose-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              </motion.div>
            );
          })}
        </div>
      )}
    </div>
  );
}
