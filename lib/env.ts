/**
 * Environment / bindings access.
 * On Cloudflare (OpenNext) bindings + vars/secrets come from
 * getCloudflareContext({ async: true }). Locally (`next dev` without the
 * OpenNext dev proxy) that call may throw / return no bindings, so we
 * fall back to process.env (.env.local). Bindings win over process.env.
 *
 * Security gates used across the app:
 *  - isLocalEnv(): NEXTAUTH_URL points at localhost, or this is not a
 *    production build (plain `next dev`). Known demo defaults are ONLY
 *    allowed in that case.
 *  - isDemoModeEnv(): DEMO_MODE=true enables the demo seed anywhere;
 *    DEMO_MODE=false disables it; unset means "demo only when local",
 *    so a public deploy never seeds demo accounts by accident.
 */
import { getCloudflareContext } from '@opennextjs/cloudflare';

export interface SiyolaEnv {
  DB?: D1Database;
  MEDIA?: R2Bucket;
  SEND_QUEUE?: Queue;
  [key: string]: unknown;
}

let cached: SiyolaEnv | null = null;

/** Full env (bindings + string vars merged over process.env). Cached per isolate. */
export async function getEnv(): Promise<SiyolaEnv> {
  if (cached) return cached;
  let bindings: SiyolaEnv = {};
  try {
    const { env } = await getCloudflareContext({ async: true });
    bindings = (env ?? {}) as SiyolaEnv;
  } catch {
    bindings = {}; // plain `next dev` without Cloudflare proxy
  }
  cached = { ...process.env, ...bindings };
  return cached;
}

/** Read one string var: Cloudflare binding/var first, then process.env. */
export async function getVar(name: string): Promise<string | undefined> {
  const env = await getEnv();
  const v = env[name];
  return typeof v === 'string' && v !== '' ? v : undefined;
}
export const envSync = (name: string): string | undefined => process.env[name] || undefined;
export const envStr = (env: SiyolaEnv, name: string): string | undefined => {
  const v = env[name];
  return typeof v === 'string' && v !== '' ? v : undefined;
};

const LOCALHOST_RE = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i;

/** True when this looks like a developer machine, not a public deploy. */
export function isLocalEnv(env: SiyolaEnv): boolean {
  const url = envStr(env, 'NEXTAUTH_URL');
  if (url) return LOCALHOST_RE.test(url);
  // No NEXTAUTH_URL: a production build (Cloudflare) is never "local";
  // `next dev` / tests are.
  return envStr(env, 'NODE_ENV') !== 'production' && process.env.NODE_ENV !== 'production';
}
export function isDemoModeEnv(env: SiyolaEnv): boolean {
  const v = envStr(env, 'DEMO_MODE');
  if (v === 'true') return true;
  if (v === 'false') return false;
  return isLocalEnv(env);
}
export const isDemoMode = async () => isDemoModeEnv(await getEnv());
