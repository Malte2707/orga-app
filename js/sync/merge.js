// Zusammenführen zweier Datenstände: pro Datensatz gewinnt der neueste Zeitstempel (updatedAt).
// Gelöschte Datensätze bleiben als Tombstone (deleted: true) erhalten, damit Löschungen
// sich ebenfalls durchsetzen. Wird für Import (Stufe 1) und Abgleich (Stufe 4) verwendet.
//
// Konflikt = derselbe Datensatz wurde auf BEIDEN Seiten seit dem letzten Abgleich (`since`)
// unterschiedlich geändert. Er wird trotzdem automatisch aufgelöst (neuere Änderung gewinnt),
// aber dem Nutzer angezeigt. Ohne `since` (z. B. Backup-Import) zählt jede inhaltliche Abweichung.

export const COLLECTIONS = ['courses', 'students', 'notes', 'checklists', 'checklistEntries', 'templates', 'deadlines', 'calendars', 'absences', 'lessons', 'config'];

// Ehemaliges Notenmodul (bis v1.5): Noten kommen direkt in DiViS. Diese Daten werden beim Entsperren,
// Import und Abgleich verworfen – auch wenn ein Gerät mit alter Version sie noch in die Wolke-Datei schreibt.
export const RETIRED_COLLECTIONS = ['grades', 'termGrades'];
export const RETIRED_COURSE_FIELDS = ['categories', 'gradeScale', 'cumulative', 'currentTerm'];

export function hasRetired(data) {
  if (!data) return false;
  if (RETIRED_COLLECTIONS.some((c) => c in data)) return true;
  return Object.values(data.courses ?? {}).some((r) => RETIRED_COURSE_FIELDS.some((f) => f in r));
}

/** Kopie ohne Notendaten (Sammlungen und Kursfelder); `updatedAt` bleibt unverändert. */
export function stripRetired(data) {
  if (!hasRetired(data)) return data;
  const out = { ...data };
  for (const c of RETIRED_COLLECTIONS) delete out[c];
  out.courses = Object.fromEntries(Object.entries(data.courses ?? {}).map(([id, r]) => {
    if (!RETIRED_COURSE_FIELDS.some((f) => f in r)) return [id, r];
    const copy = { ...r };
    for (const f of RETIRED_COURSE_FIELDS) delete copy[f];
    return [id, copy];
  }));
  return out;
}

export function emptyData() {
  return Object.fromEntries(COLLECTIONS.map((c) => [c, {}]));
}

/** Stabile Serialisierung (Schlüssel sortiert), ohne updatedAt – für Inhaltsvergleiche. */
function canon(rec) {
  const walk = (v) => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).filter((k) => k !== 'updatedAt').sort().map((k) => [k, walk(v[k])]));
    return v;
  };
  return JSON.stringify(walk(rec));
}

/**
 * @param {object} local  Daten dieses Geräts ({courses: {id: rec}, …})
 * @param {object} remote Daten aus Datei/Server
 * @param {{since?: number}} [opts] Zeitpunkt des letzten Abgleichs dieses Geräts (ms)
 * @returns {{data: object, fromRemote: number, keptLocal: number,
 *            conflicts: {col: string, id: string, local: object, remote: object, winner: 'local'|'remote'}[]}}
 */
export function mergeData(local, remote, { since } = {}) {
  local = stripRetired(local);
  remote = stripRetired(remote);
  const data = emptyData();
  let fromRemote = 0;
  let keptLocal = 0;
  const conflicts = [];
  for (const col of new Set([...COLLECTIONS, ...Object.keys(local ?? {}), ...Object.keys(remote ?? {})])) {
    const l = local?.[col] ?? {};
    const r = remote?.[col] ?? {};
    data[col] = {};
    for (const id of new Set([...Object.keys(l), ...Object.keys(r)])) {
      const a = l[id];
      const b = r[id];
      if (a && !b) { data[col][id] = a; continue; }
      if (b && !a) { data[col][id] = b; fromRemote++; continue; }
      const ta = a.updatedAt ?? 0;
      const tb = b.updatedAt ?? 0;
      const ca = canon(a);
      const cb = canon(b);
      const same = ca === cb;
      // Gleicher Zeitstempel, anderer Inhalt: deterministisch entscheiden, damit alle Geräte gleich enden.
      const remoteWins = tb > ta || (tb === ta && !same && cb > ca);
      if (remoteWins) {
        data[col][id] = b;
        if (!same) fromRemote++;
      } else {
        data[col][id] = a;
        if (!same) keptLocal++;
      }
      if (!same && (since == null || (ta > since && tb > since))) {
        conflicts.push({ col, id, local: a, remote: b, winner: remoteWins ? 'remote' : 'local' });
      }
    }
  }
  return { data, fromRemote, keptLocal, conflicts };
}

/** Mögliche Dubletten nach dem Zusammenführen: gleiche Namen im selben Kurs (z. B. auf zwei Geräten getrennt angelegt). */
export function findDuplicateStudents(data) {
  const seen = new Map();
  const dups = [];
  for (const s of Object.values(data.students ?? {})) {
    if (s.deleted || s.archived) continue;
    const key = `${s.courseId}|${String(s.displayName).trim().toLowerCase()}`;
    if (seen.has(key)) dups.push({ courseId: s.courseId, displayName: s.displayName, ids: [seen.get(key), s.id] });
    else seen.set(key, s.id);
  }
  return dups;
}

/** Anzahl der Datensätze, die nach `ts` geändert wurden. */
export function changedSince(data, ts) {
  let n = 0;
  for (const col of Object.values(data ?? {})) for (const rec of Object.values(col)) if ((rec.updatedAt ?? 0) > (ts ?? 0)) n++;
  return n;
}
