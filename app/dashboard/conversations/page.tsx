'use client';
import * as React from 'react';
import { Send, Clock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Empty, ErrorBanner, Loading, PageHeader, StatusBadge } from '@/components/shared';
import { useLanguage } from '@/lib/i18n';
import { api, asList, ApiError } from '@/lib/api-client';
import { cn, fmtDate } from '@/lib/utils';

const norm = (item: any) => { const c = item?.conversation ?? item ?? {}; const contact = item?.contact ?? c.contact ?? {}; return { ...c, contact, lastMessage: item?.lastMessage ?? c.lastMessage }; };
const within24h = (iso?: string | null) => !!iso && Date.now() - new Date(iso).getTime() < 24 * 3600 * 1000;

export default function ConversationsPage() {
  const { t, lang } = useLanguage();
  const [list, setList] = React.useState<any[]>([]); const [error, setError] = React.useState<unknown>(null); const [loading, setLoading] = React.useState(true);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [detail, setDetail] = React.useState<any>(null); const [detailError, setDetailError] = React.useState<unknown>(null);
  const [body, setBody] = React.useState(''); const [sendError, setSendError] = React.useState(''); const [busy, setBusy] = React.useState(false);
  const load = React.useCallback(() => { setLoading(true); setError(null);
    api<any>('/api/conversations').then((d) => setList(asList(d, 'conversations').map(norm))).catch(setError).finally(() => setLoading(false)); }, []);
  React.useEffect(load, [load]);
  const loadDetail = React.useCallback((id: string) => { setDetailError(null);
    api<any>(`/api/conversations/${id}`).then(setDetail).catch(setDetailError); }, []);
  React.useEffect(() => { if (selectedId) loadDetail(selectedId); }, [selectedId, loadDetail]);

  const conv = detail ? norm(detail) : list.find((c) => c.id === selectedId);
  const messages = asList(detail?.messages ?? detail, 'messages');
  const tickets = asList(detail?.tickets ?? detail, 'tickets');
  async function act(action: 'message' | 'takeover' | 'resume') {
    if (!selectedId) return; setBusy(true); setSendError('');
    try {
      await api(`/api/conversations/${selectedId}/${action}`, { method: 'POST', json: action === 'message' ? { body } : {} });
      if (action === 'message') setBody('');
      loadDetail(selectedId); load();
    } catch (e) {
      setSendError(e instanceof ApiError && (e.code.includes('OUTSIDE_24H') || e.status === 409) ? t('outside24h') : e instanceof Error ? e.message : t('error'));
    } finally { setBusy(false); }
  }
  if (loading) return <Loading />;
  return (
    <>
      <PageHeader title={t('conversations')} />
      {error ? <ErrorBanner error={error} onRetry={load} /> : list.length === 0 ? <Empty text={t('emptyConversations')} actionHref="/dashboard/simulator" actionLabel={t('testNow')} /> : (
        <Card className="grid overflow-hidden md:grid-cols-[320px_1fr]" >
          <div className={cn('max-h-[70vh] divide-y divide-slate-100 overflow-y-auto border-e border-slate-200', selectedId && 'hidden md:block')}>
            {list.map((c) => (
              <button key={c.id} onClick={() => setSelectedId(c.id)} className={cn('block w-full p-3 text-start hover:bg-slate-50', c.id === selectedId && 'bg-brand-50')}>
                <div className="flex items-center justify-between gap-2">
                  <b className="truncate text-sm">{c.contact?.name || c.contact?.phone || c.phone || '—'}</b>
                  {c.unread > 0 && <Badge>{c.unread}</Badge>}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  <StatusBadge status={c.botStatus} />
                  <Badge variant={within24h(c.lastCustomerMessageAt) ? 'success' : 'destructive'}><Clock className="me-1 size-3" />{within24h(c.lastCustomerMessageAt) ? t('windowOpen') : t('windowClosed')}</Badge>
                </div>
                <p className="mt-1 truncate text-xs text-slate-500">{c.lastMessage?.body ?? c.lastMessage ?? fmtDate(c.lastMessageAt, lang)}</p>
              </button>
            ))}
          </div>
          <div className={cn('flex max-h-[70vh] min-h-[420px] flex-col', !selectedId && 'hidden md:flex')}>
            {!selectedId ? <div className="grid flex-1 place-items-center text-slate-500">{t('selectConversation')}</div> : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 p-3">
                  <div><b>{conv?.contact?.name || conv?.contact?.phone || '—'}</b>
                    <span className="ms-2"><StatusBadge status={conv?.botStatus} /></span>
                    <span className="ms-1"><Badge variant={within24h(conv?.lastCustomerMessageAt) ? 'success' : 'destructive'}>{within24h(conv?.lastCustomerMessageAt) ? t('windowOpen') : t('windowClosed')}</Badge></span>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" className="md:hidden" onClick={() => setSelectedId(null)}>←</Button>
                    {conv?.botStatus === 'human'
                      ? <Button size="sm" disabled={busy} onClick={() => act('resume')}>{t('resumeBot')}</Button>
                      : <Button size="sm" variant="secondary" disabled={busy} onClick={() => act('takeover')}>{t('takeOver')}</Button>}
                  </div>
                </div>
                <div className="flex-1 space-y-2 overflow-y-auto bg-[#ece5dd]/40 p-4">
                  {detailError ? <ErrorBanner error={detailError} onRetry={() => selectedId && loadDetail(selectedId)} /> :
                   messages.length === 0 ? <Empty text={t('emptyMessages')} /> : messages.map((m: any) => {
                    const out = m.direction === 'out';
                    return <div key={m.id} className={cn('max-w-[80%] rounded-2xl px-3 py-2 text-sm shadow-sm', out ? 'ms-auto rounded-br-sm bg-brand-100' : 'rounded-bl-sm bg-white')}>
                      {m.type && m.type !== 'text' && <Badge variant="outline" className="mb-1">{m.type}</Badge>}
                      <p className="whitespace-pre-wrap" dir="auto">{m.body || m.mediaUrl || '—'}</p>
                      <p className="mt-1 text-end text-[11px] text-slate-500">{m.senderType} · {fmtDate(m.createdAt, lang)}</p>
                    </div>;
                  })}
                  <div className="pt-2">
                    <h3 className="mb-1 text-xs font-semibold uppercase text-slate-500">{t('tickets')}</h3>
                    {tickets.length === 0 ? <p className="text-xs text-slate-500">{t('noTickets')}</p> :
                      tickets.map((tk: any) => <div key={tk.id} className="mb-1 flex items-center justify-between rounded-lg bg-white p-2 text-sm"><span>{tk.subject}</span><StatusBadge status={tk.status} /></div>)}
                  </div>
                </div>
                {sendError && <p className="border-t border-amber-200 bg-amber-50 p-3 text-sm text-amber-800" role="alert">{sendError}</p>}
                <form className="flex gap-2 border-t border-slate-200 p-3" onSubmit={(e) => { e.preventDefault(); if (body.trim()) act('message'); }}>
                  <Input value={body} onChange={(e) => setBody(e.target.value)} placeholder={t('typeMessage')} />
                  <Button type="submit" disabled={busy || !body.trim()}><Send />{t('send')}</Button>
                </form>
              </>
            )}
          </div>
        </Card>
      )}
    </>
  );
}
