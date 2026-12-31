CREATE TABLE `bookings` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`contact_id` text,
	`conversation_id` text,
	`service` text NOT NULL,
	`date` text NOT NULL,
	`time` text NOT NULL,
	`customer_name` text DEFAULT '',
	`phone` text DEFAULT '',
	`status` text DEFAULT 'pending' NOT NULL,
	`notes` text DEFAULT '',
	`reminder_1d_sent` integer DEFAULT 0 NOT NULL,
	`reminder_2h_sent` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `bookings_slot` ON `bookings` (`store_id`,`date`,`time`,`service`);--> statement-breakpoint
CREATE TABLE `contacts` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`name` text DEFAULT '',
	`phone` text NOT NULL,
	`language` text DEFAULT 'en',
	`first_message` text DEFAULT '',
	`source` text DEFAULT 'whatsapp',
	`tags` text DEFAULT '',
	`notes` text DEFAULT '',
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `contacts_store_phone` ON `contacts` (`store_id`,`phone`);--> statement-breakpoint
CREATE TABLE `conversations` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`contact_id` text NOT NULL,
	`bot_status` text DEFAULT 'bot' NOT NULL,
	`state_json` text DEFAULT '{}' NOT NULL,
	`last_customer_message_at` text,
	`last_message_at` text,
	`unread` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `conv_store_contact` ON `conversations` (`store_id`,`contact_id`);--> statement-breakpoint
CREATE TABLE `handoff_tasks` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`conversation_id` text NOT NULL,
	`contact_id` text,
	`reason` text DEFAULT '',
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` text NOT NULL,
	`resolved_at` text
);
--> statement-breakpoint
CREATE TABLE `kb_chunks` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`doc_id` text NOT NULL,
	`chunk_index` integer NOT NULL,
	`content` text NOT NULL,
	`embedding_json` text DEFAULT '',
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `chunks_store` ON `kb_chunks` (`store_id`);--> statement-breakpoint
CREATE TABLE `kb_docs` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`title` text NOT NULL,
	`source_type` text DEFAULT 'paste' NOT NULL,
	`file_name` text DEFAULT '',
	`r2_key` text DEFAULT '',
	`content` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'ready' NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `message_log` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text DEFAULT '',
	`whatsapp_message_id` text DEFAULT '',
	`from_number` text DEFAULT '',
	`to_number` text DEFAULT '',
	`type` text DEFAULT 'text',
	`status` text DEFAULT 'sent',
	`sent_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `messages` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`conversation_id` text NOT NULL,
	`contact_id` text,
	`direction` text NOT NULL,
	`sender_type` text NOT NULL,
	`type` text DEFAULT 'text' NOT NULL,
	`body` text DEFAULT '',
	`media_url` text DEFAULT '',
	`whatsapp_message_id` text DEFAULT '',
	`status` text DEFAULT 'sent',
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `messages_conv` ON `messages` (`conversation_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `orders` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`contact_id` text,
	`conversation_id` text,
	`items_json` text DEFAULT '[]' NOT NULL,
	`total` real DEFAULT 0 NOT NULL,
	`currency` text DEFAULT 'USD' NOT NULL,
	`fulfillment` text DEFAULT 'delivery',
	`address` text DEFAULT '',
	`status` text DEFAULT 'new' NOT NULL,
	`notes` text DEFAULT '',
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `products` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '',
	`price` real DEFAULT 0 NOT NULL,
	`currency` text DEFAULT 'USD' NOT NULL,
	`sku` text DEFAULT '',
	`category` text DEFAULT '',
	`image_url` text DEFAULT '',
	`stock` integer DEFAULT 0 NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `stores` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`logo_url` text DEFAULT '',
	`store_type` text DEFAULT 'store' NOT NULL,
	`description` text DEFAULT '',
	`country` text DEFAULT 'US' NOT NULL,
	`currency` text DEFAULT 'USD' NOT NULL,
	`timezone` text DEFAULT 'UTC' NOT NULL,
	`language` text DEFAULT 'en' NOT NULL,
	`plan` text DEFAULT 'starter' NOT NULL,
	`bot_on` integer DEFAULT 1 NOT NULL,
	`voice_reply` integer DEFAULT 0 NOT NULL,
	`owner_whatsapp` text DEFAULT '',
	`owner_email` text DEFAULT '',
	`notify_whatsapp` integer DEFAULT 1 NOT NULL,
	`notify_email` integer DEFAULT 1 NOT NULL,
	`whatsapp_phone_number_id` text DEFAULT '',
	`settings_json` text DEFAULT '{}' NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `support_tickets` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`contact_id` text,
	`conversation_id` text,
	`subject` text NOT NULL,
	`description` text DEFAULT '',
	`status` text DEFAULT 'open' NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `templates` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`name` text NOT NULL,
	`category` text DEFAULT 'UTILITY' NOT NULL,
	`language` text DEFAULT 'en' NOT NULL,
	`body` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`meta_template_id` text DEFAULT '',
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `usage_counters` (
	`store_id` text NOT NULL,
	`month` text NOT NULL,
	`service_messages` integer DEFAULT 0 NOT NULL,
	`template_messages` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`store_id`, `month`)
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text,
	`email` text NOT NULL,
	`name` text DEFAULT '',
	`role` text DEFAULT 'owner' NOT NULL,
	`password_hash` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);--> statement-breakpoint
CREATE TABLE `webhook_dedup` (
	`whatsapp_message_id` text PRIMARY KEY NOT NULL,
	`store_id` text DEFAULT '',
	`processed_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bookings_active_slot` ON `bookings` (`store_id`,`date`,`time`,`service`) WHERE `status` IN ('pending','confirmed');
