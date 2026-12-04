// Datenhaltung: Alle Daten liegen entschlüsselt nur im Arbeitsspeicher, solange die App entsperrt ist.
// Auf dem Gerät (IndexedDB) liegt ausschließlich ein AES-GCM-verschlüsselter Umschlag.

import { kv } from './db.js';
import { deriveKey, deriveRawKey, keyFromRaw, newKdf, seal, open, wipeBytes } from './crypto.js';
import { emptyData, mergeData, changedSince, COLLECTIONS, stripRetired, hasRetired } from './sync/merge.js';
import { uuid } from './util.js';

const VAULT_KEY = 'vault';
const BIO_KEY = 'bio'; // Touch ID / Face ID (siehe biometric.js) – gebunden an das Salz der Schlüsselableitung
const DEFAULT_SETTINGS = {
  lockMinutes: 10,
  deviceName: '',
  syncRemindDays: 7,
  syncLastPullAt: null, // letzter Abgleich (Wolke-Datei geladen und zusammengeführt)
  syncLastPushAt: null, // letztes Sichern in die Wolke
  syncLastFile: null, // { deviceName, exportedAt } der zuletzt geladenen Datei
  mailUrl: '', // Schnellzugriff Dienstmail (Webmail im Browser)
  divisUrl: '', // Schnellzugriff DiViS (Noteneintragung im Browser)
};
// Diese Einstellungen gehören zum Gerät und werden aus fremden Dateien nie übernommen.
const DEVICE_SETTINGS = ['deviceName', 'syncLastPullAt', 'syncLastPushAt', 'syncLastFile'];

let key = null;
let kdf = null;
let state = null; // { schema, deviceId, settings, data: {col: {id: rec}} }
let saveTimer = null;
let savePromise = Promise.resolve();
const listeners = new Set();

function emit() { listeners.forEach((fn) => fn()); }

function freshState() {
  return { schema: 1, deviceId: uuid(), settings: { ...DEFAULT_SETTINGS }, data: emptyData() };
}

function normalize(s) {
  s.settings = { ...DEFAULT_SETTINGS, ...(s.settings ?? {}) };
  // Ehemaliges Notenmodul: Noten, Endnoten und Kategorien werden nicht mehr gespeichert
  s.data = stripRetired({ ...emptyData(), ...(s.data ?? {}) });
  return s;
}

async function persistNow() {
  if (!key || !state) return;
  const env = await seal(key, kdf, state);
  await kv.set(VAULT_KEY, env);
}

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { savePromise = savePromise.then(persistNow).catch((e) => console.error('Speichern fehlgeschlagen', e)); }, 250);
}

export const store = {
  get unlocked() { return !!key; },

  async hasVault() { return !!(await kv.get(VAULT_KEY)); },

  async setup(password) {
    kdf = newKdf();
    key = await deriveKey(password, kdf);
    state = freshState();
    await persistNow();
    await kv.del(BIO_KEY); // Reste eines früheren Tresors
    navigator.storage?.persist?.().catch(() => {});
    emit();
  },

  async unlock(password) {
    const env = await kv.get(VAULT_KEY);
    await this._openVault(await deriveKey(password, env.kdf), env);
  },

  /** Entsperren mit dem per Touch ID / Face ID entschlüsselten Datenschlüssel (rohe 32 Byte, werden gelöscht). */
  async unlockWithRawKey(raw) {
    const env = await kv.get(VAULT_KEY);
    try { await this._openVault(await keyFromRaw(raw), env); } finally { wipeBytes(raw); }
  },

  async _openVault(k, env) {
    const s = await open(k, env); // wirft bei falschem Passwort
    const migrate = hasRetired(s.data);
    key = k;
    kdf = env.kdf;
    state = normalize(s);
    if (migrate) await persistNow(); // alte Notendaten sofort auch aus dem verschlüsselten Speicher entfernen
    navigator.storage?.persist?.().catch(() => {});
    emit();
  },

  /** Salz der Schlüsselableitung des gespeicherten Tresors (auch im gesperrten Zustand). */
  async vaultKdfSalt() { return (await kv.get(VAULT_KEY))?.kdf?.salt ?? null; },

  /** Prüft das Passwort (App muss entsperrt sein) und liefert den Datenschlüssel als rohe 32 Byte – nur zum Einrichten von Touch ID / Face ID. */
  async rawKeyForPassword(password) {
    if (!key) throw new Error('App ist gesperrt.');
    const raw = await deriveRawKey(password, kdf);
    try {
      await open(await keyFromRaw(raw), await kv.get(VAULT_KEY)); // wirft bei falschem Passwort
    } catch (e) { wipeBytes(raw); throw e; }
    return { raw, kdfSalt: kdf.salt };
  },

  /** Speichert ausstehende Änderungen und vergisst Schlüssel und Klartext. */
  async lock() {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
      await persistNow();
    }
    await savePromise;
    key = null;
    kdf = null;
    state = null;
    emit();
  },

  async changePassword(oldPw, newPw) {
    const env = await kv.get(VAULT_KEY);
    await open(await deriveKey(oldPw, env.kdf), env); // prüft altes Passwort
    kdf = newKdf();
    key = await deriveKey(newPw, kdf);
    await persistNow();
    await kv.del(BIO_KEY); // passt nicht mehr zum neuen Schlüssel
  },

  async wipe() {
    clearTimeout(saveTimer);
    await kv.del(VAULT_KEY);
    await kv.del(BIO_KEY);
    key = null; kdf = null; state = null;
    emit();
  },

  subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },

  // ---------- Einstellungen ----------
  get settings() { return state.settings; },
  setSetting(name, value) { state.settings[name] = value; scheduleSave(); emit(); },

  // ---------- Datensätze ----------
  /** Alle nicht gelöschten Datensätze einer Sammlung, optional gefiltert. */
  all(col, pred) {
    const out = [];
    for (const rec of Object.values(state.data[col])) if (!rec.deleted && (!pred || pred(rec))) out.push(rec);
    return out;
  },

  /** Datensatz inkl. Tombstone (z. B. um gelöschte Standardvorlagen zu erkennen). */
  raw(col, id) { return state.data[col][id] ?? null; },

  get(col, id) {
    const rec = state.data[col][id];
    return rec && !rec.deleted ? rec : null;
  },

  /** Legt an oder aktualisiert (Felder werden übernommen). Gibt den gespeicherten Datensatz zurück. */
  put(col, rec) {
    if (!COLLECTIONS.includes(col)) throw new Error(`Unbekannte Sammlung ${col}`);
    const id = rec.id ?? uuid();
    const prev = state.data[col][id];
    const next = { ...(prev ?? {}), ...rec, id, updatedAt: Math.max(Date.now(), (prev?.updatedAt ?? 0) + 1), deleted: false };
    state.data[col][id] = next;
    scheduleSave();
    emit();
    return next;
  },

  /** Löscht per Tombstone (wichtig für späteren Sync). */
  remove(col, id) {
    const prev = state.data[col][id];
    if (!prev) return;
    state.data[col][id] = { id, updatedAt: Math.max(Date.now(), (prev.updatedAt ?? 0) + 1), deleted: true };
    scheduleSave();
    emit();
  },

  // ---------- Sicherung & Abgleich ----------
  /** Verschlüsselter Umschlag des aktuellen Stands (mit dem App-Passwort). */
  async exportEnvelope() {
    const meta = { deviceId: state.deviceId, deviceName: state.settings.deviceName || '', exportedAt: Date.now() };
    return seal(key, kdf, { ...state, meta });
  },

  /** Passt der Umschlag zum Schlüssel dieses Geräts (gleiches Passwort UND gleiches Salz)? */
  sameKey(env) {
    return env?.kdf?.salt === kdf.salt && env.kdf.iterations === kdf.iterations;
  },

  /**
   * Importiert eine Sicherung bzw. Wolke-Datei. Probiert zuerst den Schlüssel dieses Geräts,
   * sonst das angegebene Passwort.
   * @param {'merge'|'replace'} mode
   * @param {{since?: number, adoptKey?: boolean}} opts
   *   since: letzter Abgleich (für echte Konflikterkennung)
   *   adoptKey: Schlüssel der Datei für dieses Gerät übernehmen (danach gleiches Passwort/Salz auf beiden Geräten)
   */
  async importEnvelope(env, password, mode = 'merge', { since, adoptKey = false } = {}) {
    let incoming;
    let foreignKey = null;
    if (this.sameKey(env)) incoming = await open(key, env);
    else {
      if (!password) { const e = new Error('Passwort der Datei erforderlich'); e.code = 'NEED_PASSWORD'; throw e; }
      foreignKey = await deriveKey(password, env.kdf);
      incoming = await open(foreignKey, env);
    }
    const meta = incoming.meta ?? null;
    incoming = normalize(incoming);
    let result;
    if (mode === 'replace') {
      state.data = incoming.data;
      result = { replaced: true, conflicts: [], fromRemote: 0, keptLocal: 0 };
    } else {
      result = mergeData(state.data, incoming.data, { since });
      state.data = result.data;
    }
    if (adoptKey && foreignKey) { key = foreignKey; kdf = env.kdf; await kv.del(BIO_KEY); }
    await persistNow();
    emit();
    return { ...result, meta, keyAdopted: !!(adoptKey && foreignKey), keyDiffered: !!foreignKey };
  },

  /** Neues Gerät direkt aus einer Wolke-Datei/Sicherung einrichten (übernimmt Passwort und Daten). */
  async setupFromEnvelope(env, password) {
    const k = await deriveKey(password, env.kdf);
    const incoming = normalize(await open(k, env)); // wirft bei falschem Passwort
    await kv.del(BIO_KEY);
    const settings = { ...DEFAULT_SETTINGS };
    for (const [name, v] of Object.entries(incoming.settings)) if (!DEVICE_SETTINGS.includes(name) && name in DEFAULT_SETTINGS) settings[name] = v;
    key = k;
    kdf = env.kdf;
    state = { schema: 1, deviceId: uuid(), settings, data: incoming.data };
    state.settings.syncLastPullAt = Date.now();
    state.settings.syncLastPushAt = Date.now(); // Stand entspricht der Wolke-Datei
    state.settings.syncLastFile = incoming.meta ? { deviceName: incoming.meta.deviceName, exportedAt: incoming.meta.exportedAt } : null;
    await persistNow();
    navigator.storage?.persist?.().catch(() => {});
    emit();
  },

  /** Stand des Abgleichs auf diesem Gerät. */
  syncStatus() {
    const st = state.settings;
    return {
      deviceName: st.deviceName,
      lastPullAt: st.syncLastPullAt,
      lastPushAt: st.syncLastPushAt,
      lastFile: st.syncLastFile,
      remindDays: st.syncRemindDays,
      // Änderungen, die noch in keiner gesicherten Wolke-Datei stecken
      pending: changedSince(state.data, Math.max(st.syncLastPushAt ?? 0, 0)),
      hasData: COLLECTIONS.some((c) => Object.keys(state.data[c]).length > 0),
    };
  },

  markPulled(meta) {
    state.settings.syncLastPullAt = Date.now();
    state.settings.syncLastFile = meta ? { deviceName: meta.deviceName ?? '', exportedAt: meta.exportedAt ?? null } : null;
    scheduleSave();
    emit();
  },

  markPushed() {
    state.settings.syncLastPushAt = Date.now();
    scheduleSave();
    emit();
  },

  /** Nur für Tests/Diagnose: Anzahl Datensätze je Sammlung. */
  counts() {
    return Object.fromEntries(COLLECTIONS.map((c) => [c, this.all(c).length]));
  },
};
