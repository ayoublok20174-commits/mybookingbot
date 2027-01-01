'use client';
import * as React from 'react';
import { Check, Info } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { ErrorBanner, Loading, PageHeader } from '@/components/shared';
import { useLanguage } from '@/lib/i18n';
import { api } from '@/lib/api-client';
import { fmtMoney } from '@/lib/utils';

export default function BillingPage() {
  const { t, lang } = useLanguage();
  const [data, setData] = React.useState<any>(null);
  const [error, setError] = React.useState<unknown>(null);
  const [loading, setLoading] = React.useState(true);
  const [msg, setMsg] = React.useState('');
  const load = React.useCallback(() => {
    setLoading(true); setError(null);
    api<any>('/api/billing').then(setData).catch(setError).finally(() => setLoading(false));
  }, []);
  React.useEffect(load, [load]);
  if (loading) return <Loading />;
  const current = String(data?.plan ?? 'starter').toLowerCase();
  // Plan prices are shown in neutral USD regardless of store currency.
  const plans = [
    { id: 'starter', name: 'Starter', price: 9, feats: '1 WhatsApp number · 1 AI agent · WhatsApp automation 24/7 · Bookings & orders · Teach your bot · 500 chats/month' },
    { id: 'growth', name: 'Growth', price: 26, feats: '1 WhatsApp number · AI agent + human handoff · Bookings, orders & reminders · Catalog · Voice notes · 2,000 chats/month' },
    { id: 'pro', name: t('pro'), price: 32, feats: '1 WhatsApp number · Smart human routing · Everything in Growth · Voice & PDF replies · Priority support · 5,000 chats/month' },
  ];
  const used = data?.usage?.serviceMessages ?? 0; const limit = data?.usage?.freeLimit ?? 1000;
  return (
    <>
      <PageHeader title={t('billing')} subtitle={t('pricingNote')} />
      {error ? <ErrorBanner error={error} onRetry={load} /> : (
        <div className="space-y-6">
          <p className="flex gap-2 rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-900">
            <Info className="size-5 shrink-0" />{t('billingNote')}
          </p>
          {msg && <p className="rounded-md bg-brand-50 p-3 text-sm text-brand-700" role="status">{msg}</p>}
          <Card>
            <CardHeader><CardTitle>{t('usage')}{data?.usage?.month ? ` · ${data.usage.month}` : ''}</CardTitle></CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{used}<span className="text-sm font-normal text-slate-500"> / {limit} {t('freeMessages')}</span></div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
                <div className="h-full bg-brand-500" style={{ width: `${Math.min(100, limit ? (used / limit) * 100 : 0)}%` }} />
              </div>
            </CardContent>
          </Card>
          <div className="grid gap-4 sm:grid-cols-3">
            {plans.map((p) => (
              <Card key={p.id} className={current === p.id ? 'border-brand-500 ring-2 ring-brand-100' : ''}>
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <CardTitle>{p.name}</CardTitle>
                    {current === p.id && <Badge>{t('currentPlan')}</Badge>}
                  </div>
                  <div className="pt-2">
                    <span className="text-4xl font-extrabold">{fmtMoney(p.price, 'USD', lang)}</span>{' '}
                    <span className="text-slate-500">{t('perMonth')}</span>
                  </div>
                </CardHeader>
                <CardContent>
                  <ul className="mb-6 space-y-2 text-sm text-slate-600">
                    {p.feats.split('·').map((f) => (
                      <li key={f} className="flex gap-2"><Check className="size-4 shrink-0 text-brand-600" />{f.trim()}</li>
                    ))}
                  </ul>
                  <Button className="w-full" variant={current === p.id ? 'secondary' : 'default'} disabled={current === p.id}
                    onClick={() => setMsg(t('choosePlanNote'))}>
                    {current === p.id ? t('currentPlan') : `${t('choosePlan')} ${p.name}`}
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
