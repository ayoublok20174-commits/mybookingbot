'use client';
import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { getSession, signIn } from 'next-auth/react';
import { MessageCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { LangToggle } from '@/components/shared';
import { useLanguage } from '@/lib/i18n';

export default function LoginPage() {
  const { t } = useLanguage(); const router = useRouter();
  const [email, setEmail] = React.useState(''); const [password, setPassword] = React.useState('');
  const [error, setError] = React.useState(''); const [busy, setBusy] = React.useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const res = await signIn('credentials', { email: email.trim(), password, redirect: false });
      if (!res || res.error) { setError(t('invalidCreds')); return; }
      const session = await getSession();
      const role = (session?.user as { role?: string } | undefined)?.role;
      router.push(role === 'super_admin' ? '/admin' : '/dashboard');
      router.refresh();
    } catch { setError(t('invalidCreds')); }
    finally { setBusy(false); }
  }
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
          <CardHeader><CardTitle className="text-xl">{t('loginTitle')}</CardTitle><CardDescription>{t('loginSub')}</CardDescription></CardHeader>
          <CardContent>
            <form onSubmit={submit} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="email">{t('email')}</Label>
                <Input id="email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@store.com" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="password">{t('password')}</Label>
                <Input id="password" type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
              </div>
              {error && <p className="rounded-md bg-red-50 p-3 text-sm text-red-700" role="alert">{error}</p>}
              <Button type="submit" className="w-full" disabled={busy}>{busy ? t('loading') : t('login')}</Button>
            </form>
            <p className="mt-6 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">{t('demoNote')}</p>
            <p className="mt-4 text-center text-sm text-slate-500">
              {t('noAccount')} <Link className="font-medium text-brand-700 hover:underline" href="/register">{t('register')}</Link>
            </p>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
