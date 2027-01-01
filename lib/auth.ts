/**
 * Supabase Auth (email + password). The browser sends the Supabase access
 * token as `Authorization: Bearer <token>`; we verify it with Supabase,
 * read the user's own store from Supabase (Row Level Security: a user can
 * only ever read their own store row), and provision/link the matching
 * workspace store used by the bot/dashboard data. One user = one store
 * (unique user_id in Supabase) = one WhatsApp number (unique whatsapp_number).
 */
import { eq } from 'drizzle-orm';
import { ensureReady, schema } from './db';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './supabase';
import { uid, nowISO, defaultSettings, validCountry, validCurrency, validTimezone } from './util';

export type SessionUser = { id: string; email: string; name: string; role: string; storeId: string | null };

async function supabaseUser(token: string) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return null;
  return (await res.json()) as { id: string; email?: string; user_metadata?: Record<string, string> };
}

async function supabaseStore(token: string, userId: string) {
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/stores?select=*&user_id=eq.${userId}&limit=1`,
    { headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` } },
  );
  if (!res.ok) return null;
  const rows = (await res.json()) as any[];
  return rows[0] ?? null;
}

/** Session or null. API routes turn null into 401 {error}. */
export async function requireSession(req?: Request): Promise<{ user: SessionUser } | null> {
  const auth = req?.headers.get('authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!token) return null;
  try {
    const sbUser = await supabaseUser(token);
    if (!sbUser?.id) return null;
    const email = (sbUser.email || '').toLowerCase();
    const { db } = await ensureReady();

    const byId = (await db.select().from(schema.users).where(eq(schema.users.id, sbUser.id)).limit(1))[0];
    if (byId) return { user: { id: byId.id, email: byId.email, name: byId.name ?? '', role: byId.role, storeId: byId.storeId } };

    // Existing workspace account with same email: link to its store.
    const byEmail = email
      ? (await db.select().from(schema.users).where(eq(schema.users.email, email)).limit(1))[0]
      : undefined;
    if (byEmail) return { user: { id: byEmail.id, email: byEmail.email, name: byEmail.name ?? '', role: byEmail.role, storeId: byEmail.storeId } };

    // First login: provision workspace from the Supabase store row (RLS-scoped).
    const store = await supabaseStore(token, sbUser.id);
    const meta = sbUser.user_metadata || {};
    const storeId = store?.id || uid();
    const name = store?.name || meta.store_name || 'My Store';
    const now = nowISO();
    const existingStore = (await db.select({ id: schema.stores.id }).from(schema.stores).where(eq(schema.stores.id, storeId)).limit(1))[0];
    if (!existingStore) {
      await db.insert(schema.stores).values({
        id: storeId, name,
        country: validCountry(store?.country || meta.country, 'US'),
        currency: validCurrency(store?.currency || meta.currency, 'USD'),
        timezone: validTimezone(store?.timezone || meta.timezone, 'UTC'),
        ownerEmail: email, settingsJson: JSON.stringify(defaultSettings(name)), createdAt: now,
      });
      await db.insert(schema.templates).values({
        id: uid(), storeId, name: 'booking_reminder', category: 'UTILITY', language: 'en',
        body: 'Hi {{1}}, this is a reminder for your {{2}} appointment on {{3}} at {{4}}. See you soon!',
        status: 'approved', createdAt: now,
      });
    }
    await db.insert(schema.users).values({
      id: sbUser.id, storeId, email, name: store?.owner_name || meta.owner_name || '',
      role: 'owner', passwordHash: 'supabase-auth', createdAt: now,
    });
    return { user: { id: sbUser.id, email, name: store?.owner_name || meta.owner_name || '', role: 'owner', storeId } };
  } catch (e) {
    console.error('[auth] supabase session check failed', e);
    return null;
  }
}
