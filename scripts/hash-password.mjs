// Usage: node scripts/hash-password.mjs "the-password"  -> PBKDF2 hash in backend format
// No default password: you must pass one explicitly.
import { webcrypto } from 'node:crypto';
const pw = process.argv[2];
if (!pw) {
  console.error('Usage: node scripts/hash-password.mjs "the-password"');
  process.exit(1);
}
const salt = webcrypto.getRandomValues(new Uint8Array(16));
const key = await webcrypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
const bits = await webcrypto.subtle.deriveBits({ name:'PBKDF2', salt, iterations:100000, hash:'SHA-256' }, key, 256);
const b64=(u8)=>Buffer.from(u8).toString('base64');
console.log(`pbkdf2$100000$${b64(salt)}$${b64(new Uint8Array(bits))}`);
