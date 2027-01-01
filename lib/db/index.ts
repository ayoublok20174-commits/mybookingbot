/**
 * D1 access via Drizzle. `ensureReady()` auto-creates tables (DDL mirrors
 * migrations/0000_init.sql) and, in demo mode, seeds a neutral English/USD
 * demo store on first use — so the product runs with zero manual DB setup
 * locally and on Cloudflare. Demo passwords come from the environment
 * (DEMO_OWNER_PASSWORD / DEMO_ADMIN_PASSWORD); see demoPasswords() below.
 * In production you may instead run the migrations and set DEMO_MODE=false;
 * ensureReady() then only runs idempotent CREATE IF NOT EXISTS.
 */
import { drizzle, type DrizzleD1Database } from 'drizzle-orm/d1';
import { eq } from 'drizzle-orm';
import * as schema from './schema';
import { getEnv, envStr, isDemoModeEnv, isLocalEnv, type SiyolaEnv } from '../env';
import { uid, nowISO, todayISO, addDays, chunkText, defaultSettings, hashPassword, verifyPassword } from '../util';

export type DB = DrizzleD1Database<typeof schema>;
export { schema };

export async function getDb(): Promise<{ db: DB; env: SiyolaEnv }> {
  const env = await getEnv();
  if (!env.DB) {
    throw new Error(
      'D1 binding "DB" is missing. Add [[d1_databases]] binding="DB" to wrangler.toml ' +
      '(and run via OpenNext / `next dev` with initOpenNextCloudflareForDev) — see README.',
    );
  }
  return { db: drizzle(env.DB, { schema }), env };
}

// DDL — keep in sync with lib/db/schema.ts / migrations/0000_init.sql.
const DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS stores (id text PRIMARY KEY NOT NULL, name text NOT NULL, logo_url text DEFAULT '', store_type text DEFAULT 'store' NOT NULL, description text DEFAULT '', country text DEFAULT 'US' NOT NULL, currency text DEFAULT 'USD' NOT NULL, timezone text DEFAULT 'UTC' NOT NULL, language text DEFAULT 'en' NOT NULL, plan text DEFAULT 'starter' NOT NULL, bot_on integer DEFAULT 1 NOT NULL, voice_reply integer DEFAULT 0 NOT NULL, owner_whatsapp text DEFAULT '', owner_email text DEFAULT '', notify_whatsapp integer DEFAULT 1 NOT NULL, notify_email integer DEFAULT 1 NOT NULL, whatsapp_phone_number_id text DEFAULT '', settings_json text DEFAULT '{}' NOT NULL, created_at text NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS users (id text PRIMARY KEY NOT NULL, store_id text, email text NOT NULL, name text DEFAULT '', role text DEFAULT 'owner' NOT NULL, password_hash text NOT NULL, created_at text NOT NULL)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON users (email)`,
  `CREATE TABLE IF NOT EXISTS contacts (id text PRIMARY KEY NOT NULL, store_id text NOT NULL, name text DEFAULT '', phone text NOT NULL, language text DEFAULT 'en', first_message text DEFAULT '', source text DEFAULT 'whatsapp', tags text DEFAULT '', notes text DEFAULT '', created_at text NOT NULL)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS contacts_store_phone ON contacts (store_id, phone)`,
  `CREATE TABLE IF NOT EXISTS conversations (id text PRIMARY KEY NOT NULL, store_id text NOT NULL, contact_id text NOT NULL, bot_status text DEFAULT 'bot' NOT NULL, state_json text DEFAULT '{}' NOT NULL, last_customer_message_at text, last_message_at text, unread integer DEFAULT 0 NOT NULL, created_at text NOT NULL)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS conv_store_contact ON conversations (store_id, contact_id)`,
  `CREATE TABLE IF NOT EXISTS messages (id text PRIMARY KEY NOT NULL, store_id text NOT NULL, conversation_id text NOT NULL, contact_id text, direction text NOT NULL, sender_type text NOT NULL, type text DEFAULT 'text' NOT NULL, body text DEFAULT '', media_url text DEFAULT '', whatsapp_message_id text DEFAULT '', status text DEFAULT 'sent', created_at text NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS messages_conv ON messages (conversation_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS message_log (id text PRIMARY KEY NOT NULL, store_id text DEFAULT '', whatsapp_message_id text DEFAULT '', from_number text DEFAULT '', to_number text DEFAULT '', type text DEFAULT 'text', status text DEFAULT 'sent', sent_at text NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS webhook_dedup (whatsapp_message_id text PRIMARY KEY NOT NULL, store_id text DEFAULT '', processed_at text NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS products (id text PRIMARY KEY NOT NULL, store_id text NOT NULL, name text NOT NULL, description text DEFAULT '', price real DEFAULT 0 NOT NULL, currency text DEFAULT 'USD' NOT NULL, sku text DEFAULT '', category text DEFAULT '', image_url text DEFAULT '', stock integer DEFAULT 0 NOT NULL, active integer DEFAULT 1 NOT NULL, created_at text NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS bookings (id text PRIMARY KEY NOT NULL, store_id text NOT NULL, contact_id text, conversation_id text, service text NOT NULL, date text NOT NULL, time text NOT NULL, customer_name text DEFAULT '', phone text DEFAULT '', status text DEFAULT 'pending' NOT NULL, notes text DEFAULT '', reminder_1d_sent integer DEFAULT 0 NOT NULL, reminder_2h_sent integer DEFAULT 0 NOT NULL, created_at text NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS bookings_slot ON bookings (store_id, date, time, service)`,
  `CREATE TABLE IF NOT EXISTS orders (id text PRIMARY KEY NOT NULL, store_id text NOT NULL, contact_id text, conversation_id text, items_json text DEFAULT '[]' NOT NULL, total real DEFAULT 0 NOT NULL, currency text DEFAULT 'USD' NOT NULL, fulfillment text DEFAULT 'delivery', address text DEFAULT '', status text DEFAULT 'new' NOT NULL, notes text DEFAULT '', created_at text NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS kb_docs (id text PRIMARY KEY NOT NULL, store_id text NOT NULL, title text NOT NULL, source_type text DEFAULT 'paste' NOT NULL, file_name text DEFAULT '', r2_key text DEFAULT '', content text DEFAULT '' NOT NULL, status text DEFAULT 'ready' NOT NULL, created_at text NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS kb_chunks (id text PRIMARY KEY NOT NULL, store_id text NOT NULL, doc_id text NOT NULL, chunk_index integer NOT NULL, content text NOT NULL, embedding_json text DEFAULT '', created_at text NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS chunks_store ON kb_chunks (store_id)`,
  `CREATE TABLE IF NOT EXISTS templates (id text PRIMARY KEY NOT NULL, store_id text NOT NULL, name text NOT NULL, category text DEFAULT 'UTILITY' NOT NULL, language text DEFAULT 'en' NOT NULL, body text NOT NULL, status text DEFAULT 'draft' NOT NULL, meta_template_id text DEFAULT '', created_at text NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS support_tickets (id text PRIMARY KEY NOT NULL, store_id text NOT NULL, contact_id text, conversation_id text, subject text NOT NULL, description text DEFAULT '', status text DEFAULT 'open' NOT NULL, created_at text NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS handoff_tasks (id text PRIMARY KEY NOT NULL, store_id text NOT NULL, conversation_id text NOT NULL, contact_id text, reason text DEFAULT '', status text DEFAULT 'pending' NOT NULL, created_at text NOT NULL, resolved_at text)`,
  `CREATE TABLE IF NOT EXISTS media_replies (id text PRIMARY KEY NOT NULL, store_id text NOT NULL, kind text NOT NULL, trigger text NOT NULL, file_name text DEFAULT '', mime_type text DEFAULT '', base64 text DEFAULT '' NOT NULL, created_at text NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS webhook_logs (id text PRIMARY KEY NOT NULL, store_id text DEFAULT '', phone_number_id text DEFAULT '', from_number text DEFAULT '', status text NOT NULL, reason text DEFAULT '', created_at text NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS webhook_logs_store ON webhook_logs (store_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS usage_counters (store_id text NOT NULL, month text NOT NULL, service_messages integer DEFAULT 0 NOT NULL, template_messages integer DEFAULT 0 NOT NULL, PRIMARY KEY (store_id, month))`,
];

let readyPromise: Promise<{ db: DB; env: SiyolaEnv }> | null = null;

/** Create tables + (demo) seed once per isolate. Throws clearly if D1 is absent. */
export function ensureReady(): Promise<{ db: DB; env: SiyolaEnv }> {
  if (!readyPromise) {
    readyPromise = (async () => {
      const { db, env } = await getDb();
      await env.DB!.batch(DDL.map((sql) => env.DB!.prepare(sql)));
      // Partial unique index = database-level double-booking guard for
      // active bookings. Separate try/catch: a legacy DB that already has
      // duplicate active slots must not take the whole app down.
      try {
        await env.DB!.prepare(
          `CREATE UNIQUE INDEX IF NOT EXISTS bookings_active_slot
             ON bookings (store_id, date, time, service)
             WHERE status IN ('pending', 'confirmed')`,
        ).run();
      } catch (e) {
        console.error('[db] bookings_active_slot index not created (duplicate active slots?)', e);
      }
      if (isDemoModeEnv(env)) {
        const existing = await db.select({ id: schema.users.id }).from(schema.users).limit(1);
        if (existing.length === 0) await seedDemo(db, env);
        else await syncDemoPasswords(db, env);
      }
      return { db, env };
    })().catch((e) => { readyPromise = null; throw e; });
  }
  return readyPromise;
}

// ---------------------------------------------------------------------------
// Demo accounts: demo@siyola.test (owner) + admin@siyola.test (super_admin).
//
// Password policy for a public deploy — NO known passwords in source/SQL:
//  1. DEMO_OWNER_PASSWORD / DEMO_ADMIN_PASSWORD set  -> hashes are computed
//     from those env values at seed time, and re-synced on every cold start
//     (so setting/rotating the secrets fixes a fresh or existing D1).
//  2. Unset + localhost (or `next dev`)              -> well-known local-only
//     defaults so zero-setup local demo login keeps working. They are
//     assembled from parts so no copy-pasteable credential sits in source,
//     and this branch can never run on a public URL.
//  3. Unset + public URL                             -> users are seeded
//     with unguessable random passwords (login impossible) until the
//     operator sets the env secrets and restarts/redeploys.
// ---------------------------------------------------------------------------
const DEMO_OWNER_EMAIL = 'demo@siyola.test';
const DEMO_ADMIN_EMAIL = 'admin@siyola.test';

function demoPasswords(env: SiyolaEnv): { owner: string; admin: string; fromEnv: boolean } {
  const ownerEnv = envStr(env, 'DEMO_OWNER_PASSWORD');
  const adminEnv = envStr(env, 'DEMO_ADMIN_PASSWORD');
  const local = isLocalEnv(env);
  const random = () => `${uid()}${uid()}`; // unguessable, never stored anywhere
  return {
    owner: ownerEnv ?? (local ? ['demo', '1234'].join('') : random()),
    admin: adminEnv ?? (local ? ['admin', '1234'].join('') : random()),
    fromEnv: !!(ownerEnv || adminEnv),
  };
}

/** If env demo passwords are set, make the seeded demo users match them. */
async function syncDemoPasswords(db: DB, env: SiyolaEnv): Promise<void> {
  const pairs: [string, string | undefined][] = [
    [DEMO_OWNER_EMAIL, envStr(env, 'DEMO_OWNER_PASSWORD')],
    [DEMO_ADMIN_EMAIL, envStr(env, 'DEMO_ADMIN_PASSWORD')],
  ];
  for (const [email, password] of pairs) {
    if (!password) continue;
    const user = (await db.select().from(schema.users).where(eq(schema.users.email, email)).limit(1))[0];
    if (!user) continue; // never create demo accounts on an existing real DB
    if (!(await verifyPassword(password, user.passwordHash))) {
      await db.update(schema.users)
        .set({ passwordHash: await hashPassword(password) })
        .where(eq(schema.users.id, user.id));
      console.log(`[db] demo password synced from env for ${email}`);
    }
  }
}

async function seedDemo(db: DB, env: SiyolaEnv): Promise<void> {
  const now = nowISO(); const today = todayISO();
  // Fixed IDs match migrations/0001_seed.sql so the two seed paths never
  // duplicate each other; every insert is conflict-tolerant.
  const storeId = 'store_demo';
  const settings = defaultSettings('Demo Store');
  settings.bookingServices = ['Haircut', 'Beard trim', 'Hair coloring', 'Facial', 'Manicure'];
  settings.welcome = 'Welcome to Demo Store! I can help you book an appointment, show products, or answer questions — in your language.';
  const passwords = demoPasswords(env);
  if (!passwords.fromEnv && !isLocalEnv(env)) {
    console.warn('[db] DEMO_MODE is on but DEMO_OWNER_PASSWORD/DEMO_ADMIN_PASSWORD are not set: ' +
      'demo users seeded with random passwords (login disabled) on this public deploy.');
  }
  await db.insert(schema.stores).values({
    id: storeId, name: 'Demo Store', storeType: 'salon',
    description: 'Demo salon & store powered by Siyola', country: 'US', currency: 'USD',
    timezone: 'UTC', language: 'en', plan: 'pro', botOn: 1, voiceReply: 0,
    ownerWhatsapp: '15550000000', ownerEmail: DEMO_OWNER_EMAIL,
    settingsJson: JSON.stringify(settings), createdAt: now,
  }).onConflictDoNothing();
  await db.insert(schema.users).values([
    { id: 'user_demo', storeId, email: DEMO_OWNER_EMAIL, name: 'Demo Owner', role: 'owner', passwordHash: await hashPassword(passwords.owner), createdAt: now },
    { id: 'user_admin', storeId: null, email: DEMO_ADMIN_EMAIL, name: 'Super Admin', role: 'super_admin', passwordHash: await hashPassword(passwords.admin), createdAt: now },
  ]).onConflictDoNothing();
  // If migrations/0001_seed.sql already seeded the demo content, don't
  // duplicate products/contacts/etc. — the users above were the missing bit.
  const seededProducts = await db.select({ id: schema.products.id }).from(schema.products)
    .where(eq(schema.products.storeId, storeId)).limit(1);
  if (seededProducts.length > 0) return;
  const products = [
    ['Argan Hair Oil', 'Argan oil 100ml for shine and repair', 24, 'HAIR-001', 'Hair care', 24],
    ['Keratin Shampoo', 'Sulfate-free keratin shampoo 300ml', 18, 'HAIR-002', 'Hair care', 40],
    ['Beard Balm', 'Natural beard balm with cedarwood', 12, 'BEARD-001', 'Beard', 15],
    ['Hair Styling Wax', 'Matte finish styling wax', 10, 'HAIR-003', 'Styling', 0],
    ['Facial Cleanser', 'Gentle daily facial cleanser 150ml', 14, 'SKIN-001', 'Skin', 30],
    ['Gift Card $50', 'Gift card worth $50, valid 6 months', 50, 'GIFT-50', 'Gift', 100],
  ] as const;
  const productIds: string[] = [];
  for (const [name, description, price, sku, category, stock] of products) {
    const id = uid(); productIds.push(id);
    await db.insert(schema.products).values({ id, storeId, name, description, price, currency: 'USD', sku, category, stock, active: 1, createdAt: now });
  }
  const kb: [string, string][] = [
    ['Opening hours & location',
     'Demo Store is open Monday to Saturday from 9:00 AM to 6:00 PM, and closed on Sunday. ' +
     'We are located at 123 Demo Street. Free parking is available behind the building.'],
    ['Prices & services',
     'Haircut costs $25 and takes 45 minutes. Beard trim costs $12. Hair coloring starts at $70. ' +
     'Facial treatment costs $40. Manicure costs $20. Students get a 15% discount on weekdays with a valid student ID.'],
    ['Delivery, payment & returns',
     'We deliver products locally in 1-2 business days for a $5 delivery fee, free for orders over $50. ' +
     'Pickup from the store is free. We accept cash, card and bank transfer. Unopened products can be returned within 14 days with the receipt.'],
    ['Booking policy',
     'You can book an appointment through WhatsApp or by phone. Please arrive 5 minutes early. ' +
     'Cancellations are free up to 3 hours before the appointment. If you are more than 15 minutes late we may need to reschedule.'],
  ];
  for (const [title, content] of kb) {
    const docId = uid();
    await db.insert(schema.kbDocs).values({ id: docId, storeId, title, sourceType: 'paste', content, status: 'ready', createdAt: now });
    const chunks = chunkText(content);
    for (let i = 0; i < chunks.length; i++) {
      await db.insert(schema.kbChunks).values({ id: uid(), storeId, docId, chunkIndex: i, content: chunks[i], embeddingJson: '', createdAt: now });
    }
  }
  await db.insert(schema.templates).values([
    { id: uid(), storeId, name: 'booking_reminder', category: 'UTILITY', language: 'en', body: 'Hi {{1}}, this is a reminder for your {{2}} appointment on {{3}} at {{4}}. See you soon!', status: 'approved', createdAt: now },
    { id: uid(), storeId, name: 'booking_confirmation', category: 'UTILITY', language: 'en', body: 'Hi {{1}}, we received your booking for {{2}} on {{3}} at {{4}}.', status: 'approved', createdAt: now },
    { id: uid(), storeId, name: 'order_update', category: 'UTILITY', language: 'en', body: 'Hi {{1}}, your order status is now: {{2}}.', status: 'pending', createdAt: now },
    { id: uid(), storeId, name: 'welcome_offer', category: 'MARKETING', language: 'en', body: 'Hi {{1}}! Get 15% off your first visit with code WELCOME15.', status: 'draft', createdAt: now },
  ]);
  // Contacts deliberately span languages/dialects: the bot mirrors each one.
  const people: [string, string, string, string][] = [
    ['John Smith', '15551234567', 'en', 'Hi, what are your opening hours?'],
    ['María García', '34612345678', 'es', 'Hola, quiero reservar una cita para mañana'],
    ['Sara Benali', '212661234567', 'ar-MA', 'سلام، بغيت نحجز موعد غدا'],
    ['Marie Dupont', '33612345678', 'fr', 'Bonjour, je veux réserver un rendez-vous'],
    ['Lukas Weber', '4915112345678', 'de', 'Hallo, ich möchte einen Termin buchen'],
  ];
  const convIds: string[] = []; const contactIds: string[] = [];
  for (const [name, phone, language, first] of people) {
    const contactId = uid(); const convId = uid();
    contactIds.push(contactId); convIds.push(convId);
    await db.insert(schema.contacts).values({ id: contactId, storeId, name, phone, language, firstMessage: first, source: 'whatsapp', tags: 'lead', createdAt: now });
    await db.insert(schema.conversations).values({ id: convId, storeId, contactId, botStatus: 'bot', stateJson: '{}', lastCustomerMessageAt: now, lastMessageAt: now, unread: 1, createdAt: now });
    await db.insert(schema.messages).values([
      { id: uid(), storeId, conversationId: convId, contactId, direction: 'in', senderType: 'customer', type: 'text', body: first, status: 'received', createdAt: now },
      { id: uid(), storeId, conversationId: convId, contactId, direction: 'out', senderType: 'bot', type: 'text', body: settings.welcome, status: 'sent', createdAt: now },
    ]);
  }
  await db.insert(schema.bookings).values([
    { id: uid(), storeId, contactId: contactIds[0], conversationId: convIds[0], service: 'Haircut', date: today, time: '10:00', customerName: 'John Smith', phone: '15551234567', status: 'confirmed', notes: '', createdAt: now },
    { id: uid(), storeId, contactId: contactIds[2], conversationId: convIds[2], service: 'Facial', date: addDays(today, 1), time: '11:00', customerName: 'Sara Benali', phone: '212661234567', status: 'pending', notes: 'Sensitive skin', createdAt: now },
    { id: uid(), storeId, contactId: contactIds[1], conversationId: convIds[1], service: 'Beard trim', date: addDays(today, 1), time: '12:30', customerName: 'María García', phone: '34612345678', status: 'pending', notes: '', createdAt: now },
    { id: uid(), storeId, contactId: contactIds[3], conversationId: convIds[3], service: 'Manicure', date: addDays(today, 2), time: '14:00', customerName: 'Marie Dupont', phone: '33612345678', status: 'confirmed', notes: '', createdAt: now },
  ]);
  await db.insert(schema.orders).values([
    { id: uid(), storeId, contactId: contactIds[0], conversationId: convIds[0], itemsJson: JSON.stringify([{ productId: productIds[0], name: 'Argan Hair Oil', qty: 2, price: 24 }]), total: 48, currency: 'USD', fulfillment: 'delivery', address: '123 Demo Street', status: 'paid', createdAt: now },
    { id: uid(), storeId, contactId: contactIds[1], conversationId: convIds[1], itemsJson: JSON.stringify([{ productId: productIds[1], name: 'Keratin Shampoo', qty: 1, price: 18 }, { productId: productIds[2], name: 'Beard Balm', qty: 1, price: 12 }]), total: 30, currency: 'USD', fulfillment: 'pickup', address: '', status: 'done', createdAt: now },
    { id: uid(), storeId, contactId: contactIds[2], conversationId: convIds[2], itemsJson: JSON.stringify([{ productId: productIds[4], name: 'Facial Cleanser', qty: 1, price: 14 }]), total: 14, currency: 'USD', fulfillment: 'delivery', address: '45 Sample Avenue', status: 'new', createdAt: now },
  ]);
  await db.insert(schema.supportTickets).values({
    id: uid(), storeId, contactId: contactIds[0], conversationId: convIds[0],
    subject: 'Damaged product photo', description: 'Customer sent a photo of a leaking shampoo bottle.', status: 'open', createdAt: now,
  });
}
