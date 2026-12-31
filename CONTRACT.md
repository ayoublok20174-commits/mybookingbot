# Siyola — internal API contract (summary)
Auth: NextAuth credentials at /api/auth/[...nextauth]; session user {id,email,name,role,storeId}.
Register: POST /api/register {storeName,ownerName,email,password,country,currency,timezone,language}
(any ISO country/currency, any IANA timezone; defaults US/USD/UTC/en).
Tenant storeId comes ONLY from session. Demo accounts exist only when DEMO_MODE=true;
their passwords come from DEMO_OWNER_PASSWORD / DEMO_ADMIN_PASSWORD secrets (never in repo).
Plans: Starter $19/mo, Pro $39/mo (USD display; store currency for store money).
Overview/settings include onboarding:{whatsappConnected,productsCount,kbDocsCount,botOn,...}.
IDs randomUUID, timestamps ISO UTC, dates YYYY-MM-DD, times HH:MM. Passwords PBKDF2.
