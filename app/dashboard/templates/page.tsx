'use client';
import * as React from 'react';
import { Info } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Empty, ErrorBanner, Loading, PageHeader, StatusBadge } from '@/components/shared';
import { LANGUAGES, languageName, useLanguage } from '@/lib/i18n';
import { api, asList } from '@/lib/api-client';

export default function TemplatesPage() {
  const { t } = useLanguage();
  const [rows, setRows] = React.useState<any[]>([]); const [error, setError] = React.useState<unknown>(null); const [loading, setLoading] = React.useState(true);
  const [form, setForm] = React.useState({ name: '', category: 'UTILITY', language: 'en', body: '' }); const [msg, setMsg] = React.useState('');
  const load = React.useCallback(() => { setLoading(true); setError(null);
    api<any>('/api/templates').then((d) => setRows(asList(d, 'templates'))).catch(setError).finally(() => setLoading(false)); }, []);
  React.useEffect(load, [load]);
  async function create(e: React.FormEvent) {
    e.preventDefault(); setMsg('');
    try { await api('/api/templates', { method: 'POST', json: form }); setForm({ name: '', category: 'UTILITY', language: form.language, body: '' }); load(); }
    catch (err) { setMsg(err instanceof Error ? err.message : t('error')); }
  }
  async function act(id: string, kind: 'submit' | 'delete') {
    if (kind === 'delete' && !window.confirm(t('delete') + '?')) return;
    try {
      if (kind === 'submit') await api(`/api/templates/${id}/submit`, { method: 'POST', json: {} });
      else await api(`/api/templates/${id}`, { method: 'DELETE' });
      load();
    } catch (e) { setMsg(e instanceof Error ? e.message : t('error')); }
  }
  if (loading) return <Loading />;
  return (
    <>
      <PageHeader title={t('templates')} subtitle={t('templatesSub')} />
      <p className="mb-4 flex gap-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><Info className="size-5 shrink-0" />{t('templateNote')}</p>
      {msg && <p className="mb-4 rounded-md bg-red-50 p-3 text-sm text-red-700" role="alert">{msg}</p>}
      {error ? <ErrorBanner error={error} onRetry={load} /> : (
        <div className="space-y-6">
          {rows.length === 0 ? <Empty text={t('emptyTemplates')} /> : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {rows.map((tp) => (
                <Card key={tp.id}><CardContent className="space-y-2 p-4">
                  <div className="flex items-start justify-between gap-2"><b className="break-all">{tp.name}</b><StatusBadge status={tp.status} /></div>
                  <div className="flex gap-1.5"><Badge variant="secondary">{tp.category}</Badge><Badge variant="outline">{tp.language}</Badge></div>
                  <p className="whitespace-pre-wrap rounded-lg bg-slate-50 p-2 text-sm" dir="auto">{tp.body}</p>
                  <div className="flex gap-2">
                    {tp.status !== 'approved' && tp.status !== 'pending' && <Button size="sm" onClick={() => act(tp.id, 'submit')}>{t('submitForApproval')}</Button>}
                    <Button size="sm" variant="destructive" onClick={() => act(tp.id, 'delete')}>{t('delete')}</Button>
                  </div>
                </CardContent></Card>
              ))}
            </div>
          )}
          <Card><CardHeader><CardTitle>{t('addTemplate')}</CardTitle></CardHeader><CardContent>
            <form onSubmit={create} className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5"><Label htmlFor="tp-name">{t('name')} (lowercase_snake_case)</Label>
                <Input id="tp-name" required pattern="[a-z0-9_]+" placeholder="booking_reminder" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
              <div className="space-y-1.5"><Label htmlFor="tp-cat">{t('category')}</Label>
                <Select id="tp-cat" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                  <option>MARKETING</option><option>UTILITY</option><option>AUTHENTICATION</option></Select></div>
              <div className="space-y-1.5"><Label htmlFor="tp-lang">{t('language')}</Label>
                <Select id="tp-lang" value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value })}>
                  {LANGUAGES.map((code) => <option key={code} value={code}>{languageName(code)} ({code})</option>)}</Select>
                <p className="text-xs text-slate-500">{t('templateLangHint')}</p></div>
              <div className="space-y-1.5 sm:col-span-3"><Label htmlFor="tp-body">{t('body')}</Label>
                <Textarea id="tp-body" required placeholder="Hello {{1}}, a reminder about your appointment {{2}}" value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} /></div>
              <Button type="submit" className="w-fit">{t('add')}</Button>
            </form>
          </CardContent></Card>
        </div>
      )}
    </>
  );
}
