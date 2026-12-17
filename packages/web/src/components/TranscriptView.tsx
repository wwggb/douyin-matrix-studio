import { useState, type FormEvent } from 'react';
import { motion } from 'motion/react';
import { Copy, FileText, Loader2, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import type { AccountRecord } from '@douyin-matrix/shared';
import { api } from '@/lib/api';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Field, FieldDescription, FieldLabel } from './ui/field';
import { Textarea } from './ui/textarea';

interface TranscriptViewProps {
  accounts: AccountRecord[];
}

interface TranscriptHistoryItem {
  itemId: string;
  input: string;
  text: string;
  accountLabel: string;
  createdAt: string;
}

export function TranscriptView({ accounts }: TranscriptViewProps) {
  const [accountId, setAccountId] = useState<string>('');
  const [videoInput, setVideoInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState<TranscriptHistoryItem[]>(() => {
    try {
      const raw = localStorage.getItem('dm-transcript-history');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  async function handleExtract(e: FormEvent) {
    e.preventDefault();
    if (!videoInput.trim()) {
      toast.error('请粘贴抖音视频分享链接或视频 ID');
      return;
    }
    setLoading(true);
    try {
      const { result } = await api.extractVideoText(videoInput.trim(), accountId || undefined);
      const accLabel = accountId
        ? accounts.find((a) => a.id === accountId)?.name || accountId
        : '全局 CLI';
      const entry: TranscriptHistoryItem = {
        itemId: result.itemId,
        input: videoInput.trim(),
        text: result.text || '（该视频暂无可用语音/文本逐字稿）',
        accountLabel: accLabel,
        createdAt: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }),
      };
      const next = [entry, ...history.filter((h) => h.itemId !== entry.itemId)].slice(0, 20);
      setHistory(next);
      try {
        localStorage.setItem('dm-transcript-history', JSON.stringify(next));
      } catch {
        // ignore
      }
      setVideoInput('');
      toast.success(`提取成功（视频 ID: ${result.itemId}）`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '提取失败');
    } finally {
      setLoading(false);
    }
  }

  function copyText(text: string) {
    navigator.clipboard.writeText(text);
    toast.success('已复制逐字稿全文');
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h2 className="text-lg font-semibold text-[var(--text-primary)]">爆款视频逐字稿</h2>
          <Badge variant="default">官方 CLI 通道</Badge>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs text-[var(--text-muted)]">调用凭证</span>
          <select
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            className="h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] outline-none cursor-pointer"
          >
            <option value="">全局官方 CLI 凭证</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}（独立 CLI）
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* 输入提取卡片（遵循 shadcn Base UI Field + Textarea 规范） */}
      <form onSubmit={handleExtract} className="surface-card rounded-2xl p-5 space-y-4">
        <Field>
          <FieldLabel htmlFor="video-url-input">粘贴抖音分享链接 / 口令文案 / 19 位视频 ID</FieldLabel>
          <Textarea
            id="video-url-input"
            value={videoInput}
            onChange={(e) => setVideoInput(e.target.value)}
            placeholder="例如：4.82 复制打开抖音，看看【xxx】的作品 https://v.douyin.com/xxxxx/ 或直接粘贴视频 ID"
            rows={3}
          />
          <FieldDescription>
            支持直接粘贴手机抖音复制的完整分享文案，系统会自动解析短链并提取结构化口播逐字稿。
          </FieldDescription>
        </Field>

        <div className="flex justify-end">
          <Button type="submit" disabled={loading || !videoInput.trim()}>
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            {loading ? '正在提取逐字稿...' : '提取视频逐字稿'}
          </Button>
        </div>
      </form>

      {/* 提取结果列表 */}
      {history.length === 0 ? (
        <div className="surface-card flex flex-col items-center justify-center rounded-2xl py-14 text-center">
          <FileText className="h-10 w-10 text-[var(--text-muted)]" />
          <p className="mt-3 text-sm font-medium text-[var(--text-primary)]">暂无提取记录</p>
        </div>
      ) : (
        <div className="space-y-3">
          {history.map((item, idx) => (
            <motion.div
              key={`${item.itemId}-${idx}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              className="surface-card rounded-xl p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="default" className="font-mono">
                    ID: {item.itemId}
                  </Badge>
                  <Badge variant="neutral">{item.accountLabel}</Badge>
                  <span className="font-mono text-[11px] text-[var(--text-muted)]">
                    {item.createdAt}
                  </span>
                </div>
                <Button size="xs" variant="secondary" onClick={() => copyText(item.text)}>
                  <Copy className="h-3 w-3" />
                  复制全文
                </Button>
              </div>

              <div className="whitespace-pre-wrap rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3.5 text-xs leading-relaxed text-[var(--text-primary)]">
                {item.text}
              </div>
            </motion.div>
          ))}
        </div>
      )}
    </div>
  );
}
