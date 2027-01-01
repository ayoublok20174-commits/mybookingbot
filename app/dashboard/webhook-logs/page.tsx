'use client';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { ErrorBanner, Loading, PageHeader } from '@/components/shared';
import { api, asList } from '@/lib/api-client';

const LABEL: Record<string, { text: string; cls: string }> = {
  received: { text: '📩 Received', cls: 'bg-sky-100 text-sky-800' },
  replied: { text: '✅ Replied', cls: 'bg-green-100 text-green-800' },
  rejected_signature: { text: '❌ Rejected — App Secret mismatch', cls: 'bg-red-100 text-red-800' },
  rejected_no_app_secret: { text: '❌ Rejected — no App Secret', cls: 'bg-red-100 text-red-800' },
  send_failed: { text: '❌ Send failed', cls: 'bg-red-100 text-red-800' },
  no_store: { text: '❌ No store for this number', cls: 'bg-red-100 text-red-800' },
  no_reply: { text: '⏸️ No reply', cls: 'bg-amber-100 text-amber-800' },
  duplicate: { text: '🔁 Duplicate ignored', cls: 'bg-slate-100 text-slate-700' },
  status_only: { text: 'ℹ️ Status event', cls: 'bg-slate-100 text-slate-700' },
  verify_ok: { text: '✅ Callback verified', cls: 'bg-green-100 text-green-800' },
  verify_failed: { text: '❌ Verify Token mismatch', cls: 'bg-red-100 text-red-800' },
};
export default function WebhookLogsPage() {
  const [rows, setRows] = React.useState<any[]>([]);
  const [status, setStatus] = React.useState<any>(null);
  const [error, setError] = React.useState<unknown>(null);
  const [loading, setLoading] = React.useState(true);
  const [repairing, setRepairing] = React.useState(false);
  const [steps, setSteps] = React.useState<any[] | null>(null);
  const load = React.useCallback(() => {
    setLoading(true); setError(null);
    Promise.all([
      api<any>('/api/webhook-logs').then((d) => setRows(asList(d, 'logs'))),
      api<any>('/api/whatsapp-status').then(setStatus).catch(() => setStatus(null)),
    ]).catch(setError).finally(() => setLoading(false));
  }, []);
  React.useEffect(load, [load]);
  if (loading) return <Loading />;
  return (
    <>
      <PageHeader title="Webhook Logs" subtitle="Every message Meta sends to Siyola, and what happened. Send a WhatsApp message to your number, then refresh." />
      {error ? <ErrorBanner error={error} onRetry={load} /> : (
        <div className="space-y-4">
          {status && (
            <Card><CardContent className="space-y-1 p-4 text-sm">
              <p><b>Connection:</b> {status.connected ? `✅ Connected ${status.displayPhoneNumber ?? ''}` : '❌ Not connected'}</p>
              {status.connected && <p><b>Access Token:</b> {status.tokenValid ? '✅ Valid (Meta accepted it)' : `❌ Rejected by Meta: ${status.metaError || 'expired?'} — paste a fresh token in WhatsApp Settings`}</p>}
              {status.connected && <p><b>App Secret:</b> {status.hasAppSecret ? '✅ Saved' : '❌ Missing — messages will be rejected'}</p>}
            </CardContent></Card>
          )}
          <div className="flex flex-wrap gap-2">
            <Button onClick={async () => {
              setRepairing(true); setSteps(null);
              try { const r = await api<any>('/api/whatsapp-repair', { method: 'POST' }); setSteps(r.steps ?? []); }
              catch (e) { setSteps([{ step: 'Auto-repair', ok: false, detail: e instanceof Error ? e.message : 'Failed' }]); }
              finally { setRepairing(false); load(); }
            }} disabled={repairing}>{repairing ? 'Repairing…' : '🛠️ Auto-repair connection'}</Button>
            <Button variant="outline" onClick={load}>↻ Refresh</Button>
          </div>
          <p className="text-sm text-slate-600">Auto-repair uses your saved WhatsApp details to fix the Meta side for you: it checks your token, sets the webhook callback to Siyola, and subscribes your app so Meta delivers messages. No copy/paste. After it finishes, send “salam” to your number and refresh this page.</p>
          {steps && (
            <Card><CardContent className="space-y-1.5 p-4 text-sm">
              {steps.map((x: any, i: number) => <p key={i}>{x.ok ? '✅' : '❌'} <b>{x.step}:</b> {x.detail}</p>)}
            </CardContent></Card>
          )}
          {rows.length === 0 ? (
            <Card><CardContent className="p-4 text-sm text-slate-600">
              No webhook events yet. If you already sent a WhatsApp message and nothing appears here after refreshing,
              Meta is not delivering to Siyola: check in Meta that the Callback URL is exactly
              <b> https://siyola.ayoublok20174.workers.dev/api/whatsapp/webhook</b>, the <b>messages</b> field is subscribed,
              and your app is subscribed to your WhatsApp Business Account (WhatsApp → API Setup / Webhooks).
            </CardContent></Card>
          ) : rows.map((r) => (
            <Card key={r.id}><CardContent className="flex flex-wrap items-center gap-2 p-3 text-sm">
              <Badge className={(LABEL[r.status]?.cls ?? 'bg-slate-100') + ' border-0'}>{LABEL[r.status]?.text ?? r.status}</Badge>
              <span className="text-slate-500">{new Date(r.createdAt).toLocaleString()}</span>
              {r.fromNumber && <span>from {r.fromNumber}</span>}
              {r.reason && <span className="w-full text-slate-600">{r.reason}</span>}
            </CardContent></Card>
          ))}
        </div>
      )}
    </>
  );
}
