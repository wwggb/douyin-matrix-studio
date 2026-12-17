import { useEffect, useRef, useState, type DragEvent, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { AccountRecord, CreatePublishTaskInput } from '@douyin-matrix/shared';
import {
  FileImage,
  FileVideo,
  Loader2,
  Send,
  ShieldCheck,
  UploadCloud,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { BaseModal } from './ui/dialog';
import { Button } from './ui/button';
import { Field, FieldDescription, FieldError, FieldLabel } from './ui/field';
import { Input } from './ui/input';
import { Textarea } from './ui/textarea';

interface PublishSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  account: AccountRecord | null;
  onSubmit: (input: CreatePublishTaskInput & { executeNow?: boolean }) => Promise<void>;
}

interface UploadedMediaItem {
  name: string;
  path: string;
  size: number;
  type: string;
}

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${bytes} B`;
}

export function PublishSheet({ open, onOpenChange, account, onSubmit }: PublishSheetProps) {
  const [type, setType] = useState<'video' | 'image'>('video');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [tagsRaw, setTagsRaw] = useState('');
  const [uploadedFiles, setUploadedFiles] = useState<UploadedMediaItem[]>([]);
  const [manualPaths, setManualPaths] = useState('');
  const [showManualPaths, setShowManualPaths] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [scheduleTime, setScheduleTime] = useState('');
  const [dryRun, setDryRun] = useState(false);
  const [headless, setHeadless] = useState(true);
  const [executeNow, setExecuteNow] = useState(true);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setTitle('');
      setDescription('');
      setUploadedFiles([]);
      setManualPaths('');
      setScheduleTime('');
      setError('');
    }
  }, [open, account]);

  if (!account) return null;

  async function handleFiles(fileList: FileList | File[]) {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    setUploading(true);
    setError('');
    try {
      const res = await api.uploadMedia(files);
      setUploadedFiles((prev) =>
        type === 'video' ? res.files.slice(0, 1) : [...prev, ...res.files]
      );
      if (!title.trim() && res.files[0]) {
        const baseName = res.files[0].name.replace(/\.[^.]+$/, '');
        setTitle(baseName.slice(0, 30));
      }
      toast.success(`已载入 ${res.files.length} 个作品文件`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '文件上传失败');
    } finally {
      setUploading(false);
    }
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files?.length) {
      void handleFiles(e.dataTransfer.files);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setError('请输入作品标题');
      return;
    }

    const extraPaths = manualPaths
      .split('\n')
      .map((p) => p.trim())
      .filter(Boolean);
    const mediaPaths = [...uploadedFiles.map((f) => f.path), ...extraPaths];

    if (mediaPaths.length === 0) {
      setError('请先拖入或选择至少一个视频/图片文件');
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      const tags = tagsRaw
        .split(/[,，\s#]+/)
        .map((t) => t.trim())
        .filter(Boolean);

      await onSubmit({
        accountId: account!.id,
        type,
        title: title.trim(),
        description: description.trim(),
        tags,
        mediaPaths,
        visibility: 'public',
        scheduleTime: scheduleTime || null,
        dryRun,
        headless,
        source: 'web',
        executeNow,
      });
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <BaseModal
      mode="sheet"
      open={open}
      onOpenChange={onOpenChange}
      title={`发布作品 · ${account.name}`}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <Field>
          <FieldLabel>作品类型</FieldLabel>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { value: 'video', label: '短视频作品' },
                { value: 'image', label: '图文作品' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  setType(opt.value);
                  setUploadedFiles([]);
                }}
                className={`rounded-lg border px-3 py-2 text-xs font-medium transition-all cursor-pointer ${
                  type === opt.value
                    ? 'border-[var(--text-primary)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                    : 'border-[var(--border-subtle)] bg-transparent text-[var(--text-muted)] hover:border-[var(--border-hover)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </Field>

        {/* 拖拽上传作品区 */}
        <Field>
          <div className="flex items-center justify-between">
            <FieldLabel>作品素材（支持拖拽或点击选择）</FieldLabel>
            <button
              type="button"
              onClick={() => setShowManualPaths((v) => !v)}
              className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {showManualPaths ? '收起手动路径' : '手动填路径'}
            </button>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            className="hidden"
            accept={type === 'video' ? 'video/*' : 'image/*'}
            multiple={type === 'image'}
            onChange={(e) => {
              if (e.target.files?.length) {
                void handleFiles(e.target.files);
                e.target.value = '';
              }
            }}
          />

          <motion.div
            animate={{
              scale: dragging ? 1.015 : 1,
            }}
            transition={{ type: 'spring', stiffness: 400, damping: 28 }}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors cursor-pointer ${
              dragging
                ? 'border-emerald-500 bg-emerald-500/10'
                : 'border-[var(--border-subtle)] bg-[var(--bg-subtle)] hover:border-[var(--border-hover)]'
            }`}
          >
            {uploading ? (
              <Loader2 className="h-7 w-7 animate-spin text-emerald-500" />
            ) : (
              <UploadCloud
                className={`h-7 w-7 transition-transform ${
                  dragging ? 'scale-110 text-emerald-500' : 'text-[var(--text-muted)]'
                }`}
              />
            )}
            <div className="mt-2 text-xs font-medium text-[var(--text-primary)]">
              {uploading
                ? '正在加载文件...'
                : dragging
                  ? '松手即可添加'
                  : `拖拽${type === 'video' ? '视频' : '图片'}到此处，或点击选择`}
            </div>
          </motion.div>

          {/* 已拖入的文件列表 */}
          <AnimatePresence>
            {uploadedFiles.length > 0 && (
              <div className="space-y-1.5 pt-1">
                {uploadedFiles.map((f, idx) => (
                  <motion.div
                    key={f.path}
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, x: 12 }}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {type === 'video' ? (
                        <FileVideo className="h-4 w-4 shrink-0 text-emerald-500" />
                      ) : (
                        <FileImage className="h-4 w-4 shrink-0 text-sky-500" />
                      )}
                      <span className="truncate font-medium text-[var(--text-primary)]">
                        {f.name}
                      </span>
                      <span className="shrink-0 font-mono text-[10px] text-[var(--text-muted)]">
                        {formatFileSize(f.size)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setUploadedFiles((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-rose-500 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </motion.div>
                ))}
              </div>
            )}
          </AnimatePresence>

          {showManualPaths && (
            <Textarea
              value={manualPaths}
              onChange={(e) => setManualPaths(e.target.value)}
              placeholder="/Volumes/私用素材盘/素材/成片01.mp4"
              rows={2}
            />
          )}
        </Field>

        <Field>
          <FieldLabel htmlFor="pub-title">作品标题 *</FieldLabel>
          <Input
            id="pub-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="拖入文件会自动填入文件名，可自由修改（建议 30 字以内）"
            aria-invalid={Boolean(error && !title.trim())}
          />
        </Field>

        {/* 严格对齐 shadcn/ui Base UI Textarea 规范 */}
        <Field>
          <FieldLabel htmlFor="pub-desc">作品正文描述</FieldLabel>
          <Textarea
            id="pub-desc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="输入作品文案、引导互动话术或制作步骤..."
            rows={4}
          />
          <FieldDescription>
            系统会自动将下方话题标签拼接至正文末尾并填入抖音发布页。
          </FieldDescription>
        </Field>

        <Field>
          <FieldLabel htmlFor="pub-tags">话题标签（逗号或空格分隔）</FieldLabel>
          <Input
            id="pub-tags"
            value={tagsRaw}
            onChange={(e) => setTagsRaw(e.target.value)}
            placeholder="例如：日常记录, 好物分享"
          />
        </Field>

        <Field>
          <FieldLabel htmlFor="pub-schedule">抖音原生定时发布（留空则立即发布）</FieldLabel>
          <Input
            id="pub-schedule"
            type="datetime-local"
            value={scheduleTime}
            onChange={(e) => setScheduleTime(e.target.value)}
          />
          <FieldDescription>
            支持 2 小时后及 14 天内，将直接勾选抖音发布页「定时发布」并提交给抖音官方定时。
          </FieldDescription>
        </Field>

        <Field>
          <FieldLabel>浏览器运行方式</FieldLabel>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { value: true, label: '后台静默执行', desc: '不弹窗口，不打扰工作' },
                { value: false, label: '前台窗口可视', desc: '实时查看上传与人工过验证' },
              ] as const
            ).map((opt) => (
              <button
                key={String(opt.value)}
                type="button"
                onClick={() => setHeadless(opt.value)}
                className={`rounded-lg border px-3 py-2 text-left transition-all cursor-pointer ${
                  headless === opt.value
                    ? 'border-[var(--text-primary)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                    : 'border-[var(--border-subtle)] bg-transparent text-[var(--text-muted)] hover:border-[var(--border-hover)]'
                }`}
              >
                <div className="text-xs font-medium">{opt.label}</div>
                <div className="mt-0.5 text-[10px] opacity-75">{opt.desc}</div>
              </button>
            ))}
          </div>
        </Field>

        <div className="space-y-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3.5">
          <label className="flex items-start gap-2.5 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={dryRun}
              onChange={(e) => setDryRun(e.target.checked)}
              className="mt-0.5 accent-emerald-500"
            />
            <div>
              <div className="flex items-center gap-1 font-medium text-[var(--text-primary)]">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                存草稿模式
              </div>
              <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                上传填好后自动存入草稿箱；取消勾选则直接发布
              </p>
            </div>
          </label>

          {!scheduleTime && (
            <label className="flex items-center gap-2.5 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={executeNow}
                onChange={(e) => setExecuteNow(e.target.checked)}
                className="accent-emerald-500"
              />
              <span className="text-[var(--text-secondary)]">提交后立即拉起独立空间执行</span>
            </label>
          )}
        </div>

        {error && <FieldError>{error}</FieldError>}

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--border-subtle)]">
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button type="submit" disabled={submitting || uploading}>
            <Send className="h-3.5 w-3.5" />
            {submitting
              ? '提交中...'
              : dryRun
                ? '上传并存入草稿'
                : scheduleTime
                  ? '提交抖音定时发布'
                  : '立即真实发布'}
          </Button>
        </div>
      </form>
    </BaseModal>
  );
}
