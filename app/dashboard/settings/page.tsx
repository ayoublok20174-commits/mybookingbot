'use client';
import * as React from 'react';
import { ExternalLink, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { CountrySelect, CurrencySelect, ErrorBanner, KeysExplainer, Loading, PageHeader, TimeZoneSelect } from '@/components/shared';
import { useLanguage, type TKey } from '@/lib/i18n';
import { api } from '@/lib/api-client';
import { currencyForCountry, detectDefaults } from '@/lib/utils';
import { PhoneInput } from '@/components/phone-input';

const DAYS: { key: string; label: TKey }[] = [
  { key: 'mon', label: 'mon' }, { key: 'tue', label: 'tue' }, { key: 'wed', label: 'wed' }, { key: 'thu', label: 'thu' },
  { key: 'fri', label: 'fri' }, { key: 'sat', label: 'sat' }, { key: 'sun', label: 'sun' },
];
interface Service { name: string; duration: number; price: number }
interface DayHours { open: string; close: string; closed: boolean }
const defaultHours = (): Record<string, DayHours> =>
  Object.fromEntries(DAYS.map((d) => [d.key, { open: '09:00', close: '17:00', closed: d.key === 'sat' || d.key === 'sun' }]));

function normalizeHours(raw: any): Record<string, DayHours> {
  const out = defaultHours(); if (!raw || typeof raw !== 'object') return out;
  // Default/seeded shape {open, close, days:[0=Sun..6=Sat]} — previously
  // unhandled, so first Settings save silently closed Saturday and
  // changed close 18:00 -> 17:00.
  if (typeof raw.open === 'string' && Array.isArray(raw.days)) {
    const dow: Record<string, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
    for (const { key } of DAYS) out[key] = { open: raw.open, close: raw.close ?? '18:00', closed: !raw.days.includes(dow[key]) };
    return out;
  }
  for (const { key } of DAYS) {
    const v = raw[key] ?? raw[{ mon: 'monday', tue: 'tuesday', wed: 'wednesday', thu: 'thursday', fri: 'friday', sat: 'saturday', sun: 'sunday' }[key]!];
    if (v && typeof v === 'object') out[key] = { open: v.open ?? v.from ?? '09:00', close: v.close ?? v.to ?? '17:00', closed: Boolean(v.closed) };
    else if (typeof v === 'string' && v.includes('-')) { const [open, close] = v.split('-'); out[key] = { open: open.trim(), close: close.trim(), closed: false }; }
    else if (v === null) out[key].closed = true;
  }
  return out;
}

export default function SettingsPage() {
  const { t } = useLanguage();
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<unknown>(null);
  const [msg, setMsg] = React.useState(''); const [busy, setBusy] = React.useState(false);
  const [waConnected, setWaConnected] = React.useState<boolean | null>(null);
  const [f, setF] = React.useState({
    name: '', logoUrl: '', storeType: 'store', country: 'US', currency: 'USD', timezone: 'UTC',
    welcome: '', ownerWhatsapp: '', ownerEmail: '', handoffThreshold: '0.6', whatsappPhoneNumberId: '',
  });
  const [flags, setFlags] = React.useState({ botOn: true, voiceReply: false, notifyWhatsapp: true, notifyEmail: true });
  const [hours, setHours] = React.useState<Record<string, DayHours>>(defaultHours());
  const [services, setServices] = React.useState<Service[]>([]);
  const [agents, setAgents] = React.useState<{ name: string; phone: string; available: boolean; from: string; to: string }[]>([]);

  const load = React.useCallback(() => {
    setLoading(true); setError(null);
    api<any>('/api/health').then((h) => setWaConnected(Boolean(h?.integrations?.whatsapp))).catch(() => setWaConnected(null));
    api<any>('/api/settings').then((d) => {
      const s = d?.store ?? d ?? {};
      const extra = d?.settings ?? s.settings ?? s.settingsJson ?? {};
      const parsed = typeof extra === 'string' ? (() => { try { return JSON.parse(extra); } catch { return {}; } })() : extra;
      const detected = detectDefaults();
      setF({
        name: s.name ?? '', logoUrl: s.logoUrl ?? '', storeType: s.storeType ?? 'store',
        country: s.country ?? detected.country, currency: s.currency ?? detected.currency,
        timezone: s.timezone ?? detected.timezone,
        welcome: parsed.welcome ?? s.welcome ?? '',
        ownerWhatsapp: s.ownerWhatsapp ?? parsed.ownerWhatsapp ?? '',
        ownerEmail: s.ownerEmail ?? parsed.ownerEmail ?? '',
        handoffThreshold: String(parsed.handoffThreshold ?? s.handoffThreshold ?? 0.6),
        whatsappPhoneNumberId: s.whatsappPhoneNumberId ?? '',
      });
      setFlags({
        botOn: Boolean(s.botOn ?? parsed.botOn ?? true),
        voiceReply: Boolean(s.voiceReply ?? parsed.voiceReply ?? false),
        notifyWhatsapp: Boolean(s.notifyWhatsapp ?? parsed.notifyWhatsapp ?? true),
        notifyEmail: Boolean(s.notifyEmail ?? parsed.notifyEmail ?? true),
      });
      setHours(normalizeHours(parsed.workingHours ?? s.workingHours));
      setAgents(Array.isArray(parsed.humanAgents) ? parsed.humanAgents : []);
      const svc = parsed.bookingServices ?? s.bookingServices ?? [];
      setServices(Array.isArray(svc) ? svc.map((x: any) => typeof x === 'string'
        ? { name: x, duration: 30, price: 0 }
        : { name: x.name ?? '', duration: Number(x.duration ?? 30), price: Number(x.price ?? 0) }) : []);
    }).catch(setError).finally(() => setLoading(false));
  }, []);
  React.useEffect(load, [load]);

  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setMsg('');
    try {
      await api('/api/settings', {
        method: 'PATCH',
        json: { ...f, ...flags, handoffThreshold: Number(f.handoffThreshold), workingHours: hours, bookingServices: services, humanAgents: agents },
      });
      setMsg(t('saved'));
    } catch (err) { setMsg(err instanceof Error ? err.message : t('error')); }
    finally { setBusy(false); }
  }
  if (loading) return <Loading />;
  const text = (k: keyof typeof f, label: string, type = 'text', hint?: string) => (
    <div className="space-y-1.5">
      <Label htmlFor={`s-${k}`}>{label}</Label>
      <Input id={`s-${k}`} type={type} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
      {hint && <p className="text-xs text-slate-500">{hint}</p>}
    </div>
  );
  const toggle = (k: keyof typeof flags, label: string) => (
    <label className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2.5 text-sm font-medium">{label}
      <input type="checkbox" className="size-4 accent-emerald-600" checked={flags[k]}
        onChange={(e) => setFlags({ ...flags, [k]: e.target.checked })} />
    </label>
  );
  const thresholdOptions = [
    { value: '0.4', label: t('handoffOften') },
    { value: '0.6', label: t('handoffBalanced') },
    { value: '0.8', label: t('handoffRarely') },
  ];
  const thresholdValue = thresholdOptions.some((o) => o.value === f.handoffThreshold) ? f.handoffThreshold : '0.6';
  return (
    <>
      <PageHeader title={t('settings')} />
      {error ? <ErrorBanner error={error} onRetry={load} /> : (
        <form onSubmit={save} className="space-y-6">
          {msg && <p className="rounded-md bg-brand-50 p-3 text-sm text-brand-700" role="status">{msg}</p>}

          <Card>
            <CardHeader>
              <CardTitle>{t('connectWhatsapp')}</CardTitle>
              <p className="text-sm text-slate-500">{t('connectWhatsappSub')}</p>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className={`rounded-lg p-3 text-sm ${waConnected || f.whatsappPhoneNumberId ? 'bg-brand-50 text-brand-700' : 'bg-amber-50 text-amber-900'}`}>
                {waConnected || f.whatsappPhoneNumberId ? `✅ ${t('waConnected')}` : t('waNotConnected')}
              </p>
              <ol className="list-decimal space-y-2 ps-5 text-sm text-slate-700">
                <li>{t('waStep1')}{' '}
                  <a className="inline-flex items-center gap-0.5 font-medium text-brand-700 hover:underline"
                    href="https://developers.facebook.com" target="_blank" rel="noreferrer">
                    developers.facebook.com<ExternalLink className="size-3" /></a></li>
                <li>{t('waStep2')}</li>
                <li>{t('waStep3')}</li>
              </ol>
              <div className="max-w-md">{text('whatsappPhoneNumberId', t('waPhoneId'), 'text', t('waPhoneIdHint'))}</div>
              <KeysExplainer />
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>{t('storeDetails')}</CardTitle></CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-3">
              {text('name', t('storeName'))}{text('logoUrl', t('logoUrl'), 'url')}
              <div className="space-y-1.5">
                <Label htmlFor="s-type">{t('storeType')}</Label>
                <Select id="s-type" value={f.storeType} onChange={(e) => setF({ ...f, storeType: e.target.value })}>
                  {['store', 'salon', 'clinic', 'retail', 'restaurant', 'services', 'other'].map((x) => <option key={x}>{x}</option>)}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="s-country">{t('country')}</Label>
                <CountrySelect id="s-country" value={f.country}
                  onChange={(v) => setF((prev) => ({ ...prev, country: v, currency: currencyForCountry(v) }))} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="s-currency">{t('currency')}</Label>
                <CurrencySelect id="s-currency" value={f.currency} onChange={(v) => setF({ ...f, currency: v })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="s-timezone">{t('timezone')}</Label>
                <TimeZoneSelect id="s-timezone" value={f.timezone} onChange={(v) => setF({ ...f, timezone: v })} />
              </div>
              <div className="space-y-1.5 sm:col-span-3">
                <Label htmlFor="s-welcome">{t('welcome')}</Label>
                <Textarea id="s-welcome" value={f.welcome} onChange={(e) => setF({ ...f, welcome: e.target.value })} />
                <p className="text-xs text-slate-500">{t('welcomeHint')}</p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>{t('workingHours')}</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {DAYS.map(({ key, label }) => (
                <div key={key} className="flex flex-wrap items-center gap-2">
                  <span className="w-24 text-sm font-medium">{t(label)}</span>
                  <Input type="time" className="w-32" disabled={hours[key].closed} value={hours[key].open} aria-label={t('open')}
                    onChange={(e) => setHours({ ...hours, [key]: { ...hours[key], open: e.target.value } })} />
                  <span>–</span>
                  <Input type="time" className="w-32" disabled={hours[key].closed} value={hours[key].close} aria-label={t('close')}
                    onChange={(e) => setHours({ ...hours, [key]: { ...hours[key], close: e.target.value } })} />
                  <label className="flex items-center gap-1.5 text-sm">
                    <input type="checkbox" checked={hours[key].closed}
                      onChange={(e) => setHours({ ...hours, [key]: { ...hours[key], closed: e.target.checked } })} />
                    {t('closed')}
                  </label>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>{t('bookingServices')}</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {services.length === 0 && (
                <p className="text-sm text-slate-500">{t('emptyProducts')}</p>
              )}
              {services.map((svc, i) => (
                <div key={i} className="flex flex-wrap items-end gap-2">
                  <div className="min-w-44 flex-1 space-y-1">
                    <Label>{t('serviceName')}</Label>
                    <Input value={svc.name} onChange={(e) => setServices(services.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} />
                  </div>
                  <div className="w-32 space-y-1">
                    <Label>{t('durationMin')}</Label>
                    <Input type="number" min="1" value={svc.duration}
                      onChange={(e) => setServices(services.map((x, j) => j === i ? { ...x, duration: Number(e.target.value) } : x))} />
                  </div>
                  <div className="w-32 space-y-1">
                    <Label>{t('priceFrom')} ({f.currency})</Label>
                    <Input type="number" min="0" step="0.01" value={svc.price}
                      onChange={(e) => setServices(services.map((x, j) => j === i ? { ...x, price: Number(e.target.value) } : x))} />
                  </div>
                  <Button variant="destructive" size="icon" onClick={() => setServices(services.filter((_, j) => j !== i))} aria-label={t('delete')}><Trash2 /></Button>
                </div>
              ))}
              <Button variant="outline" onClick={() => setServices([...services, { name: '', duration: 30, price: 0 }])}><Plus />{t('add')}</Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>{t('botBehaviour')}</CardTitle></CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2">
              {toggle('botOn', t('botIsOn'))}{toggle('voiceReply', t('voiceReply'))}
              {toggle('notifyWhatsapp', t('notifyWhatsapp'))}{toggle('notifyEmail', t('notifyEmail'))}
              {text('ownerEmail', t('ownerEmail'), 'email')}
              <div className="space-y-1.5"><Label>{t('ownerWhatsapp')}</Label>
                <PhoneInput value={f.ownerWhatsapp} onChange={(v) => setF({ ...f, ownerWhatsapp: v })} /></div>
              <div className="space-y-1.5">
                <Label htmlFor="s-threshold">{t('handoffThreshold')}</Label>
                <Select id="s-threshold" value={thresholdValue} onChange={(e) => setF({ ...f, handoffThreshold: e.target.value })}>
                  {thresholdOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </Select>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Human team (smart handoff)</CardTitle>
              <p className="text-sm text-slate-500">When the bot does not know, it alerts one available human on WhatsApp. It rotates between available people (round-robin), never always the same one. Set hours in your store timezone; empty hours = always available when switched on.</p>
            </CardHeader>
            <CardContent className="space-y-3">
              {agents.map((a, i) => (
                <div key={i} className="grid gap-2 rounded-lg bg-slate-50 p-3 sm:grid-cols-[1fr_1.4fr_auto_auto_auto]">
                  <Input placeholder="Name" value={a.name} onChange={(e) => setAgents(agents.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} />
                  <PhoneInput value={a.phone} onChange={(v) => setAgents(agents.map((x, j) => j === i ? { ...x, phone: v } : x))} />
                  <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={a.available}
                    onChange={(e) => setAgents(agents.map((x, j) => j === i ? { ...x, available: e.target.checked } : x))} /> Available</label>
                  <span className="flex items-center gap-1">
                    <Input type="time" className="w-28" value={a.from} onChange={(e) => setAgents(agents.map((x, j) => j === i ? { ...x, from: e.target.value } : x))} />
                    –
                    <Input type="time" className="w-28" value={a.to} onChange={(e) => setAgents(agents.map((x, j) => j === i ? { ...x, to: e.target.value } : x))} />
                  </span>
                  <Button variant="destructive" size="icon" onClick={() => setAgents(agents.filter((_, j) => j !== i))} aria-label="Remove"><Trash2 /></Button>
                </div>
              ))}
              <Button variant="outline" onClick={() => setAgents([...agents, { name: '', phone: '', available: true, from: '', to: '' }])}><Plus /> Add human</Button>
            </CardContent>
          </Card>
          <Button type="submit" size="lg" disabled={busy}>{busy ? t('saving') : t('save')}</Button>
        </form>
      )}
    </>
  );
}
