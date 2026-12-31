'use client';
import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';
const variants = cva('inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0',
  { variants: {
      variant: { default: 'bg-brand-600 text-white hover:bg-brand-700', secondary: 'bg-slate-100 text-slate-900 hover:bg-slate-200', outline: 'border border-slate-300 bg-white hover:bg-slate-50 text-slate-900', ghost: 'hover:bg-slate-100 text-slate-700', destructive: 'bg-red-600 text-white hover:bg-red-700', link: 'text-brand-700 underline-offset-4 hover:underline' },
      size: { default: 'h-10 px-4 py-2', sm: 'h-8 rounded-md px-3 text-xs', lg: 'h-11 rounded-md px-8', icon: 'h-9 w-9' } },
    defaultVariants: { variant: 'default', size: 'default' } });
export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof variants> {}
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(({ className, variant, size, type = 'button', ...p }, ref) =>
  <button type={type} className={cn(variants({ variant, size }), className)} ref={ref} {...p} />);
Button.displayName = 'Button';
export { variants as buttonVariants };
