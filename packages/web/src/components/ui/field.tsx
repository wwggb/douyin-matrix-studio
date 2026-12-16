import * as React from 'react';
import { cn } from '@/lib/utils';

/**
 * 参考 shadcn/ui Base UI 规范的 Field 布局原语 (Field, FieldLabel, FieldDescription, FieldError)
 * 对齐 https://ui.shadcn.com/docs/components/base/textarea
 */
export function Field({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div data-slot="field" className={cn('grid gap-2', className)} {...props} />;
}

export function FieldLabel({
  className,
  ...props
}: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return (
    <label
      data-slot="field-label"
      className={cn(
        'text-xs font-medium leading-none text-[var(--text-secondary)] peer-disabled:cursor-not-allowed peer-disabled:opacity-60',
        className
      )}
      {...props}
    />
  );
}

export function FieldDescription({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>) {
  return (
    <p
      data-slot="field-description"
      className={cn('text-xs text-[var(--text-muted)] leading-relaxed', className)}
      {...props}
    />
  );
}

export function FieldError({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>) {
  return (
    <p
      data-slot="field-error"
      className={cn('text-xs font-medium text-rose-400', className)}
      {...props}
    />
  );
}
