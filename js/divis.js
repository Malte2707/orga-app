// DiViS-Checkliste (ohne Oberfläche).
//
// Noten werden nicht in der App gespeichert, sondern direkt in DiViS eingetragen. Die App merkt sich nur,
// OB die Noten eines Kurses für ein Quartal eingetragen sind: je Kurs und Schuljahr eine To-do-Liste
// „Noten in DiViS eingetragen (Q1–Q4)“ mit vier Einträgen. Deren Fälligkeit kommt aus den Fristen der
// Art „Noteneintragung“ mit passendem Quartal (eigene Frist des Kurses vor allgemeiner Frist).
//
// Feste IDs: so legen zwei Geräte unabhängig voneinander denselben Datensatz an (keine Dubletten beim Abgleich).
//   Liste   divis-<kursId>-<JJJJ-JJ>      { type: 'todo', courseId, divis: true, schoolYear }
//   Eintrag <listeId>-q<1–4>              { checklistId, text, done, pos, dueDate, divisTerm }

import { schoolYearOf } from './deadlines.js';

export const TERMS = [1, 2, 3, 4];
export const DIVIS_LIST_TITLE = 'Noten in DiViS eingetragen (Q1–Q4)';
export const TERM_LABEL = { 1: 'Q1', 2: 'Q2 (Halbjahr)', 3: 'Q3', 4: 'Q4 (Schuljahresende)' };

export const divisListId = (courseId, schoolYear) => `divis-${courseId}-${String(schoolYear).replace(/\W+/g, '-')}`;
export const divisEntryId = (listId, term) => `${listId}-q${term}`;
export const divisEntryText = (term) => `${TERM_LABEL[term]} in DiViS eingetragen`;

const yearOf = (d) => d.schoolYear || (d.date ? schoolYearOf(d.date) : null);

/** Passende Frist „Noteneintragung“ für Kurs und Quartal: eigene Kursfrist vor allgemeiner, sonst die früheste. */
export function divisDeadline(course, term, deadlines) {
  const hits = deadlines.filter((d) => !d.deleted && d.category === 'noten' && Number(d.term) === term
    && yearOf(d) === course.schoolYear && (!d.courseId || d.courseId === course.id));
  hits.sort((a, b) => (a.courseId ? 0 : 1) - (b.courseId ? 0 : 1) || a.date.localeCompare(b.date));
  return hits[0] ?? null;
}

/** Für welche Kurse gilt eine Noteneintragungs-Frist? */
export function coursesForDeadline(d, courses) {
  return courses.filter((c) => !c.archived && (d.courseId ? c.id === d.courseId : c.schoolYear === yearOf(d)));
}

/**
 * Was muss angelegt bzw. aktualisiert werden, damit jeder aktive Kurs seine DiViS-Liste hat
 * und die Fälligkeiten zu den Fristen passen? Idempotent: liefert [] wenn alles stimmt.
 * Gelöschte Listen/Einträge (Tombstones) werden respektiert und nicht neu angelegt.
 * Ohne passende Frist bleibt eine von Hand gesetzte Fälligkeit stehen.
 * @param {object[]} courses
 * @param {object[]} deadlines
 * @param {(col: string, id: string) => object|null} raw Datensatz inkl. Tombstone
 * @returns {{col: string, rec: object}[]}
 */
export function divisPlan(courses, deadlines, raw) {
  const out = [];
  for (const c of courses) {
    if (c.archived || !c.schoolYear) continue;
    const listId = divisListId(c.id, c.schoolYear);
    const list = raw('checklists', listId);
    if (list?.deleted) continue;
    if (!list) {
      out.push({ col: 'checklists', rec: { id: listId, title: DIVIS_LIST_TITLE, type: 'todo', courseId: c.id, divis: true, schoolYear: c.schoolYear, dueDate: null, archived: false } });
    }
    for (const term of TERMS) {
      const id = divisEntryId(listId, term);
      const e = raw('checklistEntries', id);
      if (e?.deleted) continue;
      const due = divisDeadline(c, term, deadlines)?.date ?? null;
      if (!e) out.push({ col: 'checklistEntries', rec: { id, checklistId: listId, text: divisEntryText(term), done: false, pos: term, dueDate: due, divisTerm: term } });
      else if (due && e.dueDate !== due) out.push({ col: 'checklistEntries', rec: { id, dueDate: due } });
    }
  }
  return out;
}

/**
 * Soll eine Frist nach dem Abhaken als erledigt gelten? Erledigt, wenn alle betroffenen Kurse
 * das Quartal abgehakt haben; wieder offen, sobald einer fehlt.
 * @param {object} d Frist (Art „noten“)
 * @param {object[]} courses
 * @param {(courseId: string) => boolean} isDone Ist das Quartal dieses Kurses abgehakt?
 */
export function deadlineComplete(d, courses, isDone) {
  const affected = coursesForDeadline(d, courses);
  return affected.length > 0 && affected.every((c) => isDone(c.id));
}
