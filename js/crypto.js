// Verschlüsselung: AES-GCM 256 über WebCrypto, Schlüssel per PBKDF2-SHA-256 aus dem App-Passwort.
// Das Passwort selbst wird nie gespeichert; der abgeleitete Schlüssel ist nicht exportierbar
// und liegt nur im Arbeitsspeicher, solange die App entsperrt ist.

export const ITERATIONS = 600_000; // Konzept: mindestens 300.000
export const FORMAT = 'orga-app-vault';

const enc = new TextEncoder();
const dec = new TextDecoder();

export function toB64(bytes) {
  let s = '';
  const arr = new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i += 0x8000) s += String.fromCharCode(...arr.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromB64(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export function newKdf(iterations = ITERATIONS) {
  return { alg: 'PBKDF2-SHA256', iterations, salt: toB64(crypto.getRandomValues(new Uint8Array(16))) };
}

function checkKdf(kdf) {
  if (kdf?.alg !== 'PBKDF2-SHA256' || !(kdf.iterations >= 300_000)) throw new Error('Unsichere oder unbekannte Schlüsselableitung');
}

export async function deriveKey(password, kdf) {
  checkKdf(kdf);
  const base = await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: fromB64(kdf.salt), iterations: kdf.iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/**
 * Dieselbe Ableitung wie deriveKey, aber als rohe 32 Byte – nur für das Einrichten von Touch ID / Face ID,
 * wo der Schlüssel mit dem Passkey-Geheimnis verschlüsselt abgelegt wird. Danach sofort mit wipeBytes löschen.
 */
export async function deriveRawKey(password, kdf) {
  checkKdf(kdf);
  const base = await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: fromB64(kdf.salt), iterations: kdf.iterations }, base, 256,
  ));
}

/** Rohe 32 Byte → nicht exportierbarer AES-GCM-Schlüssel (gleich dem aus deriveKey). */
export function keyFromRaw(raw) {
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export function wipeBytes(bytes) { if (bytes instanceof Uint8Array) bytes.fill(0); }

const AAD = enc.encode(`${FORMAT}/v1`);

/** Verschlüsselt ein JSON-Objekt und liefert einen selbstbeschreibenden Umschlag. */
export async function seal(key, kdf, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: AAD }, key, enc.encode(JSON.stringify(obj)));
  return { format: FORMAT, v: 1, kdf, cipher: 'AES-GCM-256', iv: toB64(iv), ct: toB64(ct), savedAt: new Date().toISOString() };
}

/** Entschlüsselt einen Umschlag. Wirft bei falschem Passwort / manipulierten Daten. */
export async function open(key, envelope) {
  if (envelope?.format !== FORMAT || envelope.v !== 1) throw new Error('Unbekanntes Dateiformat');
  try {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(envelope.iv), additionalData: AAD }, key, fromB64(envelope.ct));
    return JSON.parse(dec.decode(pt));
  } catch {
    throw new Error('Falsches Passwort oder beschädigte Daten');
  }
}
