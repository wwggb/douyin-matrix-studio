import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { CheckCircle2, Loader2, QrCode, RefreshCw, Smartphone, XCircle } from 'lucide-react';
import type { AccountRecord } from '@douyin-matrix/shared';
import { api } from '@/lib/api';
import { BaseModal } from './ui/dialog';
import { Button } from './ui/button';

interface QrLoginDialogProps {
  account: AccountRecord | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
}

export function QrLoginDialog({
  account,
  open,
  onOpenChange,
  onSuccess,
}: QrLoginDialogProps) {
  const [state, setState] = useState<'loading' | 'ready' | 'scanned' | 'succeeded' | 'failed' | 'cancelled'>('loading');
  const [qrImage, setQrImage] = useState<string | null>(null);
  const [message, setMessage] = useState('正在获取二维码...');

  async function startSession(accId: string) {
    setState('loading');
    setQrImage(null);
    setMessage('正在获取二维码...');
    try {
      const res = await api.startQrLogin(accId);
      setState(res.status.state);
      setQrImage(res.status.qrImageBase64);
      setMessage(res.status.message);
    } catch (err) {
      setState('failed');
      setMessage(err instanceof Error ? err.message : '启动扫码失败');
    }
  }

  useEffect(() => {
    if (!open || !account) return;
    const accId = account.id;
    void startSession(accId);

    const timer = setInterval(async () => {
      try {
        const res = await api.getQrLoginStatus(accId);
        setState(res.status.state);
        if (res.status.qrImageBase64) setQrImage(res.status.qrImageBase64);
        setMessage(res.status.message);

        if (res.status.state === 'succeeded') {
          clearInterval(timer);
          onSuccess();
          setTimeout(() => {
            onOpenChange(false);
          }, 1400);
        } else if (res.status.state === 'failed' || res.status.state === 'cancelled') {
          clearInterval(timer);
        }
      } catch {
        // ignore transient poll error
      }
    }, 500);

    return () => {
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, account?.id]);

  function handleClose(nextOpen: boolean) {
    if (!nextOpen && account && state !== 'succeeded') {
      void api.cancelQrLogin(account.id).catch(() => {});
    }
    onOpenChange(nextOpen);
  }

  if (!account) return null;

  return (
    <BaseModal
      open={open}
      onOpenChange={handleClose}
      title={`扫码登录 · ${account.name}`}
      className="max-w-sm"
    >
      <div className="flex flex-col items-center py-1 text-center">
        {/* 纯净高清二维码容器 + 扫描光束 */}
        <div className="relative flex h-60 w-60 items-center justify-center overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-white p-3.5 shadow-sm">
          {state === 'succeeded' ? (
            <motion.div
              initial={{ scale: 0.6, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 360, damping: 22 }}
              className="flex flex-col items-center gap-2 text-emerald-600"
            >
              <CheckCircle2 className="h-14 w-14" />
              <span className="text-sm font-semibold">登录并同步成功</span>
            </motion.div>
          ) : state === 'failed' ? (
            <div className="flex flex-col items-center gap-2 px-4 text-rose-500">
              <XCircle className="h-12 w-12" />
              <span className="text-xs font-medium">二维码获取失败或已超时</span>
            </div>
          ) : qrImage ? (
            <>
              <img
                src={qrImage}
                alt="抖音登录二维码"
                className="h-full w-full rounded-lg object-contain"
              />
              {state === 'ready' && (
                <motion.div
                  initial={{ top: '6%' }}
                  animate={{ top: ['6%', '88%', '6%'] }}
                  transition={{ duration: 2.6, repeat: Infinity, ease: 'easeInOut' }}
                  className="pointer-events-none absolute inset-x-4 h-0.5 bg-gradient-to-r from-transparent via-emerald-500 to-transparent shadow-[0_0_12px_rgba(16,185,129,0.8)]"
                />
              )}
              {state === 'scanned' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-white/90 backdrop-blur-xs text-emerald-600">
                  <Smartphone className="h-10 w-10 animate-bounce" />
                  <span className="text-xs font-semibold">已扫码，请在手机端确认</span>
                </div>
              )}
            </>
          ) : (
            <div className="flex flex-col items-center gap-3 text-zinc-500">
              <Loader2 className="h-8 w-8 animate-spin text-emerald-500" />
              <span className="text-xs">正在后台拉取二维码...</span>
            </div>
          )}
        </div>

        {/* 状态文案 */}
        <div className="mt-4 flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
          <QrCode className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
          <span>{message}</span>
        </div>

        {/* 底部操作按钮 */}
        <div className="mt-5 flex w-full items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-4">
          <Button
            size="sm"
            variant="secondary"
            disabled={state === 'loading' || state === 'succeeded'}
            onClick={() => void startSession(account.id)}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            重新获取二维码
          </Button>
          <Button size="sm" variant="ghost" onClick={() => handleClose(false)}>
            {state === 'succeeded' ? '完成' : '取消'}
          </Button>
        </div>
      </div>
    </BaseModal>
  );
}
