'use client';
import * as React from 'react';
import Link from 'next/link';
import { CalendarCheck, UserPlus, CalendarClock, HandHelping, Ticket, Banknote, MessagesSquare, CheckCircle2, Circle, ArrowRight } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { buttonVariants } from '@/components/ui/button';
import { Empty, ErrorBanner, KeysExplainer, Loading, PageHeader, StatusBadge } from '@/components/shared';
import { useLanguage, type TKey } from '@/lib/i18n';
import { api, asList } from '@/lib/api-client';
import { cn, fmtDate, fmtMoney } from '@/lib/utils';

export default function OverviewPage() {
  const { t, lang } = useLanguage();
  const [data, setData] = React.useState<any>(null);
  const [store, setStore] = React.useState<any>(null);
  const [health, setHealth] = React.useState<any>(null);
  const [counts, setCounts] = React.useState<{ products: number; kb: number }>({ products: 0, kb: 0 });
  const [error, setError] = React.useState<unknown>(null);
  const [loading, setLoading] = React.useState(true);

  const load = React.useCallback(() => {
    setLoading(true); setError(null);
    // Overview is required; the rest only enrich the checklist, so don't fail the page for them.
    api<any>('/api/overview').then(setData).catch(setError).finally(() => setLoading(false));
    api<any>('/api/settings').then((d) => setStore(d?.store ?? d)).catch(() => {});
    api<any>('/api/health').then(setHealth).catch(() => {});
    api<any>('/api/products').then((d) => setCounts((c) => ({ ...c, products: asList(d, 'products').length }))).catch(() => {});
    api<any>('/api/kb').then((d) => setCounts((c) => ({ ...c, kb: asList(d, 'docs', 'documents', 'kb').length }))).catch(() => {});
  }, []);
  React.useEffect(load, [load]);
  if (loading) return <Loading />;
  if (error) return <><PageHeader title={t('overview')} /><ErrorBanner error={error} onRetry={load} /></>;

  const botOn = Boolean(data?.botOn ?? store?.botOn);
  const whatsappConnected = Boolean(health?.integrations?.whatsapp || store?.whatsappPhoneNumberId);
  const currency = data?.currency ?? store?.currency ?? 'USD';
  const steps: { title: TKey; desc: TKey; done: boolean; href?: string }[] = [
    { title: 'stepStore', desc: 'stepStoreD', done: true },
    { title: 'stepWhatsapp', desc: 'stepWhatsappD', done: whatsappConnected, href: '/dashboard/settings' },
    { title: 'stepDone', desc: 'stepDoneD', done: whatsappConnected, href: '/dashboard/simulator' },
  ];
  const optional: { label: TKey; done: boolean; href: string }[] = [
    { label: 'optProducts', done: counts.products > 0, href: '/dashboard/products' },
    { label: 'optTeach', done: counts.kb > 0, href: '/dashboard/knowledge-base' },
    { label: 'optTest', done: false, href: '/dashboard/simulator' },
  ];
  const stats: { key: TKey; value: React.ReactNode; icon: typeof CalendarCheck }[] = [
    { key: 'totalBookings', value: data?.totalBookings ?? 0, icon: CalendarCheck },
    { key: 'newLeadsToday', value: data?.newLeadsToday ?? 0, icon: UserPlus },
    { key: 'bookingsToday', value: data?.bookingsToday ?? 0, icon: CalendarClock },
    { key: 'pendingHandoffs', value: data?.pendingHandoffs ?? 0, icon: HandHelping },
    { key: 'openTickets', value: data?.openTickets ?? 0, icon: Ticket },
    { key: 'revenue', value: fmtMoney(data?.revenue, currency, lang), icon: Banknote },
    { key: 'conversations', value: data?.conversations ?? 0, icon: MessagesSquare },
  ];
  const used = data?.usage?.serviceMessages ?? 0; const limit = data?.usage?.freeLimit ?? 1000;
  const recentBookings = asList(data?.recentBookings ?? data, 'recentBookings');
  const recentConvs = asList(data?.recentConversations ?? data, 'recentConversations');
  return (
    <>
      <PageHeader title={t('overview')} />

      <div className={cn('mb-4 rounded-xl border p-4', botOn ? 'border-brand-500/40 bg-brand-50' : 'border-amber-200 bg-amber-50')}>
        <p className="text-lg font-bold text-ink">{botOn ? `✅ ${t('botIsOn')}` : `⏸️ ${t('botIsOff')}`}</p>
        <p className="mt-1 text-sm text-slate-600">{botOn ? t('botOnHint') : t('botOffHint')}</p>
        {!whatsappConnected && <p className="mt-1 text-sm text-slate-600">{t('waNotConnected')}</p>}
      </div>

      <Card className="mb-6">
        <CardHeader>
          <CardTitle>{t('whatNext')} — {t('onboardingTitle')}</CardTitle>
          <p className="text-sm text-slate-500">{t('onboardingSub')}</p>
        </CardHeader>
        <CardContent className="space-y-3">
          {steps.map((s) => (
            <div key={s.title} className="flex flex-wrap items-center gap-3 rounded-lg bg-slate-50 p-3">
              {s.done
                ? <CheckCircle2 className="size-6 shrink-0 text-brand-600" aria-label={t('doneLabel')} />
                : <Circle className="size-6 shrink-0 text-slate-300" aria-label={t('todoLabel')} />}
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-ink">{t(s.title)}</p>
                <p className="text-sm text-slate-500">{t(s.desc)}</p>
              </div>
              {s.href && !s.done && (
                <Link href={s.href} className={buttonVariants({ size: 'sm' })}>{t('goThere')}<ArrowRight className="size-4 rtl:rotate-180" /></Link>
              )}
              {s.href && s.done && s.title === 'stepDone' && (
                <Link href={s.href} className={buttonVariants({ size: 'sm', variant: 'outline' })}>{t('testNow')}</Link>
              )}
            </div>
          ))}
          <p className="pt-1 text-sm font-medium text-slate-600">{t('optionalSteps')}:</p>
          <div className="flex flex-wrap gap-2">
            {optional.map((o) => (
              <Link key={o.label} href={o.href}
                className={cn(buttonVariants({ size: 'sm', variant: 'outline' }), o.done && 'border-brand-500 text-brand-700')}>
                {o.done ? '✓ ' : ''}{t(o.label)}
              </Link>
            ))}
          </div>
        </CardContent>
      </Card>

      <div className="mb-6"><KeysExplainer /></div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map(({ key, value, icon: Icon }) => (
          <Card key={key}>
            <CardHeader className="flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium text-slate-500">{t(key)}</CardTitle><Icon className="size-4 text-brand-600" />
            </CardHeader>
            <CardContent><div className="text-2xl font-bold">{value}</div></CardContent>
          </Card>
        ))}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-slate-500">{t('usage')}{data?.usage?.month ? ` · ${data.usage.month}` : ''}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{used}<span className="text-sm font-normal text-slate-500"> / {limit} {t('freeMessages')}</span></div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full bg-brand-500" style={{ width: `${Math.min(100, limit ? (used / limit) * 100 : 0)}%` }} />
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>{t('recentBookings')}</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {recentBookings.length === 0
              ? <Empty text={t('emptyRecentBookings')} actionHref="/dashboard/bookings" actionLabel={t('bookings')} />
              : recentBookings.map((b: any) => (
                <div key={b.id} className="flex items-center justify-between gap-2 text-sm">
                  <span><b>{b.customerName || b.phone || '—'}</b> · {b.service}<span className="block text-slate-500">{b.date} {b.time}</span></span>
                  <StatusBadge status={b.status} />
                </div>
              ))}
            <Link className="inline-block text-sm font-medium text-brand-700 hover:underline" href="/dashboard/bookings">{t('bookings')} →</Link>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>{t('recentConversations')}</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {recentConvs.length === 0
              ? <Empty text={t('emptyRecentConversations')} actionHref="/dashboard/simulator" actionLabel={t('testNow')} />
              : recentConvs.map((item: any) => {
                const c = item.conversation ?? item; const contact = item.contact ?? c.contact ?? {};
                const name = contact.name || contact.phone || c.contactName || c.contactPhone || c.phone || '—';
                return (
                  <div key={c.id} className="flex items-center justify-between gap-2 text-sm">
                    <span><b>{name}</b><span className="block text-slate-500">{fmtDate(c.lastMessageAt ?? c.createdAt, lang)}</span></span>
                    <StatusBadge status={c.botStatus} />
                  </div>
                );
              })}
            <Link className="inline-block text-sm font-medium text-brand-700 hover:underline" href="/dashboard/conversations">{t('conversations')} →</Link>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
