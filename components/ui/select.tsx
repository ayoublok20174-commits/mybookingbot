import * as React from 'react';
import { cn } from '@/lib/utils';
/** Native <select> styled like shadcn (no Radix dependency). */
export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(({ className, children, ...p }, ref) =>
  <select ref={ref} className={cn('flex h-10 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50', className)} {...p}>{children}</select>);
Select.displayName = 'Select';
