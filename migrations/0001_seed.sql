-- ============================================================================
-- Siyola — demo seed data (explicit / remote seeding)
-- ----------------------------------------------------------------------------
-- Apply AFTER 0000_init.sql, e.g.:
--   Local : npm run db:seed:local
--   Remote: npx wrangler d1 execute siyola-db --remote --file=migrations/0001_seed.sql
--
-- Notes
-- * Neutral demo store: English content, USD prices, country US, timezone
--   UTC. Real stores choose any country/currency/timezone/language.
-- * NO demo user accounts are created by this file, and no passwords or
--   password hashes live in SQL. Demo logins are created at runtime by
--   lib/db (ensureReady) from the DEMO_OWNER_PASSWORD / DEMO_ADMIN_PASSWORD
--   environment secrets (local-only defaults on localhost when unset;
--   unguessable random passwords on a public deploy when unset).
-- * Every statement is INSERT OR IGNORE with fixed IDs matching the runtime
--   auto-seed (store_demo, ...), so running this twice — or after the app
--   already seeded — is safe.
-- * settings_json shape: bookingServices string[], workingHours
--   {open, close, days[]} (0=Sun..6=Sat), welcome string, handoffThreshold.
-- ============================================================================

INSERT OR IGNORE INTO stores (
  id, name, logo_url, store_type, description, country, currency, timezone,
  language, plan, bot_on, voice_reply, owner_whatsapp, owner_email,
  notify_whatsapp, notify_email, whatsapp_phone_number_id, settings_json,
  created_at
) VALUES (
  'store_demo', 'Demo Store', '', 'salon',
  'Demo salon & store powered by Siyola',
  'US', 'USD', 'UTC', 'en', 'pro', 1, 0,
  '15550000000', 'demo@siyola.test', 1, 1, '',
  '{"bookingServices":["Haircut","Beard trim","Hair coloring","Facial","Manicure"],"workingHours":{"open":"09:00","close":"18:00","days":[1,2,3,4,5,6]},"welcome":"Welcome to Demo Store! I can help you book an appointment, show products, or answer questions — in your language.","handoffThreshold":0.35}',
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-30 days')
);

-- Products (USD)
INSERT OR IGNORE INTO products (
  id, store_id, name, description, price, currency, sku, category,
  image_url, stock, active, created_at
) VALUES
  ('prod_argan_oil', 'store_demo', 'Argan Hair Oil', 'Argan oil 100ml for shine and repair', 24, 'USD', 'HAIR-001', 'Hair care', '', 24, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-20 days')),
  ('prod_shampoo', 'store_demo', 'Keratin Shampoo', 'Sulfate-free keratin shampoo 300ml', 18, 'USD', 'HAIR-002', 'Hair care', '', 40, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-20 days')),
  ('prod_beard_balm', 'store_demo', 'Beard Balm', 'Natural beard balm with cedarwood', 12, 'USD', 'BEARD-001', 'Beard', '', 15, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-18 days')),
  ('prod_wax', 'store_demo', 'Hair Styling Wax', 'Matte finish styling wax', 10, 'USD', 'HAIR-003', 'Styling', '', 0, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-18 days')),
  ('prod_cleanser', 'store_demo', 'Facial Cleanser', 'Gentle daily facial cleanser 150ml', 14, 'USD', 'SKIN-001', 'Skin', '', 30, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-15 days')),
  ('prod_gift_card', 'store_demo', 'Gift Card $50', 'Gift card worth $50, valid 6 months', 50, 'USD', 'GIFT-50', 'Gift', '', 100, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-15 days'));

-- Knowledge base (English; the bot translates facts into each customer's
-- language when an AI key is configured)
INSERT OR IGNORE INTO kb_docs (id, store_id, title, source_type, file_name, r2_key, content, status, created_at) VALUES
  ('kb_hours', 'store_demo', 'Opening hours & location', 'paste', '', '',
   'Demo Store is open Monday to Saturday from 9:00 AM to 6:00 PM, and closed on Sunday. We are located at 123 Demo Street. Free parking is available behind the building.',
   'ready', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-14 days')),
  ('kb_prices', 'store_demo', 'Prices & services', 'paste', '', '',
   'Haircut costs $25 and takes 45 minutes. Beard trim costs $12. Hair coloring starts at $70. Facial treatment costs $40. Manicure costs $20. Students get a 15% discount on weekdays with a valid student ID.',
   'ready', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-14 days')),
  ('kb_delivery', 'store_demo', 'Delivery, payment & returns', 'paste', '', '',
   'We deliver products locally in 1-2 business days for a $5 delivery fee, free for orders over $50. Pickup from the store is free. We accept cash, card and bank transfer. Unopened products can be returned within 14 days with the receipt.',
   'ready', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-14 days')),
  ('kb_booking', 'store_demo', 'Booking policy', 'paste', '', '',
   'You can book an appointment through WhatsApp or by phone. Please arrive 5 minutes early. Cancellations are free up to 3 hours before the appointment. If you are more than 15 minutes late we may need to reschedule.',
   'ready', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-14 days'));

INSERT OR IGNORE INTO kb_chunks (id, store_id, doc_id, chunk_index, content, embedding_json, created_at) VALUES
  ('chunk_hours_0', 'store_demo', 'kb_hours', 0, 'Demo Store is open Monday to Saturday from 9:00 AM to 6:00 PM, and closed on Sunday. We are located at 123 Demo Street. Free parking is available behind the building.', '', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-14 days')),
  ('chunk_prices_0', 'store_demo', 'kb_prices', 0, 'Haircut costs $25 and takes 45 minutes. Beard trim costs $12. Hair coloring starts at $70. Facial treatment costs $40. Manicure costs $20. Students get a 15% discount on weekdays with a valid student ID.', '', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-14 days')),
  ('chunk_delivery_0', 'store_demo', 'kb_delivery', 0, 'We deliver products locally in 1-2 business days for a $5 delivery fee, free for orders over $50. Pickup from the store is free. We accept cash, card and bank transfer. Unopened products can be returned within 14 days with the receipt.', '', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-14 days')),
  ('chunk_booking_0', 'store_demo', 'kb_booking', 0, 'You can book an appointment through WhatsApp or by phone. Please arrive 5 minutes early. Cancellations are free up to 3 hours before the appointment. If you are more than 15 minutes late we may need to reschedule.', '', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-14 days'));

-- WhatsApp message templates (English)
INSERT OR IGNORE INTO templates (id, store_id, name, category, language, body, status, meta_template_id, created_at) VALUES
  ('tpl_booking_confirmation', 'store_demo', 'booking_confirmation', 'UTILITY', 'en',
   'Hi {{1}}, we received your booking for {{2}} on {{3}} at {{4}}.', 'approved', '', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-12 days')),
  ('tpl_booking_reminder', 'store_demo', 'booking_reminder', 'UTILITY', 'en',
   'Hi {{1}}, this is a reminder for your {{2}} appointment on {{3}} at {{4}}. See you soon!', 'approved', '', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-12 days')),
  ('tpl_welcome_offer', 'store_demo', 'welcome_offer', 'MARKETING', 'en',
   'Hi {{1}}! Get 15% off your first visit with code WELCOME15.', 'draft', '', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-3 days'));

-- Contacts: deliberately varied languages/dialects — the bot mirrors each one
INSERT OR IGNORE INTO contacts (id, store_id, name, phone, language, first_message, source, tags, notes, created_at) VALUES
  ('contact_john', 'store_demo', 'John Smith', '15551234567', 'en', 'Hi, what are your opening hours?', 'whatsapp', 'lead', '', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-6 days')),
  ('contact_maria', 'store_demo', 'María García', '34612345678', 'es', 'Hola, quiero reservar una cita para mañana', 'whatsapp', 'lead', '', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-4 days')),
  ('contact_sara', 'store_demo', 'Sara Benali', '212661234567', 'ar-MA', 'سلام، بغيت نحجز موعد غدا', 'whatsapp', 'lead', '', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-3 days')),
  ('contact_marie', 'store_demo', 'Marie Dupont', '33612345678', 'fr', 'Bonjour, je veux réserver un rendez-vous', 'whatsapp', 'lead', '', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-2 days')),
  ('contact_lukas', 'store_demo', 'Lukas Weber', '4915112345678', 'de', 'Hallo, ich möchte einen Termin buchen', 'whatsapp', 'lead', '', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 day'));

INSERT OR IGNORE INTO conversations (id, store_id, contact_id, bot_status, state_json, last_customer_message_at, last_message_at, unread, created_at) VALUES
  ('conv_john', 'store_demo', 'contact_john', 'bot', '{"flow":null,"lastIntent":"greeting","language":"en"}',
   strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-2 hours'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-2 hours'), 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-6 days')),
  ('conv_maria', 'store_demo', 'contact_maria', 'bot', '{"flow":null,"lastIntent":"booking_start","language":"es"}',
   strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-35 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-34 minutes'), 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-4 days')),
  ('conv_sara', 'store_demo', 'contact_sara', 'bot', '{"flow":null,"lastIntent":"booking_start","language":"ar-MA"}',
   strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-5 hours'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-5 hours'), 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-3 days'));

INSERT OR IGNORE INTO messages (id, store_id, conversation_id, contact_id, direction, sender_type, type, body, media_url, whatsapp_message_id, status, created_at) VALUES
  ('msg_john_1', 'store_demo', 'conv_john', 'contact_john', 'in', 'customer', 'text', 'Hi, what are your opening hours?', '', 'wamid.demo.john.1', 'received', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-2 hours')),
  ('msg_maria_1', 'store_demo', 'conv_maria', 'contact_maria', 'in', 'customer', 'text', 'Hola, quiero reservar una cita para mañana', '', 'wamid.demo.maria.1', 'received', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-35 minutes')),
  ('msg_sara_1', 'store_demo', 'conv_sara', 'contact_sara', 'in', 'customer', 'text', 'سلام، بغيت نحجز موعد غدا', '', 'wamid.demo.sara.1', 'received', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-5 hours'));

-- Bookings: one today, one tomorrow
INSERT OR IGNORE INTO bookings (id, store_id, contact_id, conversation_id, service, date, time, customer_name, phone, status, notes, reminder_1d_sent, reminder_2h_sent, created_at) VALUES
  ('booking_today', 'store_demo', 'contact_john', 'conv_john', 'Haircut', date('now'), '10:00', 'John Smith', '15551234567', 'confirmed', 'Booked via WhatsApp bot.', 0, 0, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-2 hours')),
  ('booking_tomorrow', 'store_demo', 'contact_sara', 'conv_sara', 'Facial', date('now', '+1 day'), '11:00', 'Sara Benali', '212661234567', 'pending', 'Sensitive skin', 0, 0, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-3 hours'));

-- Orders (USD)
INSERT OR IGNORE INTO orders (id, store_id, contact_id, conversation_id, items_json, total, currency, fulfillment, address, status, notes, created_at) VALUES
  ('order_john', 'store_demo', 'contact_john', 'conv_john',
   '[{"productId":"prod_argan_oil","name":"Argan Hair Oil","qty":2,"price":24}]',
   48, 'USD', 'delivery', '123 Demo Street', 'paid', '', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-2 days')),
  ('order_maria', 'store_demo', 'contact_maria', 'conv_maria',
   '[{"productId":"prod_shampoo","name":"Keratin Shampoo","qty":1,"price":18},{"productId":"prod_beard_balm","name":"Beard Balm","qty":1,"price":12}]',
   30, 'USD', 'pickup', '', 'done', '', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-4 hours'));

INSERT OR IGNORE INTO usage_counters (store_id, month, service_messages, template_messages) VALUES
  ('store_demo', strftime('%Y-%m', 'now'), 137, 9);
