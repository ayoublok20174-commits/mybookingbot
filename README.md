# Siyola — WhatsApp bookings & sales for your business

Siyola is a simple dashboard + WhatsApp bot for any store or small business, anywhere in the world.
Your customers message your WhatsApp number. Siyola answers them **in their own language and dialect**,
takes bookings and orders, answers questions from information you give it, and hands the chat to you
when a human is needed.

**Live demo:** https://siyola.ayoublok20174.workers.dev
**Code:** https://github.com/ayoublok20174-commits/mybookingbot

## The 3 steps (that's all a store owner does)

1. **Create your store** — sign up, pick your country, currency and timezone (all countries/currencies supported).
2. **Connect WhatsApp** — follow the plain-English guide inside the dashboard (Settings → Connect WhatsApp).
3. **Done** — your bot answers customers 24/7. Test it first in **Test your bot** (no real WhatsApp needed).

Optional, anytime: add products & services, and **Teach your bot** by uploading a price list / FAQ
(PDF, Word or text) or pasting text. The bot only answers from what you taught it — if it doesn't know,
it asks you instead of guessing.

## Do I need any "keys"? (plain English)

- **To try the demo / test your bot: NO keys at all.** Everything works out of the box.
- **To connect a real WhatsApp number** you need two things from Meta (free to create):
  a *WhatsApp token* (a long password-like code) and your *phone number ID* (a number).
  Get them at https://developers.facebook.com → create an app → add WhatsApp.
  The site owner adds them as secret settings on Cloudflare — store owners never paste secrets into the dashboard.
- **Optional:** a Google Gemini key (free tier, https://aistudio.google.com) makes answers smarter and
  covers every language/dialect best. An OpenAI key (https://platform.openai.com) enables voice-note
  transcription and voice replies. Without them, the bot still works with built-in replies.

## Languages & currencies

- Dashboard: **English by default**, with a selector for 65 languages. English and Arabic are fully
  translated; 12 more languages have core screens translated; the rest fall back to English text for now.
  Right-to-left layout switches automatically.
- Bot: replies in the **customer's** language/dialect automatically — no fixed list. With a Gemini key
  this covers essentially all languages; without a key, built-in replies cover English/Arabic/French/Spanish
  plus detection for many more.
- Money: each store chooses its own currency (all ISO currencies). Plans are shown in USD
  (Starter $19/month, Pro $39/month, or equivalent in your currency).

## Run it on your computer (VS Code)

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000, create your store, and use **Test your bot**.
(Locally only, a demo store is seeded automatically. Demo login details for the live site are
provided privately by the site owner — they are never in this repo.)

## Deploy on Cloudflare (for the site owner)

The app runs on Cloudflare Workers (via the OpenNext adapter) with D1 (database) and Queues.
R2 file storage is optional and can be enabled later (see comments in `wrangler.toml`).

```bash
npm run cf:build     # build for Cloudflare
npm run cf:deploy    # deploy with Wrangler (needs your Cloudflare login)
```

Set secrets with `wrangler secret put <NAME>` — never commit them:
`NEXTAUTH_SECRET`, `CRON_SECRET`, `DEMO_OWNER_PASSWORD`, `DEMO_ADMIN_PASSWORD`,
and for real WhatsApp: `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`,
`WHATSAPP_VERIFY_TOKEN`, `APP_SECRET`. Optional: `GEMINI_API_KEY`, `OPENAI_API_KEY`, `RESEND_API_KEY`.

WhatsApp webhook URL to paste in Meta's dashboard:
`https://siyola.ayoublok20174.workers.dev/api/whatsapp/webhook`
(verification token = your `WHATSAPP_VERIFY_TOKEN` secret).

## What's inside (for developers)

- Next.js 14 + TypeScript + Tailwind, NextAuth (roles: super admin / store owner / staff)
- Cloudflare D1 + Drizzle ORM, Queues for sends, optional R2
- Official Meta WhatsApp Cloud API only; 24-hour window + approved templates enforced
- Idempotent webhook (no duplicate replies), 2-second debounce, message log
- Booking flow with double-booking prevention + reminders (1 day / 2 hours before, hourly cron)
- Catalog, cart, orders; image / voice-note / PDF handling; human handoff with Take over / Resume bot
- Customers (CRM) with search, tags, notes, CSV export

## Still to do before charging real customers

1. Connect a real WhatsApp Business number + Meta app review / template approval.
2. Add a Gemini key (recommended) and optionally OpenAI for voice.
3. Wire a payment provider (e.g. Stripe) — plans are displayed, checkout is not live yet.
4. Enable R2 for storing uploaded files/media long-term.
5. Optional: email provider key (Resend) for owner email alerts; WhatsApp alerts already work once connected.
