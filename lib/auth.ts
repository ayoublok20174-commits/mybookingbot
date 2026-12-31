/**
 * NextAuth v4 credentials auth (JWT). Roles: super_admin | owner | staff.
 *
 * NEXTAUTH_SECRET: required in production. There is deliberately NO
 * hardcoded fallback secret for a public deploy — if the secret is missing
 * outside localhost, auth is effectively disabled (authorize returns null,
 * an error is logged) instead of silently signing sessions with a
 * publicly-known key. On localhost / `next dev` a throwaway dev-only
 * secret keeps zero-setup demo login working.
 */
import type { NextAuthOptions } from 'next-auth';
import CredentialsProvider from 'next-auth/providers/credentials';
import { getServerSession } from 'next-auth';
import { eq } from 'drizzle-orm';
import { ensureReady, schema } from './db';
import { isLocalEnv } from './env';
import { verifyPassword } from './util';

function resolveSecret(): string | undefined {
  const secret = process.env.NEXTAUTH_SECRET || undefined;
  if (secret) return secret;
  if (isLocalEnv(process.env as Record<string, unknown>)) {
    return 'siyola-local-dev-only-secret-not-for-production';
  }
  console.error(
    '[auth] NEXTAUTH_SECRET is not set. Refusing to sign sessions with a ' +
    'fallback secret in production — set it with `wrangler secret put NEXTAUTH_SECRET`.',
  );
  return undefined;
}
const SECRET = resolveSecret();

// Best-effort brute-force brake (per isolate; Cloudflare may run several).
// A durable limiter would need KV/D1, but this stops naive credential
// stuffing against a single isolate. Keyed by email, 10 failures / 15 min.
const failures = new Map<string, { count: number; resetAt: number }>();
function tooManyFailures(email: string): boolean {
  const rec = failures.get(email);
  return !!rec && rec.resetAt > Date.now() && rec.count >= 10;
}
function recordFailure(email: string): void {
  const now = Date.now();
  const rec = failures.get(email);
  if (!rec || rec.resetAt <= now) failures.set(email, { count: 1, resetAt: now + 15 * 60 * 1000 });
  else rec.count += 1;
  if (failures.size > 5000) failures.clear(); // bound memory under attack
}

export const authOptions: NextAuthOptions = {
  secret: SECRET,
  session: { strategy: 'jwt' },
  pages: { signIn: '/login' },
  providers: [
    CredentialsProvider({
      name: 'Credentials',
      credentials: { email: { label: 'Email', type: 'email' }, password: { label: 'Password', type: 'password' } },
      async authorize(credentials) {
        if (!SECRET) return null; // production without NEXTAUTH_SECRET: fail closed
        if (!credentials?.email || !credentials?.password) return null;
        const email = credentials.email.toLowerCase().trim();
        if (tooManyFailures(email)) return null;
        try {
          const { db } = await ensureReady();
          const rows = await db.select().from(schema.users)
            .where(eq(schema.users.email, email)).limit(1);
          const user = rows[0];
          if (!user || !(await verifyPassword(credentials.password, user.passwordHash))) {
            recordFailure(email);
            return null;
          }
          failures.delete(email);
          return { id: user.id, email: user.email, name: user.name ?? '', role: user.role, storeId: user.storeId };
        } catch (e) {
          console.error('[auth] authorize failed', e);
          return null;
        }
      },
    }),
  ],
  callbacks: {
    jwt({ token, user }) {
      if (user) { token.id = user.id; token.role = user.role; token.storeId = user.storeId; }
      return token;
    },
    session({ session, token }) {
      session.user = {
        id: String(token.id ?? ''), email: session.user?.email ?? token.email ?? '',
        name: session.user?.name ?? token.name ?? '',
        role: String(token.role ?? 'owner'), storeId: (token.storeId as string | null) ?? null,
      };
      return session;
    },
  },
};

/** Session or null. API routes turn null into 401 {error}. */
export async function requireSession() {
  if (!SECRET) return null;
  const session = await getServerSession(authOptions);
  return session?.user?.id ? session : null;
}
