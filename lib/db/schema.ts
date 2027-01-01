/**
 * Siyola — Drizzle ORM schema (Cloudflare D1 / SQLite).
 * Multi-tenant: every business table carries store_id. API code must ALWAYS
 * scope queries by the store_id from the NextAuth session, never the client.
 * Migrations live in /migrations (0001_init.sql mirrors this file; regenerate
 * with `npm run db:generate` after schema changes).
 */
import { sqliteTable, text, integer, real, uniqueIndex, index, primaryKey } from 'drizzle-orm/sqlite-core';

export const stores = sqliteTable('stores', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  logoUrl: text('logo_url').default(''),
  storeType: text('store_type').notNull().default('store'), // salon|clinic|retail|restaurant|services...
  description: text('description').default(''),
  country: text('country').notNull().default('US'), // any ISO 3166-1 alpha-2 code
  currency: text('currency').notNull().default('USD'), // any ISO 4217 alpha-3 code
  timezone: text('timezone').notNull().default('UTC'), // any IANA timezone name
  language: text('language').notNull().default('en'), // store default; bot mirrors each customer
  plan: text('plan').notNull().default('starter'), // starter $19/mo | pro $39/mo (USD)
  botOn: integer('bot_on').notNull().default(1),
  voiceReply: integer('voice_reply').notNull().default(0),
  ownerWhatsapp: text('owner_whatsapp').default(''),
  ownerEmail: text('owner_email').default(''),
  notifyWhatsapp: integer('notify_whatsapp').notNull().default(1),
  notifyEmail: integer('notify_email').notNull().default(1),
  whatsappPhoneNumberId: text('whatsapp_phone_number_id').default(''),
  settingsJson: text('settings_json').notNull().default('{}'), // bookingServices, workingHours, welcome, handoffThreshold
  createdAt: text('created_at').notNull(),
});

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  storeId: text('store_id'), // null for super_admin
  email: text('email').notNull().unique(),
  name: text('name').default(''),
  role: text('role').notNull().default('owner'), // super_admin | owner | staff
  passwordHash: text('password_hash').notNull(), // pbkdf2$100000$saltB64$hashB64
  createdAt: text('created_at').notNull(),
});

export const contacts = sqliteTable('contacts', {
  id: text('id').primaryKey(),
  storeId: text('store_id').notNull(),
  name: text('name').default(''),
  phone: text('phone').notNull(),
  language: text('language').default('en'), // free-form BCP-47 tag detected per customer, e.g. ar-MA, es-MX, ur
  firstMessage: text('first_message').default(''),
  source: text('source').default('whatsapp'), // whatsapp|simulator|manual
  tags: text('tags').default(''),
  notes: text('notes').default(''),
  createdAt: text('created_at').notNull(),
}, (t) => [uniqueIndex('contacts_store_phone').on(t.storeId, t.phone)]);

export const conversations = sqliteTable('conversations', {
  id: text('id').primaryKey(),
  storeId: text('store_id').notNull(),
  contactId: text('contact_id').notNull(),
  botStatus: text('bot_status').notNull().default('bot'), // bot|human|handoff_pending
  stateJson: text('state_json').notNull().default('{}'), // booking/order flow state + debounce buffer
  lastCustomerMessageAt: text('last_customer_message_at'), // Meta 24h window
  lastMessageAt: text('last_message_at'),
  unread: integer('unread').notNull().default(0),
  createdAt: text('created_at').notNull(),
}, (t) => [uniqueIndex('conv_store_contact').on(t.storeId, t.contactId)]);

export const messages = sqliteTable('messages', {
  id: text('id').primaryKey(),
  storeId: text('store_id').notNull(),
  conversationId: text('conversation_id').notNull(),
  contactId: text('contact_id'),
  direction: text('direction').notNull(), // in|out
  senderType: text('sender_type').notNull(), // customer|bot|owner|system
  type: text('type').notNull().default('text'), // text|image|audio|pdf|template|interactive
  body: text('body').default(''),
  mediaUrl: text('media_url').default(''),
  whatsappMessageId: text('whatsapp_message_id').default(''),
  status: text('status').default('sent'), // received|sent|queued|failed|duplicate_ignored
  createdAt: text('created_at').notNull(),
}, (t) => [index('messages_conv').on(t.conversationId, t.createdAt)]);

/** Message log required by spec: message_id, from, to, type, status, sent_at. */
export const messageLog = sqliteTable('message_log', {
  id: text('id').primaryKey(),
  storeId: text('store_id').default(''),
  whatsappMessageId: text('whatsapp_message_id').default(''),
  fromNumber: text('from_number').default(''),
  toNumber: text('to_number').default(''),
  type: text('type').default('text'),
  status: text('status').default('sent'),
  sentAt: text('sent_at').notNull(),
});

/** Idempotency: a WhatsApp message ID is processed exactly once, ever. */
export const webhookDedup = sqliteTable('webhook_dedup', {
  whatsappMessageId: text('whatsapp_message_id').primaryKey(),
  storeId: text('store_id').default(''),
  processedAt: text('processed_at').notNull(),
});

export const products = sqliteTable('products', {
  id: text('id').primaryKey(),
  storeId: text('store_id').notNull(),
  name: text('name').notNull(),
  description: text('description').default(''),
  price: real('price').notNull().default(0),
  currency: text('currency').notNull().default('USD'), // normally copied from the store
  sku: text('sku').default(''),
  category: text('category').default(''),
  imageUrl: text('image_url').default(''), // R2 key/URL
  stock: integer('stock').notNull().default(0),
  active: integer('active').notNull().default(1),
  createdAt: text('created_at').notNull(),
});

export const bookings = sqliteTable('bookings', {
  id: text('id').primaryKey(),
  storeId: text('store_id').notNull(),
  contactId: text('contact_id'),
  conversationId: text('conversation_id'),
  service: text('service').notNull(),
  date: text('date').notNull(), // YYYY-MM-DD
  time: text('time').notNull(), // HH:MM
  customerName: text('customer_name').default(''),
  phone: text('phone').default(''),
  status: text('status').notNull().default('pending'), // pending|confirmed|rejected|completed|cancelled
  notes: text('notes').default(''),
  reminder1dSent: integer('reminder_1d_sent').notNull().default(0),
  reminder2hSent: integer('reminder_2h_sent').notNull().default(0),
  createdAt: text('created_at').notNull(),
}, (t) => [index('bookings_slot').on(t.storeId, t.date, t.time, t.service)]); // + app-level double-booking check

export const orders = sqliteTable('orders', {
  id: text('id').primaryKey(),
  storeId: text('store_id').notNull(),
  contactId: text('contact_id'),
  conversationId: text('conversation_id'),
  itemsJson: text('items_json').notNull().default('[]'), // [{productId,name,qty,price}]
  total: real('total').notNull().default(0),
  currency: text('currency').notNull().default('USD'), // normally copied from the store
  fulfillment: text('fulfillment').default('delivery'), // delivery|pickup
  address: text('address').default(''),
  status: text('status').notNull().default('new'), // new|paid|preparing|shipped|done|delivered|cancelled
  notes: text('notes').default(''),
  createdAt: text('created_at').notNull(),
});

export const kbDocs = sqliteTable('kb_docs', {
  id: text('id').primaryKey(),
  storeId: text('store_id').notNull(),
  title: text('title').notNull(),
  sourceType: text('source_type').notNull().default('paste'), // paste|pdf|docx|txt
  fileName: text('file_name').default(''),
  r2Key: text('r2_key').default(''),
  content: text('content').notNull().default(''),
  status: text('status').notNull().default('ready'), // ready|processing|error
  createdAt: text('created_at').notNull(),
});

export const kbChunks = sqliteTable('kb_chunks', {
  id: text('id').primaryKey(),
  storeId: text('store_id').notNull(),
  docId: text('doc_id').notNull(),
  chunkIndex: integer('chunk_index').notNull(),
  content: text('content').notNull(),
  embeddingJson: text('embedding_json').default(''), // Gemini embedding when key present; keyword fallback otherwise
  createdAt: text('created_at').notNull(),
}, (t) => [index('chunks_store').on(t.storeId)]);

export const templates = sqliteTable('templates', {
  id: text('id').primaryKey(),
  storeId: text('store_id').notNull(),
  name: text('name').notNull(), // lowercase_snake_case
  category: text('category').notNull().default('UTILITY'), // MARKETING|UTILITY|AUTHENTICATION
  language: text('language').notNull().default('en'), // store default; bot mirrors each customer
  body: text('body').notNull(),
  status: text('status').notNull().default('draft'), // draft|pending|approved|rejected
  metaTemplateId: text('meta_template_id').default(''),
  createdAt: text('created_at').notNull(),
});

export const supportTickets = sqliteTable('support_tickets', {
  id: text('id').primaryKey(),
  storeId: text('store_id').notNull(),
  contactId: text('contact_id'),
  conversationId: text('conversation_id'),
  subject: text('subject').notNull(),
  description: text('description').default(''),
  status: text('status').notNull().default('open'), // open|in_progress|resolved|closed
  createdAt: text('created_at').notNull(),
});

export const handoffTasks = sqliteTable('handoff_tasks', {
  id: text('id').primaryKey(),
  storeId: text('store_id').notNull(),
  conversationId: text('conversation_id').notNull(),
  contactId: text('contact_id'),
  reason: text('reason').default(''), // keyword|low_confidence|kb_not_found|media_problem
  status: text('status').notNull().default('pending'), // pending|taken_over|resolved
  createdAt: text('created_at').notNull(),
  resolvedAt: text('resolved_at'),
});

export const usageCounters = sqliteTable('usage_counters', {
  storeId: text('store_id').notNull(),
  month: text('month').notNull(), // YYYY-MM
  serviceMessages: integer('service_messages').notNull().default(0),
  templateMessages: integer('template_messages').notNull().default(0),
}, (t) => [primaryKey({ columns: [t.storeId, t.month] })]);

export const mediaReplies = sqliteTable('media_replies', {
  id: text('id').primaryKey(),
  storeId: text('store_id').notNull(),
  kind: text('kind').notNull(), // audio|pdf
  trigger: text('trigger').notNull(), // comma-separated keywords
  fileName: text('file_name').default(''),
  mimeType: text('mime_type').default(''),
  base64: text('base64').notNull().default(''),
  createdAt: text('created_at').notNull(),
});

export const webhookLogs = sqliteTable('webhook_logs', {
  id: text('id').primaryKey(),
  storeId: text('store_id').default(''),
  phoneNumberId: text('phone_number_id').default(''),
  fromNumber: text('from_number').default(''),
  status: text('status').notNull(), // received|replied|rejected_signature|rejected_no_app_secret|no_store|duplicate|send_failed|status_only|verify_ok|verify_failed
  reason: text('reason').default(''),
  createdAt: text('created_at').notNull(),
});
