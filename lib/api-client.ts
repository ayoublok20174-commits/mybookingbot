/** Typed fetch wrapper for Siyola APIs (see CONTRACT.md). Errors: {error}. */
import { supabase } from './supabase';
export class ApiError extends Error {
  status: number; code: string;
  constructor(status: number, message: string) { super(message); this.status = status; this.code = message; }
}
async function handle<T>(res: Response): Promise<T> {
  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const msg = (data as { error?: string } | null)?.error || `HTTP ${res.status}`;
    throw new ApiError(res.status, msg);
  }
  return data as T;
}
export async function api<T = any>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, headers, ...rest } = init ?? {};
  const { data: { session } } = await supabase.auth.getSession().catch(() => ({ data: { session: null } } as any));
  const authHeaders: Record<string,string> = session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {};
  let res: Response;
  try {
    res = await fetch(path, {
      ...rest,
      headers: { ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}), ...authHeaders, ...headers },
      body: json !== undefined ? JSON.stringify(json) : rest.body,
    });
  } catch { throw new ApiError(0, 'NETWORK_ERROR'); }
  return handle<T>(res);
}
export async function apiForm<T = any>(path: string, form: FormData, method = 'POST'): Promise<T> {
  let res: Response;
  const { data: { session } } = await supabase.auth.getSession().catch(() => ({ data: { session: null } } as any));
  try { res = await fetch(path, { method, body: form, headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {} }); }
  catch { throw new ApiError(0, 'NETWORK_ERROR'); }
  return handle<T>(res);
}
/** Backend lists may be a bare array or {key:[...]} — normalize both. */
export function asList<T = any>(data: unknown, ...keys: string[]): T[] {
  if (Array.isArray(data)) return data as T[];
  if (data && typeof data === 'object') {
    for (const k of [...keys, 'items', 'data', 'results']) {
      const v = (data as Record<string, unknown>)[k];
      if (Array.isArray(v)) return v as T[];
    }
  }
  return [];
}
export const isApiDown = (e: unknown) => e instanceof ApiError && (e.status === 0 || e.status === 404 || e.status >= 500);
