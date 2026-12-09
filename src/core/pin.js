// Admin PIN: stored only as a salted PBKDF2 hash. It stops mistakes, not a determined colleague.
const ITERATIONS = 150000;
const toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const fromHex = (hex) => new Uint8Array(hex.match(/../g).map((h) => parseInt(h, 16)));

async function derive(pin, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  return toHex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256));
}

export async function hashPin(pin) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { salt: toHex(salt), iterations: ITERATIONS, hash: await derive(String(pin), salt, ITERATIONS) };
}

export async function verifyPin(pin, rec) {
  if (!rec || !rec.hash) return false;
  return (await derive(String(pin), fromHex(rec.salt), rec.iterations)) === rec.hash;
}

export const validPin = (pin) => /^\d{4,8}$/.test(String(pin));
