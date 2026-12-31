/** Shared helpers: ids, dates, PBKDF2 (WebCrypto — Workers-compatible), CSV, chunking. */
import { NextResponse } from 'next/server';

export const uid = () => crypto.randomUUID();
export const nowISO = () => new Date().toISOString();
export const todayISO = (d = new Date()) => d.toISOString().slice(0, 10);
export const monthKey = (d = new Date()) => d.toISOString().slice(0, 7);
export function addDays(isoDate: string, days: number): string {
  const d = new Date(isoDate + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export const json = (data: unknown, status = 200) => NextResponse.json(data as object, { status });
export const err = (message: string, status = 400, code?: string) =>
  NextResponse.json(code ? { error: message, code } : { error: message }, { status });

export function parseJson<T>(s: string | null | undefined, fallback: T): T {
  try { return s ? (JSON.parse(s) as T) : fallback; } catch { return fallback; }
}
export const csvEscape = (v: unknown) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // spreadsheet formula-injection guard
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
/** Meta 24-hour customer-service window check. */
export function within24h(lastCustomerMessageAt: string | null | undefined): boolean {
  if (!lastCustomerMessageAt) return false;
  return Date.now() - new Date(lastCustomerMessageAt).getTime() < 24 * 3600 * 1000;
}
export const normalizePhone = (p: string) => p.replace(/[^\d+]/g, '').replace(/^\+/, '');

// ---------- base64 (Workers + Node) ----------
export function bytesToBase64(bytes: Uint8Array): string {
  let bin = ''; const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) bin += String.fromCharCode(...bytes.subarray(i, i + CH));
  return btoa(bin);
}
export function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.includes(',') ? b64.split(',').pop()! : b64;
  const bin = atob(clean); const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// ---------- PBKDF2-SHA256, format pbkdf2$100000$saltB64$hashB64 ----------
async function derive(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' }, key, 256);
  return new Uint8Array(bits);
}
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(password, salt, 100000);
  return `pbkdf2$100000$${bytesToBase64(salt)}$${bytesToBase64(hash)}`;
}
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  try {
    const [scheme, iter, saltB64, hashB64] = stored.split('$');
    if (scheme !== 'pbkdf2' || !saltB64 || !hashB64) return false;
    const actual = await derive(password, base64ToBytes(saltB64), parseInt(iter, 10) || 100000);
    const expected = base64ToBytes(hashB64);
    if (actual.length !== expected.length) return false;
    let diff = 0; for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i];
    return diff === 0;
  } catch { return false; }
}

// ---------- text / RAG helpers ----------
const STOP = new Set(('the a an and or of to in is are i you we it this that for on with as at be do does can what when where how much many ' +
  'في من إلى على أن ما هل كم متى أين كيف و أو مع هذا هذه هو هي أنا نحن ' +
  'el la los las un una de en y o es que por para con cuánto cuándo dónde cómo ' +
  'le les des du une et est je vous pour dans combien quand où ' +
  'der die das und ist ich sie für mit wie viel wann wo ' +
  'o a os as um uma de em e é que para com quanto quando onde ' +
  'bir ve bu ne için ile kaç ne zaman nerede nasıl ' +
  'yang dan di ke dari ini itu untuk dengan berapa kapan di mana').split(' '));
export function tokenize(text: string): string[] {
  // Normalize so same-language matching survives accents/diacritics:
  // Latin accents (é->e), Arabic vowel marks/tatweel removed, ة/ه and
  // ي/ى and إ/أ/آ/ا folded, Arabic-Indic digits -> ASCII. Devanagari/
  // Urdu combining marks are NOT stripped (they carry meaning).
  const norm = asciiDigits(text.toLowerCase().normalize('NFKD'))
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u064b-\u0652\u0640]/g, '')
    .replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[إأآ]/g, 'ا');
  return (norm.match(/[\p{L}\p{N}]+/gu) ?? []).filter((t) => t.length > 1 && !STOP.has(t));
}
/** Split into ~800-char chunks on paragraph/sentence boundaries, small overlap. */
export function chunkText(text: string, size = 800, overlap = 100): string[] {
  const clean = text.replace(/\r\n/g, '\n').trim();
  if (!clean) return [];
  if (clean.length <= size) return [clean];
  const chunks: string[] = []; let start = 0;
  while (start < clean.length) {
    let end = Math.min(start + size, clean.length);
    if (end < clean.length) {
      const cut = Math.max(clean.lastIndexOf('\n', end), clean.lastIndexOf('. ', end), clean.lastIndexOf('؟', end));
      if (cut > start + size * 0.4) end = cut + 1;
    }
    chunks.push(clean.slice(start, end).trim());
    if (end >= clean.length) break;
    start = Math.max(end - overlap, start + 1);
  }
  return chunks.filter(Boolean);
}
export function cosine(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0; const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? dot / (Math.sqrt(na) * Math.sqrt(nb)) : 0;
}
/** Arabic-Indic digits → ASCII, for parsing dates/times/quantities. */
/** Non-ASCII decimal digits (Arabic-Indic, Extended Arabic-Indic, Devanagari,
 *  Bengali, Thai, fullwidth) -> ASCII, for parsing dates/times/quantities. */
const DIGIT_BLOCKS = [0x0660, 0x06F0, 0x0966, 0x09E6, 0x0E50, 0xFF10]; // ar, fa/ur, hi, bn, th, fullwidth
export const asciiDigits = (s: string) =>
  s.replace(/[٠-٩۰-۹०-९০-৯๐-๙０-９]/g, (d) => {
    const code = d.charCodeAt(0);
    const base = DIGIT_BLOCKS.find((b) => code >= b && code <= b + 9);
    return base === undefined ? d : String(code - base);
  });

// ---------- store settings (settings_json) ----------
export interface StoreSettings {
  bookingServices: string[];
  workingHours: { open: string; close: string; days: number[] } | Record<string, { open: string; close: string } | null>;
  welcome: string;
  handoffThreshold: number;
  [k: string]: unknown;
}
export function defaultSettings(storeName = ''): StoreSettings {
  return {
    bookingServices: ['Haircut', 'Beard trim', 'Facial', 'Consultation'],
    workingHours: { open: '09:00', close: '18:00', days: [1, 2, 3, 4, 5, 6] }, // Mon-Sat
    welcome: storeName ? `Welcome to ${storeName}! How can I help you today?` : 'Welcome! How can I help you today?',
    handoffThreshold: 0.35,
  };
}
export function parseSettings(settingsJson: string | null | undefined): StoreSettings {
  const base = defaultSettings();
  const parsed = parseJson<Partial<StoreSettings>>(settingsJson, {});
  // Normalize legacy shapes: services as [{name}], welcome as {en, ar}.
  const services = Array.isArray(parsed.bookingServices)
    ? parsed.bookingServices.map((x) => (typeof x === 'string' ? x : String((x as { name?: unknown })?.name ?? ''))).filter(Boolean)
    : [];
  const welcomeRaw = parsed.welcome as unknown;
  const welcome = typeof welcomeRaw === 'string' && welcomeRaw
    ? welcomeRaw
    : welcomeRaw && typeof welcomeRaw === 'object'
      ? String((welcomeRaw as Record<string, unknown>).en ?? Object.values(welcomeRaw as Record<string, unknown>)[0] ?? base.welcome)
      : base.welcome;
  return { ...base, ...parsed, welcome, bookingServices: services.length ? services : base.bookingServices };
}
/** Resolve open/close for a YYYY-MM-DD date from either workingHours shape. */
export function hoursForDate(s: StoreSettings, date: string): { open: string; close: string } | null {
  const wh = s.workingHours as Record<string, unknown>;
  const dow = new Date(date + 'T00:00:00Z').getUTCDay();
  if (typeof wh.open === 'string') {
    const days = Array.isArray(wh.days) ? (wh.days as number[]) : [0, 1, 2, 3, 4, 5, 6];
    return days.includes(dow) ? { open: wh.open, close: String(wh.close ?? '18:00') } : null;
  }
  const names = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  const day = (wh[names[dow]] ?? wh[String(dow)]) as { open: string; close: string; closed?: boolean } | null | undefined;
  return day && day.open && !day.closed ? day : null;
}

// ---------- locale / currency validation (any country, any currency) ----------
/** ISO 3166-1 alpha-2, e.g. US, MA, AE, DE. Returns fallback when invalid. */
export const validCountry = (v: unknown, fallback = 'US'): string => {
  const c = String(v ?? '').trim().toUpperCase();
  return /^[A-Z]{2}$/.test(c) ? c : fallback;
};
/** ISO 4217 alpha-3, e.g. USD, EUR, MAD, JPY. Returns fallback when invalid. */
export const validCurrency = (v: unknown, fallback = 'USD'): string => {
  const c = String(v ?? '').trim().toUpperCase();
  return /^[A-Z]{3}$/.test(c) ? c : fallback;
};
/** IANA timezone name, e.g. UTC, Africa/Casablanca, America/New_York. */
export const validTimezone = (v: unknown, fallback = 'UTC'): string => {
  const tz = String(v ?? '').trim();
  if (!tz || tz.length > 64) return fallback;
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return tz; } catch { return fallback; }
};
/** BCP-47-ish language tag, e.g. en, ar-MA, es-MX, zh-Hant. Free-form on purpose:
 *  the bot must never be gated to a hardcoded language list. */
export const validLanguage = (v: unknown, fallback = 'en'): string => {
  const tag = String(v ?? '').trim();
  return /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(tag) ? tag : fallback;
};
