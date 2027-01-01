'use client';
import Link from 'next/link';
import { CalendarCheck, ShoppingBag, BookOpenCheck, Languages, UserRoundCheck, ShieldCheck, MessageCircle, Check } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import * as React from 'react';
import { dictionaries, useLanguage, type TKey } from '@/lib/i18n';
import { cn, fmtMoney } from '@/lib/utils';

const FEATURES: { icon: typeof CalendarCheck; title: TKey; desc: TKey }[] = [
  { icon: CalendarCheck, title: 'featBookings', desc: 'featBookingsD' },
  { icon: ShoppingBag, title: 'featOrders', desc: 'featOrdersD' },
  { icon: BookOpenCheck, title: 'featRag', desc: 'featRagD' },
  { icon: Languages, title: 'featLang', desc: 'featLangD' },
  { icon: UserRoundCheck, title: 'featHandoff', desc: 'featHandoffD' },
  { icon: ShieldCheck, title: 'featCompliance', desc: 'featComplianceD' },
];
export default function Landing() {
  const { setLang } = useLanguage();
  React.useEffect(() => { setLang('en'); }, [setLang]);
  const t = (k: TKey) => dictionaries.en?.[k] ?? k;
  const lang = 'en';
  const plans = [
    { name: 'Starter', price: 9, hot: false, feats: ['1 WhatsApp number', '1 AI agent', 'WhatsApp automation 24/7', 'Bookings & orders in chat', 'Teach your bot your business info', 'Replies in your customer’s language', '500 customer chats / month'] },
    { name: 'Growth', price: 26, hot: true, feats: ['1 WhatsApp number', '1 AI agent + human handoff team', 'WhatsApp automation 24/7', 'Bookings, orders & reminders', 'Products catalog in chat', 'Voice notes understood', '2,000 customer chats / month'] },
    { name: 'Pro', price: 32, hot: false, feats: ['1 WhatsApp number', 'AI agent + smart human routing', 'WhatsApp automation 24/7', 'Everything in Growth', 'Pre-made voice & PDF replies', 'Priority support', '5,000 customer chats / month'] },
  ];
  return (
    <div className="min-h-screen bg-white">
      <header className="sticky top-0 z-10 border-b border-slate-100 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-3">
          <div className="flex items-center gap-2 font-bold text-ink">
            <span className="grid size-9 place-items-center rounded-full bg-brand-600 text-white"><MessageCircle className="size-5" /></span>
            {t('appName')}<span className="hidden text-sm font-normal text-slate-500 md:inline">· {t('tagline')}</span>
          </div>
          <div className="flex items-center gap-2">
            <a href="mailto:servicekarfi@gmail.com" className={buttonVariants({ variant: 'ghost' })}>Contact</a>
            <Link href="/login" className={buttonVariants({ variant: 'ghost' })}>{t('login')}</Link>
            <Link href="/register" className={buttonVariants()}>{t('getStarted')}</Link>
          </div>
        </div>
      </header>

      <section className="bg-gradient-to-b from-brand-50 to-white px-4 py-20 text-center">
        <div className="mx-auto max-w-3xl">
          <h1 className="text-4xl font-extrabold leading-tight text-ink sm:text-5xl">{t('heroTitle')}</h1>
          <p className="mt-5 text-lg text-slate-600">{t('heroSub')}</p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link href="/register" className={buttonVariants({ size: 'lg' })}>{t('heroCta')}</Link>
            <a href="#pricing" className={buttonVariants({ size: 'lg', variant: 'outline' })}>{t('heroCta2')}</a>
          </div>
          <div className="mx-auto mt-10 max-w-md space-y-2 rounded-2xl border border-slate-200 bg-white p-4 text-start shadow-sm">
            <div className="w-fit rounded-2xl rounded-bl-sm bg-slate-100 px-3 py-2 text-sm" dir="auto">Hi! Can I book tomorrow at 10? 🙏</div>
            <div className="ms-auto w-fit rounded-2xl rounded-br-sm bg-brand-100 px-3 py-2 text-sm" dir="auto">Of course — tomorrow at 10:00 is free. Shall I confirm it for you? ✅</div>
            <div className="w-fit rounded-2xl rounded-bl-sm bg-slate-100 px-3 py-2 text-sm" dir="auto">Perfect! And how much does it cost?</div>
            <div className="ms-auto w-fit rounded-2xl rounded-br-sm bg-brand-100 px-3 py-2 text-sm" dir="auto">It is $25 in total. Shall I book it for you? 😊</div>
          </div>
          <p className="mx-auto mt-8 max-w-xl text-sm text-slate-500">{t('demoNote')}</p>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-16">
        <h2 className="mb-10 text-center text-3xl font-bold text-ink">{t('featTitle')}</h2>
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(({ icon: Icon, title, desc }) => (
            <Card key={title}>
              <CardHeader>
                <span className="mb-2 grid size-11 place-items-center rounded-xl bg-brand-50 text-brand-700"><Icon className="size-6" /></span>
                <CardTitle>{t(title)}</CardTitle>
              </CardHeader>
              <CardContent className="text-slate-600">{t(desc)}</CardContent>
            </Card>
          ))}
        </div>
      </section>

      <section id="pricing" className="bg-slate-50 px-4 py-16">
        <h2 className="mb-3 text-center text-3xl font-bold text-ink">{t('pricing')}</h2>
        <p className="mb-10 text-center text-sm text-slate-500">{t('pricingNote')}</p>
        <div className="mx-auto grid max-w-5xl gap-5 sm:grid-cols-3">
          {plans.map((p) => (
            <Card key={p.name} className={p.hot ? 'border-brand-500 ring-2 ring-brand-100' : ''}>
              <CardHeader>
                <CardTitle>{p.name}</CardTitle>
                <div className="pt-2">
                  <span className="text-4xl font-extrabold text-ink">{fmtMoney(p.price, 'USD', lang)}</span>{' '}
                  <span className="text-slate-500">{t('perMonth')}</span>
                </div>
              </CardHeader>
              <CardContent>
                <ul className="mb-6 space-y-2 text-sm text-slate-600">
                  {p.feats.map((f) => (
                    <li key={f} className="flex gap-2"><Check className="size-4 shrink-0 text-brand-600" />{f.trim()}</li>
                  ))}
                </ul>
                <Link href="/register" className={cn(buttonVariants({ variant: p.hot ? 'default' : 'outline' }), 'w-full')}>{t('getStarted')}</Link>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>
      <section id="contact" className="px-4 py-16 text-center">
        <h2 className="mb-3 text-3xl font-bold text-ink">Contact</h2>
        <p className="mb-6 text-slate-600">Questions before you start? Email us and we will reply fast.</p>
        <a href="mailto:servicekarfi@gmail.com?subject=Siyola%20question" className={buttonVariants({ size: 'lg' })}>
          servicekarfi@gmail.com
        </a>
      </section>
      <footer className="px-4 py-8 text-center text-sm text-slate-500">
        {t('footer')} · <a className="underline" href="mailto:servicekarfi@gmail.com">Contact: servicekarfi@gmail.com</a>
      </footer>
    </div>
  );
}
