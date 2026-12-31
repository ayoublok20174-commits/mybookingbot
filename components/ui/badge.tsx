import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';
const variants = cva('inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold',
  { variants: { variant: {
    default: 'border-transparent bg-brand-600 text-white',
    secondary: 'border-transparent bg-slate-100 text-slate-700',
    outline: 'border-slate-300 text-slate-700',
    success: 'border-transparent bg-emerald-100 text-emerald-800',
    warning: 'border-transparent bg-amber-100 text-amber-800',
    destructive: 'border-transparent bg-red-100 text-red-800',
    info: 'border-transparent bg-sky-100 text-sky-800',
  } }, defaultVariants: { variant: 'default' } });
export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof variants> {}
export function Badge({ className, variant, ...p }: BadgeProps) { return <span className={cn(variants({ variant }), className)} {...p} />; }
