// Stundenplan (ohne Oberfläche): Stundenraster, A/B-Wochen, Stunden eines Tages.
//
// Lesson (Sammlung 'lessons') { id, weekday: 1–5 (Mo–Fr), period: 1…n, courseId?, title?, room?, week: ''|'A'|'B' }
// Konfiguration (Sammlung 'config', id 'timetable'):
//   { periods: [{start:'08:00', end:'08:45'}, …], abWeeks: boolean, aWeekRef: 'YYYY-MM-DD' (Montag einer A-Woche) }

import { addDays, daysBetween } from './deadlines.js';

export const CONFIG_ID = 'timetable';
export const WEEKDAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag'];
export const WEEKDAYS_SHORT = ['Mo', 'Di', 'Mi', 'Do', 'Fr'];

export const DEFAULT_PERIODS = [
  ['08:00', '08:45'], ['08:50', '09:35'], ['09:55', '10:40'], ['10:45', '11:30'],
  ['11:50', '12:35'], ['12:40', '13:25'], ['13:45', '14:30'], ['14:30', '15:15'],
].map(([start, end]) => ({ start, end }));

export function defaultConfig() {
  return { periods: DEFAULT_PERIODS, abWeeks: false, aWeekRef: null };
}

/** ISO-Wochentag: 1 = Montag … 7 = Sonntag */
export function isoWeekday(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return ((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7) + 1;
}

export const mondayOf = (iso) => addDays(iso, 1 - isoWeekday(iso));

/** 'A' | 'B' | '' (ohne A/B-Wochen) */
export function weekType(iso, config) {
  if (!config?.abWeeks || !config.aWeekRef) return '';
  const weeks = Math.round(daysBetween(mondayOf(config.aWeekRef), mondayOf(iso)) / 7);
  return ((weeks % 2) + 2) % 2 === 0 ? 'A' : 'B';
}

/** Montag der A-Woche so setzen, dass die Woche von `iso` den Typ `type` hat. */
export function aWeekRefFor(iso, type) {
  const mon = mondayOf(iso);
  return type === 'A' ? mon : addDays(mon, -7);
}

/** "08:00-08:45" bzw. "8.00 – 8.45" je Zeile → Stundenraster; wirft bei Fehlern. */
export function parsePeriods(text) {
  const norm = (t) => {
    const m = /^(\d{1,2})[:.](\d{2})$/.exec(t.trim());
    if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
    return `${m[1].padStart(2, '0')}:${m[2]}`;
  };
  const lines = String(text).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) throw new Error('Bitte mindestens eine Stunde angeben.');
  if (lines.length > 14) throw new Error('Höchstens 14 Stunden.');
  return lines.map((l, i) => {
    const parts = l.replace(/^\d+\s*[.)]\s+/, '').split(/\s*[-–—]\s*|\s+bis\s+/);
    const start = norm(parts[0] ?? '');
    const end = norm(parts[1] ?? '');
    if (!start || !end || end <= start) throw new Error(`Zeile ${i + 1}: bitte im Format 08:00-08:45.`);
    return { start, end };
  });
}

export const periodsText = (periods) => periods.map((p) => `${p.start}-${p.end}`).join('\n');

/** Stunden eines Tages (passend zur A/B-Woche), nach Stunde sortiert. */
export function lessonsOn(iso, lessons, config) {
  const wd = isoWeekday(iso);
  if (wd > 5) return [];
  const wt = weekType(iso, config);
  return lessons.filter((l) => l.weekday === wd && (!l.week || !wt || l.week === wt)).sort((a, b) => a.period - b.period);
}

/** Aufeinanderfolgende Stunden desselben Kurses (Doppelstunden) zusammenfassen. */
export function groupBlocks(dayLessons) {
  const out = [];
  for (const l of dayLessons) {
    const prev = out.at(-1);
    const same = prev && prev.to === l.period - 1 && (prev.courseId ?? '') === (l.courseId ?? '') && (prev.title ?? '') === (l.title ?? '') && (prev.room ?? '') === (l.room ?? '');
    if (same) prev.to = l.period;
    else out.push({ from: l.period, to: l.period, courseId: l.courseId ?? null, title: l.title ?? '', room: l.room ?? '', id: l.id });
  }
  return out;
}

/** Zahl der Stunden eines Kurses an einem Tag (Vorschlag für Fehlstunden). */
export function lessonCount(courseId, iso, lessons, config) {
  return lessonsOn(iso, lessons, config).filter((l) => l.courseId === courseId).length;
}

/** Ferien/freie Tage laut Schulkalender (ganztägige Termine mit passendem Titel). */
export const HOLIDAY_RE = /ferien|feiertag|unterrichtsfrei|schulfrei|brückentag|bewegliche[rn]? (ferien)?tag/i;
