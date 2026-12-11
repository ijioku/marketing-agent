// vault-crypto.js: 100% client-side Zero-Knowledge cryptography and Launch Kit generator.
// Runs in the browser (and in Node.js tests) using the built-in Web Crypto API.
// Passwords, emails, and usernames NEVER leave the user's device in plain text.

// PBKDF2 iteration count (OWASP 2024+ recommendation for SHA-256).
export const PBKDF2_ITERATIONS = 310_000;

// Official sign-up pages and bio limits for each supported platform.
export const SETUP_PLATFORMS = [
  { id: 'instagram', name: 'Instagram', icon: '📸', bioMax: 150, signupUrl: 'https://www.instagram.com/accounts/emailsignup/', tip: 'After sign-up: Settings → Account type → Switch to Professional account.' },
  { id: 'facebook', name: 'Facebook', icon: '🔵', bioMax: 255, signupUrl: 'https://www.facebook.com/reg/', tip: 'After creating your Facebook account, create your Business Page at facebook.com/pages/create and link Instagram.' },
  { id: 'tiktok', name: 'TikTok', icon: '🎵', bioMax: 80, signupUrl: 'https://www.tiktok.com/signup', tip: 'Keep your handle identical to Instagram so customers find you fast.' },
  { id: 'youtube', name: 'YouTube / Google', icon: '▶️', bioMax: 1000, signupUrl: 'https://accounts.google.com/signup', tip: 'Create a Brand Account under YouTube Studio so your channel is separate from personal Gmail.' },
  { id: 'whatsapp', name: 'WhatsApp Business', icon: '🟢', bioMax: 139, signupUrl: 'https://business.whatsapp.com/', tip: 'Add your business hours, catalogue prices, and away message.' },
  { id: 'x', name: 'X (Twitter)', icon: '✖️', bioMax: 160, signupUrl: 'https://x.com/i/flow/signup', tip: 'Pin your best offer or booking link to the top of your profile.' },
];

// Character pools without visually confusing characters (no O/0 or l/1/I).
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const DIGITS = '23456789';
const SYMBOLS = '!@#$%^&*-_+=';
const ALL_CHARS = UPPER + LOWER + DIGITS + SYMBOLS;

// Pick one cryptographically random integer in [0, max) without modulo bias.
function randomIndex(max) {
  const limit = Math.floor(0x100000000 / max) * max;
  const buf = new Uint32Array(1);
  while (true) {
    globalThis.crypto.getRandomValues(buf);
    if (buf[0] < limit) return buf[0] % max;
  }
}

// Generate a strong, unique random password locally on the user's device.
export function generatePassword(length = 16) {
  // Enforce a safe minimum of 12 and maximum of 64 characters.
  const len = Math.min(64, Math.max(12, Math.floor(Number(length) || 16)));
  // Guarantee at least one character from every required class.
  const chars = [
    UPPER[randomIndex(UPPER.length)],
    LOWER[randomIndex(LOWER.length)],
    DIGITS[randomIndex(DIGITS.length)],
    SYMBOLS[randomIndex(SYMBOLS.length)],
  ];
  // Fill the rest from the combined pool.
  while (chars.length < len) chars.push(ALL_CHARS[randomIndex(ALL_CHARS.length)]);
  // Fisher-Yates shuffle using crypto randomness so required chars are not at fixed spots.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

// Turn a business name into clean handle suggestions (letters, digits, underscores/dots).
export function suggestHandles(businessName, city = '') {
  const clean = String(businessName || '').toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 20) || 'mybusiness';
  const loc = String(city || '').toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 10);
  const list = [clean, `${clean}official`, `${clean}.ng`];
  if (loc) list.splice(1, 0, `${clean}${loc}`);
  return [...new Set(list)].map((h) => `@${h}`);
}

// Build a platform-sized bio from the business profile (strictly obeying each platform's character limit).
export function buildBio({ name, niche, city, offer, bookingLink }, bioMax = 150) {
  const parts = [];
  if (niche) parts.push(niche.trim());
  if (city) parts.push(`📍 ${city.trim()}`);
  if (offer) parts.push(`✨ ${offer.trim()}`);
  if (bookingLink && bioMax >= 150) parts.push(`👇 ${bookingLink.trim()}`);
  let bio = parts.join(' · ') || `${String(name || 'Our business').trim()} — official page.`;
  // Trim cleanly if longer than this platform's limit.
  if (bio.length > bioMax) bio = `${bio.slice(0, Math.max(1, bioMax - 1)).trimEnd()}…`;
  return bio;
}

// Base64 encode/decode helpers that work in both browser and Node.js.
function bytesToBase64(bytes) {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}
function base64ToBytes(b64) {
  if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(b64, 'base64'));
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// Derive a 256-bit AES-GCM key from the user's master password + salt using PBKDF2-SHA256.
async function deriveKey(masterPassword, salt, iterations = PBKDF2_ITERATIONS) {
  const enc = new TextEncoder();
  const keyMaterial = await globalThis.crypto.subtle.importKey(
    'raw',
    enc.encode(String(masterPassword || '')),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return globalThis.crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

// Encrypt a plain JS object into a Zero-Knowledge vault envelope.
// Neither our server nor any AI can ever decrypt this without the user's master password.
export async function encryptVault(payload, masterPassword, iterations = PBKDF2_ITERATIONS) {
  if (!masterPassword || String(masterPassword).length < 8) {
    throw new Error('Use a master password of at least 8 characters.');
  }
  // Fresh random 16-byte salt and 12-byte AES-GCM IV for every save.
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(masterPassword, salt, iterations);
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const cipherBuf = await globalThis.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);
  return {
    v: 1,
    app: 'OriPost-ZeroKnowledge-Vault',
    kdf: 'PBKDF2-SHA256',
    iter: iterations,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    cipher: bytesToBase64(new Uint8Array(cipherBuf)),
    savedAt: new Date().toISOString(),
  };
}

// Decrypt a Zero-Knowledge vault envelope locally using the user's master password.
export async function decryptVault(envelope, masterPassword) {
  if (!envelope || envelope.v !== 1 || !envelope.salt || !envelope.iv || !envelope.cipher) {
    throw new Error('This file is not a valid Ori Post encrypted vault.');
  }
  const salt = base64ToBytes(envelope.salt);
  const iv = base64ToBytes(envelope.iv);
  const cipher = base64ToBytes(envelope.cipher);
  const iterations = Math.max(10_000, Number(envelope.iter) || PBKDF2_ITERATIONS);
  const key = await deriveKey(masterPassword, salt, iterations);
  try {
    const plainBuf = await globalThis.crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipher);
    return JSON.parse(new TextDecoder().decode(plainBuf));
  } catch {
    throw new Error('Wrong master password or corrupted vault file.');
  }
}
