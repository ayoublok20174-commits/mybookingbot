'use client';
import * as React from 'react';
import { Paperclip, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { PageHeader, StatusBadge } from '@/components/shared';
import { useLanguage, type TKey } from '@/lib/i18n';
import { api } from '@/lib/api-client';
import { cn } from '@/lib/utils';
import { PhoneInput } from '@/components/phone-input';

interface Msg { from: 'customer' | 'bot'; body: string; type?: string; audioBase64?: string; documentBase64?: string; fileName?: string; mimeType?: string }
const PRESETS: { key: TKey; text: string }[] = [
  { key: 'presetGreeting', text: 'Hello! 👋' },
  { key: 'presetBooking', text: 'I want to book an appointment tomorrow at 10:00' },
  { key: 'presetProducts', text: 'Show me your products please' },
  { key: 'presetKb', text: 'What are your opening hours and prices?' },
  { key: 'presetHuman', text: 'I want to talk to a human please' },
  { key: 'presetDarija', text: 'السلام عليكم، بغيت نحجز موعد غدا إن شاء الله' },
];
export default function SimulatorPage() {
  const { t } = useLanguage();
  const [name, setName] = React.useState('Test Customer'); const [phone, setPhone] = React.useState('+15550100001');
  const [sessionId, setSessionId] = React.useState<string | undefined>(undefined);
  const [messages, setMessages] = React.useState<Msg[]>([]);
  const [input, setInput] = React.useState(''); const [meta, setMeta] = React.useState<any>(null);
  const [busy, setBusy] = React.useState(false); const [error, setError] = React.useState('');
  const bottomRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages]);

  async function send(payload: { type: string; body?: string; fileName?: string; mimeType?: string; base64?: string }, label: string) {
    setBusy(true); setError('');
    setMessages((m) => [...m, { from: 'customer', body: label, type: payload.type }]);
    try {
      const res = await api<any>('/api/simulator/message', { method: 'POST', json: { sessionId, name, phone, ...payload } });
      if (res?.sessionId) setSessionId(res.sessionId);
      setMeta(res);
      const replies = Array.isArray(res?.replies) ? res.replies : [];
      setMessages((m) => [...m, ...replies.map((r: any) => ({ from: 'bot' as const, body: r.body ?? String(r), type: r.type, audioBase64: r.audioBase64, documentBase64: r.documentBase64, fileName: r.fileName, mimeType: r.mimeType }))]);
      if (replies.length === 0) setMessages((m) => [...m, { from: 'bot', body: '⏸️ The bot is paused for this conversation (a human took over, or the bot is off). Press “New conversation” to start clean, or Resume Bot in Conversations.' }]);
    } catch (e) { setError(e instanceof Error ? e.message : t('error')); }
    finally { setBusy(false); }
  }
  function onFile(file: File) {
    const type = file.type.startsWith('image/') ? 'image' : file.type.startsWith('audio/') ? 'audio' : 'pdf';
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result ?? '');
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      send({ type, fileName: file.name, mimeType: file.type, base64 }, `📎 ${file.name}`);
    };
    reader.readAsDataURL(file);
  }
  return (
    <>
      <PageHeader title={t('simulator')} subtitle={t('simulatorSub')} />
      <p className="mb-4 text-sm text-slate-600">{t('simIntro')}</p>
      <div className="grid gap-4 lg:grid-cols-[300px_1fr]">
        <Card><CardContent className="space-y-3 p-4">
          <div className="space-y-1.5"><Label htmlFor="sim-name">{t('simName')}</Label><Input id="sim-name" value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="sim-phone">{t('simPhone')}</Label><PhoneInput id="sim-phone" value={phone} onChange={setPhone} defaultCountry="US" /></div>
          <Button size="sm" variant="outline" disabled={busy} onClick={async () => {
            setBusy(true); setError('');
            try {
              await api('/api/simulator/reset', { method: 'POST', json: { phone } });
              setMessages([]); setMeta(null); setSessionId(undefined);
            } catch (e) { setError(e instanceof Error ? e.message : t('error')); }
            finally { setBusy(false); }
          }}>↺ New conversation</Button>
          <div className="flex flex-wrap gap-1.5 pt-1">
            {PRESETS.map((p) => <Button key={p.key} size="sm" variant="outline" disabled={busy} onClick={() => send({ type: 'text', body: p.text }, p.text)}>{t(p.key)}</Button>)}
          </div>
          {meta && (
            <dl className="space-y-1.5 border-t border-slate-100 pt-3 text-sm">
              <div className="flex justify-between"><dt className="text-slate-500">{t('botStatus')}</dt><dd><StatusBadge status={meta.botStatus} /></dd></div>
              <div className="flex justify-between"><dt className="text-slate-500">{t('confidence')}</dt><dd>{meta.confidence != null ? `${Math.round(Number(meta.confidence) * (Number(meta.confidence) <= 1 ? 100 : 1))}%` : '—'}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-500">{t('intent')}</dt><dd>{meta.intent ?? '—'}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-500">{t('language')}</dt><dd>{meta.language ?? '—'}</dd></div>
            </dl>
          )}
        </CardContent></Card>
        <Card className="flex min-h-[520px] flex-col overflow-hidden">
          <div className="flex-1 space-y-2 overflow-y-auto bg-[#ece5dd]/40 p-4">
            {messages.length === 0 && <p className="text-center text-sm text-slate-500">{t('simIntro')}</p>}
            {messages.map((m, i) => (
              <div key={i} className={cn('max-w-[80%] rounded-2xl px-3 py-2 text-sm shadow-sm',
                m.from === 'customer' ? 'ms-auto rounded-br-sm bg-brand-100' : 'rounded-bl-sm bg-white')}>
                {m.type && m.type !== 'text' && <Badge variant="outline" className="mb-1">{m.type}</Badge>}
                <p className="whitespace-pre-wrap" dir="auto">{m.body}</p>
              </div>
            ))}
            {busy && <p className="text-xs text-slate-500">{t('loading')}</p>}
            <div ref={bottomRef} />
          </div>
          {error && <p className="border-t border-red-200 bg-red-50 p-3 text-sm text-red-700" role="alert">{error}</p>}
          <form className="flex items-center gap-2 border-t border-slate-200 p-3" onSubmit={(e) => { e.preventDefault(); if (input.trim()) { send({ type: 'text', body: input }, input); setInput(''); } }}>
            <label className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-md border border-slate-300 hover:bg-slate-50" title={t('attach')}>
              <Paperclip className="size-4" />
              <input type="file" accept="image/*,audio/*,application/pdf" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />
            </label>
            <Input value={input} onChange={(e) => setInput(e.target.value)} placeholder={t('typeMessage')} />
            <Button type="submit" disabled={busy || !input.trim()}><Send />{t('send')}</Button>
          </form>
        </Card>
      </div>
    </>
  );
}
