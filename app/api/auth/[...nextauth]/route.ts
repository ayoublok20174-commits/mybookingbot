import { NextResponse } from 'next/server';
// Legacy NextAuth route removed: login is Supabase Auth now (see /login).
export async function GET() { return NextResponse.json({ error: 'Use Supabase Auth login at /login' }, { status: 410 }); }
export async function POST() { return NextResponse.json({ error: 'Use Supabase Auth login at /login' }, { status: 410 }); }
