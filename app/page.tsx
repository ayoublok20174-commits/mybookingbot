'use client';
import * as React from 'react';
import Link from 'next/link';
import { CalendarCheck, ShoppingBag, BookOpenCheck, Languages, UserRoundCheck, ShieldCheck, MessageCircle, Check, Mail, Sparkles, GraduationCap, Plane, Home, HeartPulse, Store, Truck } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { LangToggle } from '@/components/shared';
import { useLanguage, type TKey } from '@/lib/i18n';
import { cn, fmtMoney } from '@/lib/utils';

const FEATURES: { icon: typeof CalendarCheck; title: TKey; desc: TKey }[] = [
  { icon: CalendarCheck, title: 'featBookings', desc: 'featBookingsD' },
  { icon: ShoppingBag, title: 'featOrders', desc: 'featOrdersD' },
  { icon: BookOpenCheck, title: 'featRag', desc: 'featRagD' },
  { icon: Languages, title: 'featLang', desc: 'featLangD' },
  { icon: UserRoundCheck, title: 'featHandoff', desc: 'featHandoffD' },
  { icon: ShieldCheck, title: 'featCompliance', desc: 'featComplianceD' },
];

// Landing copy in the main languages; other dashboard languages fall back to English here.
const L: Record<string, Record<string, string>> = {
  en: { pricing: 'Pricing', sectors: 'Sectors', how: 'How it works', blog: 'Blog', contact: 'Contact',
    sectorsT: 'Made for your sector', sectorsS: 'One bot, tuned for how your customers already buy and book.',
    howT: 'How it works', s1: 'Connect WhatsApp', s1d: 'Paste your Meta details once in the dashboard. No code, no developer.',
    s2: 'Teach your bot', s2d: 'Add your prices, hours, products and policies — text, PDF or voice.',
    s3: 'Bot replies automatically', s3d: 'Customers get instant answers, bookings and orders, 24/7, in their own language.',
    blogT: 'Blog — tips & guides' },
  ar: { pricing: 'الأسعار', sectors: 'القطاعات', how: 'كيف يعمل', blog: 'المدونة', contact: 'اتصل بنا',
    sectorsT: 'مصمم لقطاعك', sectorsS: 'بوت واحد، مضبوط على طريقة شراء وحجز عملائك.',
    howT: 'كيف يعمل', s1: 'اربط واتساب', s1d: 'الصق بيانات Meta مرة واحدة في لوحة التحكم. بدون كود.',
    s2: 'علّم البوت', s2d: 'أضف الأسعار والأوقات والمنتجات — نص أو PDF أو صوت.',
    s3: 'البوت يرد تلقائياً', s3d: 'ردود فورية وحجوزات وطلبات، 24/7، بلغة العميل.',
    blogT: 'المدونة — نصائح وأدلة' },
  fr: { pricing: 'Tarifs', sectors: 'Secteurs', how: 'Comment ça marche', blog: 'Blog', contact: 'Contact',
    sectorsT: 'Conçu pour votre secteur', sectorsS: 'Un seul bot, adapté à la façon dont vos clients achètent et réservent.',
    howT: 'Comment ça marche', s1: 'Connectez WhatsApp', s1d: 'Collez vos identifiants Meta une fois. Sans code.',
    s2: 'Formez votre bot', s2d: 'Ajoutez prix, horaires, produits — texte, PDF ou voix.',
    s3: 'Le bot répond tout seul', s3d: 'Réponses instantanées, réservations et commandes, 24/7, dans la langue du client.',
    blogT: 'Blog — conseils & guides' },
  es: { pricing: 'Precios', sectors: 'Sectores', how: 'Cómo funciona', blog: 'Blog', contact: 'Contacto',
    sectorsT: 'Hecho para tu sector', sectorsS: 'Un solo bot, ajustado a cómo tus clientes compran y reservan.',
    howT: 'Cómo funciona', s1: 'Conecta WhatsApp', s1d: 'Pega tus datos de Meta una vez. Sin código.',
    s2: 'Enseña a tu bot', s2d: 'Añade precios, horarios y productos — texto, PDF o voz.',
    s3: 'El bot responde solo', s3d: 'Respuestas instantáneas, reservas y pedidos, 24/7, en el idioma del cliente.',
    blogT: 'Blog — consejos y guías' },
};
const SECTORS = [
  { icon: Sparkles, name: 'Beauty & Salons', desc: 'Bookings, price lists and reminders for salons, spas and clinics — no more missed appointments.' },
  { icon: Truck, name: 'Cash on Delivery', desc: 'Confirm COD orders, collect addresses and reduce fake orders automatically in chat.' },
  { icon: Store, name: 'E-commerce', desc: 'Show your catalog, answer product questions and take orders inside WhatsApp.' },
  { icon: Plane, name: 'Travel Agency', desc: 'Quotes, itineraries and booking follow-ups answered instantly, day and night.' },
  { icon: GraduationCap, name: 'Training & Coaching', desc: 'Course info, schedules and enrollment handled while you teach.' },
  { icon: Home, name: 'Real Estate', desc: 'Qualify buyers and renters, share listings and book viewings automatically.' },
  { icon: HeartPulse, name: 'Education & Clinics', desc: 'Admissions, appointments and FAQs answered in the customer’s own language.' },
  { icon: ShoppingBag, name: 'Restaurants & Retail', desc: 'Menus, opening hours, delivery orders and offers — all in one chat.' },
];
const POSTS = [
  { title: 'How to connect your WhatsApp Business number in 10 minutes', desc: 'A step-by-step guide: Meta app, Phone Number ID, access token, App Secret and webhook — explained in plain words, no developer needed.' },
  { title: 'Teach your bot once, answer customers forever', desc: 'What to upload so your bot answers prices, hours and policies correctly — and when it should hand over to a human instead of guessing.' },
  { title: '5 WhatsApp automations that save small businesses hours every week', desc: 'Instant greetings in the customer’s dialect, booking reminders, catalog replies, voice-note understanding and smart human routing.' },
];

export default function Landing() {
  const { t, lang } = useLanguage();
  const l = L[lang] ?? L.en;
  const plans = [
    { name: 'Starter', price: 9, hot: false, feats: ['1 WhatsApp number', '1 AI agent', 'WhatsApp automation 24/7', 'Bookings & orders in chat', 'Teach your bot your business info', 'Replies in your customer’s language', '500 customer chats / month'] },
    { name: 'Growth', price: 26, hot: true, feats: ['1 WhatsApp number', '1 AI agent + human handoff team', 'WhatsApp automation 24/7', 'Bookings, orders & reminders', 'Products catalog in chat', 'Voice notes understood', '2,000 customer chats / month'] },
    { name: 'Pro', price: 32, hot: false, feats: ['1 WhatsApp number', 'AI agent + smart human routing', 'WhatsApp automation 24/7', 'Everything in Growth', 'Pre-made voice & PDF replies', 'Priority support', '5,000 customer chats / month'] },
  ];
  const nav = [
    { href: '#pricing', label: l.pricing }, { href: '#sectors', label: l.sectors },
    { href: '#how-it-works', label: l.how }, { href: '#blog', label: l.blog },
    { href: 'mailto:servicekarfi@gmail.com', label: l.contact },
  ];
  return (
    <div className="min-h-screen bg-white">
      <header className="sticky top-0 z-20 border-b border-slate-100 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-3">
          <div className="flex items-center gap-2 font-bold text-ink">
            <span className="grid size-9 place-items-center rounded-full bg-brand-600 text-white"><MessageCircle className="size-5" /></span>
            {t('appName')}
          </div>
          <nav className="order-3 flex w-full flex-wrap items-center gap-1 text-sm font-medium text-slate-700 md:order-2 md:w-auto">
            {nav.map((n) => <a key={n.href} href={n.href} className="rounded-md px-2.5 py-1.5 hover:bg-slate-100">{n.label}</a>)}
          </nav>
          <div className="order-2 flex items-center gap-2 md:order-3">
            <LangToggle />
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

      <section id="sectors" className="scroll-mt-24 bg-slate-50 px-4 py-16">
        <div className="mx-auto max-w-6xl">
          <h2 className="mb-3 text-center text-3xl font-bold text-ink">{l.sectorsT}</h2>
          <p className="mb-10 text-center text-sm text-slate-500">{l.sectorsS}</p>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {SECTORS.map(({ icon: Icon, name, desc }) => (
              <Card key={name}>
                <CardHeader>
                  <span className="mb-2 grid size-11 place-items-center rounded-xl bg-brand-50 text-brand-700"><Icon className="size-6" /></span>
                  <CardTitle className="text-lg">{name}</CardTitle>
                </CardHeader>
                <CardContent className="text-sm text-slate-600">{desc}</CardContent>
              </Card>
            ))}
          </div>
        </div>
      </section>

      <section id="how-it-works" className="mx-auto max-w-6xl scroll-mt-24 px-4 py-16">
        <h2 className="mb-10 text-center text-3xl font-bold text-ink">{l.howT}</h2>
        <div className="grid gap-5 sm:grid-cols-3">
          {[[l.s1, l.s1d], [l.s2, l.s2d], [l.s3, l.s3d]].map(([title, desc], i) => (
            <Card key={title}>
              <CardHeader>
                <span className="mb-2 grid size-11 place-items-center rounded-full bg-brand-600 text-lg font-bold text-white">{i + 1}</span>
                <CardTitle>{title}</CardTitle>
              </CardHeader>
              <CardContent className="text-slate-600">{desc}</CardContent>
            </Card>
          ))}
        </div>
      </section>

      <section id="pricing" className="scroll-mt-24 bg-slate-50 px-4 py-16">
        <h2 className="mb-3 text-center text-3xl font-bold text-ink">{l.pricing}</h2>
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
                    <li key={f} className="flex gap-2"><Check className="size-4 shrink-0 text-brand-600" />{f}</li>
                  ))}
                </ul>
                <Link href="/register" className={cn(buttonVariants({ variant: p.hot ? 'default' : 'outline' }), 'w-full')}>{t('getStarted')}</Link>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      <section id="blog" className="mx-auto max-w-6xl scroll-mt-24 px-4 py-16">
        <h2 className="mb-10 text-center text-3xl font-bold text-ink">{l.blogT}</h2>
        <div className="grid gap-5 sm:grid-cols-3">
          {POSTS.map((post) => (
            <Card key={post.title}>
              <CardHeader><CardTitle className="text-lg leading-snug">{post.title}</CardTitle></CardHeader>
              <CardContent className="text-sm text-slate-600">{post.desc}</CardContent>
            </Card>
          ))}
        </div>
      </section>

      <footer className="border-t border-slate-100 bg-slate-50 px-4 py-12">
        <div className="mx-auto grid max-w-6xl gap-8 text-sm text-slate-600 sm:grid-cols-4">
          <div>
            <div className="mb-2 flex items-center gap-2 font-bold text-ink">
              <span className="grid size-8 place-items-center rounded-full bg-brand-600 text-white"><MessageCircle className="size-4" /></span>
              {t('appName')}
            </div>
            <p>{t('tagline')}</p>
            <div className="mt-4 flex gap-2" aria-label="Social media">
              {['Instagram', 'Facebook', 'X', 'LinkedIn', 'YouTube', 'TikTok'].map((name) => (
                <a key={name} href="#" aria-label={name} title={name}
                  className="grid size-8 place-items-center rounded-full border border-slate-200 bg-white text-xs font-semibold text-slate-500 transition hover:text-brand-700">
                  {name[0]}
                </a>
              ))}
            </div>
          </div>
          <div>
            <h3 className="mb-3 font-semibold text-ink">Product</h3>
            <ul className="space-y-2">
              <li><a className="hover:underline" href="#pricing">{l.pricing}</a></li>
              <li><a className="hover:underline" href="#sectors">{l.sectors}</a></li>
              <li><a className="hover:underline" href="#how-it-works">{l.how}</a></li>
              <li><a className="hover:underline" href="#blog">{l.blog}</a></li>
            </ul>
          </div>
          <div>
            <h3 className="mb-3 font-semibold text-ink">Legal</h3>
            <ul className="space-y-2">
              <li><Link className="hover:underline" href="/privacy">Privacy Policy</Link></li>
              <li><Link className="hover:underline" href="/terms">Terms of Service</Link></li>
              <li><Link className="hover:underline" href="/refund">Refund Policy</Link></li>
              <li><Link className="hover:underline" href="/copyright">Copyright</Link></li>
            </ul>
          </div>
          <div>
            <h3 className="mb-3 font-semibold text-ink">{l.contact}</h3>
            <ul className="space-y-2">
              <li><a className="hover:underline" href="mailto:servicekarfi@gmail.com">servicekarfi@gmail.com</a></li>
              <li><a className="hover:underline" href="https://wa.me/212698101518" target="_blank" rel="noreferrer">WhatsApp: +212 698 101 518</a></li>
            </ul>
          </div>
        </div>
        <p className="mx-auto mt-10 max-w-6xl border-t border-slate-200 pt-5 text-center text-xs text-slate-400">
          © 2027 {t('appName')}. All rights reserved. WhatsApp is a trademark of Meta Platforms, Inc.
        </p>
      </footer>

      {/* Floating contact buttons — the only two on the page */}
      <a href="mailto:servicekarfi@gmail.com?subject=Siyola%20question" aria-label="Contact us by email"
        className="fixed bottom-5 left-5 z-30 flex items-center gap-2 rounded-full border border-slate-200 bg-white/95 px-4 py-2 text-sm font-medium text-slate-700 shadow-md backdrop-blur transition hover:shadow-lg">
        <Mail className="size-4" /> {l.contact}
      </a>
      <a href="https://wa.me/212698101518?text=Hello%20Siyola!" target="_blank" rel="noreferrer" aria-label="Chat on WhatsApp"
        className="fixed bottom-5 right-5 z-30 grid size-12 place-items-center rounded-full bg-[#25D366] text-white shadow-md transition hover:scale-105 hover:shadow-lg">
        <svg viewBox="0 0 32 32" className="size-8 fill-current" aria-hidden="true"><path d="M16 3C9.4 3 4 8.3 4 14.9c0 2.6.8 5 2.3 7L4.5 29l7.3-1.9c1.3.7 2.7 1 4.2 1 6.6 0 12-5.3 12-11.9S22.6 3 16 3zm0 21.7c-1.5 0-2.9-.4-4.2-1.1l-.3-.2-3.1.8.8-3-.2-.3c-.9-1.4-1.4-3-1.4-4.7C7.6 10.6 11.4 6.9 16 6.9s8.4 3.7 8.4 8.3-3.8 9.5-8.4 9.5zm4.6-6.9c-.3-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1-.2.3-.7.8-.8 1-.1.2-.3.2-.5.1-2.3-1.1-3.8-2.6-4.7-4.2-.2-.4.2-.4.6-1.3.1-.2 0-.4 0-.5l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5c-.2 0-.5.1-.7.3-.9.9-1.1 2.2-.2 4.1 1.1 2.4 2.9 4.4 5.3 5.7 2 .9 2.4 1 3.3.8.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.1-1.2 0-.1-.2-.2-.5-.3z"/></svg>
      </a>
    </div>
  );
}
