import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { CheckCircle2, Loader2, QrCode, RefreshCw, XCircle } from 'lucide-react';
import { api } from '@/lib/api';
import { BaseModal } from './ui/dialog';
import { Button } from './ui/button';

interface CliLoginDialogProps {
  open: boolean;
  installed: boolean;
  accountId?: string;
  accountName?: string;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
}

export function CliLoginDialog({
  open,
  installed,
  accountId,
  accountName,
  onOpenChange,
  onSuccess,
}: CliLoginDialogProps) {
  const [state, setState] = useState<'loading' | 'pending' | 'success' | 'failed'>('loading');
  const [qrImage, setQrImage] = useState<string | null>(null);
  const [message, setMessage] = useState(
    installed ? '正在获取官方 CLI 二维码...' : '正在自动下载安装 douyin-open-cli 并获取二维码...'
  );

  async function begin(force = false) {
    setState('loading');
    setQrImage(null);
    setMessage(
      installed ? '正在获取官方 CLI 二维码...' : '正在自动下载安装 douyin-open-cli 并获取二维码...'
    );
    try {
      const { result } = await api.beginCliLogin(accountId, force);
      setQrImage(result.qrImageBase64);
      setMessage(result.message);
      if (result.status === 'success') {
        setState('success');
        onSuccess();
        setTimeout(() => onOpenChange(false), 1200);
      } else if (result.status === 'pending') {
        setState('pending');
      } else {
        setState('failed');
      }
    } catch (err) {
      setState('failed');
      setMessage(err instanceof Error ? err.message : '启动 CLI 登录失败');
    }
  }

  useEffect(() => {
    if (!open) return;
    void begin(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, accountId]);

  // 仅在 pending 时串行轮询 complete
  useEffect(() => {
    if (!open || state !== 'pending') return;
    let cancelled = false;
    const timer = setInterval(async () => {
      if (cancelled) return;
      try {
        const { result } = await api.completeCliLogin(accountId);
        if (cancelled) return;
        if (result.status === 'success') {
          setState('success');
          setMessage(result.message);
          clearInterval(timer);
          onSuccess();
          setTimeout(() => onOpenChange(false), 1200);
        } else if (result.status === 'failed') {
          setState('failed');
          setMessage(result.message);
          clearInterval(timer);
        }
      } catch {
        // ignore transient poll error
      }
    }, 2500);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, state]);

  return (
    <BaseModal
      open={open}
      onOpenChange={onOpenChange}
      title={accountName ? `官方 CLI 扫码 · ${accountName}` : '抖音官方 CLI 扫码授权'}
      className="max-w-sm"
    >
      <div className="flex flex-col items-center py-1 text-center">
        <div className="relative flex h-60 w-60 items-center justify-center overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-white p-3.5 shadow-sm">
          {state === 'success' ? (
            <motion.div
              initial={{ scale: 0.6, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 360, damping: 22 }}
              className="flex flex-col items-center gap-2 text-emerald-600"
            >
              <CheckCircle2 className="h-14 w-14" />
              <span className="text-sm font-semibold">CLI 授权成功</span>
            </motion.div>
          ) : state === 'failed' ? (
            <div className="flex flex-col items-center gap-2 px-4 text-rose-500">
              <XCircle className="h-12 w-12" />
              <span className="text-xs font-medium">获取或授权失败</span>
            </div>
          ) : qrImage ? (
            <>
              <img
                src={qrImage}
                alt="抖音官方 CLI 授权二维码"
                className="h-full w-full rounded-lg object-contain"
              />
              <motion.div
                initial={{ top: '6%' }}
                animate={{ top: ['6%', '88%', '6%'] }}
                transition={{ duration: 2.6, repeat: Infinity, ease: 'easeInOut' }}
                className="pointer-events-none absolute inset-x-4 h-0.5 bg-gradient-to-r from-transparent via-emerald-500 to-transparent shadow-[0_0_12px_rgba(16,185,129,0.8)]"
              />
            </>
          ) : (
            <div className="flex flex-col items-center gap-3 px-4 text-zinc-500">
              <Loader2 className="h-8 w-8 animate-spin text-emerald-500" />
              <span className="text-xs">{message}</span>
            </div>
          )}
        </div>

        <div className="mt-4 flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
          <QrCode className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
          <span>{message}</span>
        </div>

        <div className="mt-5 flex w-full items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-4">
          <Button
            size="sm"
            variant="secondary"
            disabled={state === 'loading' || state === 'success'}
            onClick={() => void begin(true)}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            重新获取二维码
          </Button>
          <Button size="sm" variant="ghost" onClick={() => onOpenChange(false)}>
            {state === 'success' ? '完成' : '取消'}
          </Button>
        </div>
      </div>
    </BaseModal>
  );
}
