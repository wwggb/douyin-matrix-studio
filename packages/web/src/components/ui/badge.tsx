import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors',
  {
    variants: {
      variant: {
        default: 'border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-primary)]',
        success: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-500 dark:text-emerald-400',
        warning: 'border-amber-500/25 bg-amber-500/10 text-amber-600 dark:text-amber-400',
        danger: 'border-rose-500/25 bg-rose-500/10 text-rose-600 dark:text-rose-400',
        neutral: 'border-[var(--border-subtle)] bg-transparent text-[var(--text-muted)]',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
