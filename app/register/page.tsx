'use client';
import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { MessageCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { CountrySelect, CurrencySelect, LangToggle, TimeZoneSelect } from '@/components/shared';
import { useLanguage } from '@/lib/i18n';
import { api } from '@/lib/api-client';
import { currencyForCountry, detectDefaults } from '@/lib/utils';

export default function RegisterPage() {
  const { t } = useLanguage(); const router = useRouter();
  const [form, setForm] = React.useState({
    storeName: '', ownerName: '', email: '', password: '',
    country: 'US', currency: 'USD', timezone: 'UTC',
  });
  const [error, setError] = React.useState(''); const [busy, setBusy] = React.useState(false);
  const touched = React.useRef(false);
  // Pre-fill country / currency / timezone from the browser, if the user hasn't chosen yet.
  React.useEffect(() => {
    if (!touched.current) setForm((f) => ({ ...f, ...detectDefaults() }));
  }, []);
  const set = (k: keyof typeof form, v: string) => {
    touched.current = true;
    setForm((f) => ({ ...f, [k]: v, ...(k === 'country' ? { currency: currencyForCountry(v) } : {}) }));
  };
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const { data, error } = await supabase.auth.signUp({
        email: form.email.trim(), password: form.password,
        options: { data: { store_name: form.storeName, owner_name: form.ownerName, country: form.country, currency: form.currency, timezone: form.timezone } },
      });
      if (error) throw new Error(error.message);
      if (!data.session) { router.push('/login'); return; }
      await api('/api/me'); // provisions this user's own store workspace
      router.push('/dashboard'); router.refresh();
    } catch (err) { setError(err instanceof Error ? err.message : t('error')); }
    finally { setBusy(false); }
  }
  const field = (key: 'storeName' | 'ownerName' | 'email' | 'password', label: string, type = 'text', autoComplete?: string) => (
    <div className="space-y-1.5">
      <Label htmlFor={key}>{label}</Label>
      <Input id={key} type={type} required autoComplete={autoComplete} minLength={key === 'password' ? 8 : undefined}
        value={form[key]} onChange={(e) => set(key, e.target.value)} />
    </div>
  );
  return (
    <main className="grid min-h-screen place-items-center bg-gradient-to-b from-brand-50 to-slate-50 p-4">
      <div className="w-full max-w-md">
        <div className="mb-4 flex items-center justify-between gap-2">
          <Link href="/" className="flex items-center gap-2 font-bold text-ink">
            <span className="grid size-9 place-items-center rounded-full bg-brand-600 text-white"><MessageCircle className="size-5" /></span>{t('appName')}
          </Link>
          <LangToggle />
        </div>
        <Card>
          <CardHeader><CardTitle className="text-xl">{t('registerTitle')}</CardTitle><CardDescription>{t('registerSub')}</CardDescription></CardHeader>
          <CardContent>
            <form onSubmit={submit} className="space-y-4">
              {field('storeName', t('storeName'), 'text', 'organization')}
              {field('ownerName', t('ownerName'), 'text', 'name')}
              {field('email', t('email'), 'email', 'email')}
              {field('password', t('password'), 'password', 'new-password')}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="country">{t('country')}</Label>
                  <CountrySelect id="country" value={form.country} onChange={(v) => set('country', v)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="currency">{t('currency')}</Label>
                  <CurrencySelect id="currency" value={form.currency} onChange={(v) => set('currency', v)} />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="timezone">{t('timezone')}</Label>
                  <TimeZoneSelect id="timezone" value={form.timezone} onChange={(v) => set('timezone', v)} />
                </div>
              </div>
              {error && <p className="rounded-md bg-red-50 p-3 text-sm text-red-700" role="alert">{error}</p>}
              <Button type="submit" className="w-full" disabled={busy}>{busy ? t('loading') : t('register')}</Button>
            </form>
            <p className="mt-4 text-center text-sm text-slate-500">
              {t('haveAccount')} <Link className="font-medium text-brand-700 hover:underline" href="/login">{t('login')}</Link>
            </p>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
