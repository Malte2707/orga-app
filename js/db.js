// Minimaler Key-Value-Speicher auf IndexedDB. Es werden nur verschlüsselte Umschläge abgelegt.

const DB_NAME = 'orga-app';
const STORE = 'kv';
let dbPromise;

function openDb() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function tx(mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(req?.result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export const kv = {
  get: (key) => tx('readonly', (s) => s.get(key)),
  set: (key, val) => tx('readwrite', (s) => s.put(val, key)),
  del: (key) => tx('readwrite', (s) => s.delete(key)),
};
