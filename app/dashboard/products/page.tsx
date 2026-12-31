'use client';
import * as React from 'react';
import { Package } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { CurrencySelect, Empty, ErrorBanner, Loading, PageHeader } from '@/components/shared';
import { useLanguage } from '@/lib/i18n';
import { api, asList } from '@/lib/api-client';
import { fmtMoney } from '@/lib/utils';

const BLANK = { name: '', description: '', price: '0', currency: 'USD', sku: '', category: '', imageUrl: '', stock: '0', active: true };
export default function ProductsPage() {
  const { t, lang } = useLanguage();
  const [rows, setRows] = React.useState<any[]>([]);
  const [storeCurrency, setStoreCurrency] = React.useState('USD');
  const [error, setError] = React.useState<unknown>(null);
  const [loading, setLoading] = React.useState(true);
  const [form, setForm] = React.useState({ ...BLANK });
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [msg, setMsg] = React.useState('');
  const formRef = React.useRef<HTMLDivElement>(null);

  const load = React.useCallback(() => {
    setLoading(true); setError(null);
    api<any>('/api/products').then((d) => setRows(asList(d, 'products'))).catch(setError).finally(() => setLoading(false));
    api<any>('/api/settings').then((d) => {
      const cur = (d?.store ?? d)?.currency;
      if (cur) { setStoreCurrency(cur); setForm((f) => (f.currency === 'USD' ? { ...f, currency: cur } : f)); }
    }).catch(() => {});
  }, []);
  React.useEffect(load, [load]);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setMsg('');
    const json = { ...form, price: Number(form.price), stock: Number(form.stock) };
    try {
      if (editingId) await api(`/api/products/${editingId}`, { method: 'PATCH', json });
      else await api('/api/products', { method: 'POST', json });
      setForm({ ...BLANK, currency: storeCurrency }); setEditingId(null); load();
    } catch (err) { setMsg(err instanceof Error ? err.message : t('error')); }
  }
  async function remove(id: string) {
    if (!window.confirm(t('delete') + '?')) return;
    try { await api(`/api/products/${id}`, { method: 'DELETE' }); load(); }
    catch (err) { setMsg(err instanceof Error ? err.message : t('error')); }
  }
  const field = (k: keyof typeof BLANK, label: string, type = 'text') => (
    <div className="space-y-1.5">
      <Label htmlFor={`p-${k}`}>{label}</Label>
      <Input id={`p-${k}`} type={type} min={type === 'number' ? '0' : undefined} step={k === 'price' ? '0.01' : undefined}
        required={k === 'name'} value={String(form[k])} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
    </div>
  );
  if (loading) return <Loading />;
  return (
    <>
      <PageHeader title={t('products')} subtitle={t('optProducts')} />
      {msg && <p className="mb-4 rounded-md bg-red-50 p-3 text-sm text-red-700" role="alert">{msg}</p>}
      {error ? <ErrorBanner error={error} onRetry={load} /> : (
        <div className="space-y-6">
          {rows.length === 0 ? (
            <Empty text={t('emptyProducts')} actionLabel={t('addFirstProduct')}
              onAction={() => formRef.current?.scrollIntoView({ behavior: 'smooth' })} />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {rows.map((p) => (
                <Card key={p.id} className="overflow-hidden">
                  {p.imageUrl
                    ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={p.imageUrl} alt={p.name} className="h-40 w-full object-cover" />
                    : <div className="grid h-40 place-items-center bg-slate-100 text-slate-400"><Package className="size-10" /></div>}
                  <CardContent className="space-y-2 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <b>{p.name}</b>
                      <span className="font-bold text-brand-700">{fmtMoney(p.price, p.currency ?? storeCurrency, lang)}</span>
                    </div>
                    {p.description && <p className="line-clamp-2 text-sm text-slate-600">{p.description}</p>}
                    <div className="flex flex-wrap gap-1.5">
                      {p.category && <Badge variant="secondary">{p.category}</Badge>}
                      <Badge variant={p.stock > 0 ? 'success' : 'destructive'}>{t('stock')}: {p.stock ?? 0}</Badge>
                      {!p.active && <Badge variant="outline">{t('inactive')}</Badge>}
                    </div>
                    <div className="flex gap-2 pt-1">
                      <Button size="sm" variant="outline" onClick={() => {
                        setEditingId(p.id);
                        setForm({
                          name: p.name ?? '', description: p.description ?? '', price: String(p.price ?? 0),
                          currency: p.currency ?? storeCurrency, sku: p.sku ?? '', category: p.category ?? '',
                          imageUrl: p.imageUrl ?? '', stock: String(p.stock ?? 0), active: Boolean(p.active),
                        });
                        formRef.current?.scrollIntoView({ behavior: 'smooth' });
                      }}>{t('edit')}</Button>
                      <Button size="sm" variant="destructive" onClick={() => remove(p.id)}>{t('delete')}</Button>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
          <div ref={formRef}>
            <Card>
              <CardHeader><CardTitle>{editingId ? t('editProduct') : t('addProduct')}</CardTitle></CardHeader>
              <CardContent>
                <form onSubmit={submit} className="grid gap-3 sm:grid-cols-3">
                  {field('name', t('name'))}{field('price', t('price'), 'number')}
                  <div className="space-y-1.5">
                    <Label htmlFor="p-currency">{t('currency')}</Label>
                    <CurrencySelect id="p-currency" value={form.currency} onChange={(v) => setForm({ ...form, currency: v })} />
                  </div>
                  {field('category', t('category'))}{field('stock', t('stock'), 'number')}{field('sku', t('sku'))}
                  <div className="sm:col-span-3">{field('imageUrl', t('imageUrl'), 'url')}</div>
                  <div className="space-y-1.5 sm:col-span-3">
                    <Label htmlFor="p-desc">{t('description')}</Label>
                    <Textarea id="p-desc" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
                  </div>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />{t('active')}
                  </label>
                  <div className="flex gap-2 sm:col-span-3">
                    <Button type="submit">{editingId ? t('save') : t('add')}</Button>
                    {editingId && (
                      <Button variant="outline" onClick={() => { setEditingId(null); setForm({ ...BLANK, currency: storeCurrency }); }}>{t('cancel')}</Button>
                    )}
                  </div>
                </form>
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </>
  );
}
