'use client';
import * as React from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Empty, ErrorBanner, Loading, PageHeader, StatusBadge } from '@/components/shared';
import { useLanguage } from '@/lib/i18n';
import { api, asList } from '@/lib/api-client';
import { fmtDate, fmtMoney } from '@/lib/utils';

const STATUSES = ['new', 'paid', 'preparing', 'shipped', 'done', 'delivered', 'cancelled'] as const;
function itemsText(o: any): string {
  let items = o.items ?? o.itemsJson ?? [];
  if (typeof items === 'string') { try { items = JSON.parse(items); } catch { return items; } }
  if (!Array.isArray(items)) return '—';
  return items.map((i: any) => `${i.name ?? i.productId ?? '?'} ×${i.qty ?? i.quantity ?? 1}`).join(', ') || '—';
}
export default function OrdersPage() {
  const { t, lang } = useLanguage();
  const [rows, setRows] = React.useState<any[]>([]); const [error, setError] = React.useState<unknown>(null); const [loading, setLoading] = React.useState(true); const [msg, setMsg] = React.useState('');
  const load = React.useCallback(() => { setLoading(true); setError(null);
    api<any>('/api/orders').then((d) => setRows(asList(d, 'orders'))).catch(setError).finally(() => setLoading(false)); }, []);
  React.useEffect(load, [load]);
  async function setStatus(id: string, status: string) {
    setMsg('');
    try { await api(`/api/orders/${id}`, { method: 'PATCH', json: { status } }); load(); }
    catch (e) { setMsg(e instanceof Error ? e.message : t('error')); }
  }
  if (loading) return <Loading />;
  return (
    <>
      <PageHeader title={t('orders')} />
      {msg && <p className="mb-4 rounded-md bg-red-50 p-3 text-sm text-red-700" role="alert">{msg}</p>}
      {error ? <ErrorBanner error={error} onRetry={load} /> : rows.length === 0 ? <Empty text={t('emptyOrders')} actionHref="/dashboard/products" actionLabel={t('addFirstProduct')} /> : (
        <Card><CardContent className="p-0"><Table>
          <TableHeader><TableRow><TableHead>{t('created')}</TableHead><TableHead>{t('items')}</TableHead><TableHead>{t('total')}</TableHead>
            <TableHead>{t('fulfillment')}</TableHead><TableHead>{t('address')}</TableHead><TableHead>{t('status')}</TableHead><TableHead>{t('actions')}</TableHead></TableRow></TableHeader>
          <TableBody>{rows.map((o) => (
            <TableRow key={o.id}>
              <TableCell className="whitespace-nowrap text-xs">{fmtDate(o.createdAt, lang)}</TableCell>
              <TableCell>{itemsText(o)}{o.notes && <span className="block text-xs text-slate-500">{o.notes}</span>}</TableCell>
              <TableCell className="font-semibold">{fmtMoney(o.total, o.currency ?? 'USD', lang)}</TableCell>
              <TableCell>{o.fulfillment === 'pickup' ? t('pickup') : t('delivery')}</TableCell>
              <TableCell className="max-w-48 truncate">{o.address || '—'}</TableCell>
              <TableCell><StatusBadge status={o.status} /></TableCell>
              <TableCell><Select className="h-8 w-36" value={o.status} onChange={(e) => setStatus(o.id, e.target.value)} aria-label={t('status')}>
                {STATUSES.map((s) => <option key={s} value={s}>{t(s)}</option>)}
              </Select></TableCell>
            </TableRow>))}
          </TableBody></Table></CardContent></Card>
      )}
    </>
  );
}
