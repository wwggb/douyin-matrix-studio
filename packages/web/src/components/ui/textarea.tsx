import * as React from 'react';
import { cn } from '@/lib/utils';

/**
 * 严格遵循 https://ui.shadcn.com/docs/components/base/textarea 风格与交互细节
 */
export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    data-slot="textarea"
    className={cn(
      'flex min-h-20 w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-[border-color,box-shadow] duration-150 outline-none shadow-2xs resize-y',
      'focus-visible:border-[var(--text-primary)] focus-visible:ring-3 focus-visible:ring-[var(--ring-focus)]',
      'aria-invalid:border-rose-500 aria-invalid:ring-3 aria-invalid:ring-rose-500/20',
      'disabled:cursor-not-allowed disabled:opacity-50',
      className
    )}
    {...props}
  />
));
Textarea.displayName = 'Textarea';
