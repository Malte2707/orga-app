// Lesender ICS-Import (RFC 5545) für Schulkalender: Parser, Zeitzonen, Wiederholungen (RRULE).
//
// Gespeichertes Ereignis (kompakt):
// { uid, title, loc?, date: 'YYYY-MM-DD', time: 'HH:MM'|null, endDate (inklusive), endTime|null,
//   allDay, rrule?, exdates?: string[], rid?: 'YYYY-MM-DD' (RECURRENCE-ID = geänderter Einzeltermin) }

import { addDays, daysBetween } from './deadlines.js';

const pad = (n) => String(n).padStart(2, '0');
const WD = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

// ---------------- Parser ----------------

function unescapeText(v) {
  return v.replace(/\\([\\;,nN])/g, (_, c) => (c === 'n' || c === 'N' ? '\n' : c));
}

/** "DTSTART;TZID=Europe/Berlin:20261204T080000" → { name, params, value } */
export function parseLine(line) {
  let i = 0;
  let quoted = false;
  let nameEnd = -1;
  for (; i < line.length; i++) {
    const c = line[i];
    if (c === '"') quoted = !quoted;
    else if (!quoted && (c === ';' || c === ':') && nameEnd < 0) nameEnd = i;
    if (!quoted && c === ':') break;
  }
  if (i >= line.length) return null;
  const head = line.slice(0, i);
  const value = line.slice(i + 1);
  const parts = [];
  let cur = '';
  quoted = false;
  for (const c of head) {
    if (c === '"') { quoted = !quoted; continue; }
    if (c === ';' && !quoted) { parts.push(cur); cur = ''; } else cur += c;
  }
  parts.push(cur);
  const params = {};
  for (const p of parts.slice(1)) {
    const eq = p.indexOf('=');
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1);
  }
  return { name: parts[0].toUpperCase(), params, value };
}

const LOCAL_TZ = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return null; } })();

/** Versatz (ms) der Zeitzone `tz` zum Zeitpunkt `ms`. */
function tzOffset(ms, tz) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - ms;
}

function localParts(ms) {
  const d = new Date(ms);
  return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` };
}

/**
 * Datum/Zeit aus ICS in Ortszeit dieses Geräts.
 * UTC („Z“) und fremde TZID werden umgerechnet; ohne bzw. mit unbekannter TZID gilt die Uhrzeit wie geschrieben.
 */
export function parseIcsDate(value, params = {}) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(String(value).trim());
  if (!m) return null;
  const [, y, mo, d, h, mi, s, z] = m;
  const date = `${y}-${mo}-${d}`;
  if (params.VALUE === 'DATE' || h == null) return { date, time: null };
  const wall = Date.UTC(+y, +mo - 1, +d, +h, +mi, +(s ?? 0));
  if (z) return localParts(wall);
  const tz = params.TZID?.replace(/^\/+/, '');
  if (tz && tz !== LOCAL_TZ) {
    try {
      let t = wall - tzOffset(wall, tz);
      t = wall - tzOffset(t, tz); // Korrektur an Umstellungstagen
      return localParts(t);
    } catch { /* unbekannte Zeitzone (z. B. Windows-Namen): wie geschrieben */ }
  }
  return { date, time: `${h}:${mi}` };
}

/** "P1DT2H30M" / "PT45M" / "P1W" → Minuten */
function parseDuration(v) {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(String(v).trim());
  if (!m) return 0;
  const [, sign, w, d, h, mi] = m;
  const total = ((+w || 0) * 7 + (+d || 0)) * 1440 + (+h || 0) * 60 + (+mi || 0);
  return sign === '-' ? -total : total;
}

function addMinutes(date, time, minutes) {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const t = new Date(Date.UTC(y, mo - 1, d, h, mi) + minutes * 60_000);
  return { date: t.toISOString().slice(0, 10), time: `${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}` };
}

/**
 * Liest eine .ics-Datei.
 * @returns {{ name: string, events: object[], skipped: number }}
 */
export function parseIcs(text) {
  const lines = String(text).replace(/^﻿/, '').replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r?\n/);
  if (!lines.some((l) => /^BEGIN:VCALENDAR/i.test(l))) throw new Error('Keine Kalenderdatei (BEGIN:VCALENDAR fehlt).');
  const stack = [];
  let name = '';
  let ev = null;
  let skipped = 0;
  const events = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    const p = parseLine(line);
    if (!p) continue;
    if (p.name === 'BEGIN') {
      stack.push(p.value.toUpperCase());
      if (stack.at(-1) === 'VEVENT' && stack.length === 2) ev = { exdates: [] };
      continue;
    }
    if (p.name === 'END') {
      const done = stack.pop();
      if (done === 'VEVENT' && ev) {
        const out = finishEvent(ev);
        if (out) events.push(out); else skipped++;
        ev = null;
      }
      continue;
    }
    const top = stack.at(-1);
    if (top === 'VCALENDAR' && p.name === 'X-WR-CALNAME') name = unescapeText(p.value).trim();
    if (top !== 'VEVENT' || !ev) continue; // VALARM u. a. ignorieren
    switch (p.name) {
      case 'UID': ev.uid = p.value.trim(); break;
      case 'SUMMARY': ev.title = unescapeText(p.value).trim(); break;
      case 'LOCATION': ev.loc = unescapeText(p.value).trim(); break;
      case 'DTSTART': ev.start = parseIcsDate(p.value, p.params); break;
      case 'DTEND': ev.end = parseIcsDate(p.value, p.params); break;
      case 'DURATION': ev.duration = parseDuration(p.value); break;
      case 'RRULE': ev.rrule = p.value.trim(); break;
      case 'EXDATE':
        for (const v of p.value.split(',')) { const d = parseIcsDate(v, p.params); if (d) ev.exdates.push(d.date); }
        break;
      case 'RECURRENCE-ID': ev.rid = parseIcsDate(p.value, p.params)?.date; break;
      case 'STATUS': ev.status = p.value.trim().toUpperCase(); break;
      default: break;
    }
  }
  return { name, events, skipped };
}

function finishEvent(ev) {
  if (!ev.start || ev.status === 'CANCELLED') return null;
  const allDay = ev.start.time == null;
  let endDate;
  let endTime = null;
  if (allDay) {
    // DTEND ist bei ganztägigen Terminen exklusiv
    const endEx = ev.end?.date ?? (ev.duration ? addDays(ev.start.date, Math.max(1, Math.round(ev.duration / 1440))) : addDays(ev.start.date, 1));
    endDate = daysBetween(ev.start.date, endEx) >= 1 ? addDays(endEx, -1) : ev.start.date;
  } else {
    const end = ev.end?.time != null ? ev.end : addMinutes(ev.start.date, ev.start.time, ev.duration ?? 0);
    endDate = end.date;
    endTime = end.time;
    if (endTime === '00:00' && daysBetween(ev.start.date, endDate) >= 1) endDate = addDays(endDate, -1); // endet um Mitternacht
    if (daysBetween(ev.start.date, endDate) < 0) endDate = ev.start.date;
  }
  const out = {
    uid: ev.uid || `${ev.start.date}-${ev.title ?? ''}`,
    title: ev.title || '(ohne Titel)',
    date: ev.start.date,
    time: ev.start.time,
    endDate,
    endTime,
    allDay,
  };
  if (ev.loc) out.loc = ev.loc;
  if (ev.rrule && !ev.rid) out.rrule = ev.rrule;
  if (ev.exdates.length) out.exdates = [...new Set(ev.exdates)];
  if (ev.rid) out.rid = ev.rid;
  return out;
}

/** Wirft vergangene Einzeltermine heraus (spart Platz im Tresor). */
export function pruneEvents(events, today, keepDays = 60) {
  const cutoff = addDays(today, -keepDays);
  return events.filter((e) => e.rrule || e.endDate >= cutoff);
}

// ---------------- Wiederholungen ----------------

const toUTC = (iso) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const weekday = (iso) => new Date(toUTC(iso)).getUTCDay();
const isoOf = (y, m, d) => { // m 0-basiert; ungültige Tage (31.02.) → null
  const t = new Date(Date.UTC(y, m, d));
  return t.getUTCMonth() === ((m % 12) + 12) % 12 ? t.toISOString().slice(0, 10) : null;
};

export function parseRrule(s) {
  const r = Object.fromEntries(String(s).split(';').filter(Boolean).map((kv) => { const [k, v = ''] = kv.split('='); return [k.toUpperCase(), v]; }));
  return r;
}

const SUPPORTED = {
  DAILY: ['FREQ', 'INTERVAL', 'COUNT', 'UNTIL', 'WKST'],
  WEEKLY: ['FREQ', 'INTERVAL', 'COUNT', 'UNTIL', 'WKST', 'BYDAY'],
  MONTHLY: ['FREQ', 'INTERVAL', 'COUNT', 'UNTIL', 'WKST', 'BYDAY', 'BYMONTHDAY'],
  YEARLY: ['FREQ', 'INTERVAL', 'COUNT', 'UNTIL', 'WKST'],
};

/** Kann die Regel ausgewertet werden? (sonst wird nur der erste Termin gezeigt) */
export function rruleSupported(s) {
  const r = parseRrule(s);
  const keys = SUPPORTED[r.FREQ];
  if (!keys || !Object.keys(r).every((k) => keys.includes(k))) return false;
  if (r.BYDAY && r.FREQ === 'WEEKLY' && /\d/.test(r.BYDAY)) return false;
  return true;
}

/** Tage n-ter Wochentag im Monat, z. B. "2MO", "-1FR", "TU" (alle Dienstage). */
function monthByDay(y, m, spec) {
  const mm = /^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/.exec(spec);
  if (!mm) return [];
  const wd = WD[mm[2]];
  const all = [];
  for (let d = 1; d <= 31; d++) {
    const iso = isoOf(y, m, d);
    if (iso && weekday(iso) === wd) all.push(iso);
  }
  if (!mm[1]) return all;
  const n = Number(mm[1]);
  const hit = n > 0 ? all[n - 1] : all[all.length + n];
  return hit ? [hit] : [];
}

/**
 * Startdaten aller Wiederholungen ab `start` bis höchstens `until` (inklusive).
 * Berücksichtigt INTERVAL, COUNT, UNTIL, BYDAY (wöchentlich/monatlich), BYMONTHDAY.
 */
export function occurrenceDates(start, rruleStr, until, maxPeriods = 3000) {
  if (!rruleStr || !rruleSupported(rruleStr)) return [start];
  const r = parseRrule(rruleStr);
  const interval = Math.max(1, Number(r.INTERVAL) || 1);
  const count = r.COUNT ? Number(r.COUNT) : Infinity;
  const ruleUntil = r.UNTIL ? parseIcsDate(r.UNTIL, {})?.date : null;
  const end = ruleUntil && ruleUntil < until ? ruleUntil : until;
  const [y0, m0, d0] = start.split('-').map(Number);
  const out = [];
  let n = 0;
  for (let k = 0; k < maxPeriods; k++) {
    let cands;
    if (r.FREQ === 'DAILY') cands = [addDays(start, k * interval)];
    else if (r.FREQ === 'WEEKLY') {
      if (!r.BYDAY) cands = [addDays(start, k * 7 * interval)];
      else {
        const wkst = WD[r.WKST] ?? 1;
        const weekStart = addDays(start, -((weekday(start) - wkst + 7) % 7) + k * 7 * interval);
        cands = r.BYDAY.split(',').map((c) => addDays(weekStart, (WD[c] - wkst + 7) % 7)).sort();
      }
    } else if (r.FREQ === 'MONTHLY') {
      const mi = m0 - 1 + k * interval;
      const y = y0 + Math.floor(mi / 12);
      const m = ((mi % 12) + 12) % 12;
      const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      if (r.BYMONTHDAY) cands = r.BYMONTHDAY.split(',').map((d) => { const n2 = Number(d); return isoOf(y, m, n2 > 0 ? n2 : last + n2 + 1); });
      else if (r.BYDAY) cands = r.BYDAY.split(',').flatMap((s) => monthByDay(y, m, s));
      else cands = [isoOf(y, m, d0)];
      cands = [...new Set(cands.filter(Boolean))].sort();
    } else cands = [isoOf(y0 + k * interval, m0 - 1, d0)].filter(Boolean); // YEARLY
    if (!cands.length) continue;
    if (cands[0] > end) break;
    for (const c of cands) {
      if (c < start) continue;
      if (c > end || n >= count) return out;
      out.push(c);
      n++;
    }
    if (n >= count) break;
  }
  return out;
}

/**
 * Konkrete Termine, die den Zeitraum [from, to] berühren (inklusive), sortiert.
 * @param {object[]} events gespeicherte Ereignisse (siehe oben)
 */
export function expandEvents(events, from, to) {
  const overridden = new Set(events.filter((e) => e.rid).map((e) => `${e.uid}|${e.rid}`));
  const out = [];
  for (const e of events) {
    const span = Math.max(0, daysBetween(e.date, e.endDate));
    const starts = e.rrule ? occurrenceDates(e.date, e.rrule, to) : [e.date];
    for (const s of starts) {
      if (e.rrule && (e.exdates?.includes(s) || overridden.has(`${e.uid}|${s}`))) continue;
      const endDate = addDays(s, span);
      if (endDate < from || s > to) continue;
      out.push({ uid: e.uid, title: e.title, loc: e.loc ?? '', date: s, endDate, time: e.time, endTime: e.endTime, allDay: e.allDay });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || Number(!a.allDay) - Number(!b.allDay) || (a.time ?? '').localeCompare(b.time ?? '') || a.title.localeCompare(b.title, 'de'));
}

/** webcal:// → https:// ; nur http(s) erlaubt. */
export function normalizeCalendarUrl(input) {
  const s = String(input ?? '').trim().replace(/^webcals?:\/\//i, 'https://');
  try {
    const u = new URL(s);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch { return null; }
}
