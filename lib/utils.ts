import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) { return twMerge(clsx(inputs)); }

export const fmtDate = (v?: string | null, locale?: string) => {
  if (!v) return '—';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleString(locale || undefined);
};

/** Format an amount in any ISO currency, e.g. fmtMoney(19, 'USD', 'en') -> "$19.00". */
export function fmtMoney(n?: number | null, currency = 'USD', locale?: string): string {
  const amount = Number(n ?? 0);
  const cur = (currency || 'USD').toUpperCase();
  try {
    return new Intl.NumberFormat(locale || undefined, { style: 'currency', currency: cur }).format(amount);
  } catch {
    return `${amount.toLocaleString(locale || undefined, { maximumFractionDigits: 2 })} ${cur}`;
  }
}

const FALLBACK_CURRENCIES = ['USD', 'EUR', 'GBP', 'JPY', 'CNY', 'INR', 'AUD', 'CAD', 'CHF', 'BRL', 'MXN', 'ZAR', 'NGN', 'KES', 'EGP', 'AED', 'SAR', 'MAD', 'TRY', 'IDR', 'MYR', 'PKR', 'BDT', 'PHP', 'VND', 'THB', 'KRW', 'PLN', 'SEK', 'NOK', 'DKK', 'NZD', 'SGD', 'HKD'];
const FALLBACK_TIMEZONES = ['UTC', 'Europe/London', 'Europe/Paris', 'Europe/Berlin', 'Africa/Cairo', 'Africa/Lagos', 'Asia/Dubai', 'Asia/Karachi', 'Asia/Kolkata', 'Asia/Dhaka', 'Asia/Jakarta', 'Asia/Singapore', 'Asia/Tokyo', 'Australia/Sydney', 'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'America/Sao_Paulo', 'Pacific/Auckland'];

function supported(key: string, fallback: string[]): string[] {
  try {
    const fn = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf;
    const values = fn ? fn(key) : null;
    return values && values.length ? values : fallback;
  } catch { return fallback; }
}

/** Every ISO currency the browser knows (falls back to a common list). */
export const allCurrencies = (): string[] => supported('currency', FALLBACK_CURRENCIES);
/** Every IANA timezone the browser knows (falls back to a common list). */
export const allTimeZones = (): string[] => ['UTC', ...supported('timeZone', FALLBACK_TIMEZONES).filter((z) => z !== 'UTC')];

export interface CountryOption { code: string; name: string }
const NOT_COUNTRIES = new Set(['AC', 'AN', 'BU', 'CP', 'CQ', 'CS', 'DD', 'DG', 'DY', 'EA', 'EU', 'EZ', 'FX', 'HV', 'IC', 'QO', 'SU', 'TA', 'TP', 'UK', 'UN', 'VD', 'XA', 'XB', 'YD', 'YU', 'ZR', 'ZZ']);
const countryCache: Record<string, CountryOption[]> = {};
/** Full country list with names in `locale`, derived from Intl.DisplayNames. */
export function allCountries(locale = 'en'): CountryOption[] {
  if (countryCache[locale]) return countryCache[locale];
  let out: CountryOption[] = [];
  try {
    const dn = new Intl.DisplayNames([locale], { type: 'region' });
    for (let a = 65; a < 91; a++) for (let b = 65; b < 91; b++) {
      const code = String.fromCharCode(a, b);
      if (NOT_COUNTRIES.has(code)) continue;
      let name: string | undefined;
      try { name = dn.of(code); } catch { continue; }
      if (name && name !== code && name !== 'Unknown Region') out.push({ code, name });
    }
    out.sort((x, y) => x.name.localeCompare(y.name, locale));
  } catch { out = []; }
  if (!out.length) out = [{ code: 'US', name: 'United States' }, { code: 'GB', name: 'United Kingdom' }, { code: 'CA', name: 'Canada' }, { code: 'AU', name: 'Australia' }, { code: 'DE', name: 'Germany' }, { code: 'FR', name: 'France' }, { code: 'ES', name: 'Spain' }, { code: 'IN', name: 'India' }, { code: 'BR', name: 'Brazil' }, { code: 'JP', name: 'Japan' }];
  countryCache[locale] = out;
  return out;
}

export function countryName(code?: string | null, locale = 'en'): string {
  if (!code) return '—';
  try { return new Intl.DisplayNames([locale], { type: 'region' }).of(code.toUpperCase()) ?? code; }
  catch { return code; }
}

export function currencyName(code: string, locale = 'en'): string {
  try { return new Intl.DisplayNames([locale], { type: 'currency' }).of(code.toUpperCase()) ?? code; }
  catch { return code; }
}

/** Common country -> currency pairs, used only to pre-fill a sensible default. */
const REGION_CURRENCY: Record<string, string> = {
  US: 'USD', GB: 'GBP', CA: 'CAD', AU: 'AUD', NZ: 'NZD', CH: 'CHF', JP: 'JPY', CN: 'CNY', IN: 'INR',
  PK: 'PKR', BD: 'BDT', ID: 'IDR', MY: 'MYR', SG: 'SGD', HK: 'HKD', KR: 'KRW', TH: 'THB', VN: 'VND',
  PH: 'PHP', BR: 'BRL', MX: 'MXN', AR: 'ARS', CL: 'CLP', CO: 'COP', PE: 'PEN', ZA: 'ZAR', NG: 'NGN',
  KE: 'KES', EG: 'EGP', MA: 'MAD', DZ: 'DZD', TN: 'TND', AE: 'AED', SA: 'SAR', QA: 'QAR', KW: 'KWD',
  TR: 'TRY', RU: 'RUB', UA: 'UAH', PL: 'PLN', SE: 'SEK', NO: 'NOK', DK: 'DKK', IL: 'ILS', IR: 'IRR',
  IQ: 'IQD', JO: 'JOD', LB: 'LBP', LK: 'LKR', NP: 'NPR', MM: 'MMK', KH: 'KHR', TW: 'TWD',
  DE: 'EUR', FR: 'EUR', ES: 'EUR', IT: 'EUR', NL: 'EUR', PT: 'EUR', BE: 'EUR', AT: 'EUR', IE: 'EUR',
  FI: 'EUR', GR: 'EUR', CZ: 'CZK', HU: 'HUF', RO: 'RON', BG: 'BGN', HR: 'EUR',
};
export const currencyForCountry = (code?: string | null): string => REGION_CURRENCY[(code ?? '').toUpperCase()] ?? 'USD';

/** Neutral defaults, gently pre-filled from the browser locale when possible. */
export function detectDefaults(): { country: string; currency: string; timezone: string } {
  let country = 'US';
  let timezone = 'UTC';
  try {
    const loc = new Intl.Locale(navigator.language || 'en-US').maximize();
    if (loc.region) country = loc.region;
  } catch { /* keep neutral defaults */ }
  try { timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { /* noop */ }
  return { country, currency: currencyForCountry(country), timezone };
}
