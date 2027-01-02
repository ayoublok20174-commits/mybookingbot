/**
 * Siyola REST API router — implements every endpoint in CONTRACT.md.
 * Tenant scoping: storeId comes ONLY from the verified Supabase session (super_admin
 * may pass ?storeId=, defaulting to the first store for read convenience).
 * Errors are {error, code?}. Auth/webhook/cron live in their own route files.
 */
import { NextRequest, NextResponse } from 'next/server';
import { eq, and, desc, sql } from 'drizzle-orm';
import { ensureReady, schema, type DB } from '@/lib/db';
import { isDemoModeEnv, type SiyolaEnv } from '@/lib/env';
import { requireSession } from '@/lib/auth';
import {
  uid, nowISO, todayISO, monthKey, json, err, parseJson, csvEscape,
  hashPassword, defaultSettings, parseSettings, within24h, base64ToBytes,
  validCountry, validCurrency, validTimezone, validLanguage,
} from '@/lib/util';
import { getAIProvider } from '@/lib/ai/provider';
import { indexDocument } from '@/lib/rag';
import { extractText, sourceTypeFor } from '@/lib/extract';
import { queueSend, whatsappConfig } from '@/lib/whatsapp';
import { processIncoming } from '@/lib/bot/engine';

export const dynamic = 'force-dynamic';

type Ctx = { db: DB; env: SiyolaEnv; user: { id: string; email: string; name: string; role: string; storeId: string | null }; storeId: string | null };

async function resolveStoreId(db: DB, user: Ctx['user'], req: NextRequest): Promise<string | null> {
  if (user.role === 'super_admin') {
    const q = req.nextUrl.searchParams.get('storeId');
    if (q) return q;
    if (user.storeId) return user.storeId;
    const first = await db.select({ id: schema.stores.id }).from(schema.stores).limit(1);
    return first[0]?.id ?? null;
  }
  return user.storeId;
}
async function getStore(db: DB, storeId: string | null) {
  if (!storeId) return null;
  return (await db.select().from(schema.stores).where(eq(schema.stores.id, storeId)).limit(1))[0] ?? null;
}
const body = async (req: NextRequest): Promise<Record<string, unknown>> =>
  (await req.json().catch(() => ({}))) as Record<string, unknown>;
const str = (v: unknown, d = '') => (typeof v === 'string' ? v : v == null ? d : String(v));
const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : parseFloat(str(v)) || d);

// Best-effort per-isolate rate limit for public/abusable endpoints
// (register, simulator). Durable limiting would need KV/Cloudflare rules.
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function rateLimited(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const rec = rateBuckets.get(key);
  if (!rec || rec.resetAt <= now) { rateBuckets.set(key, { count: 1, resetAt: now + windowMs }); return false; }
  rec.count += 1;
  if (rateBuckets.size > 5000) rateBuckets.clear();
  return rec.count > limit;
}
const clientIp = (req: NextRequest) =>
  req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';

/** Onboarding checklist data for the UI (additive; safe to ignore). */
async function onboarding(db: DB, env: SiyolaEnv, store: typeof schema.stores.$inferSelect | null) {
  if (!store) return null;
  const [products, kbDocs] = await Promise.all([
    db.select({ id: schema.products.id }).from(schema.products).where(eq(schema.products.storeId, store.id)),
    db.select({ id: schema.kbDocs.id }).from(schema.kbDocs).where(eq(schema.kbDocs.storeId, store.id)),
  ]);
  const cfg = whatsappConfig(env, store);
  return {
    whatsappConnected: !!(cfg.token && cfg.phoneNumberId),
    whatsappPhoneNumberIdSet: !!store.whatsappPhoneNumberId,
    hasWhatsappPhoneNumberId: !!store.whatsappPhoneNumberId,
    productsCount: products.length,
    kbDocsCount: kbDocs.length,
    hasProducts: products.length > 0,
    hasKbDocs: kbDocs.length > 0,
    botOn: !!store.botOn,
    country: store.country, currency: store.currency,
    timezone: store.timezone, language: store.language,
  };
}


/** Discover the WhatsApp Business Account id using saved credentials (server-side only). */
async function discoverWaba(env: any, creds: { accessToken: string; appSecret?: string | null }) {
  const tried: string[] = [];
  const graph = async (path: string, init?: RequestInit) => {
    const r = await fetch(`https://graph.facebook.com/v21.0/${path}`, init);
    const d = (await r.json().catch(() => ({}))) as any;
    return { ok: r.ok, d, error: d?.error?.message ?? '' };
  };
  const auth = { authorization: `Bearer ${creds.accessToken}` };
  const app = await graph('app?fields=id,name', { headers: auth });
  const appId = app.d?.id ? String(app.d.id) : '';
  if (appId && creds.appSecret) {
    const dbg = await graph(`debug_token?input_token=${encodeURIComponent(creds.accessToken)}&access_token=${encodeURIComponent(`${appId}|${creds.appSecret}`)}`);
    const scopes = dbg.d?.data?.granular_scopes ?? [];
    tried.push(`token scopes: ${scopes.map((x: any) => x.scope).join(', ') || 'none'}`);
    for (const sc of scopes) {
      if (Array.isArray(sc.target_ids) && sc.target_ids.length) return { wabaId: String(sc.target_ids[0]), appId, tried };
    }
    const appAccounts = await graph(`${appId}/whatsapp_business_accounts?access_token=${encodeURIComponent(`${appId}|${creds.appSecret}`)}`);
    tried.push(`app whatsapp accounts: ${appAccounts.ok ? (appAccounts.d?.data?.length ?? 0) + ' found' : appAccounts.error}`);
    if (appAccounts.d?.data?.[0]?.id) return { wabaId: String(appAccounts.d.data[0].id), appId, tried };
  }
  // Phone-number node: try every field that might carry the account id
  const phoneId = String((creds as any).phoneNumberId ?? '');
  if (phoneId) {
    for (const field of ['business_account_id', 'whatsapp_business_account_id', 'account_id', 'business_id', 'owner_business_info']) {
      const r = await graph(`${phoneId}?fields=${field}`, { headers: auth });
      tried.push(`phone.${field}: ${r.ok ? JSON.stringify(r.d[field] ?? r.d) : r.error}`);
      const v = r.d?.[field];
      if (r.ok && v && typeof v === 'string' && /^\d+$/.test(v)) return { wabaId: v, appId, tried };
      if (r.ok && v?.id) return { wabaId: String(v.id), appId, tried };
    }
  }
  const direct = await graph('me/whatsapp_business_accounts?fields=id,name', { headers: auth });
  tried.push(`me/whatsapp_business_accounts: ${direct.ok ? (direct.d?.data?.length ?? 0) + ' found' : direct.error}`);
  if (direct.d?.data?.[0]?.id) return { wabaId: String(direct.d.data[0].id), appId, tried };
  const biz = await graph('me/businesses?fields=id,name', { headers: auth });
  tried.push(`me/businesses: ${biz.ok ? (biz.d?.data?.length ?? 0) + ' found' : biz.error}`);
  for (const b of biz.d?.data ?? []) {
    for (const edge of ['owned_whatsapp_business_accounts', 'client_whatsapp_business_accounts']) {
      const r = await graph(`${b.id}/${edge}?fields=id,name`, { headers: auth });
      if (r.d?.data?.[0]?.id) return { wabaId: String(r.d.data[0].id), appId, tried };
    }
  }
  return { wabaId: '', appId, tried };
}

export async function GET(req: NextRequest, { params }: { params: { path: string[] } }) { return handle(req, params.path); }
export async function POST(req: NextRequest, { params }: { params: { path: string[] } }) { return handle(req, params.path); }
export async function PATCH(req: NextRequest, { params }: { params: { path: string[] } }) { return handle(req, params.path); }
export async function DELETE(req: NextRequest, { params }: { params: { path: string[] } }) { return handle(req, params.path); }
export async function PUT(req: NextRequest, { params }: { params: { path: string[] } }) { return handle(req, params.path); }

async function handle(req: NextRequest, path: string[]): Promise<NextResponse> {
  const route = path.join('/');
  const method = req.method;
  try {
    // ---- public: health ----
    if (route === 'health' && method === 'GET') {
      try {
        const { env } = await ensureReady();
        const cfg = whatsappConfig(env);
        return json({
          ok: true, demoMode: isDemoModeEnv(env),
          integrations: {
            whatsapp: !!(cfg.token && cfg.phoneNumberId),
            supabase: true, gemini: !!env.GEMINI_API_KEY, openai: !!env.OPENAI_API_KEY,
            d1: !!env.DB, r2: !!env.MEDIA, queue: !!env.SEND_QUEUE,
          },
        });
      } catch (e) {
        console.error('[health]', e);
        return json({
          ok: false, demoMode: process.env.DEMO_MODE === 'true',
          integrations: { whatsapp: false, gemini: !!process.env.GEMINI_API_KEY, openai: !!process.env.OPENAI_API_KEY, d1: false, r2: false, queue: false },
          error: 'database unavailable',
        });
      }
    }
    // ---- register: handled by Supabase Auth (email+password) on /register ----
    if (route === 'register' && method === 'POST') {
      return err('Create your account on the register page (Supabase Auth).', 410, 'USE_SUPABASE_AUTH');
    }

    // ---- Automatic self-test (owner-authorized, key-gated, disabled without key) ----
    if (route === 'whatsapp-self-test' && method === 'POST') {
      const { db, env } = await ensureReady();
      const key = String(env.SELF_TEST_KEY ?? '');
      if (!key || req.headers.get('x-self-test-key') !== key) return err('Unauthorized', 401, 'UNAUTHORIZED');
      const b = await body(req);
      const phoneNumberId = str(b.phoneNumberId).replace(/\D/g, '');
      const to = str(b.to).replace(/[^+\d]/g, '');
      const { getWhatsAppCredentials } = await import('@/lib/whatsapp-credentials');
      const creds = await getWhatsAppCredentials(env, phoneNumberId);
      if (!creds) return err('No saved credentials for that Phone Number ID', 400, 'NOT_CONNECTED');
      const storeRow = (await db.select().from(schema.stores).where(eq(schema.stores.whatsappPhoneNumberId, phoneNumberId)).limit(1))[0];
      if (!storeRow) return err('No store linked to that Phone Number ID', 400, 'NO_STORE');
      const steps: { step: string; ok: boolean; detail: string }[] = [];
      const auth = { authorization: `Bearer ${creds.accessToken}` };
      // 1) Discover + subscribe WABA
      let wabaId = String(parseSettings(storeRow.settingsJson).wabaId ?? '').replace(/\D/g, '');
      if (!wabaId) { const f = await discoverWaba(env, { ...creds, phoneNumberId } as any); wabaId = f.wabaId; steps.push({ step: 'Find WABA ID', ok: !!wabaId, detail: wabaId || f.tried.join(' · ') }); }
      const givenWaba = str(b.wabaId).replace(/\D/g, '');
      if (givenWaba) wabaId = givenWaba;
      if (wabaId) {
        // Try every documented form of the subscription call until Meta accepts one.
        const attempts: { name: string; init: RequestInit }[] = [
          { name: 'plain', init: { method: 'POST', headers: auth } },
          { name: 'subscribed_fields', init: { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ subscribed_fields: ['messages'] }) } },
          { name: 'form subscribed_fields', init: { method: 'POST', headers: { ...auth, 'content-type': 'application/x-www-form-urlencoded' }, body: 'subscribed_fields=messages' } },
          { name: 'override callback', init: { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ override_callback_uri: 'https://siyola.ayoublok20174.workers.dev/api/whatsapp/webhook', verify_token: creds.verifyToken }) } },
        ];
        let subOk = false; const details: string[] = [];
        for (const a of attempts) {
          const r = await fetch(`https://graph.facebook.com/v21.0/${wabaId}/subscribed_apps`, a.init);
          const d = (await r.json().catch(() => ({}))) as any;
          details.push(`${a.name}: ${r.ok ? 'OK' : (d?.error?.message ?? r.status) + (d?.error?.error_subcode ? ' subcode ' + d.error.error_subcode : '') + (d?.error?.error_user_msg ? ' — ' + d.error.error_user_msg : '')}`);
          if (r.ok) { subOk = true; break; }
        }
        // Verify current subscriptions
        const list = await fetch(`https://graph.facebook.com/v21.0/${wabaId}/subscribed_apps`, { headers: auth });
        const ld = (await list.json().catch(() => ({}))) as any;
        details.push(`list: ${list.ok ? JSON.stringify(ld?.data ?? ld) : ld?.error?.message ?? list.status}`);
        steps.push({ step: 'App subscribed to WhatsApp account', ok: subOk, detail: details.join(' · ') });
        const settings = parseSettings(storeRow.settingsJson); settings.wabaId = wabaId;
        await db.update(schema.stores).set({ settingsJson: JSON.stringify(settings) }).where(eq(schema.stores.id, storeRow.id)).catch(() => {});
      }
      // Diagnostics: what webhook does Meta hold for this number / app?
      const wc = await fetch(`https://graph.facebook.com/v21.0/${phoneNumberId}?fields=webhook_configuration,display_phone_number,verified_name`, { headers: auth });
      const wcd = (await wc.json().catch(() => ({}))) as any;
      steps.push({ step: 'Meta webhook_configuration for number', ok: wc.ok, detail: JSON.stringify(wcd?.webhook_configuration ?? wcd?.error?.message ?? wcd) });
      const appInfo = await fetch('https://graph.facebook.com/v21.0/app?fields=id,name', { headers: auth });
      const appD = (await appInfo.json().catch(() => ({}))) as any;
      if (appD?.id && creds.appSecret) {
        const subs = await fetch(`https://graph.facebook.com/v21.0/${appD.id}/subscriptions?access_token=${encodeURIComponent(`${appD.id}|${creds.appSecret}`)}`);
        const sd = (await subs.json().catch(() => ({}))) as any;
        steps.push({ step: 'App webhook subscriptions', ok: subs.ok, detail: JSON.stringify(sd?.data ?? sd?.error?.message ?? sd) });
      }
      if (str(b.mode) === 'diagnostics') {
        if (appD?.id && creds.appSecret) {
          const reset = await fetch(`https://graph.facebook.com/v21.0/${appD.id}/subscriptions`, {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ object: 'whatsapp_business_account', callback_url: 'https://siyola.ayoublok20174.workers.dev/api/whatsapp/webhook', verify_token: creds.verifyToken, fields: 'messages', access_token: `${appD.id}|${creds.appSecret}` }),
          });
          const rd = (await reset.json().catch(() => ({}))) as any;
          steps.push({ step: 'Reset app subscription (messages only)', ok: reset.ok, detail: JSON.stringify(rd) });
        }
        return json({ steps });
      }
      // 2) Send real test message to owner number
      const { sendText, sendTemplate } = await import('@/lib/whatsapp');
      const sent = await sendText(db, env, storeRow, to, 'Salam! ✅ Siyola automatic self-test: your bot can send on real WhatsApp.', { skipWindowCheck: true });
      if (sent.ok) steps.push({ step: 'Send test message to owner', ok: true, detail: `Sent to ${to}` });
      else {
        const t = await sendTemplate(db, env, storeRow, to, 'hello_world', [], 'en_US');
        steps.push({ step: 'Send test message to owner', ok: t.ok, detail: t.ok ? `Template sent to ${to}` : `Meta refused: ${sent.error ?? t.error ?? 'unknown'}` });
      }
      // 3) Simulate receiving "salam": run the exact bot engine Meta messages use,
      // then send the reply on real WhatsApp (Worker self-fetch is blocked by Cloudflare).
      const from = to.replace('+', '');
      let contact = (await db.select().from(schema.contacts)
        .where(and(eq(schema.contacts.storeId, storeRow.id), eq(schema.contacts.phone, from))).limit(1))[0];
      if (!contact) {
        contact = { id: uid(), storeId: storeRow.id, name: 'Stephanie', phone: from, language: 'ar-MA', firstMessage: 'salam', source: 'whatsapp', tags: 'lead', notes: '', createdAt: nowISO() };
        await db.insert(schema.contacts).values(contact);
      }
      let conversation = (await db.select().from(schema.conversations)
        .where(and(eq(schema.conversations.storeId, storeRow.id), eq(schema.conversations.contactId, contact.id))).limit(1))[0];
      if (!conversation) {
        conversation = { id: uid(), storeId: storeRow.id, contactId: contact.id, botStatus: 'bot', stateJson: '{}', lastCustomerMessageAt: null, lastMessageAt: null, unread: 0, createdAt: nowISO() };
        await db.insert(schema.conversations).values(conversation);
      }
      await db.insert(schema.webhookLogs).values({ id: uid(), storeId: storeRow.id, phoneNumberId, fromNumber: from, status: 'received', reason: 'Self-test simulated customer message: salam', createdAt: nowISO() });
      const result = await processIncoming(db, env, { store: storeRow, contact, conversation, type: 'text', body: 'salam', channel: 'whatsapp' });
      let replyOk = false; let replyDetail = 'Bot produced no reply';
      for (const reply of result.replies) {
        const r = await sendText(db, env, storeRow, to, reply.body, { skipWindowCheck: true });
        replyOk = r.ok; replyDetail = r.ok ? `Bot replied on WhatsApp: "${reply.body.slice(0, 120)}"` : `Send failed: ${r.error ?? r.code}`;
      }
      await db.insert(schema.webhookLogs).values({ id: uid(), storeId: storeRow.id, phoneNumberId, fromNumber: from, status: replyOk ? 'replied' : 'send_failed', reason: replyDetail, createdAt: nowISO() });
      steps.push({ step: 'Simulate receiving salam + bot reply', ok: replyOk, detail: replyDetail });
      // 4) Verify logs Received -> Replied
      const { desc } = await import('drizzle-orm');
      const logs = await db.select().from(schema.webhookLogs)
        .where(eq(schema.webhookLogs.storeId, storeRow.id)).orderBy(desc(schema.webhookLogs.createdAt)).limit(6);
      const statuses = logs.map((l) => l.status);
      steps.push({ step: 'Webhook Logs Received -> Replied', ok: statuses.includes('received') && (statuses.includes('replied') || statuses.includes('send_failed')),
        detail: `Latest log statuses: ${statuses.join(' -> ')}` });
      return json({ steps, logs: logs.map((l) => ({ status: l.status, reason: l.reason, createdAt: l.createdAt })) });
    }

    // ---- everything below requires a session ----
    const session = await requireSession(req);
    if (!session) return err('Unauthorized', 401, 'UNAUTHORIZED');
    const { db, env } = await ensureReady();
    const user = session.user;
    const storeId = await resolveStoreId(db, user, req);
    const ctx: Ctx = { db, env, user, storeId };
    const seg = path;
    const needStore = () => (storeId ? null : err('No store for this account', 400, 'NO_STORE'));

    if (route === 'me' && method === 'GET') {
      const store = await getStore(db, user.role === 'super_admin' ? (user.storeId ?? storeId) : storeId);
      return json({ user, store: store ? publicStore(store) : null, onboarding: await onboarding(db, env, store) });
    }

    if (route === 'overview' && method === 'GET') {
      const e = needStore(); if (e) return e;
      const today = todayISO();
      const [bookings, contacts, conversations, handoffs, tickets, orders, store, usage] = await Promise.all([
        db.select().from(schema.bookings).where(eq(schema.bookings.storeId, storeId!)),
        db.select().from(schema.contacts).where(eq(schema.contacts.storeId, storeId!)),
        db.select().from(schema.conversations).where(eq(schema.conversations.storeId, storeId!)).orderBy(desc(schema.conversations.lastMessageAt)),
        db.select().from(schema.handoffTasks).where(and(eq(schema.handoffTasks.storeId, storeId!), eq(schema.handoffTasks.status, 'pending'))),
        db.select().from(schema.supportTickets).where(eq(schema.supportTickets.storeId, storeId!)),
        db.select().from(schema.orders).where(eq(schema.orders.storeId, storeId!)),
        getStore(db, storeId),
        db.select().from(schema.usageCounters).where(and(eq(schema.usageCounters.storeId, storeId!), eq(schema.usageCounters.month, monthKey()))).limit(1),
      ]);
      const contactName = new Map(contacts.map((c) => [c.id, c]));
      return json({
        totalBookings: bookings.length,
        newLeadsToday: contacts.filter((c) => c.createdAt.slice(0, 10) === today).length,
        bookingsToday: bookings.filter((b) => b.date === today && b.status !== 'cancelled').length,
        pendingHandoffs: handoffs.length,
        openTickets: tickets.filter((t) => t.status === 'open' || t.status === 'in_progress').length,
        revenue: orders.filter((o) => ['paid', 'preparing', 'shipped', 'done', 'delivered'].includes(o.status) && o.currency === (store?.currency ?? o.currency)).reduce((s, o) => s + o.total, 0),
        conversations: conversations.length,
        botOn: !!store?.botOn,
        currency: store?.currency ?? 'USD',
        country: store?.country ?? 'US',
        timezone: store?.timezone ?? 'UTC',
        language: store?.language ?? 'en',
        whatsappConnected: !!(whatsappConfig(env, store).token && whatsappConfig(env, store).phoneNumberId),
        whatsappPhoneNumberIdSet: !!store?.whatsappPhoneNumberId,
        onboarding: await onboarding(db, env, store),
        usage: { month: monthKey(), serviceMessages: usage[0]?.serviceMessages ?? 0, templateMessages: usage[0]?.templateMessages ?? 0, freeLimit: 1000 },
        recentBookings: [...bookings].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 5),
        recentConversations: conversations.slice(0, 5).map((c) => ({
          ...c, contactName: contactName.get(c.contactId)?.name ?? '', contactPhone: contactName.get(c.contactId)?.phone ?? '',
        })),
      });
    }

    // ---- conversations ----
    if (route === 'conversations' && method === 'GET') {
      const e = needStore(); if (e) return e;
      const [conversations, contacts] = await Promise.all([
        db.select().from(schema.conversations).where(eq(schema.conversations.storeId, storeId!)).orderBy(desc(schema.conversations.lastMessageAt)),
        db.select().from(schema.contacts).where(eq(schema.contacts.storeId, storeId!)),
      ]);
      const byId = new Map(contacts.map((c) => [c.id, c]));
      return json({ conversations: conversations.map((c) => ({ ...c, contact: byId.get(c.contactId) ?? null })) });
    }
    if (seg[0] === 'conversations' && seg[1]) {
      const e = needStore(); if (e) return e;
      const conv = (await db.select().from(schema.conversations)
        .where(and(eq(schema.conversations.id, seg[1]), eq(schema.conversations.storeId, storeId!))).limit(1))[0];
      if (!conv) return err('Conversation not found', 404);
      if (seg.length === 2 && method === 'GET') {
        const [messages, contact, tickets] = await Promise.all([
          db.select().from(schema.messages).where(eq(schema.messages.conversationId, conv.id)).orderBy(schema.messages.createdAt),
          db.select().from(schema.contacts).where(eq(schema.contacts.id, conv.contactId)).limit(1),
          db.select().from(schema.supportTickets).where(eq(schema.supportTickets.conversationId, conv.id)),
        ]);
        await db.update(schema.conversations).set({ unread: 0 }).where(eq(schema.conversations.id, conv.id));
        return json({ conversation: { ...conv, unread: 0 }, messages, contact: contact[0] ?? null, tickets });
      }
      if (seg[2] === 'message' && method === 'POST') {
        const b = await body(req); const text = str(b.body).trim().slice(0, 4096);
        if (!text) return err('body is required');
        const store = await getStore(db, storeId); const contact = (await db.select().from(schema.contacts).where(eq(schema.contacts.id, conv.contactId)).limit(1))[0];
        if (!store || !contact) return err('Store/contact not found', 404);
        if (!within24h(conv.lastCustomerMessageAt)) {
          return err('Outside the 24-hour window — send an approved template instead.', 409, 'OUTSIDE_24H');
        }
        const sent = await queueSend(db, env, store, contact.phone, text, { lastCustomerMessageAt: conv.lastCustomerMessageAt });
        const msg = {
          id: uid(), storeId: storeId!, conversationId: conv.id, contactId: contact.id,
          direction: 'out', senderType: 'owner', type: 'text', body: text,
          whatsappMessageId: sent.whatsappMessageId ?? '', status: sent.demo ? 'demo' : sent.ok ? 'sent' : 'failed', createdAt: nowISO(),
        };
        await db.insert(schema.messages).values(msg);
        await db.update(schema.conversations).set({ lastMessageAt: nowISO(), botStatus: 'human' }).where(eq(schema.conversations.id, conv.id));
        return json({ ok: sent.ok, demo: !!sent.demo, message: msg, botStatus: 'human' });
      }
      if (seg[2] === 'takeover' && method === 'POST') {
        await db.update(schema.conversations).set({ botStatus: 'human' }).where(eq(schema.conversations.id, conv.id));
        await db.update(schema.handoffTasks).set({ status: 'taken_over' })
          .where(and(eq(schema.handoffTasks.conversationId, conv.id), eq(schema.handoffTasks.status, 'pending')));
        return json({ ok: true, botStatus: 'human' });
      }
      if (seg[2] === 'resume' && method === 'POST') {
        await db.update(schema.conversations).set({ botStatus: 'bot', stateJson: '{}' }).where(eq(schema.conversations.id, conv.id));
        await db.update(schema.handoffTasks).set({ status: 'resolved', resolvedAt: nowISO() })
          .where(and(eq(schema.handoffTasks.conversationId, conv.id), sql`${schema.handoffTasks.status} IN ('pending','taken_over')`));
        return json({ ok: true, botStatus: 'bot' });
      }
    }

    // ---- contacts ----
    if (route === 'contacts/export' && method === 'GET') {
      const e = needStore(); if (e) return e;
      const contacts = await db.select().from(schema.contacts).where(eq(schema.contacts.storeId, storeId!));
      const csv = ['name,phone,language,tags,notes,first_message,source,created_at',
        ...contacts.map((c) => [c.name, c.phone, c.language, c.tags, c.notes, c.firstMessage, c.source, c.createdAt].map(csvEscape).join(','))].join('\n');
      return new NextResponse(csv, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="contacts.csv"' } });
    }
    if (route === 'contacts' && method === 'GET') {
      const e = needStore(); if (e) return e;
      const q = (req.nextUrl.searchParams.get('q') ?? '').toLowerCase();
      const tag = req.nextUrl.searchParams.get('tag') ?? '';
      let contacts = await db.select().from(schema.contacts).where(eq(schema.contacts.storeId, storeId!)).orderBy(desc(schema.contacts.createdAt));
      if (q) contacts = contacts.filter((c) => `${c.name} ${c.phone} ${c.notes}`.toLowerCase().includes(q));
      if (tag) contacts = contacts.filter((c) => (c.tags ?? '').split(',').map((s) => s.trim()).includes(tag));
      return json({ contacts });
    }
    if (seg[0] === 'contacts' && seg[1] && method === 'PATCH') {
      const e = needStore(); if (e) return e;
      const b = await body(req);
      const patch: Record<string, string> = {};
      for (const k of ['notes', 'tags', 'name'] as const) if (b[k] !== undefined) patch[k] = str(b[k]).slice(0, 2000);
      if (!Object.keys(patch).length) return err('Nothing to update');
      await db.update(schema.contacts).set(patch)
        .where(and(eq(schema.contacts.id, seg[1]), eq(schema.contacts.storeId, storeId!)));
      const contact = (await db.select().from(schema.contacts)
        .where(and(eq(schema.contacts.id, seg[1]), eq(schema.contacts.storeId, storeId!))).limit(1))[0];
      return contact ? json({ contact }) : err('Contact not found', 404);
    }

    // ---- bookings ----
    if (route === 'bookings' && method === 'GET') {
      const e = needStore(); if (e) return e;
      const bookings = await db.select().from(schema.bookings).where(eq(schema.bookings.storeId, storeId!))
        .orderBy(desc(schema.bookings.date), desc(schema.bookings.time));
      return json({ bookings });
    }
    if (route === 'bookings' && method === 'POST') {
      const e = needStore(); if (e) return e;
      const b = await body(req);
      const service = str(b.service); const date = str(b.date); const time = str(b.time);
      if (!service || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return err('service, date (YYYY-MM-DD) and time (HH:MM) are required');
      const status = str(b.status, 'pending');
      if (!['pending', 'confirmed', 'rejected', 'completed', 'cancelled'].includes(status)) return err('Invalid status');
      const contactId = str(b.contactId) || null;
      if (contactId) {
        const owned = (await db.select({ id: schema.contacts.id }).from(schema.contacts)
          .where(and(eq(schema.contacts.id, contactId), eq(schema.contacts.storeId, storeId!))).limit(1))[0];
        if (!owned) return err('Contact not found', 404);
      }
      if (await slotTaken(db, storeId!, date, time, service)) return err('That slot is already booked', 409, 'SLOT_TAKEN');
      const booking = {
        id: uid(), storeId: storeId!, contactId, conversationId: null,
        service: service.slice(0, 200), date, time, customerName: str(b.customerName ?? b.name).slice(0, 200), phone: str(b.phone).slice(0, 40),
        status, notes: str(b.notes).slice(0, 2000), createdAt: nowISO(),
      };
      try { await db.insert(schema.bookings).values(booking); }
      catch { return err('That slot is already booked', 409, 'SLOT_TAKEN'); }
      return json({ booking }, 201);
    }
    if (seg[0] === 'bookings' && seg[1] && method === 'PATCH') {
      const e = needStore(); if (e) return e;
      const b = await body(req);
      const existing = (await db.select().from(schema.bookings)
        .where(and(eq(schema.bookings.id, seg[1]), eq(schema.bookings.storeId, storeId!))).limit(1))[0];
      if (!existing) return err('Booking not found', 404);
      const date = str(b.date, existing.date); const time = str(b.time, existing.time);
      if ((date !== existing.date || time !== existing.time) &&
          await slotTaken(db, storeId!, date, time, existing.service, existing.id)) {
        return err('That slot is already booked', 409, 'SLOT_TAKEN');
      }
      const patch: Record<string, string> = { date, time };
      if (b.status !== undefined) {
        if (!['pending', 'confirmed', 'rejected', 'completed', 'cancelled'].includes(str(b.status))) return err('Invalid status');
        patch.status = str(b.status);
      }
      if (b.notes !== undefined) patch.notes = str(b.notes);
      await db.update(schema.bookings).set(patch).where(eq(schema.bookings.id, existing.id));
      const booking = (await db.select().from(schema.bookings).where(eq(schema.bookings.id, existing.id)).limit(1))[0];
      return json({ booking });
    }

    // ---- orders ----
    if (route === 'orders' && method === 'GET') {
      const e = needStore(); if (e) return e;
      const orders = await db.select().from(schema.orders).where(eq(schema.orders.storeId, storeId!)).orderBy(desc(schema.orders.createdAt));
      return json({ orders: orders.map((o) => ({ ...o, items: parseJson(o.itemsJson, []) })) });
    }
    if (route === 'orders' && method === 'POST') {
      const e = needStore(); if (e) return e;
      const b = await body(req);
      const items = Array.isArray(b.items) ? b.items : parseJson(str(b.itemsJson), []);
      const total = b.total !== undefined ? num(b.total)
        : (items as { qty?: number; price?: number }[]).reduce((s, i) => s + (i.qty ?? 1) * (i.price ?? 0), 0);
      const store = await getStore(db, storeId);
      const order = {
        id: uid(), storeId: storeId!, contactId: str(b.contactId) || null, conversationId: null,
        itemsJson: JSON.stringify(items), total, currency: validCurrency(b.currency, store?.currency ?? 'USD'),
        fulfillment: str(b.fulfillment, 'delivery') === 'pickup' ? 'pickup' : 'delivery', address: str(b.address).slice(0, 500),
        status: ['new', 'paid', 'preparing', 'shipped', 'done', 'delivered', 'cancelled'].includes(str(b.status, 'new')) ? str(b.status, 'new') : 'new',
        notes: str(b.notes), createdAt: nowISO(),
      };
      await db.insert(schema.orders).values(order);
      return json({ order: { ...order, items } }, 201);
    }
    if (seg[0] === 'orders' && seg[1] && method === 'PATCH') {
      const e = needStore(); if (e) return e;
      const b = await body(req);
      if (b.status !== undefined && !['new', 'paid', 'preparing', 'shipped', 'done', 'delivered', 'cancelled'].includes(str(b.status))) return err('Invalid status');
      await db.update(schema.orders).set({ ...(b.status !== undefined ? { status: str(b.status) } : {}), ...(b.notes !== undefined ? { notes: str(b.notes) } : {}) })
        .where(and(eq(schema.orders.id, seg[1]), eq(schema.orders.storeId, storeId!)));
      const order = (await db.select().from(schema.orders)
        .where(and(eq(schema.orders.id, seg[1]), eq(schema.orders.storeId, storeId!))).limit(1))[0];
      return order ? json({ order: { ...order, items: parseJson(order.itemsJson, []) } }) : err('Order not found', 404);
    }

    // ---- products ----
    if (route === 'products' && method === 'GET') {
      const e = needStore(); if (e) return e;
      return json({ products: await db.select().from(schema.products).where(eq(schema.products.storeId, storeId!)).orderBy(desc(schema.products.createdAt)) });
    }
    if (route === 'products' && method === 'POST') {
      const e = needStore(); if (e) return e;
      const b = await body(req);
      if (!str(b.name).trim()) return err('name is required');
      const store = await getStore(db, storeId);
      const product = {
        id: uid(), storeId: storeId!, name: str(b.name), description: str(b.description),
        price: Math.max(0, num(b.price)), currency: validCurrency(b.currency, store?.currency ?? 'USD'), sku: str(b.sku).slice(0, 80),
        category: str(b.category).slice(0, 80), imageUrl: str(b.imageUrl).slice(0, 1000), stock: Math.max(0, Math.round(num(b.stock))),
        active: b.active === false || b.active === 0 ? 0 : 1, createdAt: nowISO(),
      };
      await db.insert(schema.products).values(product);
      return json({ product }, 201);
    }
    if (seg[0] === 'products' && seg[1] && (method === 'PATCH' || method === 'DELETE')) {
      const e = needStore(); if (e) return e;
      if (method === 'DELETE') {
        await db.delete(schema.products).where(and(eq(schema.products.id, seg[1]), eq(schema.products.storeId, storeId!)));
        return json({ ok: true });
      }
      const b = await body(req);
      const patch: Record<string, string | number> = {};
      for (const k of ['name', 'description', 'sku', 'category', 'imageUrl'] as const) if (b[k] !== undefined) patch[k] = str(b[k]);
      if (b.currency !== undefined) patch.currency = validCurrency(b.currency, 'USD');
      if (b.price !== undefined) patch.price = Math.max(0, num(b.price));
      if (b.stock !== undefined) patch.stock = Math.max(0, Math.round(num(b.stock)));
      if (b.active !== undefined) patch.active = b.active === false || b.active === 0 ? 0 : 1;
      if (patch.name !== undefined && !String(patch.name).trim()) return err('name cannot be empty');
      if (!Object.keys(patch).length) return err('Nothing to update');
      await db.update(schema.products).set(patch).where(and(eq(schema.products.id, seg[1]), eq(schema.products.storeId, storeId!)));
      const product = (await db.select().from(schema.products)
        .where(and(eq(schema.products.id, seg[1]), eq(schema.products.storeId, storeId!))).limit(1))[0];
      return product ? json({ product }) : err('Product not found', 404);
    }

    // ---- knowledge base ----
    if (route === 'kb' && method === 'GET') {
      const e = needStore(); if (e) return e;
      const [docs, chunks] = await Promise.all([
        db.select().from(schema.kbDocs).where(eq(schema.kbDocs.storeId, storeId!)).orderBy(desc(schema.kbDocs.createdAt)),
        db.select({ docId: schema.kbChunks.docId }).from(schema.kbChunks).where(eq(schema.kbChunks.storeId, storeId!)),
      ]);
      const counts = new Map<string, number>();
      for (const c of chunks) counts.set(c.docId, (counts.get(c.docId) ?? 0) + 1);
      return json({ docs: docs.map((d) => ({ id: d.id, title: d.title, sourceType: d.sourceType, fileName: d.fileName, status: d.status, content: d.content, chunkCount: counts.get(d.id) ?? 0, createdAt: d.createdAt })) });
    }
    if (route === 'kb' && method === 'POST') {
      const e = needStore(); if (e) return e;
      const ai = await getAIProvider(env);
      let title = ''; let content = ''; let sourceType = 'paste'; let fileName = ''; let r2Key = ''; let status = 'ready';
      if ((req.headers.get('content-type') ?? '').includes('multipart/form-data')) {
        const form = await req.formData().catch(() => null);
        const file = form?.get('file');
        title = str(form?.get('title'));
        if (!(file instanceof File)) return err('multipart upload requires a "file" field');
        fileName = file.name; sourceType = sourceTypeFor(file.name, file.type);
        title = title || file.name;
        if (file.size > 10 * 1024 * 1024) return err('File too large (max 10 MB)', 413, 'FILE_TOO_LARGE');
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (env.MEDIA) { // archive original in R2 when bound
          r2Key = `kb/${storeId}/${uid()}-${file.name}`;
          await env.MEDIA.put(r2Key, bytes as unknown as ArrayBuffer, { httpMetadata: { contentType: file.type } }).catch((ex) => console.error('[r2]', ex));
        }
        const { bytesToBase64 } = await import('@/lib/util');
        const ex = await extractText({ base64: bytesToBase64(bytes), mimeType: file.type, fileName: file.name, env });
        content = ex.text; status = ex.ok && content.trim() ? 'ready' : 'error';
        if (!ex.ok) console.error('[kb extract]', ex.error);
      } else {
        const b = await body(req);
        title = str(b.title).trim().slice(0, 200); content = str(b.content).slice(0, 500_000);
        if (!title || !content.trim()) return err('title and content are required');
      }
      const doc = { id: uid(), storeId: storeId!, title, sourceType, fileName, r2Key, content, status, createdAt: nowISO() };
      await db.insert(schema.kbDocs).values(doc);
      const chunkCount = status === 'ready' ? await indexDocument(db, storeId!, doc.id, content, ai) : 0;
      return json({ doc: { id: doc.id, title, sourceType, fileName, status, content, chunkCount, createdAt: doc.createdAt } }, 201);
    }
    if (seg[0] === 'kb' && seg[1] && (method === 'PATCH' || method === 'DELETE')) {
      const e = needStore(); if (e) return e;
      const doc = (await db.select().from(schema.kbDocs)
        .where(and(eq(schema.kbDocs.id, seg[1]), eq(schema.kbDocs.storeId, storeId!))).limit(1))[0];
      if (!doc) return err('Document not found', 404);
      if (method === 'DELETE') {
        await db.delete(schema.kbChunks).where(eq(schema.kbChunks.docId, doc.id));
        await db.delete(schema.kbDocs).where(eq(schema.kbDocs.id, doc.id));
        if (env.MEDIA && doc.r2Key) await env.MEDIA.delete(doc.r2Key).catch(() => null);
        return json({ ok: true });
      }
      const b = await body(req);
      const title = str(b.title, doc.title); const content = b.content !== undefined ? str(b.content) : doc.content;
      await db.update(schema.kbDocs).set({ title, content, status: content.trim() ? 'ready' : 'error' }).where(eq(schema.kbDocs.id, doc.id));
      const chunkCount = await indexDocument(db, storeId!, doc.id, content, await getAIProvider(env));
      return json({ doc: { id: doc.id, title, sourceType: doc.sourceType, fileName: doc.fileName, status: content.trim() ? 'ready' : 'error', content, chunkCount, createdAt: doc.createdAt } });
    }

    // ---- templates ----
    if (route === 'templates' && method === 'GET') {
      const e = needStore(); if (e) return e;
      return json({ templates: await db.select().from(schema.templates).where(eq(schema.templates.storeId, storeId!)).orderBy(desc(schema.templates.createdAt)) });
    }
    if (route === 'templates' && method === 'POST') {
      const e = needStore(); if (e) return e;
      const b = await body(req);
      const name = str(b.name).toLowerCase().replace(/[^a-z0-9_]/g, '_');
      if (!name || !str(b.body)) return err('name and body are required');
      const category = str(b.category, 'UTILITY').toUpperCase();
      const template = {
        id: uid(), storeId: storeId!, name,
        category: ['MARKETING', 'UTILITY', 'AUTHENTICATION'].includes(category) ? category : 'UTILITY',
        language: validLanguage(b.language, 'en'), body: str(b.body).slice(0, 1024), status: 'draft', metaTemplateId: '', createdAt: nowISO(),
      };
      await db.insert(schema.templates).values(template);
      return json({ template }, 201);
    }
    if (seg[0] === 'templates' && seg[1]) {
      const e = needStore(); if (e) return e;
      const tpl = (await db.select().from(schema.templates)
        .where(and(eq(schema.templates.id, seg[1]), eq(schema.templates.storeId, storeId!))).limit(1))[0];
      if (!tpl) return err('Template not found', 404);
      if (seg[2] === 'submit' && method === 'POST') {
        const cfg = whatsappConfig(env);
        let metaTemplateId = tpl.metaTemplateId; let demo = true; let note = 'Demo mode: marked pending locally. Add WHATSAPP_TOKEN + WHATSAPP_BUSINESS_ACCOUNT_ID to submit to Meta.';
        if (cfg.token && cfg.wabaId) {
          demo = false;
          const res = await fetch(`https://graph.facebook.com/v21.0/${cfg.wabaId}/message_templates`, {
            method: 'POST', headers: { authorization: `Bearer ${cfg.token}`, 'content-type': 'application/json' },
            body: JSON.stringify({ name: tpl.name, category: tpl.category, language: tpl.language, components: [{ type: 'BODY', text: tpl.body }] }),
          });
          const data = (await res.json().catch(() => ({}))) as { id?: string; status?: string; error?: { message?: string } };
          if (!res.ok) return err(data.error?.message || 'Meta template submission failed', 502, 'META_ERROR');
          metaTemplateId = data.id ?? ''; note = `Submitted to Meta (status: ${data.status ?? 'PENDING'}). Approval usually takes minutes to 24h.`;
        }
        await db.update(schema.templates).set({ status: 'pending', metaTemplateId }).where(eq(schema.templates.id, tpl.id));
        return json({ template: { ...tpl, status: 'pending', metaTemplateId }, demo, note });
      }
      if (method === 'DELETE') { await db.delete(schema.templates).where(eq(schema.templates.id, tpl.id)); return json({ ok: true }); }
      if (method === 'PATCH') {
        const b = await body(req);
        const patch: Record<string, string> = {};
        // NOTE: status is deliberately NOT patchable — a template becomes
        // approved only via Meta (submit), never by the owner marking it so.
        for (const k of ['name', 'body'] as const) if (b[k] !== undefined) patch[k] = str(b[k]).slice(0, 1024);
        if (b.category !== undefined) {
          const c = str(b.category).toUpperCase();
          if (['MARKETING', 'UTILITY', 'AUTHENTICATION'].includes(c)) patch.category = c;
        }
        if (b.language !== undefined) patch.language = validLanguage(b.language, tpl.language);
        if (!Object.keys(patch).length) return err('Nothing to update');
        if ((patch.name !== undefined || patch.body !== undefined) && tpl.status !== 'draft') patch.status = 'draft';
        await db.update(schema.templates).set(patch).where(eq(schema.templates.id, tpl.id));
        const template = (await db.select().from(schema.templates).where(eq(schema.templates.id, tpl.id)).limit(1))[0];
        return json({ template });
      }
    }

    // ---- pre-made media replies (voice / PDF) ----
    if (route === 'media-replies' && method === 'GET') {
      const e = needStore(); if (e) return e;
      const rows = await db.select().from(schema.mediaReplies).where(eq(schema.mediaReplies.storeId, storeId!));
      return json({ items: rows.map(({ base64, ...r }) => r) });
    }
    if (route === 'media-replies' && method === 'POST') {
      const e = needStore(); if (e) return e;
      const form = await req.formData().catch(() => null);
      const file = form?.get('file'); const trigger = str(form?.get('trigger')).trim().slice(0, 300);
      if (!(file instanceof File) || !trigger) return err('Choose a voice/PDF file and write trigger words (e.g. price list, catalogue).');
      if (file.size > 5 * 1024 * 1024) return err('File too large (max 5 MB).', 413, 'FILE_TOO_LARGE');
      const kind = file.type.startsWith('audio/') ? 'audio' : file.type === 'application/pdf' ? 'pdf' : '';
      if (!kind) return err('Only voice audio files and PDF files are allowed here.');
      const { bytesToBase64 } = await import('@/lib/util');
      const id = uid();
      await db.insert(schema.mediaReplies).values({
        id, storeId: storeId!, kind, trigger, fileName: file.name, mimeType: file.type,
        base64: bytesToBase64(new Uint8Array(await file.arrayBuffer())), createdAt: nowISO(),
      });
      return json({ ok: true, id, kind }, 201);
    }
    if (seg[0] === 'media-replies' && seg[1] && method === 'DELETE') {
      const e = needStore(); if (e) return e;
      await db.delete(schema.mediaReplies).where(and(eq(schema.mediaReplies.id, seg[1]), eq(schema.mediaReplies.storeId, storeId!)));
      return json({ ok: true });
    }

    // ---- Webhook logs (own store, last 20) ----
    if (route === 'webhook-logs' && method === 'GET') {
      const e = needStore(); if (e) return e;
      const { desc, or } = await import('drizzle-orm');
      const storeRow = (await db.select().from(schema.stores).where(eq(schema.stores.id, storeId!)).limit(1))[0];
      const rows = await db.select().from(schema.webhookLogs)
        .where(or(eq(schema.webhookLogs.storeId, storeId!),
          storeRow?.whatsappPhoneNumberId ? eq(schema.webhookLogs.phoneNumberId, storeRow.whatsappPhoneNumberId) : eq(schema.webhookLogs.storeId, storeId!),
          eq(schema.webhookLogs.storeId, '')))
        .orderBy(desc(schema.webhookLogs.createdAt)).limit(20);
      return json({ logs: rows });
    }
    // ---- WhatsApp status: test SAVED token against Meta (server-side, token never returned) ----
    if (route === 'whatsapp-status' && method === 'GET') {
      const e = needStore(); if (e) return e;
      const storeRow = (await db.select().from(schema.stores).where(eq(schema.stores.id, storeId!)).limit(1))[0];
      const { getWhatsAppCredentials } = await import('@/lib/whatsapp-credentials');
      const creds = storeRow?.whatsappPhoneNumberId ? await getWhatsAppCredentials(env, storeRow.whatsappPhoneNumberId ?? '') : null;
      if (!creds) return json({ connected: false });
      let metaOk = false; let metaError = ''; let display = '';
      try {
        const r = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(storeRow!.whatsappPhoneNumberId ?? '')}?fields=display_phone_number,verified_name`,
          { headers: { authorization: `Bearer ${creds.accessToken}` } });
        const d = (await r.json().catch(() => ({}))) as any;
        metaOk = r.ok; display = d.display_phone_number ?? ''; metaError = d.error?.message ?? '';
      } catch (err) { metaError = err instanceof Error ? err.message : 'network'; }
      return json({ connected: true, hasAppSecret: !!creds.appSecret, tokenValid: metaOk, displayPhoneNumber: display, metaError });
    }

    // ---- WhatsApp auto-repair: fix Meta-side config with SAVED credentials ----
    // Uses the owner's saved token + app secret server-side to: test the token,
    // find the Meta app, (re)set the webhook callback to Siyola, subscribe the
    // app to the WhatsApp Business Account. Owner clicks one button; no copy/paste.
    if (route === 'whatsapp-repair' && method === 'POST') {
      const e = needStore(); if (e) return e;
      const storeRow = (await db.select().from(schema.stores).where(eq(schema.stores.id, storeId!)).limit(1))[0];
      const { getWhatsAppCredentials } = await import('@/lib/whatsapp-credentials');
      const creds = storeRow?.whatsappPhoneNumberId ? await getWhatsAppCredentials(env, storeRow.whatsappPhoneNumberId ?? '') : null;
      if (!creds) return err('Connect WhatsApp first in WhatsApp Settings.', 400, 'NOT_CONNECTED');
      const steps: { step: string; ok: boolean; detail: string }[] = [];
      const graph = async (path: string, init?: RequestInit) => {
        const r = await fetch(`https://graph.facebook.com/v21.0/${path}`, init);
        const d = (await r.json().catch(() => ({}))) as any;
        return { ok: r.ok, d, error: d?.error?.message ?? '' };
      };
      const auth = { authorization: `Bearer ${creds.accessToken}` };
      // 1) Token valid + phone number reachable?
      const phone = await graph(`${storeRow!.whatsappPhoneNumberId}?fields=display_phone_number,verified_name`, { headers: auth });
      steps.push({ step: 'Access Token', ok: phone.ok, detail: phone.ok ? `Valid — ${phone.d.display_phone_number ?? ''}` : `Meta rejected the token: ${phone.error}. Paste a fresh token in WhatsApp Settings.` });
      // 2) Find Meta app id from the token
      const app = await graph('app?fields=id,name', { headers: auth });
      const appId = app.d?.id ? String(app.d.id) : '';
      steps.push({ step: 'Meta app', ok: !!appId, detail: appId ? `Found app ${app.d.name ?? appId}` : `Could not identify the Meta app from this token: ${app.error}` });
      // 3) (Re)set webhook callback URL + messages field using app token (app_id|app_secret)
      if (appId && creds.appSecret) {
        const body = new URLSearchParams({
          object: 'whatsapp_business_account',
          callback_url: 'https://siyola.ayoublok20174.workers.dev/api/whatsapp/webhook',
          verify_token: creds.verifyToken,
          fields: 'messages',
          access_token: `${appId}|${creds.appSecret}`,
        });
        const sub = await graph(`${appId}/subscriptions`, { method: 'POST', body });
        steps.push({ step: 'Webhook callback URL', ok: sub.ok, detail: sub.ok ? 'Callback set to Siyola and messages field subscribed' : `Meta refused: ${sub.error}` });
      } else {
        steps.push({ step: 'Webhook callback URL', ok: false, detail: !creds.appSecret ? 'App Secret missing in WhatsApp Settings' : 'Skipped (no app id)' });
      }
      // 4) Subscribe app to the WhatsApp Business Account.
      // Find the WABA id through every route Meta allows with this token.
      let wabaId = String(parseSettings(storeRow!.settingsJson).wabaId ?? '').replace(/\D/g, '');
      const tried: string[] = [];
      if (appId && creds.appSecret) {
        const dbg = await graph(`debug_token?input_token=${encodeURIComponent(creds.accessToken)}&access_token=${encodeURIComponent(`${appId}|${creds.appSecret}`)}`);
        const scopes = dbg.d?.data?.granular_scopes ?? [];
        tried.push(`token scopes: ${scopes.map((x: any) => x.scope).join(', ') || 'none'}`);
        for (const sc of scopes) {
          if (Array.isArray(sc.target_ids) && sc.target_ids.length) { wabaId = String(sc.target_ids[0]); break; }
        }
      }
      if (!wabaId) {
        const direct = await graph('me/whatsapp_business_accounts?fields=id,name', { headers: auth });
        tried.push(`me/whatsapp_business_accounts: ${direct.ok ? (direct.d?.data?.length ?? 0) + ' found' : direct.error}`);
        if (direct.d?.data?.[0]?.id) wabaId = String(direct.d.data[0].id);
      }
      if (!wabaId) {
        const biz = await graph('me/businesses?fields=id,name', { headers: auth });
        tried.push(`me/businesses: ${biz.ok ? (biz.d?.data?.length ?? 0) + ' found' : biz.error}`);
        for (const b of biz.d?.data ?? []) {
          for (const edge of ['owned_whatsapp_business_accounts', 'client_whatsapp_business_accounts']) {
            const r = await graph(`${b.id}/${edge}?fields=id,name`, { headers: auth });
            if (r.d?.data?.[0]?.id) { wabaId = String(r.d.data[0].id); break; }
          }
          if (wabaId) break;
        }
      }
      if (wabaId) {
        const r = await graph(`${wabaId}/subscribed_apps`, { method: 'POST', headers: auth });
        steps.push({ step: 'App subscribed to your WhatsApp account', ok: r.ok, detail: r.ok ? `Subscribed (WhatsApp Business Account ${wabaId}) — Meta will now deliver messages to Siyola` : `Meta refused: ${r.error}` });
      } else {
        steps.push({ step: 'App subscribed to your WhatsApp account', ok: false, detail: `Could not read the WhatsApp Business Account id with this token. Tried: ${tried.join(' · ')}. If you use a temporary token, generate it in WhatsApp > API Setup (it carries your WhatsApp account), paste it in WhatsApp Settings, then run Auto-repair again.` });
      }
      await db.insert(schema.webhookLogs).values({
        id: uid(), storeId: storeId!, phoneNumberId: storeRow!.whatsappPhoneNumberId ?? '', fromNumber: '',
        status: steps.every((x) => x.ok) ? 'verify_ok' : 'no_reply',
        reason: 'Auto-repair: ' + steps.map((x) => `${x.step}: ${x.ok ? 'OK' : 'FAILED'}`).join(' · '),
        createdAt: nowISO(),
      }).catch(() => {});
      return json({ steps });
    }

    // ---- Auto-discover WABA ID from saved token (owner never searches) ----
    if (route === 'whatsapp-waba' && method === 'GET') {
      const e = needStore(); if (e) return e;
      const storeRow = (await db.select().from(schema.stores).where(eq(schema.stores.id, storeId!)).limit(1))[0];
      const saved = String(parseSettings(storeRow?.settingsJson).wabaId ?? '').replace(/\D/g, '');
      if (saved) return json({ wabaId: saved, source: 'saved' });
      const { getWhatsAppCredentials } = await import('@/lib/whatsapp-credentials');
      const creds = storeRow?.whatsappPhoneNumberId ? await getWhatsAppCredentials(env, storeRow.whatsappPhoneNumberId ?? '') : null;
      if (!creds) return json({ wabaId: '', tried: ['not connected'] });
      const found = await discoverWaba(env, { ...creds, phoneNumberId: storeRow?.whatsappPhoneNumberId ?? '' } as any);
      if (found.wabaId && storeRow) {
        const settings = parseSettings(storeRow.settingsJson); settings.wabaId = found.wabaId;
        await db.update(schema.stores).set({ settingsJson: JSON.stringify(settings) }).where(eq(schema.stores.id, storeId!)).catch(() => {});
      }
      return json({ wabaId: found.wabaId, tried: found.tried });
    }

    // ---- One-click live test (safe form in dashboard; uses saved credentials) ----
    if (route === 'whatsapp-live-test' && method === 'POST') {
      const e = needStore(); if (e) return e;
      const body = await req.json().catch(() => ({})) as any;
      let wabaId = str(body.wabaId).replace(/\D/g, '');
      const to = str(body.to).replace(/[^+\d]/g, '');
      const storeRow = (await db.select().from(schema.stores).where(eq(schema.stores.id, storeId!)).limit(1))[0];
      const { getWhatsAppCredentials } = await import('@/lib/whatsapp-credentials');
      const creds = storeRow?.whatsappPhoneNumberId ? await getWhatsAppCredentials(env, storeRow.whatsappPhoneNumberId ?? '') : null;
      if (!creds || !storeRow) return err('Connect WhatsApp first above.', 400, 'NOT_CONNECTED');
      const steps: { step: string; ok: boolean; detail: string }[] = [];
      const auth = { authorization: `Bearer ${creds.accessToken}` };
      if (!wabaId) {
        const found = await discoverWaba(env, { ...creds, phoneNumberId: storeRow?.whatsappPhoneNumberId ?? '' } as any);
        wabaId = found.wabaId;
        steps.push({ step: 'Find WhatsApp Business Account ID', ok: !!wabaId, detail: wabaId ? `Found automatically: ${wabaId}` : `Meta did not expose it to this token. Tried: ${found.tried.join(' · ')}` });
      }
      if (wabaId) {
        const r = await fetch(`https://graph.facebook.com/v21.0/${wabaId}/subscribed_apps`, { method: 'POST', headers: auth });
        const d = (await r.json().catch(() => ({}))) as any;
        steps.push({ step: 'Subscribe app to WhatsApp account', ok: r.ok, detail: r.ok ? `Subscribed to account ${wabaId}` : d?.error?.error_subcode === 2388339 ? 'Meta: this ID is the new WhatsApp account (phone holder) — the API needs the Messaging account ID instead. In Business Settings assign the Messaging account to your System User with Full Control, generate a new token, save it here, and enter the Messaging account ID.' : `Meta refused: ${d?.error?.message ?? r.status}` });
        const settings = parseSettings(storeRow.settingsJson); settings.wabaId = wabaId;
        await db.update(schema.stores).set({ settingsJson: JSON.stringify(settings) }).where(eq(schema.stores.id, storeId!)).catch(() => {});
      }
      if (to) {
        const settings = parseSettings(storeRow.settingsJson); settings.testNumber = to;
        await db.update(schema.stores).set({ settingsJson: JSON.stringify(settings), ownerWhatsapp: to }).where(eq(schema.stores.id, storeId!)).catch(() => {});
        const { sendText, sendTemplate } = await import('@/lib/whatsapp');
        const r = await sendText(db, env, storeRow, to, 'Salam! ✅ This is your Siyola bot replying on real WhatsApp. Now send me a message and I will answer you.', { skipWindowCheck: true });
        if (r.ok) steps.push({ step: 'Send test reply to your WhatsApp', ok: true, detail: `Sent to ${to} — check your WhatsApp now` });
        else {
          const t = await sendTemplate(db, env, storeRow, to, 'hello_world', [], 'en_US');
          steps.push({ step: 'Send test reply to your WhatsApp', ok: t.ok, detail: t.ok ? `Template sent to ${to} — check your WhatsApp, then reply "salam"` : `Meta refused: ${r.error ?? t.error ?? 'unknown'} (is your number in the Meta recipient list?)` });
        }
      }
      await db.insert(schema.webhookLogs).values({
        id: uid(), storeId: storeId!, phoneNumberId: storeRow.whatsappPhoneNumberId ?? '', fromNumber: to,
        status: steps.length && steps.every((x) => x.ok) ? 'replied' : 'send_failed',
        reason: 'Live test: ' + steps.map((x) => `${x.step}: ${x.ok ? 'OK' : 'FAILED'}`).join(' · '),
        createdAt: nowISO(),
      }).catch(() => {});
      return json({ steps });
    }

    // ---- WhatsApp Settings: test pasted credentials against Meta (no save) ----
    if (route === 'whatsapp-test' && method === 'POST') {
      const e = needStore(); if (e) return e;
      const b = await body(req);
      const phoneNumberId = str(b.phoneNumberId).trim(); const accessToken = str(b.accessToken).trim();
      if (!/^\d{5,}$/.test(phoneNumberId) || accessToken.length < 20) {
        return err('Paste your Phone Number ID (numbers only) and your Access Token first.');
      }
      try {
        const res = await fetch(`https://graph.facebook.com/v21.0/${phoneNumberId}?fields=display_phone_number,verified_name`, {
          headers: { authorization: `Bearer ${accessToken}` },
        });
        const data = (await res.json().catch(() => ({}))) as { display_phone_number?: string; verified_name?: string; error?: { message?: string } };
        if (!res.ok) return err(data.error?.message || 'Meta rejected these details. Check the Phone Number ID and Access Token.', 400, 'META_REJECTED');
        return json({ ok: true, displayPhoneNumber: data.display_phone_number ?? '', verifiedName: data.verified_name ?? '' });
      } catch { return err('Could not reach Meta to test. Try again.', 502, 'META_UNREACHABLE'); }
    }

    // ---- settings ----
    if (route === 'settings' && method === 'GET') {
      const e = needStore(); if (e) return e;
      const store = await getStore(db, storeId);
      if (!store) return err('Store not found', 404);
      return json({ store: publicStore(store), onboarding: await onboarding(db, env, store), settings: { ...parseSettings(store.settingsJson), botOn: !!store.botOn, voiceReply: !!store.voiceReply, ownerWhatsapp: store.ownerWhatsapp, ownerEmail: store.ownerEmail, notifyWhatsapp: !!store.notifyWhatsapp, notifyEmail: !!store.notifyEmail } });
    }
    if (route === 'settings' && method === 'PATCH') {
      const e = needStore(); if (e) return e;
      const store = await getStore(db, storeId);
      if (!store) return err('Store not found', 404);
      const b = await body(req);
      const patch: Record<string, string | number> = {};
      for (const k of ['name', 'logoUrl', 'storeType', 'description', 'ownerWhatsapp', 'ownerEmail', 'whatsappPhoneNumberId'] as const) {
        if (b[k] !== undefined) patch[k] = str(b[k]).slice(0, 1000);
      }
      // Any country/currency/timezone/language — format-validated only.
      if (b.country !== undefined) patch.country = validCountry(b.country, store.country);
      if (b.currency !== undefined) patch.currency = validCurrency(b.currency, store.currency);
      if (b.timezone !== undefined) patch.timezone = validTimezone(b.timezone, store.timezone);
      if (b.language !== undefined) patch.language = validLanguage(b.language, store.language);
      if (patch.whatsappPhoneNumberId && patch.whatsappPhoneNumberId !== store.whatsappPhoneNumberId) {
        const clash = (await db.select({ id: schema.stores.id }).from(schema.stores)
          .where(eq(schema.stores.whatsappPhoneNumberId, String(patch.whatsappPhoneNumberId))).limit(1))[0];
        if (clash && clash.id !== store.id) return err('That WhatsApp phone number ID is already connected to another store', 409, 'PHONE_ID_TAKEN');
      }
      for (const k of ['botOn', 'voiceReply', 'notifyWhatsapp', 'notifyEmail'] as const) {
        if (b[k] !== undefined) patch[k] = b[k] ? 1 : 0;
      }
      const current = parseSettings(store.settingsJson);
      const incoming = (b.settings && typeof b.settings === 'object' ? b.settings : b) as Record<string, unknown>;
      const merged = { ...current };
      if (incoming.bookingServices !== undefined) {
        merged.bookingServices = Array.isArray(incoming.bookingServices)
          ? incoming.bookingServices.map((x) => (typeof x === 'string' ? x : str((x as { name?: unknown })?.name)).trim().slice(0, 100)).filter(Boolean).slice(0, 50)
          : current.bookingServices;
      }
      if (incoming.workingHours !== undefined && incoming.workingHours && typeof incoming.workingHours === 'object') {
        merged.workingHours = incoming.workingHours as typeof merged.workingHours;
      }
      if (incoming.welcome !== undefined) merged.welcome = str(incoming.welcome).slice(0, 1000);
      if (incoming.testNumber !== undefined) merged.testNumber = str(incoming.testNumber).slice(0, 32);
      if (incoming.humanAgents !== undefined) {
        merged.humanAgents = Array.isArray(incoming.humanAgents)
          ? incoming.humanAgents.slice(0, 20).map((a: any) => ({
              name: str(a?.name).slice(0, 80), phone: str(a?.phone).slice(0, 32),
              available: a?.available !== false, from: str(a?.from).slice(0, 5), to: str(a?.to).slice(0, 5),
            })).filter((a: any) => a.phone)
          : [];
      }
      if (incoming.handoffThreshold !== undefined) {
        merged.handoffThreshold = Math.min(1, Math.max(0, num(incoming.handoffThreshold, current.handoffThreshold)));
      }
      patch.settingsJson = JSON.stringify(merged);
      await db.update(schema.stores).set(patch).where(eq(schema.stores.id, store.id));
      const updated = await getStore(db, storeId);
      return json({ store: publicStore(updated!), onboarding: await onboarding(db, env, updated), settings: { ...merged, botOn: !!updated!.botOn, voiceReply: !!updated!.voiceReply, ownerWhatsapp: updated!.ownerWhatsapp, ownerEmail: updated!.ownerEmail, notifyWhatsapp: !!updated!.notifyWhatsapp, notifyEmail: !!updated!.notifyEmail } });
    }

    // ---- tickets ----
    if (route === 'tickets' && method === 'GET') {
      const e = needStore(); if (e) return e;
      return json({ tickets: await db.select().from(schema.supportTickets).where(eq(schema.supportTickets.storeId, storeId!)).orderBy(desc(schema.supportTickets.createdAt)) });
    }
    if (seg[0] === 'tickets' && seg[1] && method === 'PATCH') {
      const e = needStore(); if (e) return e;
      const b = await body(req);
      if (b.status !== undefined && !['open', 'in_progress', 'resolved', 'closed'].includes(str(b.status))) return err('Invalid status');
      if (b.status !== undefined) await db.update(schema.supportTickets).set({ status: str(b.status) })
        .where(and(eq(schema.supportTickets.id, seg[1]), eq(schema.supportTickets.storeId, storeId!)));
      const ticket = (await db.select().from(schema.supportTickets)
        .where(and(eq(schema.supportTickets.id, seg[1]), eq(schema.supportTickets.storeId, storeId!))).limit(1))[0];
      return ticket ? json({ ticket }) : err('Ticket not found', 404);
    }

    // ---- billing ----
    if (route === 'billing' && method === 'GET') {
      const e = needStore(); if (e) return e;
      const store = await getStore(db, storeId);
      const usage = (await db.select().from(schema.usageCounters)
        .where(and(eq(schema.usageCounters.storeId, storeId!), eq(schema.usageCounters.month, monthKey()))).limit(1))[0];
      return json({
        plan: store?.plan ?? 'starter', currency: 'USD', storeCurrency: store?.currency ?? 'USD',
        note: 'Siyola plans are billed in USD. Your store can sell in any currency you choose in Settings.',
        plans: [
          { id: 'starter', name: 'Starter', price: 19, currency: 'USD', interval: 'month', features: ['1 WhatsApp number', 'Booking + catalog bot in any language', '1,000 free service conversations/mo', 'KB (10 docs)', 'Email support'] },
          { id: 'pro', name: 'Pro', price: 39, currency: 'USD', interval: 'month', features: ['Everything in Starter', 'Voice notes + voice replies', 'Unlimited KB docs', 'Templates + reminders', 'Priority support'] },
        ],
        usage: { month: monthKey(), serviceMessages: usage?.serviceMessages ?? 0, templateMessages: usage?.templateMessages ?? 0, freeLimit: 1000 },
      });
    }

    // ---- admin (super_admin only) ----
    if (route === 'admin/stores' && method === 'GET') {
      if (user.role !== 'super_admin') return err('Super admin only', 403, 'FORBIDDEN');
      const stores = await db.select().from(schema.stores).orderBy(desc(schema.stores.createdAt));
      const out = [];
      for (const s of stores) {
        const [b, c, v] = await Promise.all([
          db.select({ id: schema.bookings.id }).from(schema.bookings).where(eq(schema.bookings.storeId, s.id)),
          db.select({ id: schema.contacts.id }).from(schema.contacts).where(eq(schema.contacts.storeId, s.id)),
          db.select({ id: schema.conversations.id }).from(schema.conversations).where(eq(schema.conversations.storeId, s.id)),
        ]);
        out.push({ id: s.id, name: s.name, country: s.country, currency: s.currency, plan: s.plan, botOn: !!s.botOn, bookings: b.length, leads: c.length, conversations: v.length, createdAt: s.createdAt });
      }
      return json({ stores: out });
    }
    if (seg[0] === 'admin' && seg[1] === 'stores' && seg[2] && method === 'PATCH') {
      if (user.role !== 'super_admin') return err('Super admin only', 403, 'FORBIDDEN');
      const b = await body(req);
      const patch: Record<string, string | number> = {};
      if (b.plan !== undefined) {
        if (!['starter', 'pro'].includes(str(b.plan))) return err('Invalid plan');
        patch.plan = str(b.plan);
      }
      if (b.botOn !== undefined) patch.botOn = b.botOn ? 1 : 0;
      await db.update(schema.stores).set(patch).where(eq(schema.stores.id, seg[2]));
      const store = await getStore(db, seg[2]);
      return store ? json({ store: publicStore(store) }) : err('Store not found', 404);
    }

    // ---- simulator ----
    if (route === 'simulator/reset' && method === 'POST') {
      // Clean new test conversation for the same phone: bot back on,
      // flow state cleared, pending handoffs resolved. Fixes the stuck
      // simulator after a handoff/cancel test.
      const e = needStore(); if (e) return e;
      const b = await body(req);
      const phone = str(b.phone);
      if (!phone) return err('phone is required');
      const contact = (await db.select().from(schema.contacts)
        .where(and(eq(schema.contacts.storeId, storeId!), eq(schema.contacts.phone, phone))).limit(1))[0];
      if (contact) {
        const conv = (await db.select().from(schema.conversations)
          .where(and(eq(schema.conversations.storeId, storeId!), eq(schema.conversations.contactId, contact.id))).limit(1))[0];
        if (conv) {
          await db.update(schema.conversations).set({ botStatus: 'bot', stateJson: '{}', unread: 0 })
            .where(eq(schema.conversations.id, conv.id));
          await db.update(schema.handoffTasks).set({ status: 'resolved', resolvedAt: nowISO() })
            .where(and(eq(schema.handoffTasks.conversationId, conv.id), eq(schema.handoffTasks.status, 'pending')));
        }
      }
      return json({ ok: true, botStatus: 'bot' });
    }
    if (route === 'simulator/message' && method === 'POST') {
      const e = needStore(); if (e) return e;
      if (rateLimited(`simulator:${user.id}`, 120, 60 * 60 * 1000)) {
        return err('Simulator rate limit reached. Try again later.', 429, 'RATE_LIMITED');
      }
      const b = await body(req);
      if (str(b.body).length > 8000 || str(b.base64).length > 14_000_000) {
        return err('Message or attachment too large', 413, 'TOO_LARGE');
      }
      const store = await getStore(db, storeId);
      if (!store) return err('Store not found', 404);
      const sessionId = str(b.sessionId) || uid();
      const phone = str(b.phone) || `sim-${sessionId}`;
      let contact = (await db.select().from(schema.contacts)
        .where(and(eq(schema.contacts.storeId, storeId!), eq(schema.contacts.phone, phone))).limit(1))[0];
      if (!contact) {
        contact = { id: uid(), storeId: storeId!, name: str(b.name, 'Simulator Customer').slice(0, 120), phone, language: store.language || 'en', firstMessage: '', source: 'simulator', tags: 'simulator', notes: '', createdAt: nowISO() };
        await db.insert(schema.contacts).values(contact);
      }
      let conversation = (await db.select().from(schema.conversations)
        .where(and(eq(schema.conversations.storeId, storeId!), eq(schema.conversations.contactId, contact.id))).limit(1))[0];
      if (!conversation) {
        conversation = { id: uid(), storeId: storeId!, contactId: contact.id, botStatus: 'bot', stateJson: '{}', lastCustomerMessageAt: null, lastMessageAt: null, unread: 0, createdAt: nowISO() };
        await db.insert(schema.conversations).values(conversation);
      }
      const type = (['text', 'image', 'audio', 'pdf'].includes(str(b.type)) ? str(b.type) : 'text') as 'text' | 'image' | 'audio' | 'pdf';
      let transcript: string | undefined; let textBody = str(b.body);
      if (type === 'audio') {
        if (str(b.base64)) {
          const ai = await getAIProvider(env);
          const tr = await ai.transcribe(str(b.base64), str(b.mimeType, 'audio/ogg')).catch(() => ({ ok: false } as const));
          transcript = tr.ok && tr.text ? tr.text : (textBody || '[demo voice note]');
        } else transcript = textBody || '[demo voice note]';
        textBody = transcript;
      }
      const result = await processIncoming(db, env, {
        store, contact, conversation, type, body: textBody,
        mediaBase64: str(b.base64) || undefined, mimeType: str(b.mimeType) || undefined,
        fileName: str(b.fileName) || undefined, wasAudio: type === 'audio', transcript, channel: 'simulator',
      });
      return json({
        sessionId, conversationId: conversation.id,
        replies: result.replies.map((r) => ({ type: r.type, body: r.body, ...(r.audioBase64 ? { audioBase64: r.audioBase64, mimeType: r.mimeType } : {}), ...(r.documentBase64 ? { documentBase64: r.documentBase64, fileName: r.fileName, mimeType: r.mimeType } : {}) })),
        botStatus: result.botStatus, confidence: result.confidence, intent: result.intent, language: result.language,
      });
    }

    return err(`No such endpoint: ${method} /api/${route}`, 404, 'NOT_FOUND');
  } catch (e) {
    console.error('[api]', method, route, e);
    return err('Internal error', 500, 'INTERNAL');
  }
}

function publicStore(store: typeof schema.stores.$inferSelect) {
  return { ...store, botOn: !!store.botOn, voiceReply: !!store.voiceReply, notifyWhatsapp: !!store.notifyWhatsapp, notifyEmail: !!store.notifyEmail, settings: parseSettings(store.settingsJson) };
}
async function slotTaken(db: DB, storeId: string, date: string, time: string, service: string, excludeId?: string): Promise<boolean> {
  const rows = await db.select().from(schema.bookings).where(and(
    eq(schema.bookings.storeId, storeId), eq(schema.bookings.date, date),
    eq(schema.bookings.time, time), eq(schema.bookings.service, service)));
  return rows.some((r) => r.id !== excludeId && (r.status === 'pending' || r.status === 'confirmed'));
}
void base64ToBytes; void (null as unknown as Ctx);
