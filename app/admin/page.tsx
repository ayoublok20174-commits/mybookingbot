'use client';
import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { LogOut, MessageCircle, ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Empty, ErrorBanner, LangToggle, Loading, PageHeader } from '@/components/shared';
import { useLanguage } from '@/lib/i18n';
import { api, asList } from '@/lib/api-client';
import { countryName, fmtDate } from '@/lib/utils';

export default function AdminPage() {
  const { t, lang } = useLanguage(); const router = useRouter();
  const [status, setStatus] = React.useState<'loading'|'authenticated'|'unauthenticated'>('loading');
  const role: string = 'owner';
  React.useEffect(() => { supabase.auth.getSession().then(({ data }) => setStatus(data.session ? 'authenticated' : 'unauthenticated')); }, []);
  const [rows, setRows] = React.useState<any[]>([]); const [error, setError] = React.useState<unknown>(null); const [loading, setLoading] = React.useState(true); const [msg, setMsg] = React.useState('');
  React.useEffect(() => { if (status === 'unauthenticated') router.replace('/login'); }, [status, router]);
  const load = React.useCallback(() => { setLoading(true); setError(null);
    api<any>('/api/admin/stores').then((d) => setRows(asList(d, 'stores'))).catch(setError).finally(() => setLoading(false)); }, []);
  React.useEffect(() => { if (status === 'authenticated' && role === 'super_admin') load(); else if (status === 'authenticated') setLoading(false); }, [status, role, load]);
  async function setPlan(id: string, plan: string) {
    setMsg('');
    try { await api(`/api/admin/stores/${id}`, { method: 'PATCH', json: { plan } }); setMsg(t('saved')); load(); }
    catch (e) { setMsg(e instanceof Error ? e.message : t('error')); }
  }
  if (status === 'loading' || status === 'unauthenticated') return <Loading />;
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3">
        <Link href="/" className="flex items-center gap-2 font-bold text-ink">
          <span className="grid size-9 place-items-center rounded-full bg-brand-600 text-white"><MessageCircle className="size-5" /></span>
          {t('appName')} · {t('admin')}</Link>
        <div className="flex items-center gap-2"><LangToggle />
          <Button variant="ghost" onClick={async () => { await supabase.auth.signOut(); router.push('/'); }}><LogOut />{t('logout')}</Button></div>
      </header>
      <main className="mx-auto max-w-7xl p-4 sm:p-6">
        <PageHeader title={t('allStores')} />
        {role !== 'super_admin' ? (
          <div className="flex items-center gap-3 rounded-xl border border-red-200 bg-red-50 p-6 text-red-800" role="alert">
            <ShieldAlert className="size-6" />{t('forbidden')}</div>
        ) : loading ? <Loading /> : error ? <ErrorBanner error={error} onRetry={load} /> : (
          <>
            {msg && <p className="mb-4 rounded-md bg-brand-50 p-3 text-sm text-brand-700">{msg}</p>}
            {rows.length === 0 ? <Empty text={t('emptyAdmin')} /> : (
              <Card><CardContent className="p-0"><Table>
                <TableHeader><TableRow><TableHead>{t('storeName')}</TableHead><TableHead>{t('country')}</TableHead><TableHead>{t('currency')}</TableHead>
                  <TableHead>{t('plan')}</TableHead><TableHead>{t('bookings')}</TableHead><TableHead>{t('leads')}</TableHead>
                  <TableHead>{t('conversations')}</TableHead><TableHead>{t('created')}</TableHead></TableRow></TableHeader>
                <TableBody>{rows.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell><b>{s.name}</b><span className="block max-w-44 truncate text-xs text-slate-500">{s.id}</span></TableCell>
                    <TableCell>{countryName(s.country, lang)}</TableCell><TableCell>{s.currency}</TableCell>
                    <TableCell><Select className="h-8 w-32" value={String(s.plan ?? 'starter').toLowerCase()} onChange={(e) => setPlan(s.id, e.target.value)} aria-label={t('plan')}>
                      <option value="starter">{t('starter')}</option><option value="pro">{t('pro')}</option></Select></TableCell>
                    <TableCell>{s.bookings ?? 0}</TableCell><TableCell>{s.leads ?? 0}</TableCell><TableCell>{s.conversations ?? 0}</TableCell>
                    <TableCell className="whitespace-nowrap text-xs">{fmtDate(s.createdAt, lang)}</TableCell>
                  </TableRow>))}
                </TableBody></Table></CardContent></Card>
            )}
          </>
        )}
      </main>
    </div>
  );
}
