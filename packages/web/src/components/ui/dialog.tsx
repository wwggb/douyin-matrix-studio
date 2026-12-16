import * as React from 'react';
import { Dialog as BaseDialog } from '@base-ui/react/dialog';
import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  className?: string;
  mode?: 'dialog' | 'sheet';
}

export function BaseModal({
  open,
  onOpenChange,
  title,
  description,
  children,
  className,
  mode = 'dialog',
}: ModalProps) {
  return (
    <BaseDialog.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
          <BaseDialog.Portal keepMounted>
            <BaseDialog.Backdrop
              render={
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.18 }}
                  className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm"
                />
              }
            />
            <BaseDialog.Popup
              render={
                mode === 'sheet' ? (
                  <motion.div
                    initial={{ x: '100%', opacity: 0.7 }}
                    animate={{ x: 0, opacity: 1 }}
                    exit={{ x: '100%', opacity: 0.7 }}
                    transition={{ type: 'spring', stiffness: 360, damping: 34 }}
                    className={cn(
                      'fixed right-0 top-0 z-50 flex h-full w-full max-w-lg flex-col glass-card-strong border-l shadow-2xl',
                      className
                    )}
                  />
                ) : (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.94, y: 12 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.96, y: 8 }}
                    transition={{ type: 'spring', stiffness: 400, damping: 30 }}
                    className={cn(
                      'fixed left-1/2 top-1/2 z-50 w-[92vw] max-w-xl -translate-x-1/2 -translate-y-1/2 rounded-2xl glass-card-strong p-6 shadow-2xl max-h-[88vh] overflow-y-auto',
                      className
                    )}
                  />
                )
              }
            >
              <div
                className={cn(
                  'flex items-start justify-between gap-4',
                  mode === 'sheet' ? 'border-b border-[var(--border-subtle)] px-6 py-5' : 'mb-5'
                )}
              >
                <div>
                  <BaseDialog.Title className="text-base font-semibold text-[var(--text-primary)]">
                    {title}
                  </BaseDialog.Title>
                  {description && (
                    <BaseDialog.Description className="mt-1 text-xs text-[var(--text-muted)]">
                      {description}
                    </BaseDialog.Description>
                  )}
                </div>
                <BaseDialog.Close className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] transition-colors cursor-pointer">
                  <X className="h-4 w-4" />
                </BaseDialog.Close>
              </div>
              <div className={cn(mode === 'sheet' && 'flex-1 overflow-y-auto px-6 py-5')}>
                {children}
              </div>
            </BaseDialog.Popup>
          </BaseDialog.Portal>
        )}
      </AnimatePresence>
    </BaseDialog.Root>
  );
}
