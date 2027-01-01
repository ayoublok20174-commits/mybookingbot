'use client';
import * as React from 'react';
import { getCountries, getCountryCallingCode, parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { cn } from '@/lib/utils';

const flag = (c: string) => c.replace(/./g, (ch) => String.fromCodePoint(127397 + ch.charCodeAt(0)));
const countryName = (c: string) => { try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(c) ?? c; } catch { return c; } };
export const COUNTRIES = getCountries().map((c) => ({ code: c, name: countryName(c), dial: '+' + getCountryCallingCode(c) }))
  .sort((a, b) => a.name.localeCompare(b.name));

/** Country picker (flag + dial code auto-filled) + national number with live green/red validation.
 *  Value in/out is full international format, e.g. +212600000000. User never types the country code. */
export function PhoneInput({ id, value, onChange, defaultCountry = 'MA' }: {
  id?: string; value: string; onChange: (v: string) => void; defaultCountry?: string;
}) {
  const parsed = value ? parsePhoneNumberFromString(value) : undefined;
  const [country, setCountry] = React.useState<CountryCode>((parsed?.country ?? defaultCountry) as CountryCode);
  const [national, setNational] = React.useState(parsed?.nationalNumber ?? value.replace(/^\+\d{1,4}/, '').replace(/\D/g, ''));
  React.useEffect(() => {
    const p = value ? parsePhoneNumberFromString(value) : undefined;
    if (p?.country && p.nationalNumber !== national) { setCountry(p.country); setNational(p.nationalNumber); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  const dial = '+' + getCountryCallingCode(country);
  const full = dial + national.replace(/\D/g, '').replace(/^0+/, '');
  const check = national ? parsePhoneNumberFromString(full) : undefined;
  // Meta WhatsApp test numbers are +1 555-xxx-xxxx (fictional 555 range):
  // libphonenumber rejects them, but they are valid for Meta testing.
  const nationalDigits = national.replace(/\D/g, '').replace(/^0+/, '');
  const isMetaTest = dial === '+1' && /^555\d{7}$/.test(nationalDigits);
  const valid = !!check?.isValid() || isMetaTest;
  const emit = (c: CountryCode, nat: string) => {
    const digits = nat.replace(/\D/g, '').replace(/^0+/, '');
    onChange(digits ? '+' + getCountryCallingCode(c) + digits : '');
  };
  return (
    <div>
      <div className="flex gap-2">
        <Select id={id ? id + '-country' : undefined} aria-label="Country" className="w-44 shrink-0" value={country}
          onChange={(e) => { const c = e.target.value as CountryCode; setCountry(c); emit(c, national); }}>
          {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{flag(c.code)} {c.name} {c.dial}</option>)}
        </Select>
        <div className="relative flex-1">
          <span className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-sm text-slate-500">{dial}</span>
          <Input id={id} type="tel" inputMode="tel" autoComplete="tel-national" placeholder="600 000 000"
            className={cn('ps-14', national && (valid ? 'border-green-500 ring-1 ring-green-200' : 'border-red-500 ring-1 ring-red-200'))}
            value={national} onChange={(e) => { setNational(e.target.value); emit(country, e.target.value); }} />
        </div>
      </div>
      {national ? (
        <p className={cn('mt-1 text-xs', valid ? 'text-green-600' : 'text-red-600')}>
          {valid
            ? (isMetaTest ? `✓ Correct Meta test number: +1 555-${nationalDigits.slice(3, 6)}-${nationalDigits.slice(6)}` : `✓ Correct number: ${check!.formatInternational()}`)
            : '✗ This number looks wrong for the selected country. Check the digits.'}
        </p>
      ) : null}
    </div>
  );
}
export const isValidPhone = (v: string) =>
  !!parsePhoneNumberFromString(v)?.isValid() || /^\+1555\d{7}$/.test(v.replace(/[\s()-]/g, ''));
