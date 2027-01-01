'use client';
import * as React from 'react';
import { FileUp, Info } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Empty, ErrorBanner, Loading, PageHeader, StatusBadge } from '@/components/shared';
import { useLanguage } from '@/lib/i18n';
import { api, apiForm, asList } from '@/lib/api-client';
import { fmtDate } from '@/lib/utils';

export default function KnowledgeBasePage() {
  const { t, lang } = useLanguage();
  const [rows, setRows] = React.useState<any[]>([]); const [error, setError] = React.useState<unknown>(null); const [loading, setLoading] = React.useState(true);
  const [title, setTitle] = React.useState(''); const [content, setContent] = React.useState(''); const [msg, setMsg] = React.useState(''); const [busy, setBusy] = React.useState(false);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const [media, setMedia] = React.useState<any[]>([]); const [trigger, setTrigger] = React.useState('');
  const mediaRef = React.useRef<HTMLInputElement>(null);
  const loadMedia = React.useCallback(() => { api<any>('/api/media-replies').then((d) => setMedia(asList(d, 'items'))).catch(() => {}); }, []);
  React.useEffect(loadMedia, [loadMedia]);
  async function uploadMedia(file: File) {
    if (!trigger.trim()) { setMsg('Write trigger words first, e.g. price list, catalogue, menu'); return; }
    setBusy(true); setMsg('');
    const form = new FormData(); form.append('file', file); form.append('trigger', trigger.trim());
    try { await apiForm('/api/media-replies', form); setTrigger(''); loadMedia(); }
    catch (e) { setMsg(e instanceof Error ? e.message : t('error')); }
    finally { setBusy(false); if (mediaRef.current) mediaRef.current.value = ''; }
  }
  const load = React.useCallback(() => { setLoading(true); setError(null);
    api<any>('/api/kb').then((d) => setRows(asList(d, 'docs', 'documents', 'kb'))).catch(setError).finally(() => setLoading(false)); }, []);
  React.useEffect(load, [load]);
  async function upload(file: File) {
    setBusy(true); setMsg('');
    const form = new FormData(); form.append('file', file); if (title) form.append('title', title);
    try { await apiForm('/api/kb', form); setTitle(''); load(); }
    catch (e) { setMsg(e instanceof Error ? e.message : t('error')); }
    finally { setBusy(false); if (fileRef.current) fileRef.current.value = ''; }
  }
  async function paste(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setMsg('');
    try { await api('/api/kb', { method: 'POST', json: { title, content } }); setTitle(''); setContent(''); load(); }
    catch (err) { setMsg(err instanceof Error ? err.message : t('error')); }
    finally { setBusy(false); }
  }
  async function remove(id: string) {
    if (!window.confirm(t('delete') + '?')) return;
    try { await api(`/api/kb/${id}`, { method: 'DELETE' }); load(); }
    catch (e) { setMsg(e instanceof Error ? e.message : t('error')); }
  }
  if (loading) return <Loading />;
  return (
    <>
      <PageHeader title={t('knowledgeBase')} subtitle={t('knowledgeBaseSub')} />
      <p className="mb-4 flex gap-2 rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-900"><Info className="size-5 shrink-0" />{t('kbNote')}</p>
      {msg && <p className="mb-4 rounded-md bg-red-50 p-3 text-sm text-red-700" role="alert">{msg}</p>}
      {error ? <ErrorBanner error={error} onRetry={load} /> : (
        <div className="space-y-6">
          {rows.length === 0 ? <Empty text={t('emptyKb')} /> : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {rows.map((d) => (
                <Card key={d.id}><CardContent className="space-y-2 p-4">
                  <div className="flex items-start justify-between gap-2"><b className="break-words">{d.title}</b><StatusBadge status={d.status} /></div>
                  <div className="flex flex-wrap gap-1.5">
                    <Badge variant="secondary">{d.sourceType ?? 'paste'}</Badge>
                    <Badge variant="outline">{d.chunkCount ?? 0} {t('chunks')}</Badge>
                  </div>
                  {d.fileName && <p className="truncate text-xs text-slate-500">{d.fileName}</p>}
                  <p className="text-xs text-slate-500">{fmtDate(d.createdAt, lang)}</p>
                  <Button size="sm" variant="destructive" onClick={() => remove(d.id)}>{t('delete')}</Button>
                </CardContent></Card>
              ))}
            </div>
          )}
          <div className="grid gap-4 lg:grid-cols-2">
            <Card><CardHeader><CardTitle>{t('uploadFile')}</CardTitle></CardHeader><CardContent className="space-y-3">
              <div className="space-y-1.5"><Label htmlFor="kb-title">{t('title')}</Label>
                <Input id="kb-title" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
              <input ref={fileRef} type="file" accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
                className="block w-full text-sm file:me-3 file:rounded-md file:border-0 file:bg-brand-600 file:px-4 file:py-2 file:text-white"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); }} />
              {busy && <p className="text-sm text-slate-500">{t('processing')}…</p>}
              <p className="flex items-center gap-1 text-xs text-slate-500"><FileUp className="size-3.5" />PDF · DOCX · TXT</p>
            </CardContent></Card>
            <Card><CardHeader><CardTitle>{t('pasteText')}</CardTitle></CardHeader><CardContent>
              <form onSubmit={paste} className="space-y-3">
                <div className="space-y-1.5"><Label htmlFor="kb-ptitle">{t('title')}</Label>
                  <Input id="kb-ptitle" required value={title} onChange={(e) => setTitle(e.target.value)} /></div>
                <div className="space-y-1.5"><Label htmlFor="kb-content">{t('content')}</Label>
                  <Textarea id="kb-content" required rows={6} value={content} onChange={(e) => setContent(e.target.value)} /></div>
                <Button type="submit" disabled={busy}>{t('addDoc')}</Button>
              </form>
            </CardContent></Card>
          </div>
          <Card>
            <CardHeader><CardTitle>Pre-made voice & PDF replies</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <p className="text-sm text-slate-600">Upload a ready voice audio or PDF. When a customer writes one of your trigger words, the bot sends that file. If you add nothing here, the bot replies with text only.</p>
              {media.map((m) => (
                <div key={m.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 p-3 text-sm">
                  <Badge variant="secondary">{m.kind === 'audio' ? '🎙️ Voice' : '📄 PDF'}</Badge>
                  <b>{m.fileName}</b><span className="text-slate-500">triggers: {m.trigger}</span>
                  <Button size="sm" variant="destructive" className="ms-auto"
                    onClick={async () => { await api(`/api/media-replies/${m.id}`, { method: 'DELETE' }); loadMedia(); }}>{t('delete')}</Button>
                </div>
              ))}
              <div className="space-y-1.5"><Label htmlFor="media-trigger">Trigger words (comma separated)</Label>
                <Input id="media-trigger" value={trigger} onChange={(e) => setTrigger(e.target.value)} placeholder="price list, catalogue, menu" /></div>
              <input ref={mediaRef} type="file" accept="audio/*,application/pdf"
                className="block w-full text-sm file:me-3 file:rounded-md file:border-0 file:bg-brand-600 file:px-4 file:py-2 file:text-white"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadMedia(f); }} />
              <p className="text-xs text-slate-500">Voice audio or PDF · max 5 MB</p>
            </CardContent>
          </Card>
        </div>
      )}
    </>
  );
}
