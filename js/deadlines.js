// Fristen-Logik (ohne Oberfläche): Datumsrechnung, Schuljahresvorlage, ICS-Export.
//
// Deadline { id, title, date: 'YYYY-MM-DD', time?: 'HH:MM', leadDays: number[], courseId?, category, term?, done?, schoolYear }

import { currentSchoolYear } from './util.js';

export const CATEGORIES = {
  noten: 'Noteneintragung (DiViS)',
  konferenz: 'Konferenz',
  klausur: 'Klausur',
  termin: 'Termin',
};

export const DEFAULT_LEAD = [7, 2];

/** Standard-Schuljahresvorlage: nur Titel, Art und Vorlauf – die Daten trägt die Lehrkraft jedes Jahr neu ein. */
export const SCHOOL_YEAR_TEMPLATE = [
  { title: 'Noteneintragung Q1', category: 'noten', term: 1, leadDays: [7, 2] },
  { title: 'Noteneintragung Q2 (Halbjahr)', category: 'noten', term: 2, leadDays: [7, 2] },
  { title: 'Zeugniskonferenz Halbjahr', category: 'konferenz', leadDays: [7, 1] },
  { title: 'Zeugnisausgabe Halbjahr', category: 'termin', leadDays: [2] },
  { title: 'Noteneintragung Q3', category: 'noten', term: 3, leadDays: [7, 2] },
  { title: 'Noteneintragung Q4 (Schuljahresende)', category: 'noten', term: 4, leadDays: [7, 2] },
  { title: 'Zeugniskonferenz Schuljahresende', category: 'konferenz', leadDays: [7, 1] },
  { title: 'Zeugnisausgabe Schuljahresende', category: 'termin', leadDays: [2] },
];

const toUTC = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};

/** Ganze Tage von `fromISO` bis `toISO` (negativ = vorbei). */
export function daysBetween(fromISO, toISO) {
  return Math.round((toUTC(toISO) - toUTC(fromISO)) / 86_400_000);
}

export function addDays(iso, n) {
  const d = new Date(toUTC(iso) + n * 86_400_000);
  return d.toISOString().slice(0, 10);
}

/** Sonntag der Woche von `iso` (Woche Mo–So). */
export function endOfWeek(iso) {
  const wd = new Date(toUTC(iso)).getUTCDay(); // 0 = So
  return addDays(iso, wd === 0 ? 0 : 7 - wd);
}

export function relativeDay(days) {
  if (days === 0) return 'heute';
  if (days === 1) return 'morgen';
  if (days === -1) return 'gestern';
  if (days < 0) return `vor ${-days} Tagen`;
  return `in ${days} Tagen`;
}

export function weekdayDate(iso) {
  return new Date(toUTC(iso)).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });
}

/** "7, 2" → [7, 2] (absteigend, eindeutig, 0–365) */
export function parseLeadDays(input) {
  const vals = String(input ?? '').split(/[^\d]+/).filter(Boolean).map(Number).filter((n) => n >= 0 && n <= 365);
  return [...new Set(vals)].sort((a, b) => b - a);
}

/** Schuljahr zu einem Datum, z. B. 2027-03-01 → "2026/27". */
export function schoolYearOf(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return currentSchoolYear(new Date(y, m - 1, d));
}

/** Ist die Frist „aktuell“? (überfällig, innerhalb `horizon` Tagen oder im Vorlauf-Fenster) */
export function isRelevant(dl, today, horizon = 14) {
  if (dl.done) return false;
  const days = daysBetween(today, dl.date);
  const lead = Math.max(0, ...(dl.leadDays ?? []));
  return days < 0 || days <= Math.max(horizon, lead);
}

// ---------------- ICS (RFC 5545) ----------------
const pad = (n) => String(n).padStart(2, '0');

function icsEscape(s) {
  return String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

/** Zeilen auf 75 Oktette falten (UTF-8-sicher). */
function fold(line) {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out = [];
  let cur = '';
  let curLen = 0;
  for (const ch of line) {
    const len = enc.encode(ch).length;
    const limit = out.length ? 74 : 75; // Folgezeilen beginnen mit Leerzeichen
    if (curLen + len > limit) { out.push(cur); cur = ''; curLen = 0; }
    cur += ch;
    curLen += len;
  }
  out.push(cur);
  return out.join('\r\n ');
}

function duration(minutes) {
  const sign = minutes < 0 ? '-' : '';
  let m = Math.abs(minutes);
  const d = Math.floor(m / 1440); m -= d * 1440;
  const h = Math.floor(m / 60); m -= h * 60;
  let s = `${sign}P`;
  if (d) s += `${d}D`;
  if (h || m || !d) s += 'T';
  if (h) s += `${h}H`;
  if (m || (!h && !d)) s += `${m}M`;
  return s;
}

/** Alarm-Zeitpunkt relativ zum Beginn. Ganztägig: um 8:00 Uhr am Vorlauftag. */
export function alarmTrigger(lead, timed) {
  if (timed) return duration(lead === 0 ? -30 : -lead * 1440);
  return duration(-lead * 1440 + 8 * 60);
}

const stamp = (ms) => {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
};

/**
 * Baut eine .ics-Datei.
 * @param {object[]} deadlines
 * @param {(id: string) => string} courseName
 */
export function buildIcs(deadlines, courseName = () => '', now = Date.now()) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Orga-App//Fristen//DE',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Orga-Fristen',
  ];
  for (const dl of deadlines) {
    const cn = dl.courseId ? courseName(dl.courseId) : '';
    const summary = cn ? `${cn}: ${dl.title}` : dl.title;
    const date = dl.date.replaceAll('-', '');
    lines.push('BEGIN:VEVENT', `UID:${dl.id}@orga-app`, `DTSTAMP:${stamp(now)}`, `LAST-MODIFIED:${stamp(dl.updatedAt ?? now)}`);
    if (dl.time) {
      const [h, m] = dl.time.split(':').map(Number);
      const endH = Math.min(23, h + 1);
      lines.push(`DTSTART:${date}T${pad(h)}${pad(m)}00`, `DTEND:${date}T${pad(endH)}${pad(endH === h ? 59 : m)}00`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${date}`, `DTEND;VALUE=DATE:${addDays(dl.date, 1).replaceAll('-', '')}`);
    }
    lines.push(`SUMMARY:${icsEscape(summary)}`, `CATEGORIES:${icsEscape(CATEGORIES[dl.category] ?? 'Termin')}`, 'DESCRIPTION:Aus der Orga-App', 'TRANSP:TRANSPARENT');
    for (const lead of dl.done ? [] : dl.leadDays ?? []) { // erledigte Fristen ohne Alarm
      lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEscape(summary)}`, `TRIGGER:${alarmTrigger(lead, !!dl.time)}`, 'END:VALARM');
    }
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return `${lines.map(fold).join('\r\n')}\r\n`;
}
