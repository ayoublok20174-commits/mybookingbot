'use client';
import * as React from 'react';
import Link from 'next/link';
import { AlertTriangle, ExternalLink, Globe, KeyRound, Loader2 } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select } from '@/components/ui/select';
import { LANGUAGES, languageName, useLanguage } from '@/lib/i18n';
import { isApiDown } from '@/lib/api-client';
import { allCountries, allCurrencies, allTimeZones, cn, currencyName } from '@/lib/utils';

/** Language selector with many languages, shown in their own native names. */
export function LanguageSelector({ className = '' }: { className?: string }) {
  const { lang, setLang, t } = useLanguage();
  const options = React.useMemo(
    () => LANGUAGES.map((code) => ({ code, label: languageName(code) })).sort((a, b) =>
      a.code === 'en' ? -1 : b.code === 'en' ? 1 : a.label.localeCompare(b.label)),
    [],
  );
  return (
    <label className={cn('inline-flex items-center gap-1.5', className)}>
      <Globe className="size-4 shrink-0 text-slate-500" aria-hidden />
      <span className="sr-only">{t('language')}</span>
      <Select aria-label={t('language')} value={lang} onChange={(e) => setLang(e.target.value)}
        className="h-9 w-auto max-w-[11rem] border-slate-200 py-1 text-sm">
        {options.map((o) => <option key={o.code} value={o.code}>{o.label}</option>)}
      </Select>
    </label>
  );
}
/** Backwards-compatible name. */
export const LangToggle = LanguageSelector;

export function Loading() {
  const { t } = useLanguage();
  return <div className="flex items-center gap-2 p-8 text-slate-500"><Loader2 className="animate-spin" />{t('loading')}</div>;
}

/** Friendly empty state: explains what will appear here and offers the next step. */
export function Empty({ text, actionHref, actionLabel, onAction }: {
  text?: string; actionHref?: string; actionLabel?: string; onAction?: () => void;
}) {
  const { t } = useLanguage();
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
      <p className="mx-auto max-w-md text-slate-600">{text ?? t('empty')}</p>
      {actionHref && actionLabel && (
        <Link href={actionHref} className={cn(buttonVariants({ size: 'sm' }), 'mt-4')}>{actionLabel}</Link>
      )}
      {onAction && actionLabel && <Button size="sm" className="mt-4" onClick={onAction}>{actionLabel}</Button>}
    </div>
  );
}

export function ErrorBanner({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t } = useLanguage();
  const msg = isApiDown(error) ? t('apiDown') : `${t('error')} ${error instanceof Error ? error.message : ''}`;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800" role="alert">
      <AlertTriangle className="size-5 shrink-0" /><span className="flex-1">{msg}</span>
      {onRetry && <Button size="sm" variant="outline" onClick={onRetry}>{t('retry')}</Button>}
    </div>
  );
}

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold text-ink">{title}</h1>
        {subtitle && <p className="mt-1 max-w-2xl text-sm text-slate-500">{subtitle}</p>}
      </div>
      <div className="flex gap-2">{children}</div>
    </div>
  );
}

const STATUS_VARIANT: Record<string, 'success' | 'warning' | 'destructive' | 'info' | 'secondary'> = {
  confirmed: 'success', completed: 'success', paid: 'success', delivered: 'success', done: 'success', approved: 'success', ready: 'success', bot: 'success', open: 'warning',
  pending: 'warning', new: 'info', preparing: 'info', shipped: 'info', processing: 'warning', human: 'info', handoff_pending: 'warning', in_progress: 'info',
  rejected: 'destructive', cancelled: 'destructive', error: 'destructive', draft: 'secondary', resolved: 'success', closed: 'secondary',
};
export function StatusBadge({ status }: { status?: string | null }) {
  const { t } = useLanguage();
  const s = String(status ?? '—');
  const label = (t as (k: string) => string)(s) !== s ? (t as (k: string) => string)(s) : s.replace(/_/g, ' ');
  return <Badge variant={STATUS_VARIANT[s] ?? 'secondary'}>{label}</Badge>;
}

/** Plain-English explainer: what keys are (and are not) needed. */
export function KeysExplainer() {
  const { t } = useLanguage();
  const link = 'inline-flex items-center gap-0.5 font-medium text-brand-700 hover:underline';
  return (
    <div className="rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-950">
      <h2 className="mb-2 flex items-center gap-2 font-semibold"><KeyRound className="size-4" />{t('keysTitle')}</h2>
      <ul className="list-disc space-y-1.5 ps-5">
        <li>{t('keysDemo')}</li>
        <li>{t('keysMeta')}{' '}
          <a className={link} href="https://developers.facebook.com" target="_blank" rel="noreferrer">developers.facebook.com<ExternalLink className="size-3" /></a></li>
        <li>{t('keysGemini')}{' '}
          <a className={link} href="https://aistudio.google.com" target="_blank" rel="noreferrer">aistudio.google.com<ExternalLink className="size-3" /></a></li>
        <li>{t('keysOpenai')}{' '}
          <a className={link} href="https://platform.openai.com" target="_blank" rel="noreferrer">platform.openai.com<ExternalLink className="size-3" /></a></li>
      </ul>
      <p className="mt-2 text-sky-900">{t('keysNote')}</p>
    </div>
  );
}

/* ---- Full-list pickers (all countries / currencies / timezones) ---- */
interface PickerProps { id?: string; value: string; onChange: (v: string) => void; className?: string; 'aria-label'?: string }

export function CountrySelect({ id, value, onChange, className, 'aria-label': ariaLabel }: PickerProps) {
  const { lang } = useLanguage();
  const options = React.useMemo(() => allCountries(lang), [lang]);
  const has = options.some((c) => c.code === value);
  return (
    <Select id={id} aria-label={ariaLabel} className={className} value={value} onChange={(e) => onChange(e.target.value)}>
      {!has && value && <option value={value}>{value}</option>}
      {options.map((c) => <option key={c.code} value={c.code}>{c.name} ({c.code})</option>)}
    </Select>
  );
}

export function CurrencySelect({ id, value, onChange, className, 'aria-label': ariaLabel }: PickerProps) {
  const { lang } = useLanguage();
  const options = React.useMemo(() => allCurrencies(), []);
  const has = options.includes(value);
  return (
    <Select id={id} aria-label={ariaLabel} className={className} value={value} onChange={(e) => onChange(e.target.value)}>
      {!has && value && <option value={value}>{value}</option>}
      {options.map((c) => <option key={c} value={c}>{c} — {currencyName(c, lang)}</option>)}
    </Select>
  );
}

export function TimeZoneSelect({ id, value, onChange, className, 'aria-label': ariaLabel }: PickerProps) {
  const options = React.useMemo(() => allTimeZones(), []);
  const has = options.includes(value);
  return (
    <Select id={id} aria-label={ariaLabel} className={className} value={value} onChange={(e) => onChange(e.target.value)}>
      {!has && value && <option value={value}>{value}</option>}
      {options.map((z) => <option key={z} value={z}>{z.replace(/_/g, ' ')}</option>)}
    </Select>
  );
}

/** Small data-fetch hook state helper types */
export interface FetchState<T> { data: T | null; error: unknown; loading: boolean; reload: () => void; }
