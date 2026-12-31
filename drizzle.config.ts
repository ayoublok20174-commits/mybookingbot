import { defineConfig } from 'drizzle-kit';
// Generates SQL migrations from lib/db/schema.ts into ./migrations (applied to D1 via wrangler).
export default defineConfig({ schema:'./lib/db/schema.ts', out:'./migrations', dialect:'sqlite', driver:'d1-http',
 dbCredentials:{ accountId: process.env.CLOUDFLARE_ACCOUNT_ID ?? '', databaseId: process.env.D1_DATABASE_ID ?? '', token: process.env.CLOUDFLARE_API_TOKEN ?? '' } });
