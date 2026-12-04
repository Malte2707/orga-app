// Fehlzeiten (ohne Oberfläche).
//
// Absence { id: `${courseId}:${studentId}:${date}`, courseId, studentId, date, kind: 'absent'|'late',
//           lessons: number (Fehlstunden), minutes: number (Verspätung), excused: null|true|false }
// excused: null = Entschuldigung offen, true = entschuldigt, false = unentschuldigt.
// Bewusst ohne Freitext: keine Gründe oder Gesundheitsangaben speichern.

import { currentSchoolYear } from './util.js';

/** Fester Schlüssel: dieselbe Person am selben Tag im selben Kurs ergibt auf allen Geräten denselben Datensatz. */
export const absenceId = (courseId, studentId, date) => `${courseId}:${studentId}:${date}`;

export const EXCUSE = { open: null, yes: true, no: false };
export const excuseLabel = (v) => (v === true ? 'entschuldigt' : v === false ? 'unentschuldigt' : 'offen');

/** Schuljahr und Halbjahr eines Datums (1. Halbjahr: August–Januar). */
export function halfYearOf(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return { schoolYear: currentSchoolYear(new Date(y, m - 1, d)), half: m >= 8 || m === 1 ? 1 : 2 };
}

/**
 * Zeitraum für Auswertungen.
 * @param {'hj'|'sj'|'hj1'|'hj2'} kind hj = aktuelles Halbjahr, sj = ganzes Schuljahr
 */
export function periodRange(kind, today) {
  const { schoolYear, half } = halfYearOf(today);
  const y = Number(schoolYear.slice(0, 4));
  const h1 = { from: `${y}-08-01`, to: `${y + 1}-01-31`, label: `1. Halbjahr ${schoolYear}` };
  const h2 = { from: `${y + 1}-02-01`, to: `${y + 1}-07-31`, label: `2. Halbjahr ${schoolYear}` };
  if (kind === 'sj') return { from: h1.from, to: h2.to, label: `Schuljahr ${schoolYear}` };
  if (kind === 'hj1') return h1;
  if (kind === 'hj2') return h2;
  return half === 1 ? h1 : h2;
}

/** Summen über Fehlzeiten-Datensätze. */
export function summarize(list) {
  const s = { lessons: 0, unexcused: 0, open: 0, excused: 0, days: 0, late: 0, lateMinutes: 0 };
  for (const a of list) {
    if (a.kind === 'late') {
      s.late++;
      s.lateMinutes += Number(a.minutes) || 0;
      continue;
    }
    const n = Number(a.lessons) || 0;
    s.days++;
    s.lessons += n;
    if (a.excused === true) s.excused += n;
    else if (a.excused === false) s.unexcused += n;
    else s.open += n;
  }
  return s;
}

/** Offene Entschuldigungen, älteste zuerst. */
export function openExcuses(list) {
  return list.filter((a) => a.kind === 'absent' && a.excused == null).sort((a, b) => a.date.localeCompare(b.date));
}
