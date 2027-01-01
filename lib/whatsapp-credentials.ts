/**
 * Per-store WhatsApp credentials live ONLY in Supabase (whatsapp_settings,
 * Row Level Security: owner-only, token columns not readable by browsers).
 * The Worker fetches them through a security-definer RPC gated by a
 * server-only secret (SUPABASE_SERVER_SECRET Cloudflare secret).
 */
import type { SiyolaEnv } from './env';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './supabase';

export interface WhatsAppCredentials {
  storeId: string; userId: string; accessToken: string;
  verifyToken: string; appSecret?: string; whatsappNumber: string;
}
const cache = new Map<string, { at: number; creds: WhatsAppCredentials | null }>();

async function rpc(env: SiyolaEnv, fn: string, args: Record<string, unknown>) {
  const secret = typeof env.SUPABASE_SERVER_SECRET === 'string' ? env.SUPABASE_SERVER_SECRET : '';
  if (!secret) return null;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: SUPABASE_ANON_KEY, authorization: `Bearer ${SUPABASE_ANON_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ p_secret: secret, ...args }),
  });
  if (!res.ok) { console.error('[whatsapp-credentials]', fn, res.status); return null; }
  return res.json();
}

export async function getWhatsAppCredentials(env: SiyolaEnv, phoneNumberId?: string | null): Promise<WhatsAppCredentials | null> {
  if (!phoneNumberId) return null;
  const hit = cache.get(phoneNumberId);
  if (hit && Date.now() - hit.at < 60_000) return hit.creds;
  const rows = (await rpc(env, 'get_whatsapp_credentials', { p_phone_number_id: phoneNumberId })) as any[] | null;
  const r = rows?.[0];
  const creds = r ? {
    storeId: r.store_id, userId: r.user_id, accessToken: r.access_token,
    verifyToken: r.verify_token, appSecret: r.app_secret || undefined, whatsappNumber: r.whatsapp_number,
  } : null;
  cache.set(phoneNumberId, { at: Date.now(), creds });
  return creds;
}

export async function verifyWhatsAppToken(env: SiyolaEnv, token: string): Promise<boolean> {
  if (!token) return false;
  return (await rpc(env, 'verify_whatsapp_token', { p_token: token })) === true;
}
