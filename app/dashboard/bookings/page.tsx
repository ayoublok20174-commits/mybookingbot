'use client';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Empty, ErrorBanner, Loading, PageHeader, StatusBadge } from '@/components/shared';
import { useLanguage } from '@/lib/i18n';
import { api, asList, ApiError } from '@/lib/api-client';

export default function BookingsPage() {
  const { t } = useLanguage();
  const [rows, setRows] = React.useState<any[]>([]); const [error, setError] = React.useState<unknown>(null); const [loading, setLoading] = React.useState(true);
  const [msg, setMsg] = React.useState(''); const [form, setForm] = React.useState({ service: '', date: '', time: '', customerName: '', phone: '', notes: '' });
  const [resched, setResched] = React.useState<Record<string, { date: string; time: string }>>({});
  const load = React.useCallback(() => { setLoading(true); setError(null);
    api<any>('/api/bookings').then((d) => setRows(asList(d, 'bookings'))).catch(setError).finally(() => setLoading(false)); }, []);
  React.useEffect(load, [load]);
  async function patch(id: string, json: Record<string, unknown>) {
    setMsg('');
    try { await api(`/api/bookings/${id}`, { method: 'PATCH', json }); load(); }
    catch (e) { setMsg(e instanceof ApiError && e.code.includes('SLOT_TAKEN') ? t('slotTaken') : e instanceof Error ? e.message : t('error')); }
  }
  async function add(e: React.FormEvent) {
    e.preventDefault(); setMsg('');
    try { await api('/api/bookings', { method: 'POST', json: form }); setForm({ service: '', date: '', time: '', customerName: '', phone: '', notes: '' }); load(); }
    catch (err) { setMsg(err instanceof ApiError && err.code.includes('SLOT_TAKEN') ? t('slotTaken') : err instanceof Error ? err.message : t('error')); }
  }
  if (loading) return <Loading />;
  return (
    <>
      <PageHeader title={t('bookings')} />
      {msg && <p className="mb-4 rounded-md bg-amber-50 p-3 text-sm text-amber-800" role="alert">{msg}</p>}
      {error ? <ErrorBanner error={error} onRetry={load} /> : (
        <div className="space-y-6">
          <Card><CardContent className="p-0">
            {rows.length === 0 ? <div className="p-6"><Empty text={t('emptyBookings')} /></div> : (
              <Table><TableHeader><TableRow>
                <TableHead>{t('customer')}</TableHead><TableHead>{t('service')}</TableHead><TableHead>{t('date')}</TableHead><TableHead>{t('time')}</TableHead><TableHead>{t('status')}</TableHead><TableHead>{t('actions')}</TableHead>
              </TableRow></TableHeader><TableBody>
                {rows.map((b) => (
                  <TableRow key={b.id}>
                    <TableCell><b>{b.customerName || '—'}</b><span className="block text-xs text-slate-500">{b.phone}</span></TableCell>
                    <TableCell>{b.service}</TableCell><TableCell>{b.date}</TableCell><TableCell>{b.time}</TableCell>
                    <TableCell><StatusBadge status={b.status} /></TableCell>
                    <TableCell><div className="flex flex-wrap items-center gap-1.5">
                      {b.status === 'pending' && <><Button size="sm" onClick={() => patch(b.id, { status: 'confirmed' })}>{t('confirm')}</Button>
                        <Button size="sm" variant="destructive" onClick={() => patch(b.id, { status: 'rejected' })}>{t('reject')}</Button></>}
                      {b.status === 'confirmed' && <Button size="sm" onClick={() => patch(b.id, { status: 'completed' })}>{t('complete')}</Button>}
                      {!['cancelled', 'completed', 'rejected'].includes(b.status) && <Button size="sm" variant="outline" onClick={() => patch(b.id, { status: 'cancelled' })}>{t('cancel')}</Button>}
                      <Input type="date" className="h-8 w-36" value={resched[b.id]?.date ?? b.date} onChange={(e) => setResched((r) => ({ ...r, [b.id]: { date: e.target.value, time: r[b.id]?.time ?? b.time } }))} />
                      <Input type="time" className="h-8 w-28" value={resched[b.id]?.time ?? b.time} onChange={(e) => setResched((r) => ({ ...r, [b.id]: { date: r[b.id]?.date ?? b.date, time: e.target.value } }))} />
                      <Button size="sm" variant="secondary" onClick={() => patch(b.id, { date: resched[b.id]?.date ?? b.date, time: resched[b.id]?.time ?? b.time })}>{t('reschedule')}</Button>
                    </div></TableCell>
                  </TableRow>
                ))}
              </TableBody></Table>)}
          </CardContent></Card>
          <Card><CardHeader><CardTitle>{t('addBooking')}</CardTitle></CardHeader><CardContent>
            <form onSubmit={add} className="grid gap-3 sm:grid-cols-3">
              {([['customerName', t('customer'), 'text'], ['phone', t('phone'), 'tel'], ['service', t('service'), 'text'], ['date', t('date'), 'date'], ['time', t('time'), 'time'], ['notes', t('notes'), 'text']] as const).map(([k, label, type]) => (
                <div key={k} className="space-y-1.5"><Label htmlFor={k}>{label}</Label>
                  <Input id={k} type={type} required={k !== 'notes'} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} /></div>
              ))}
              <Button type="submit" className="sm:col-span-3 sm:w-fit">{t('add')}</Button>
            </form>
          </CardContent></Card>
        </div>
      )}
    </>
  );
}
