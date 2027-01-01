/**
 * Official Meta WhatsApp Cloud API ONLY (graph.facebook.com/v21.0).
 * No unofficial libraries, no scraping. Compliance built in:
 *  - free-form text only inside the 24h customer-service window,
 *  - outside it only APPROVED templates,
 *  - every send is written to message_log + usage_counters.
 * Without WHATSAPP_TOKEN / phone-number-id, sends are demo-logged
 * ({ok:true, demo:true}) so the whole product works key-free.
 */
import { eq, and } from 'drizzle-orm';
import { schema, type DB } from './db';
import type { SiyolaEnv } from './env';
import { uid, nowISO, monthKey, within24h, bytesToBase64, base64ToBytes, normalizePhone } from './util';
import { getWhatsAppCredentials } from './whatsapp-credentials';

export type StoreRow = typeof schema.stores.$inferSelect;
export interface SendResult { ok: boolean; demo?: boolean; code?: string; error?: string; whatsappMessageId?: string; queued?: boolean }

const GRAPH = 'https://graph.facebook.com/v21.0';
const str = (env: SiyolaEnv, k: string) => (typeof env[k] === 'string' && env[k] ? (env[k] as string) : undefined);

export function whatsappConfig(env: SiyolaEnv, store?: Pick<StoreRow, 'whatsappPhoneNumberId'> | null) {
  return {
    token: str(env, 'WHATSAPP_TOKEN'),
    phoneNumberId: store?.whatsappPhoneNumberId || str(env, 'WHATSAPP_PHONE_NUMBER_ID'),
    wabaId: str(env, 'WHATSAPP_BUSINESS_ACCOUNT_ID') || str(env, 'WABA_ID'),
    appSecret: str(env, 'APP_SECRET') || str(env, 'WHATSAPP_APP_SECRET') || str(env, 'META_APP_SECRET'),
    // No hardcoded default: the operator must choose WHATSAPP_VERIFY_TOKEN.
    verifyToken: str(env, 'WHATSAPP_VERIFY_TOKEN'),
  };
}

async function logAndCount(db: DB, storeId: string, r: {
  whatsappMessageId?: string; from?: string; to: string; type: string; status: string; template?: boolean;
}) {
  try {
    await db.insert(schema.messageLog).values({
      id: uid(), storeId, whatsappMessageId: r.whatsappMessageId ?? '',
      fromNumber: r.from ?? '', toNumber: r.to, type: r.type, status: r.status, sentAt: nowISO(),
    });
    if (r.status === 'sent' || r.status === 'demo') {
      const month = monthKey();
      await db.insert(schema.usageCounters)
        .values({ storeId, month, serviceMessages: r.template ? 0 : 1, templateMessages: r.template ? 1 : 0 })
        .onConflictDoUpdate({
          target: [schema.usageCounters.storeId, schema.usageCounters.month],
          set: r.template
            ? { templateMessages: (await currentUsage(db, storeId, month)).templateMessages + 1 }
            : { serviceMessages: (await currentUsage(db, storeId, month)).serviceMessages + 1 },
        });
    }
  } catch (e) { console.error('[whatsapp] log failed', e); }
}
async function currentUsage(db: DB, storeId: string, month: string) {
  const rows = await db.select().from(schema.usageCounters)
    .where(and(eq(schema.usageCounters.storeId, storeId), eq(schema.usageCounters.month, month))).limit(1);
  return rows[0] ?? { serviceMessages: 0, templateMessages: 0 };
}

async function graphSend(env: SiyolaEnv, store: StoreRow, payload: Record<string, unknown>): Promise<SendResult> {
  const creds = await getWhatsAppCredentials(env, store.whatsappPhoneNumberId);
  const cfg = creds
    ? { ...whatsappConfig(env, store), token: creds.accessToken, phoneNumberId: store.whatsappPhoneNumberId }
    : whatsappConfig(env, store);
  if (!cfg.token || !cfg.phoneNumberId) {
    console.log('[whatsapp:demo]', JSON.stringify(payload).slice(0, 300));
    return { ok: true, demo: true };
  }
  try {
    const res = await fetch(`${GRAPH}/${cfg.phoneNumberId}/messages`, {
      method: 'POST',
      headers: { authorization: `Bearer ${cfg.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', ...payload }),
    });
    const data = (await res.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: { message?: string } };
    if (!res.ok) return { ok: false, code: 'META_ERROR', error: data.error?.message || `Meta API ${res.status}` };
    return { ok: true, whatsappMessageId: data.messages?.[0]?.id };
  } catch (e) {
    return { ok: false, code: 'NETWORK', error: e instanceof Error ? e.message : 'send failed' };
  }
}

export async function sendText(
  db: DB, env: SiyolaEnv, store: StoreRow, to: string, body: string,
  opts: { lastCustomerMessageAt?: string | null; skipWindowCheck?: boolean } = {},
): Promise<SendResult> {
  const dest = normalizePhone(to);
  // 24h rule: outside the window Meta only allows approved templates.
  if (!opts.skipWindowCheck && opts.lastCustomerMessageAt !== undefined && !within24h(opts.lastCustomerMessageAt)) {
    await logAndCount(db, store.id, { to: dest, type: 'text', status: 'failed_outside_24h' });
    return { ok: false, code: 'OUTSIDE_24H', error: 'Outside the 24-hour window — send an approved template instead.' };
  }
  const r = await graphSend(env, store, { to: dest, type: 'text', text: { body } });
  await logAndCount(db, store.id, {
    to: dest, type: 'text', whatsappMessageId: r.whatsappMessageId,
    status: r.demo ? 'demo' : r.ok ? 'sent' : 'failed',
  });
  return r;
}

export async function sendTemplate(
  db: DB, env: SiyolaEnv, store: StoreRow, to: string, templateName: string,
  params: string[] = [], language = 'en',
): Promise<SendResult> {
  const dest = normalizePhone(to);
  // Approved templates only — never send draft/pending/rejected. When the
  // store has the same template in several languages, prefer the approved
  // one matching the customer's language.
  const all = await db.select().from(schema.templates)
    .where(and(eq(schema.templates.storeId, store.id), eq(schema.templates.name, templateName)));
  const base = language.toLowerCase().split('-')[0];
  const rows = [all.find((r) => r.status === 'approved' && r.language.toLowerCase().split(/[-_]/)[0] === base)
    ?? all.find((r) => r.status === 'approved') ?? all[0]].filter(Boolean);
  if (rows[0] && rows[0].status !== 'approved') {
    await logAndCount(db, store.id, { to: dest, type: 'template', status: 'failed_not_approved', template: true });
    return { ok: false, code: 'TEMPLATE_NOT_APPROVED', error: `Template "${templateName}" is ${rows[0].status}, not approved.` };
  }
  if (!rows[0]) {
    await logAndCount(db, store.id, { to: dest, type: 'template', status: 'failed_not_approved', template: true });
    return { ok: false, code: 'TEMPLATE_NOT_APPROVED', error: `Template "${templateName}" does not exist for this store.` };
  }
  const r = await graphSend(env, store, {
    to: dest, type: 'template',
    template: {
      name: templateName, language: { code: rows[0].language || language },
      ...(params.length ? { components: [{ type: 'body', parameters: params.map((p) => ({ type: 'text', text: p })) }] } : {}),
    },
  });
  await logAndCount(db, store.id, {
    to: dest, type: 'template', whatsappMessageId: r.whatsappMessageId, template: true,
    status: r.demo ? 'demo' : r.ok ? 'sent' : 'failed',
  });
  return r;
}

/** Interactive catalog list (max 10 rows per Meta rules), text fallback on error. */
export async function sendInteractiveList(
  db: DB, env: SiyolaEnv, store: StoreRow, to: string,
  opts: { header: string; body: string; button: string; rows: { id: string; title: string; description?: string }[]; lastCustomerMessageAt?: string | null },
): Promise<SendResult> {
  const dest = normalizePhone(to);
  if (opts.lastCustomerMessageAt !== undefined && !within24h(opts.lastCustomerMessageAt)) {
    return { ok: false, code: 'OUTSIDE_24H', error: 'Outside the 24-hour window.' };
  }
  const r = await graphSend(env, store, {
    to: dest, type: 'interactive',
    interactive: {
      type: 'list', header: { type: 'text', text: opts.header }, body: { text: opts.body },
      action: { button: opts.button, sections: [{ title: opts.header, rows: opts.rows.slice(0, 10).map((row) => ({ id: row.id, title: row.title.slice(0, 24), description: (row.description ?? '').slice(0, 72) })) }] },
    },
  });
  await logAndCount(db, store.id, { to: dest, type: 'interactive', whatsappMessageId: r.whatsappMessageId, status: r.demo ? 'demo' : r.ok ? 'sent' : 'failed' });
  if (!r.ok) { // graceful degradation to plain text
    const text = `${opts.header}\n${opts.rows.map((row, i) => `${i + 1}. ${row.title}${row.description ? ' — ' + row.description : ''}`).join('\n')}`;
    return sendText(db, env, store, dest, text, { skipWindowCheck: true });
  }
  return r;
}

export async function sendInteractiveButtons(
  db: DB, env: SiyolaEnv, store: StoreRow, to: string,
  opts: { body: string; buttons: { id: string; title: string }[]; lastCustomerMessageAt?: string | null },
): Promise<SendResult> {
  const dest = normalizePhone(to);
  if (opts.lastCustomerMessageAt !== undefined && !within24h(opts.lastCustomerMessageAt)) {
    return { ok: false, code: 'OUTSIDE_24H', error: 'Outside the 24-hour window.' };
  }
  const r = await graphSend(env, store, {
    to: dest, type: 'interactive',
    interactive: {
      type: 'button', body: { text: opts.body },
      action: { buttons: opts.buttons.slice(0, 3).map((b) => ({ type: 'reply', reply: { id: b.id, title: b.title.slice(0, 20) } })) },
    },
  });
  await logAndCount(db, store.id, { to: dest, type: 'interactive', whatsappMessageId: r.whatsappMessageId, status: r.demo ? 'demo' : r.ok ? 'sent' : 'failed' });
  return r.ok ? r : sendText(db, env, store, dest, opts.body, { skipWindowCheck: true });
}

/** Upload media to Meta and send it as an audio message (voice replies).
 *  Falls back to {ok:false} so callers can send the text body instead. */
export async function sendAudio(
  db: DB, env: SiyolaEnv, store: StoreRow, to: string,
  audioBase64: string, mimeType = 'audio/mpeg',
  opts: { lastCustomerMessageAt?: string | null } = {},
): Promise<SendResult> {
  const dest = normalizePhone(to);
  if (opts.lastCustomerMessageAt !== undefined && !within24h(opts.lastCustomerMessageAt)) {
    return { ok: false, code: 'OUTSIDE_24H', error: 'Outside the 24-hour window.' };
  }
  const creds = await getWhatsAppCredentials(env, store.whatsappPhoneNumberId);
  const cfg = creds
    ? { ...whatsappConfig(env, store), token: creds.accessToken, phoneNumberId: store.whatsappPhoneNumberId }
    : whatsappConfig(env, store);
  if (!cfg.token || !cfg.phoneNumberId) return { ok: true, demo: true };
  try {
    const ext = mimeType.includes('ogg') ? 'ogg' : mimeType.includes('wav') ? 'wav' : 'mp3';
    const form = new FormData();
    form.append('messaging_product', 'whatsapp');
    form.append('type', mimeType);
    form.append('file', new Blob([base64ToBytes(audioBase64) as BlobPart], { type: mimeType }), `reply.${ext}`);
    const up = await fetch(`${GRAPH}/${cfg.phoneNumberId}/media`, {
      method: 'POST', headers: { authorization: `Bearer ${cfg.token}` }, body: form,
    });
    const upData = (await up.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
    if (!up.ok || !upData.id) return { ok: false, code: 'META_ERROR', error: upData.error?.message || `media upload ${up.status}` };
    const r = await graphSend(env, store, { to: dest, type: 'audio', audio: { id: upData.id } });
    await logAndCount(db, store.id, {
      to: dest, type: 'audio', whatsappMessageId: r.whatsappMessageId,
      status: r.demo ? 'demo' : r.ok ? 'sent' : 'failed',
    });
    return r;
  } catch (e) {
    return { ok: false, code: 'NETWORK', error: e instanceof Error ? e.message : 'audio send failed' };
  }
}

/** Download inbound media (two-step: metadata → signed URL) as base64. */
export async function downloadMedia(
  env: SiyolaEnv, mediaId: string, phoneNumberId?: string,
): Promise<{ ok: boolean; base64?: string; mimeType?: string; error?: string }> {
  const creds = await getWhatsAppCredentials(env, phoneNumberId);
  const cfg = creds ? { ...whatsappConfig(env), token: creds.accessToken } : whatsappConfig(env);
  if (!cfg.token) return { ok: false, error: 'no WHATSAPP_TOKEN (demo)' };
  try {
    const metaRes = await fetch(`${GRAPH}/${mediaId}`, { headers: { authorization: `Bearer ${cfg.token}` } });
    if (!metaRes.ok) return { ok: false, error: `media metadata ${metaRes.status}` };
    const meta = (await metaRes.json()) as { url?: string; mime_type?: string };
    if (!meta.url) return { ok: false, error: 'media url missing' };
    const fileRes = await fetch(meta.url, { headers: { authorization: `Bearer ${cfg.token}` } });
    if (!fileRes.ok) return { ok: false, error: `media download ${fileRes.status}` };
    return { ok: true, base64: bytesToBase64(new Uint8Array(await fileRes.arrayBuffer())), mimeType: meta.mime_type };
  } catch (e) { return { ok: false, error: e instanceof Error ? e.message : 'download failed' }; }
}

/** Verify Meta webhook signature: HMAC-SHA256(rawBody, appSecret), header "sha256=<hex>". */
export async function verifySignature(rawBody: string, signatureHeader: string | null, appSecret: string): Promise<boolean> {
  if (!signatureHeader?.startsWith('sha256=')) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(appSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBody)));
  const hex = [...mac].map((b) => b.toString(16).padStart(2, '0')).join('');
  const given = signatureHeader.slice(7).toLowerCase();
  if (given.length !== hex.length) return false;
  let diff = 0; for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}

/**
 * Notify the store owner (new booking/order/handoff).
 * WhatsApp: free-form (owner may be outside 24h — Meta will reject then;
 * production TODO: use an approved "owner_alert" Utility template).
 * Email: sent via Resend when RESEND_API_KEY (+ EMAIL_FROM) are configured;
 * otherwise log-only so demo mode still shows the alert in server logs.
 */
export async function notifyOwner(db: DB, env: SiyolaEnv, store: StoreRow, subject: string, body: string): Promise<void> {
  try {
    if (store.notifyWhatsapp && store.ownerWhatsapp) {
      await sendText(db, env, store, store.ownerWhatsapp, `🔔 ${subject}\n${body}`, { skipWindowCheck: true });
    }
    if (store.notifyEmail && store.ownerEmail) {
      const resendKey = str(env, 'RESEND_API_KEY');
      if (resendKey) {
        const res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: { authorization: `Bearer ${resendKey}`, 'content-type': 'application/json' },
          body: JSON.stringify({
            from: str(env, 'EMAIL_FROM') || 'Siyola <onboarding@resend.dev>',
            to: [store.ownerEmail], subject: `[${store.name}] ${subject}`, text: body,
          }),
        });
        if (!res.ok) console.error('[notify:email] Resend', res.status, await res.text().catch(() => ''));
      } else {
        console.log(`[notify:email-stub] to=${store.ownerEmail} subject=${subject} body=${body.slice(0, 200)}`);
      }
    }
  } catch (e) { console.error('[notifyOwner]', e); }
}

/**
 * Queue-aware send. DESIGN: send synchronously ALWAYS (the product must work
 * with no queue consumer deployed), and when SEND_QUEUE is bound also enqueue
 * an audit copy. TODO(queue-consumer): add a separate Worker with a queue()
 * handler that performs sends with retries, then flip this to enqueue-only.
 * Until then the enqueued copy must NOT be re-sent by any consumer.
 */
export async function queueSend(
  db: DB, env: SiyolaEnv, store: StoreRow, to: string, body: string,
  opts: { lastCustomerMessageAt?: string | null; skipWindowCheck?: boolean } = {},
): Promise<SendResult> {
  let queued = false;
  if (env.SEND_QUEUE) {
    try {
      await env.SEND_QUEUE.send({ kind: 'audit_copy_do_not_resend', storeId: store.id, to: normalizePhone(to), body, at: nowISO() });
      queued = true;
    } catch (e) { console.error('[queueSend] enqueue failed, sending sync anyway', e); }
  }
  const r = await sendText(db, env, store, to, body, opts);
  return { ...r, queued };
}

/** Send a pre-made PDF/document file (uploaded in Teach your bot). */
export async function sendDocument(
  db: DB, env: SiyolaEnv, store: StoreRow, to: string,
  base64: string, mimeType: string, fileName: string, caption = '',
): Promise<SendResult> {
  const dest = normalizePhone(to);
  const creds = await getWhatsAppCredentials(env, store.whatsappPhoneNumberId);
  const cfg = creds ? { ...whatsappConfig(env, store), token: creds.accessToken, phoneNumberId: store.whatsappPhoneNumberId } : whatsappConfig(env, store);
  if (!cfg.token || !cfg.phoneNumberId) return { ok: true, demo: true };
  try {
    const form = new FormData();
    form.append('messaging_product', 'whatsapp');
    form.append('type', mimeType || 'application/pdf');
    form.append('file', new Blob([base64ToBytes(base64) as BlobPart], { type: mimeType || 'application/pdf' }), fileName || 'file.pdf');
    const up = await fetch(`${GRAPH}/${cfg.phoneNumberId}/media`, { method: 'POST', headers: { authorization: `Bearer ${cfg.token}` }, body: form });
    const upData = (await up.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
    if (!up.ok || !upData.id) return { ok: false, code: 'META_ERROR', error: upData.error?.message || `media upload ${up.status}` };
    const r = await graphSend(env, store, { to: dest, type: 'document', document: { id: upData.id, filename: fileName || 'file.pdf', ...(caption ? { caption } : {}) } });
    await logAndCount(db, store.id, { to: dest, type: 'document', whatsappMessageId: r.whatsappMessageId, status: r.demo ? 'demo' : r.ok ? 'sent' : 'failed' });
    return r;
  } catch (e) { return { ok: false, code: 'NETWORK', error: e instanceof Error ? e.message : 'document send failed' }; }
}
