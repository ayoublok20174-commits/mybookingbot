/**
 * Meta WhatsApp Cloud API webhook.
 * GET  — subscription verification (hub.challenge) against the operator-
 *        chosen WHATSAPP_VERIFY_TOKEN (no hardcoded default).
 * POST — inbound messages only. Statuses / own / system events are ignored.
 *        Signature verified when APP_SECRET is set; on a public deploy
 *        (non-localhost) a missing APP_SECRET rejects the webhook instead
 *        of accepting unsigned, forgeable payloads. Each WhatsApp
 *        message ID is processed exactly once (webhook_dedup). A 2-second
 *        debounce coalesces rapid-fire messages into one bot reply.
 *
 * Debounce design (serverless-honest): each inbound message appends to a
 * buffer in conversations.state_json and bumps a version counter, then
 * waits 2s and re-reads. If the version changed, a newer message arrived
 * and ITS processor will reply with the combined buffer; this one exits.
 * Limits: relies on the isolate staying alive for 2s (fine on Workers for
 * a webhook response; Meta retries on timeout and dedup makes that safe),
 * and on D1 read-after-write visibility for the version check. The
 * simulator bypasses debounce entirely (single message, instant reply).
 */
import { NextRequest } from 'next/server';
import { eq, and } from 'drizzle-orm';
import { ensureReady, schema } from '@/lib/db';
import { getEnv, isLocalEnv } from '@/lib/env';
import { uid, nowISO, parseJson } from '@/lib/util';
import { whatsappConfig, verifySignature, downloadMedia, queueSend, sendInteractiveList, sendAudio, sendDocument } from '@/lib/whatsapp';
import { getAIProvider } from '@/lib/ai/provider';
import { extractText } from '@/lib/extract';
import { processIncoming } from '@/lib/bot/engine';
import { getWhatsAppCredentials, verifyWhatsAppToken } from '@/lib/whatsapp-credentials';

export const dynamic = 'force-dynamic';

async function logWebhook(storeId: string, phoneNumberId: string, fromNumber: string, status: string, reason = '') {
  try {
    const { db } = await ensureReady();
    await db.insert(schema.webhookLogs).values({ id: uid(), storeId, phoneNumberId, fromNumber, status, reason: reason.slice(0, 300), createdAt: nowISO() });
  } catch { /* diagnostics must never break the webhook */ }
}

export async function GET(req: NextRequest) {
  const env = await getEnv();
  const cfg = whatsappConfig(env);
  const mode = req.nextUrl.searchParams.get('hub.mode');
  const token = req.nextUrl.searchParams.get('hub.verify_token');
  const challenge = req.nextUrl.searchParams.get('hub.challenge');
  if (mode === 'subscribe' && challenge && token &&
      ((cfg.verifyToken && token === cfg.verifyToken) || (await verifyWhatsAppToken(env, token)))) {
    await logWebhook('', '', '', 'verify_ok', 'Meta verified the callback URL');
    return new Response(challenge, { status: 200, headers: { 'content-type': 'text/plain' } });
  }
  await logWebhook('', '', '', 'verify_failed', 'Verify Token mismatch');
  return new Response('Forbidden', { status: 403 });
}

interface WaMessage {
  id: string; from: string; timestamp?: string; type: string;
  text?: { body?: string };
  image?: { id: string; mime_type?: string; caption?: string };
  audio?: { id: string; mime_type?: string };
  voice?: { id: string; mime_type?: string };
  document?: { id: string; mime_type?: string; filename?: string; caption?: string };
  interactive?: { list_reply?: { id: string; title: string }; button_reply?: { id: string; title: string } };
}

export async function POST(req: NextRequest) {
  const raw = await req.text();
  const env = await getEnv();
  const cfg = whatsappConfig(env);
  let parsed: { entry?: { changes?: { value?: Record<string, unknown> }[] }[] } | null = null;
  try { parsed = JSON.parse(raw); } catch { /* handled below */ }
  const firstPhoneId = (parsed?.entry?.[0]?.changes?.[0]?.value?.metadata as { phone_number_id?: string } | undefined)?.phone_number_id;
  const storeCreds = await getWhatsAppCredentials(env, firstPhoneId);
  const appSecret = storeCreds?.appSecret || cfg.appSecret;
  if (appSecret) {
    const ok = await verifySignature(raw, req.headers.get('x-hub-signature-256'), appSecret);
    if (!ok) {
      await logWebhook(storeCreds?.storeId ?? '', firstPhoneId ?? '', '', 'rejected_signature',
        'App Secret mismatch: the saved App Secret does not match the Meta app sending this message. Re-copy it from Meta > App Settings > Basic.');
      return new Response('Invalid signature', { status: 401 });
    }
  } else if (!isLocalEnv(env)) {
    // Record WHY so the owner/settings can diagnose (missing App Secret = bot cannot reply).
    try {
      const { db } = await ensureReady();
      const st = firstPhoneId ? (await db.select().from(schema.stores).where(eq(schema.stores.whatsappPhoneNumberId, firstPhoneId)).limit(1))[0] : undefined;
      if (st) await db.insert(schema.messageLog).values({ id: uid(), storeId: st.id, toNumber: '', type: 'webhook', status: 'failed_no_app_secret', sentAt: nowISO() });
      await logWebhook(st?.id ?? '', firstPhoneId ?? '', '', 'rejected_no_app_secret', 'No App Secret saved for this store');
    } catch { /* diagnostics only */ }
    // Public deploy without APP_SECRET: anyone could forge inbound
    // messages/bookings. Fail closed; set APP_SECRET (Meta app secret).
    // Unknown Phone Number ID (e.g. Meta dashboard test payload): acknowledge with 200
    // so Meta stops retrying for days; nothing is processed for unknown stores.
    try {
      const { db } = await ensureReady();
      const known = firstPhoneId ? (await db.select().from(schema.stores).where(eq(schema.stores.whatsappPhoneNumberId, firstPhoneId)).limit(1))[0] : undefined;
      if (!known && !storeCreds) return Response.json({ ok: true, ignored: 'unknown phone_number_id' });
    } catch { /* fall through */ }
    console.error('[webhook] APP_SECRET not set on a public deploy — rejecting unsigned webhook.');
    return new Response('Webhook signature not configured', { status: 401 });
  }
  if (!parsed) return Response.json({ ok: true });
  const payload = parsed;

  const { db } = await ensureReady();
  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value ?? {};
      const messages = (value.messages as WaMessage[] | undefined) ?? [];
      // value.statuses (delivered/read/failed) and system events: ignored.
      if (!messages.length) {
        await logWebhook('', (value.metadata as { phone_number_id?: string } | undefined)?.phone_number_id ?? '', '', 'status_only', 'Delivery/read status event from Meta (not a customer message)');
        continue;
      }
      const phoneNumberId = (value.metadata as { phone_number_id?: string } | undefined)?.phone_number_id;
      const profileName = (value.contacts as { profile?: { name?: string } }[] | undefined)?.[0]?.profile?.name ?? '';
      // Resolve tenant by phone_number_id. The single-store fallback only
      // applies when there is exactly one store and it has no phone id set
      // yet (first-run demo) — never route another tenant's messages into
      // an arbitrary store.
      let store = phoneNumberId
        ? (await db.select().from(schema.stores).where(eq(schema.stores.whatsappPhoneNumberId, phoneNumberId)).limit(1))[0]
        : undefined;
      if (!store && phoneNumberId) {
        const creds = await getWhatsAppCredentials(env, phoneNumberId);
        if (creds) {
          store = (await db.select().from(schema.stores).where(eq(schema.stores.id, creds.storeId)).limit(1))[0];
          if (store && !store.whatsappPhoneNumberId) {
            await db.update(schema.stores).set({ whatsappPhoneNumberId: phoneNumberId }).where(eq(schema.stores.id, store.id));
            store = { ...store, whatsappPhoneNumberId: phoneNumberId };
          }
        }
      }
      if (!store) {
        const all = await db.select().from(schema.stores).limit(2);
        if (all.length === 1 && !all[0].whatsappPhoneNumberId) store = all[0];
        else if (phoneNumberId) console.error('[webhook] no store for phone_number_id', phoneNumberId);
      }
      if (!store) {
        await logWebhook('', phoneNumberId ?? '', messages[0]?.from ?? '', 'no_store', 'No store connected with this Phone Number ID');
        continue;
      }

      for (const msg of messages) {
        if (!msg.id || !msg.from) continue;
        // Idempotency: insert-or-ignore; a repeat delivery gets 200, no reply.
        const inserted = await db.insert(schema.webhookDedup)
          .values({ whatsappMessageId: msg.id, storeId: store.id, processedAt: nowISO() })
          .onConflictDoNothing().returning();
        if (!inserted.length) { await logWebhook(store.id, phoneNumberId ?? '', msg.from, 'duplicate', 'Same WhatsApp message delivered twice by Meta; ignored'); continue; }
        await logWebhook(store.id, phoneNumberId ?? '', msg.from, 'received', `Customer message type: ${msg.type}`);

        let contact = (await db.select().from(schema.contacts)
          .where(and(eq(schema.contacts.storeId, store.id), eq(schema.contacts.phone, msg.from))).limit(1))[0];
        if (!contact) {
          contact = { id: uid(), storeId: store.id, name: profileName, phone: msg.from, language: store.language || 'en', firstMessage: '', source: 'whatsapp', tags: 'lead', notes: '', createdAt: nowISO() };
          await db.insert(schema.contacts).values(contact);
        }
        let conversation = (await db.select().from(schema.conversations)
          .where(and(eq(schema.conversations.storeId, store.id), eq(schema.conversations.contactId, contact.id))).limit(1))[0];
        if (!conversation) {
          conversation = { id: uid(), storeId: store.id, contactId: contact.id, botStatus: 'bot', stateJson: '{}', lastCustomerMessageAt: null, lastMessageAt: null, unread: 0, createdAt: nowISO() };
          await db.insert(schema.conversations).values(conversation);
        }

        const textBody = msg.text?.body
          ?? msg.interactive?.list_reply?.title ?? msg.interactive?.button_reply?.title
          ?? msg.image?.caption ?? msg.document?.caption ?? '';

        // ---- 2-second debounce buffer (text messages) ----
        if (msg.type === 'text' || msg.type === 'interactive') {
          const state = parseJson<Record<string, unknown>>(conversation.stateJson, {});
          const debounce = (state.debounce as { version: number; buffer: string[]; at: string } | undefined)
            ?? { version: 0, buffer: [], at: nowISO() };
          debounce.version += 1; debounce.buffer = [...debounce.buffer, textBody]; debounce.at = nowISO();
          state.debounce = debounce;
          await db.update(schema.conversations).set({ stateJson: JSON.stringify(state) }).where(eq(schema.conversations.id, conversation.id));
          const myVersion = debounce.version;
          await new Promise((r) => setTimeout(r, 600));
          const fresh = (await db.select().from(schema.conversations).where(eq(schema.conversations.id, conversation.id)).limit(1))[0];
          const freshState = parseJson<Record<string, unknown>>(fresh?.stateJson, {});
          const freshDebounce = freshState.debounce as { version: number; buffer: string[] } | undefined;
          if (!fresh || !freshDebounce || freshDebounce.version !== myVersion) continue; // newer processor replies
          const combined = freshDebounce.buffer.join('\n');
          freshState.debounce = { version: myVersion, buffer: [], at: nowISO() };
          await db.update(schema.conversations).set({ stateJson: JSON.stringify(freshState) }).where(eq(schema.conversations.id, conversation.id));
          const result = await processIncoming(db, env, {
            store, contact, conversation: { ...fresh, stateJson: JSON.stringify(freshState) },
            type: 'text', body: combined, whatsappMessageId: msg.id, channel: 'whatsapp',
          });
          await deliver(db, env, store, contact.phone, result.replies);
          continue;
        }

        // ---- media messages (no debounce) ----
        const ai = await getAIProvider(env);
        if (msg.type === 'image' && msg.image) {
          const media = await downloadMedia(env, msg.image.id, phoneNumberId);
          const result = await processIncoming(db, env, {
            store, contact, conversation, type: 'image', body: textBody,
            mediaBase64: media.base64, mimeType: media.mimeType ?? msg.image.mime_type,
            whatsappMessageId: msg.id, channel: 'whatsapp',
          });
          await deliver(db, env, store, contact.phone, result.replies);
        } else if ((msg.type === 'audio' || msg.type === 'voice') && (msg.audio ?? msg.voice)) {
          const audio = (msg.audio ?? msg.voice)!;
          const media = await downloadMedia(env, audio.id, phoneNumberId);
          let transcript = '';
          if (media.ok && media.base64) {
            const tr = await ai.transcribe(media.base64, media.mimeType ?? audio.mime_type ?? 'audio/ogg').catch(() => ({ ok: false } as const));
            transcript = tr.ok && tr.text ? tr.text : '';
          }
          const result = await processIncoming(db, env, {
            store, contact, conversation, type: 'audio', body: transcript, transcript,
            wasAudio: true, mediaBase64: media.base64, mimeType: media.mimeType ?? audio.mime_type,
            whatsappMessageId: msg.id, channel: 'whatsapp',
          });
          await deliver(db, env, store, contact.phone, result.replies);
        } else if (msg.type === 'document' && msg.document) {
          const media = await downloadMedia(env, msg.document.id, phoneNumberId);
          let extracted = '';
          if (media.ok && media.base64) {
            const ex = await extractText({ base64: media.base64, mimeType: media.mimeType ?? msg.document.mime_type, fileName: msg.document.filename, env });
            extracted = ex.text;
          }
          const result = await processIncoming(db, env, {
            store, contact, conversation, type: 'pdf', body: extracted || textBody,
            mediaBase64: media.base64, mimeType: media.mimeType ?? msg.document.mime_type,
            fileName: msg.document.filename, whatsappMessageId: msg.id, channel: 'whatsapp',
          });
          await deliver(db, env, store, contact.phone, result.replies);
        }
        // Other types (sticker/location/contacts/unknown): acknowledged, ignored.
      }
    }
  }
  return Response.json({ ok: true });
}

async function deliver(
  db: Awaited<ReturnType<typeof ensureReady>>['db'], env: Awaited<ReturnType<typeof getEnv>>,
  store: typeof schema.stores.$inferSelect, to: string,
  replies: { type: string; body: string; audioBase64?: string; documentBase64?: string; fileName?: string; mimeType?: string }[],
) {
  for (const reply of replies) {
    if (reply.type === 'audio' && reply.audioBase64) {
      const r = await sendAudio(db, env, store, to, reply.audioBase64, reply.mimeType ?? 'audio/mpeg',
        { lastCustomerMessageAt: nowISO() });
      if (r.ok) continue;
      // fall through to text so the customer still gets the answer
    }
    if (reply.type === 'document' && reply.documentBase64) {
      const r = await sendDocument(db, env, store, to, reply.documentBase64, reply.mimeType ?? 'application/pdf', reply.fileName ?? 'file.pdf');
      if (r.ok) continue;
    }
    if (reply.type === 'interactive') {
      // Catalog: parse "N. Name — price" lines back into list rows.
      const rows = reply.body.split('\n')
        .map((line) => line.match(/^\d+\.\s+(.+?)\s+—\s+(.+)$/))
        .filter(Boolean)
        .map((m, i) => ({ id: `product_${i + 1}`, title: m![1], description: m![2] }));
      if (rows.length) {
        const r = await sendInteractiveList(db, env, store, to, {
          header: store.name, body: reply.body.split('\n')[0], button: '☰', rows,
          lastCustomerMessageAt: nowISO(),
        });
        if (r.ok) continue;
      }
    }
    const r = await queueSend(db, env, store, to, reply.body, { lastCustomerMessageAt: nowISO() });
    await logWebhook(store.id, store.whatsappPhoneNumberId ?? '', to, r.ok ? 'replied' : 'send_failed',
      r.ok ? 'Bot reply sent to customer on WhatsApp' : `WhatsApp send failed: ${r.error ?? r.code ?? 'unknown'} (token expired or recipient not in test list?)`);
  }
  if (!replies.length) await logWebhook(store.id, store.whatsappPhoneNumberId ?? '', to, 'no_reply', 'Bot produced no reply (bot off, human takeover, or handoff pending)');
}
