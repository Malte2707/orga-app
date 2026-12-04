// Checklisten-Logik (ohne Oberfläche): Fortschritt, Beträge, Vorlagen, Text für Erinnerungen.
//
// Checklist      { id, courseId?, title, type: 'check'|'amount'|'todo', amountCents?, dueDate?, templateId?, archived? }
// ChecklistEntry { id, checklistId, studentId?, done, paidCents?, text?, dueDate?, pos? }
// Template       { id, title, builtin?, lists: [{ title, type, amountCents?, items?: string[] }] }
//
// Einträge pro Schüler*in haben die feste ID `${checklistId}:${studentId}` und werden erst angelegt,
// wenn etwas abgehakt/bezahlt wird. So entstehen beim Abgleich zweier Geräte keine Dubletten,
// und später hinzugefügte Schüler*innen erscheinen automatisch.

import { fmtDate } from './util.js';

export const TYPES = {
  check: 'Abhaken pro Schüler*in',
  amount: 'Betrag pro Schüler*in',
  todo: 'To-do-Liste',
};

export const entryId = (checklistId, studentId) => `${checklistId}:${studentId}`;

/** "12,50" / "12.5" / "12 €" → 1250 Cent; ungültig → null */
export function parseEuro(input) {
  const s = String(input ?? '').replace(/[€\s]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  if (!s) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}

export function fmtEuro(cents) {
  return ((cents ?? 0) / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
}

/** Eingabewert für ein Betragsfeld (ohne Währungszeichen). */
export function euroInput(cents) {
  return cents == null ? '' : (cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false });
}

/**
 * Fortschritt einer Checkliste.
 * @param {object} list
 * @param {object[]} students aktive Schüler*innen des Kurses (bei check/amount)
 * @param {object[]} entries alle Einträge dieser Liste
 */
export function progress(list, students, entries) {
  if (list.type === 'todo') {
    const total = entries.length;
    const done = entries.filter((e) => e.done).length;
    return { done, total, open: total - done, complete: total > 0 && done === total };
  }
  const byStudent = new Map(entries.map((e) => [e.studentId, e]));
  if (list.type === 'amount') {
    const due = list.amountCents ?? 0;
    let paidCents = 0;
    let done = 0;
    for (const s of students) {
      const paid = byStudent.get(s.id)?.paidCents ?? 0;
      paidCents += paid;
      if (paid >= due) done++;
    }
    const total = students.length;
    const dueTotal = due * total;
    return { done, total, open: total - done, complete: total > 0 && done === total, paidCents, dueTotal, outstandingCents: Math.max(0, dueTotal - paidCents) };
  }
  const done = students.filter((s) => byStudent.get(s.id)?.done).length;
  const total = students.length;
  return { done, total, open: total - done, complete: total > 0 && done === total };
}

/** Status eines Betrags für eine Person. */
export function paidState(list, entry) {
  const paid = entry?.paidCents ?? 0;
  const due = list.amountCents ?? 0;
  if (paid >= due) return 'paid';
  if (paid > 0) return 'partial';
  return 'open';
}

/** Kurzer Text für die Erinnerungen-App – ohne Namen von Schüler*innen. */
export function reminderText({ list, course, p, item }) {
  const prefix = course ? `${course.name}: ` : '';
  if (item) return `${prefix}${item.text}`;
  if (list.type === 'amount') return `${prefix}${list.title} – ${p.open} ${p.open === 1 ? 'Betrag' : 'Beträge'} offen (${fmtEuro(p.outstandingCents)})`;
  if (list.type === 'todo') return `${prefix}${list.title} – ${p.open} ${p.open === 1 ? 'To-do' : 'To-dos'} offen`;
  return `${prefix}${list.title} – ${p.open} von ${p.total} offen`;
}

/**
 * Eingabetext für den Kurzbefehl: Zeile 1 Titel, Zeile 2 Fälligkeit (TT.MM.JJJJ) oder „ohne Datum“.
 * Immer zwei Zeilen, damit „Letztes Objekt“ im Kurzbefehl nie den Titel als Datum deutet.
 */
export function shortcutPayload(title, dueDate) {
  return `${String(title).replace(/\s*\n\s*/g, ' ')}\n${dueDate ? fmtDate(dueDate) : 'ohne Datum'}`;
}

export function shortcutUrl(text, name = 'OrgaApp-Erinnerung') {
  return `shortcuts://run-shortcut?name=${encodeURIComponent(name)}&input=text&text=${encodeURIComponent(text)}`;
}

/**
 * Prüft, ob ein Text Vornamen von Schüler*innen enthält.
 * @param {string} text
 * @param {string[]} displayNames z. B. ["Anna M.", "Ben"]
 * @returns {string[]} gefundene Namen
 */
export function findStudentNames(text, displayNames) {
  const hits = new Set();
  const norm = ` ${String(text).toLowerCase()} `;
  for (const dn of displayNames) {
    for (const part of String(dn).split(/\s+/)) {
      const w = part.replace(/\.$/, '').toLowerCase();
      if (w.length < 3) continue; // Initialen und sehr kurze Namen nicht prüfen
      const re = new RegExp(`(^|[^\\p{L}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}])`, 'u');
      if (re.test(norm)) hits.add(part.replace(/\.$/, ''));
    }
  }
  return [...hits];
}

/** Standardvorlagen mit festen IDs (so entstehen beim Abgleich keine Dubletten). */
export const BUILTIN_TEMPLATES = [
  {
    id: 'tpl-klausur',
    title: 'Vor jeder Klausur',
    builtin: true,
    lists: [
      {
        title: 'Klausur vorbereiten', type: 'todo',
        items: ['Aufgaben und Material erstellen', 'Erwartungshorizont / Bewertungsraster', 'Nachschreibtermin klären', 'Kopien anfertigen', 'Korrektur abschließen', 'Noten eintragen', 'Klausur zurückgeben und besprechen'],
      },
      { title: 'Klausur unterschrieben zurück', type: 'check' },
    ],
  },
  {
    id: 'tpl-schuljahr',
    title: 'Schuljahresbeginn',
    builtin: true,
    lists: [
      {
        title: 'Schuljahresstart', type: 'todo',
        items: ['Kursliste aktualisieren', 'Kategorien und Gewichtung festlegen', 'Bewertungskriterien transparent machen', 'Klausurtermine eintragen', 'Elternabend vorbereiten'],
      },
      { title: 'Einverständnis Foto/Medien', type: 'check' },
    ],
  },
  {
    id: 'tpl-fahrt',
    title: 'Klassenfahrt',
    builtin: true,
    lists: [
      { title: 'Kosten Klassenfahrt', type: 'amount', amountCents: 0 },
      { title: 'Einverständniserklärung', type: 'check' },
      { title: 'Notfallbogen abgegeben', type: 'check' },
      {
        title: 'Klassenfahrt organisieren', type: 'todo',
        items: ['Genehmigung Schulleitung', 'Unterkunft buchen', 'Anreise buchen', 'Elternabend', 'Programm planen', 'Abrechnung erstellen'],
      },
    ],
  },
];
