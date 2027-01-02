'use client';
import * as React from 'react';
import { CheckCircle2, Copy, MessageCircle, PlugZap, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ErrorBanner, Loading, PageHeader } from '@/components/shared';
import { api } from '@/lib/api-client';
import { supabase } from '@/lib/supabase';
import { PhoneInput, isValidPhone } from '@/components/phone-input';

const WEBHOOK_URL = 'https://siyola.ayoublok20174.workers.dev/api/whatsapp/webhook';

export default function WhatsAppSettingsPage() {
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<unknown>(null);
  const [msg, setMsg] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [connected, setConnected] = React.useState(false);
  const [hasAppSecret, setHasAppSecret] = React.useState(false);
  const [storeId, setStoreId] = React.useState('');
  const [userId, setUserId] = React.useState('');
  const [f, setF] = React.useState({ phoneNumberId: '', accessToken: '', verifyToken: '', appSecret: '', whatsappNumber: '' });
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  const [wabaId, setWabaId] = React.useState('');
  const [testTo, setTestTo] = React.useState('');
  const [testSteps, setTestSteps] = React.useState<any[] | null>(null);
  const [testing, setTesting] = React.useState(false);
  const [wabaNote, setWabaNote] = React.useState('');
  React.useEffect(() => {
    api<any>('/api/settings').then((r) => {
      const saved = r?.settings?.testNumber || r?.settings?.ownerWhatsapp;
      if (saved) setTestTo(saved);
    }).catch(() => {});
  }, []);
  React.useEffect(() => {
    if (!connected) return;
    api<any>('/api/whatsapp-waba').then((r) => {
      if (r.wabaId) { setWabaId(r.wabaId); setWabaNote('✅ Found automatically from your saved token — you do not need to search.'); }
      else setWabaNote('Meta did not expose the account ID to this token automatically. You can still run the test; Siyola will try again on the server.');
    }).catch(() => {});
  }, [connected]);

  const load = React.useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Please log in again.');
      setUserId(user.id);
      const { data: store, error: se } = await supabase.from('stores').select('id, whatsapp_number').eq('user_id', user.id).single();
      if (se || !store) throw new Error('Your store was not found. Log out and log in again.');
      setStoreId(store.id);
      // Only non-secret columns are readable (enforced in Supabase). Tokens are never shown again.
      const { data: wa } = await supabase.from('whatsapp_settings')
        .select('phone_number_id, whatsapp_number, connected_at, has_app_secret').eq('user_id', user.id).maybeSingle();
      if (wa) {
        setConnected(true); setHasAppSecret(Boolean((wa as any).has_app_secret));
        setF((x) => ({ ...x, phoneNumberId: wa.phone_number_id ?? '', whatsappNumber: wa.whatsapp_number ?? '' }));
      } else if (store.whatsapp_number) {
        setF((x) => ({ ...x, whatsappNumber: store.whatsapp_number }));
      }
    } catch (e) { setError(e); } finally { setLoading(false); }
  }, []);
  React.useEffect(() => { load(); }, [load]);

  function generateVerifyToken() {
    const bytes = new Uint8Array(18); crypto.getRandomValues(bytes);
    set('verifyToken', 'siyola-' + [...bytes].map((b) => b.toString(16).padStart(2, '0')).join(''));
  }

  async function connect() {
    setBusy(true); setMsg(''); setError(null);
    try {
      const phoneNumberId = f.phoneNumberId.trim();
      const whatsappNumber = f.whatsappNumber.replace(/[^\d+]/g, '');
      if (!/^\d{5,}$/.test(phoneNumberId)) throw new Error('Phone Number ID must be numbers only. Copy it from Meta → WhatsApp → API Setup.');
      if (!isValidPhone(whatsappNumber)) throw new Error('That WhatsApp number is not valid for the selected country.');
      if (!f.verifyToken.trim() && !connected) throw new Error('Add a Verify Token (or tap Generate), then paste the same token in Meta.');
      if (!f.accessToken.trim() && !connected) throw new Error('Paste your Temporary or Permanent Access Token from Meta.');
      if (!f.appSecret.trim() && !hasAppSecret) throw new Error('App Secret is required — without it Meta messages are rejected and your bot cannot reply. Get it from Meta → App Settings → Basic → App Secret.');

      // 1) Test against Meta first (only when a token was pasted). Nothing is saved if Meta rejects it.
      if (f.accessToken.trim()) {
        const tested = await api<any>('/api/whatsapp-test', {
          method: 'POST', json: { phoneNumberId, accessToken: f.accessToken.trim() },
        });
        if (tested?.displayPhoneNumber && !f.whatsappNumber.trim()) set('whatsappNumber', tested.displayPhoneNumber);
      }
      // 2) Save to YOUR store in Supabase only (Row Level Security: only you can see/edit it).
      // Update only what changed: empty token/secret fields keep the saved values.
      const row: Record<string, unknown> = connected
        ? { phone_number_id: phoneNumberId, whatsapp_number: whatsappNumber, updated_at: new Date().toISOString() }
        : { store_id: storeId, user_id: userId, phone_number_id: phoneNumberId,
            whatsapp_number: whatsappNumber, connected_at: new Date().toISOString(), updated_at: new Date().toISOString() };
      if (f.accessToken.trim()) row.access_token = f.accessToken.trim();
      if (f.verifyToken.trim()) row.verify_token = f.verifyToken.trim();
      if (f.appSecret.trim()) row.app_secret = f.appSecret.trim();
      const { error: ue } = connected
        ? await supabase.from('whatsapp_settings').update(row).eq('user_id', userId)
        : await supabase.from('whatsapp_settings').insert(row);
      if (ue) throw new Error(ue.message.includes('duplicate') || ue.message.includes('unique')
        ? 'That Phone Number ID or WhatsApp number is already connected to another store.'
        : ue.message);
      await supabase.from('stores').update({ whatsapp_number: whatsappNumber }).eq('id', storeId);
      // 3) Link routing so incoming messages reach YOUR bot (your Teach data + Products).
      await api('/api/settings', { method: 'PATCH', json: { whatsappPhoneNumberId: phoneNumberId, ownerWhatsapp: whatsappNumber } });
      setConnected(true); if (f.appSecret.trim()) setHasAppSecret(true);
      setF((x) => ({ ...x, accessToken: '', appSecret: '' }));
      setMsg('✅ Connected! Your WhatsApp number is saved to your store only. Now finish step 2 below in Meta, then send a message to your number to test your bot.');
    } catch (e) { setError(e); } finally { setBusy(false); }
  }

  async function disconnect() {
    if (!confirm('Disconnect WhatsApp from your store? Your bot will stop replying on WhatsApp.')) return;
    setBusy(true); setError(null); setMsg('');
    try {
      const { error: de } = await supabase.from('whatsapp_settings').delete().eq('user_id', userId);
      if (de) throw new Error(de.message);
      await api('/api/settings', { method: 'PATCH', json: { whatsappPhoneNumberId: '' } });
      setConnected(false);
      setF({ phoneNumberId: '', accessToken: '', verifyToken: '', appSecret: '', whatsappNumber: '' });
      setMsg('Disconnected. You can connect again anytime.');
    } catch (e) { setError(e); } finally { setBusy(false); }
  }

  if (loading) return <Loading />;
  const field = (key: keyof typeof f, label: string, hint: string, type = 'text', placeholder = '') => (
    <div className="space-y-1.5">
      <Label htmlFor={key}>{label}</Label>
      <Input id={key} type={type} autoComplete="off" value={f[key]} placeholder={placeholder}
        onChange={(e) => set(key, e.target.value)} />
      <p className="text-xs text-slate-500">{hint}</p>
    </div>
  );
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="WhatsApp Settings" />
      {error ? <ErrorBanner error={error} onRetry={load} /> : null}
      {msg && <p className="rounded-lg bg-brand-50 p-3 text-sm text-brand-800" role="status">{msg}</p>}
      {connected && !hasAppSecret && (
        <p className="rounded-lg bg-red-50 p-3 text-sm font-medium text-red-800" role="alert">
          ⚠️ Your bot cannot reply on real WhatsApp yet: App Secret is missing. Paste it below (Meta → App Settings → Basic → App Secret) and click Save changes. Then send a new WhatsApp message to your number.
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><MessageCircle className="size-5" /> Step 1 — Paste your WhatsApp details</CardTitle>
          <CardDescription>
            {connected
              ? '✅ Connected to your store. Your tokens are saved securely and are never shown again. Paste a new token only if you want to replace it.'
              : 'Get these from Meta for Developers → your app → WhatsApp → API Setup. They are saved to your store only — no other store can see them.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {field('phoneNumberId', 'Phone Number ID', 'Numbers only, from Meta → WhatsApp → API Setup.', 'text', 'e.g. 123456789012345')}
          {field('accessToken', 'Temporary / Permanent Access Token',
            connected ? 'Already saved. Leave empty to keep it, or paste a new one to replace it.' : 'From Meta → WhatsApp → API Setup. A permanent token is best for selling.',
            'password', connected ? '•••••••• saved' : 'Paste your access token')}
          <div className="space-y-1.5">
            <Label htmlFor="verifyToken">Verify Token</Label>
            <div className="flex gap-2">
              <Input id="verifyToken" autoComplete="off" value={f.verifyToken}
                placeholder={connected ? 'Already saved — paste to replace' : 'Any secret word you choose'}
                onChange={(e) => set('verifyToken', e.target.value)} />
              <Button type="button" variant="outline" onClick={generateVerifyToken}>Generate</Button>
            </div>
            <p className="text-xs text-slate-500">You choose this. Paste the exact same token in Meta in Step 2.</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="whatsappNumber">WhatsApp Number</Label>
            <PhoneInput id="whatsappNumber" value={f.whatsappNumber} onChange={(v) => set('whatsappNumber', v)} />
            <p className="text-xs text-slate-500">Pick your country — the code is added for you. Green means the number is correct.</p>
          </div>
          {field('appSecret', 'App Secret (required)',
            'Meta → App Settings → Basic → App Secret. REQUIRED: without it, incoming WhatsApp messages are rejected and your bot will not reply.',
            'password', hasAppSecret ? '•••••••• saved' : 'Paste your app secret')}
          <div className="flex flex-wrap gap-2 pt-2">
            <Button onClick={connect} disabled={busy}><PlugZap /> {busy ? 'Connecting…' : connected ? 'Save changes' : 'Connect'}</Button>
            {connected && <Button variant="outline" onClick={disconnect} disabled={busy}><Trash2 /> Disconnect</Button>}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>🧪 One-click live test (safe form)</CardTitle>
          <CardDescription>
            Your Access Token and App Secret are already saved securely above — never paste them in chat.
            Fill only these two non-secret fields and Siyola tests everything itself:
            it subscribes your app and sends a real reply to your WhatsApp.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="waba-id">Messaging account ID (WhatsApp Business Account)</Label>
            <Input id="waba-id" inputMode="numeric" placeholder="e.g. 123456789012345" value={wabaId} onChange={(e) => setWabaId(e.target.value)} />
            <p className="text-xs text-slate-500">{wabaNote || 'Siyola fills this automatically from your saved token.'}</p>
          </div>
          <div className="space-y-1.5">
            <Label>Your personal WhatsApp number (to receive the test reply)</Label>
            <PhoneInput value={testTo} onChange={(v) => { setTestTo(v); if (isValidPhone(v)) api('/api/settings', { method: 'PATCH', json: { testNumber: v, ownerWhatsapp: v } }).catch(() => {}); }} />
          </div>
          <Button disabled={testing || !connected} onClick={async () => {
            setTesting(true); setTestSteps(null);
            try {
              const r = await api<any>('/api/whatsapp-live-test', { method: 'POST', json: { wabaId, to: testTo } });
              setTestSteps(r.steps ?? []);
            } catch (e) { setTestSteps([{ step: 'Live test', ok: false, detail: e instanceof Error ? e.message : 'Failed' }]); }
            finally { setTesting(false); }
          }}>{testing ? 'Testing…' : '▶ Run live test now'}</Button>
          {testSteps && (
            <div className="space-y-1.5 rounded-lg bg-slate-50 p-3 text-sm">
              {testSteps.map((x: any, i: number) => <p key={i}>{x.ok ? '✅' : '❌'} <b>{x.step}:</b> {x.detail}</p>)}
              <p className="pt-1 text-slate-600">Then reply “salam” to your bot number and open <a className="underline" href="/dashboard/webhook-logs">Webhook Logs</a> — you will see Received → Replied.</p>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><CheckCircle2 className="size-5" /> Step 2 — Tell Meta where to send messages</CardTitle>
          <CardDescription>Do this once in Meta for Developers → your app → WhatsApp → Configuration → Webhook:</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-slate-700">
          <div>
            <Label>Callback URL</Label>
            <div className="mt-1 flex gap-2">
              <Input readOnly value={WEBHOOK_URL} />
              <Button type="button" variant="outline" onClick={() => navigator.clipboard?.writeText(WEBHOOK_URL)}><Copy /> Copy</Button>
            </div>
          </div>
          <ol className="list-decimal space-y-1 ps-5">
            <li>Paste the Callback URL above in Meta.</li>
            <li>Paste your Verify Token (the same one from Step 1) and click <b>Verify and save</b> in Meta.</li>
            <li>Subscribe to the <b>messages</b> webhook field.</li>
            <li>Send a WhatsApp message to your number. Your bot replies using your Teach your bot info and your Products.</li>
          </ol>
          <p className="rounded-lg bg-amber-50 p-3 text-amber-900">
            Temporary tokens expire (about 24 hours). For a store that sells every day, create a Permanent Access Token in Meta
            (System User) and paste it here — no need to contact us.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
