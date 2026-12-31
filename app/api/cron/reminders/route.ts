/**
 * Booking reminders: 1 day before + ~2 hours before, via the APPROVED
 * Utility template "booking_reminder" (demo-logged without Meta keys).
 *
 * Scheduling (pick one):
 *  1. Cloudflare Cron Trigger in wrangler.toml:
 *       [triggers] crons = ["0 * * * *"]
 *     plus a tiny scheduled() handler / Worker that fetches this URL, or
 *  2. Any external scheduler (cron-job.org, GitHub Actions, server cron):
 *       curl "https://YOUR_DOMAIN/api/cron/reminders?secret=CRON_SECRET"
 * Run hourly. Auth: x-cron-secret header (preferred) or ?secret= must equal
 * CRON_SECRET. If CRON_SECRET is unset the endpoint only works on localhost
 * — a public deploy must set it (DEMO_MODE alone does not open this).
 */
import { NextRequest } from 'next/server';
import { eq } from 'drizzle-orm';
import { ensureReady, schema } from '@/lib/db';
import { getEnv, isLocalEnv } from '@/lib/env';
import { todayISO, addDays } from '@/lib/util';
import { sendTemplate } from '@/lib/whatsapp';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const env = await getEnv();
  const secret = typeof env.CRON_SECRET === 'string' && env.CRON_SECRET ? env.CRON_SECRET : undefined;
  const given = req.headers.get('x-cron-secret') ?? req.nextUrl.searchParams.get('secret');
  const authorized = secret
    ? !!given && given.length === secret.length &&
      [...given].reduce((diff, ch, i) => diff | (ch.charCodeAt(0) ^ secret.charCodeAt(i)), 0) === 0
    : isLocalEnv(env);
  if (!authorized) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const { db } = await ensureReady();
  const now = new Date();
  // Booking date/time are store-local wall time; each store's IANA timezone
  // converts them to a UTC instant (and defines its local "today").
  const bookings = (await db.select().from(schema.bookings))
    .filter((b) => b.status === 'pending' || b.status === 'confirmed');
  const stores = new Map((await db.select().from(schema.stores)).map((s) => [s.id, s]));
  let sent1d = 0; let sent2h = 0; const failures: string[] = [];

  for (const b of bookings) {
    const store = stores.get(b.storeId);
    if (!store || !b.phone) continue;
    const tz = store.timezone || 'UTC';
    const today = localDate(now, tz); const tomorrow = addDays(today, 1);
    const params = [b.customerName || 'Customer', b.service, b.date, b.time];
    if (b.date === tomorrow && !b.reminder1dSent) {
      const r = await sendTemplate(db, env, store, b.phone, 'booking_reminder', params, (store.language || 'en').split('-')[0]);
      if (r.ok) { await db.update(schema.bookings).set({ reminder1dSent: 1 }).where(eq(schema.bookings.id, b.id)); sent1d++; }
      else failures.push(`${b.id}:1d:${r.code ?? r.error}`);
    }
    if (b.date === today && !b.reminder2hSent) {
      const startsAt = zonedTimeToUtc(b.date, b.time, tz);
      const minsUntil = (startsAt.getTime() - now.getTime()) / 60000;
      if (minsUntil > 30 && minsUntil <= 150) { // ~2h window, hourly cron-safe
        const r = await sendTemplate(db, env, store, b.phone, 'booking_reminder', params, (store.language || 'en').split('-')[0]);
        if (r.ok) { await db.update(schema.bookings).set({ reminder2hSent: 1 }).where(eq(schema.bookings.id, b.id)); sent2h++; }
        else failures.push(`${b.id}:2h:${r.code ?? r.error}`);
      }
    }
  }
  return Response.json({ ok: true, sent1d, sent2h, failures });
}

/** YYYY-MM-DD of `instant` in the given IANA timezone. */
function localDate(instant: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(instant);
  } catch { return todayISO(instant); }
}
/** Convert a store-local wall date+time to the corresponding UTC instant. */
function zonedTimeToUtc(date: string, time: string, timeZone: string): Date {
  const guess = new Date(`${date}T${time}:00Z`);
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(guess);
    const get = (t: string) => Number(parts.find((x) => x.type === t)?.value ?? 0);
    const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
    return new Date(guess.getTime() - (asUtc - guess.getTime()));
  } catch { return guess; }
}
