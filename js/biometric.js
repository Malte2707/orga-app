// Entsperren mit Touch ID / Face ID über einen Passkey (WebAuthn) mit der Erweiterung „PRF“.
//
// Prinzip: Der Passkey liefert nach Fingerabdruck/Face ID ein geräteseitiges Geheimnis (PRF-Ausgabe, 32 Byte).
// Daraus wird per HKDF ein Hüllschlüssel abgeleitet, der den Datenschlüssel (aus dem App-Passwort) verschlüsselt.
// Gespeichert wird nur dieser verschlüsselte Datenschlüssel – nie das Passwort, nie das PRF-Geheimnis.
// Ohne den Passkey (und damit ohne Fingerabdruck/Face ID) ist der Eintrag wertlos.
//
// Der Eintrag ist an das Salz der Schlüsselableitung gebunden: Nach Passwortwechsel oder Schlüsselübernahme
// passt er nicht mehr und wird ignoriert bzw. gelöscht. Das App-Passwort bleibt immer der Rückfallweg.
//
// Eintrag (IndexedDB, Schlüssel 'bio'):
//   { v: 1, credId, prfSalt, iv, wrapped, kdfSalt, label, createdAt }

import { kv } from './db.js';
import { toB64, fromB64, wipeBytes } from './crypto.js';

export const BIO_KEY = 'bio';
const enc = new TextEncoder();
const INFO = enc.encode('orga-app-bio-wrap/v1');
const aad = (kdfSalt) => enc.encode(`orga-app-bio/v1|${kdfSalt}`);
const rand = (n) => crypto.getRandomValues(new Uint8Array(n));

async function wrappingKey(prfOutput, prfSalt) {
  const base = await crypto.subtle.importKey('raw', prfOutput, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: prfSalt, info: INFO }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** Datenschlüssel (32 Byte) mit der PRF-Ausgabe verschlüsseln. */
export async function wrapRawKey(prfOutput, prfSalt, rawKey, kdfSalt) {
  const iv = rand(12);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(kdfSalt) }, await wrappingKey(prfOutput, prfSalt), rawKey);
  return { iv: toB64(iv), wrapped: toB64(ct) };
}

/** Gegenstück zu wrapRawKey; wirft bei falschem Geheimnis oder anderem Schlüssel-Salz. */
export async function unwrapRawKey(prfOutput, prfSalt, rec) {
  try {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(rec.iv), additionalData: aad(rec.kdfSalt) }, await wrappingKey(prfOutput, prfSalt), fromB64(rec.wrapped));
    return new Uint8Array(pt);
  } catch {
    throw new Error('Touch ID / Face ID passt nicht mehr zu den Daten. Bitte mit Passwort entsperren und neu einrichten.');
  }
}

/** Grundsätzlich möglich auf diesem Gerät? (PRF-Unterstützung zeigt sich erst beim Einrichten.) */
export async function bioAvailable() {
  try {
    return !!(window.isSecureContext && window.PublicKeyCredential && navigator.credentials
      && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
  } catch { return false; }
}

export const bioRecord = () => kv.get(BIO_KEY);
export const bioDisable = () => kv.del(BIO_KEY);

/** Eingerichtet und passend zum aktuellen Datenschlüssel? */
export async function bioUsable(vaultKdfSalt) {
  const rec = await bioRecord();
  return !!rec && rec.v === 1 && rec.kdfSalt === vaultKdfSalt;
}

function friendlyError(e) {
  if (e?.name === 'NotAllowedError' || e?.name === 'AbortError') {
    const err = new Error('Abgebrochen.');
    err.code = 'CANCELLED';
    return err;
  }
  if (e?.name === 'InvalidStateError') return new Error('Auf diesem Gerät gibt es schon einen passenden Passkey. Bitte erneut versuchen.');
  if (e?.name === 'SecurityError') return new Error('Touch ID / Face ID ist hier nicht erlaubt (nur über https bzw. die installierte App).');
  return e instanceof Error ? e : new Error(String(e));
}

/**
 * Fingerabdruck/Face ID abfragen und das PRF-Geheimnis liefern.
 * Muss direkt aus einem Klick/Tipp aufgerufen werden (Safari): vor navigator.credentials.get kein await.
 */
export async function evaluatePrf(credId, prfSalt) {
  let assertion;
  try {
    assertion = await navigator.credentials.get({
      publicKey: {
        challenge: rand(32),
        rpId: location.hostname,
        allowCredentials: [{ type: 'public-key', id: credId }],
        userVerification: 'required',
        timeout: 60_000,
        extensions: { prf: { eval: { first: prfSalt } } },
      },
    });
  } catch (e) { throw friendlyError(e); }
  const out = assertion?.getClientExtensionResults?.().prf?.results?.first;
  if (!out) throw new Error('Dieses System liefert kein Passkey-Geheimnis (PRF). Nötig: macOS 15 bzw. iOS/iPadOS 18 oder neuer.');
  return new Uint8Array(out);
}

/**
 * Schritt 1 des Einrichtens: Passkey anlegen (direkt aus einem Klick aufrufen).
 * @returns {{credId: Uint8Array, prfSalt: Uint8Array, out: Uint8Array|null}} out = PRF-Geheimnis, falls das System es schon hier liefert
 */
export async function bioCreate(label) {
  const prfSalt = rand(32);
  const name = `Orga-App${label ? ` (${label})` : ''}`;
  let cred;
  try {
    cred = await navigator.credentials.create({
      publicKey: {
        rp: { name: 'Orga-App', id: location.hostname },
        user: { id: rand(16), name, displayName: name },
        challenge: rand(32),
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
        attestation: 'none',
        timeout: 60_000,
        extensions: { prf: { eval: { first: prfSalt } } },
      },
    });
  } catch (e) { throw friendlyError(e); }
  const ext = cred?.getClientExtensionResults?.() ?? {};
  const out = ext.prf?.results?.first ? new Uint8Array(ext.prf.results.first) : null;
  if (!ext.prf?.enabled && !out) {
    throw new Error(`Der Passkey wurde angelegt, unterstützt aber kein Entsperren (PRF). Nötig: macOS 15 bzw. iOS/iPadOS 18 oder neuer. Den Eintrag „${name}“ kannst du in der Passwörter-App löschen.`);
  }
  return { credId: new Uint8Array(cred.rawId), prfSalt, out, label: name };
}

/** Schritt 2: Datenschlüssel mit dem PRF-Geheimnis verschlüsselt speichern. Löscht rawKey und out. */
export async function bioFinish({ rawKey, kdfSalt, credId, prfSalt, out, label }) {
  try {
    const { iv, wrapped } = await wrapRawKey(out, prfSalt, rawKey, kdfSalt);
    await kv.set(BIO_KEY, { v: 1, credId: toB64(credId), prfSalt: toB64(prfSalt), iv, wrapped, kdfSalt, label, createdAt: new Date().toISOString() });
  } finally {
    wipeBytes(rawKey);
    wipeBytes(out);
  }
}

/**
 * Entsperren: Fingerabdruck/Face ID abfragen und den Datenschlüssel zurückgeben (Aufrufer löscht ihn).
 * `rec` vorher laden (bioRecord), damit der Aufruf direkt aus dem Klick startet.
 */
export async function bioUnlockRaw(rec) {
  if (!rec) throw new Error('Touch ID / Face ID ist nicht eingerichtet.');
  const prfSalt = fromB64(rec.prfSalt);
  const out = await evaluatePrf(fromB64(rec.credId), prfSalt);
  try { return await unwrapRawKey(out, prfSalt, rec); } finally { wipeBytes(out); }
}
