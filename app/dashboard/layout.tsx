'use client';
import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { LayoutDashboard, MessagesSquare, CalendarCheck, ShoppingBag, Package, BookOpen, FileText, Users, FlaskConical, Settings, CreditCard, ShieldCheck, Menu, X, LogOut, MessageCircle, Activity } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { LangToggle, Loading } from '@/components/shared';
import { useLanguage, type TKey } from '@/lib/i18n';
import { api } from '@/lib/api-client';
import { cn } from '@/lib/utils';

const NAV: { href: string; key: TKey; icon: typeof LayoutDashboard }[] = [
  { href: '/dashboard', key: 'overview', icon: LayoutDashboard },
  { href: '/dashboard/conversations', key: 'conversations', icon: MessagesSquare },
  { href: '/dashboard/bookings', key: 'bookings', icon: CalendarCheck },
  { href: '/dashboard/orders', key: 'orders', icon: ShoppingBag },
  { href: '/dashboard/products', key: 'products', icon: Package },
  { href: '/dashboard/knowledge-base', key: 'knowledgeBase', icon: BookOpen },
  { href: '/dashboard/templates', key: 'templates', icon: FileText },
  { href: '/dashboard/contacts', key: 'contacts', icon: Users },
  { href: '/dashboard/simulator', key: 'simulator', icon: FlaskConical },
  { href: '/dashboard/whatsapp', key: 'whatsappSettings', icon: MessageCircle },
  { href: '/dashboard/webhook-logs', key: 'webhookLogs', icon: Activity },
  { href: '/dashboard/settings', key: 'settings', icon: Settings },
  { href: '/dashboard/billing', key: 'billing', icon: CreditCard },
];
export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { t } = useLanguage(); const router = useRouter(); const pathname = usePathname();
  const [email, setEmail] = React.useState(''); const [status, setStatus] = React.useState<'loading'|'authenticated'|'unauthenticated'>('loading');
  const [open, setOpen] = React.useState(false);
  const [storeName, setStoreName] = React.useState('');
  const [botOn, setBotOn] = React.useState<boolean | null>(null);
  const role: string = 'owner'; const roleLabel = t('roleOwner');

  React.useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) { setEmail(data.session.user.email ?? ''); setStatus('authenticated'); }
      else { setStatus('unauthenticated'); router.replace('/login'); }
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, sess) => {
      if (!sess) { setStatus('unauthenticated'); router.replace('/login'); }
    });
    return () => sub.subscription.unsubscribe();
  }, [router]);
  React.useEffect(() => {
    if (status !== 'authenticated') return;
    api<any>('/api/me').then((d) => {
      if (d?.store?.name) setStoreName(d.store.name);
      if (d?.store?.botOn !== undefined) setBotOn(Boolean(d.store.botOn));
    }).catch(() => {});
    api<any>('/api/settings').then((d) => {
      const s = d?.store ?? d;
      if (s?.name) setStoreName(s.name);
      if (s?.botOn !== undefined) setBotOn(Boolean(s.botOn));
      else if (d?.settings?.botOn !== undefined) setBotOn(Boolean(d.settings.botOn));
    }).catch(() => {});
  }, [status, pathname]);
  async function toggleBot() {
    if (botOn === null) return;
    const next = !botOn; setBotOn(next);
    try { await api('/api/settings', { method: 'PATCH', json: { botOn: next } }); }
    catch { setBotOn(!next); }
  }
  if (status === 'loading' || status === 'unauthenticated') return <Loading />;
  const sidebar = (
    <div className="flex h-full flex-col">
      <Link href="/" className="flex items-center gap-2 px-4 py-4 font-bold text-ink">
        <span className="grid size-9 place-items-center rounded-full bg-brand-600 text-white"><MessageCircle className="size-5" /></span>
        <span>{t('appName')}{storeName && <span className="block max-w-[160px] truncate text-xs font-normal text-slate-500">{storeName}</span>}</span>
      </Link>
      <nav className="flex-1 space-y-1 overflow-y-auto px-3 pb-4">
        {NAV.map(({ href, key, icon: Icon }) => {
          const active = href === '/dashboard' ? pathname === href : pathname.startsWith(href);
          return (
            <Link key={href} href={href} onClick={() => setOpen(false)}
              className={cn('flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium', active ? 'bg-brand-50 text-brand-700' : 'text-slate-600 hover:bg-slate-50')}>
              <Icon className="size-4 shrink-0" />{t(key)}
            </Link>
          );
        })}
      </nav>
      <div className="space-y-2 border-t border-slate-100 p-3">
        <button onClick={toggleBot} disabled={botOn === null} aria-pressed={!!botOn}
          className="flex w-full items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm font-medium disabled:opacity-50">
          <span>{botOn ? t('botIsOn') : t('botIsOff')}</span>
          <span className={cn('relative h-6 w-11 shrink-0 rounded-full transition-colors', botOn ? 'bg-brand-600' : 'bg-slate-300')}>
            <span className={cn('absolute top-0.5 size-5 rounded-full bg-white shadow transition-all', botOn ? 'start-[22px]' : 'start-0.5')} />
          </span>
        </button>
        <div className="truncate px-1 text-xs text-slate-500">{email}{roleLabel ? ` · ${roleLabel}` : ''}</div>
        <Button variant="ghost" className="w-full justify-start" onClick={async () => { await supabase.auth.signOut(); router.push('/'); }}><LogOut />{t('logout')}</Button>
      </div>
    </div>
  );
  return (
    <div className="min-h-screen bg-slate-50">
      <aside className="fixed inset-y-0 start-0 z-30 hidden w-64 border-e border-slate-200 bg-white lg:block">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 start-0 w-64 bg-white shadow-xl">{sidebar}</aside>
        </div>
      )}
      <div className="lg:ps-64">
        <header className="sticky top-0 z-20 flex items-center justify-between gap-2 border-b border-slate-200 bg-white/90 px-4 py-3 backdrop-blur">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setOpen(!open)} aria-label="Menu">{open ? <X /> : <Menu />}</Button>
          <span className="truncate font-semibold text-ink lg:hidden">{storeName || t('appName')}</span>
          <span className="hidden lg:block" />
          <LangToggle />
        </header>
        <main className="mx-auto max-w-7xl p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
