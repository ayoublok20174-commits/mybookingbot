'use client';
import * as React from 'react';
import { Download, Search } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Empty, ErrorBanner, Loading, PageHeader } from '@/components/shared';
import { useLanguage } from '@/lib/i18n';
import { api, asList } from '@/lib/api-client';
import { fmtDate } from '@/lib/utils';

export default function ContactsPage() {
  const { t, lang } = useLanguage();
  const [rows, setRows] = React.useState<any[]>([]); const [error, setError] = React.useState<unknown>(null); const [loading, setLoading] = React.useState(true);
  const [q, setQ] = React.useState(''); const [tag, setTag] = React.useState(''); const [msg, setMsg] = React.useState('');
  const [edits, setEdits] = React.useState<Record<string, { notes: string; tags: string }>>({});
  const load = React.useCallback(() => { setLoading(true); setError(null);
    const params = new URLSearchParams(); if (q) params.set('q', q); if (tag) params.set('tag', tag);
    api<any>(`/api/contacts${params.size ? `?${params}` : ''}`).then((d) => setRows(asList(d, 'contacts'))).catch(setError).finally(() => setLoading(false));
  }, [q, tag]);
  React.useEffect(() => { const id = setTimeout(load, 300); return () => clearTimeout(id); }, [load]);
  async function save(c: any) {
    const e = edits[c.id] ?? { notes: c.notes ?? '', tags: c.tags ?? '' };
    try { await api(`/api/contacts/${c.id}`, { method: 'PATCH', json: e }); setMsg(t('saved')); load(); }
    catch (err) { setMsg(err instanceof Error ? err.message : t('error')); }
  }
  return (
    <>
      <PageHeader title={t('contacts')} subtitle={t('contactsSub')}>
        <a href="/api/contacts/export" className={buttonVariants({ variant: 'outline' })}><Download className="size-4" />{t('exportCsv')}</a>
      </PageHeader>
      <div className="mb-4 flex flex-wrap gap-2">
        <div className="relative min-w-56 flex-1"><Search className="absolute start-3 top-2.5 size-4 text-slate-400" />
          <Input className="ps-9" placeholder={t('search')} value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <Input className="w-48" placeholder={t('filterTag')} value={tag} onChange={(e) => setTag(e.target.value)} />
      </div>
      {msg && <p className="mb-4 rounded-md bg-brand-50 p-3 text-sm text-brand-700">{msg}</p>}
      {loading ? <Loading /> : error ? <ErrorBanner error={error} onRetry={load} /> : rows.length === 0 ? <Empty text={q || tag ? t('empty') : t('emptyContacts')} actionHref="/dashboard/simulator" actionLabel={t('testNow')} /> : (
        <Card><CardContent className="p-0"><Table>
          <TableHeader><TableRow><TableHead>{t('customer')}</TableHead><TableHead>{t('language')}</TableHead><TableHead>{t('source')}</TableHead>
            <TableHead>{t('firstMessage')}</TableHead><TableHead>{t('tags')}</TableHead><TableHead>{t('notes')}</TableHead><TableHead>{t('actions')}</TableHead></TableRow></TableHeader>
          <TableBody>{rows.map((c) => {
            const e = edits[c.id] ?? { notes: c.notes ?? '', tags: c.tags ?? '' };
            return <TableRow key={c.id}>
              <TableCell><b>{c.name || '—'}</b><span className="block text-xs text-slate-500">{c.phone} · {fmtDate(c.createdAt, lang)}</span></TableCell>
              <TableCell>{c.language && <Badge variant="secondary">{c.language}</Badge>}</TableCell>
              <TableCell>{c.source ?? 'whatsapp'}</TableCell>
              <TableCell className="max-w-44 truncate" dir="auto">{c.firstMessage || '—'}</TableCell>
              <TableCell><Input className="h-8 w-40" value={e.tags} placeholder="vip, new" onChange={(ev) => setEdits({ ...edits, [c.id]: { ...e, tags: ev.target.value } })} /></TableCell>
              <TableCell><Input className="h-8 w-48" value={e.notes} onChange={(ev) => setEdits({ ...edits, [c.id]: { ...e, notes: ev.target.value } })} /></TableCell>
              <TableCell><Button size="sm" onClick={() => save(c)}>{t('save')}</Button></TableCell>
            </TableRow>;
          })}</TableBody></Table></CardContent></Card>
      )}
    </>
  );
}
