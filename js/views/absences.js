// Fehlzeiten: Anwesenheit je Stunde erfassen (Kurs-Reiter), Übersicht, offene Entschuldigungen.
import { store } from '../store.js';
import { html, todayISO, fmtDate, byName } from '../util.js';
import { absenceId, periodRange, summarize, openExcuses } from '../absences.js';
import { weekdayDate } from '../deadlines.js';
import { lessonCount, CONFIG_ID, defaultConfig } from '../timetable.js';

export const timetableConfig = () => ({ ...defaultConfig(), ...(store.get('config', CONFIG_ID) ?? {}) });
const PERIODS = [['hj', 'Aktuelles Halbjahr'], ['hj1', '1. Halbjahr'], ['hj2', '2. Halbjahr'], ['sj', 'Schuljahr']];

/** Vorschlag für die Zahl der Fehlstunden: laut Stundenplan, sonst 1. */
export function defaultLessons(courseId, date) {
  return lessonCount(courseId, date, store.all('lessons'), timetableConfig()) || 1;
}

export function excuseSelect(a, attrs = '') {
  const v = a.excused === true ? 'yes' : a.excused === false ? 'no' : 'open';
  return html`<select data-change="absExcuse" data-aid="${a.id}" aria-label="Entschuldigung" class="excuse-${v}" ${attrs}>
    ${[['open', 'Entschuldigung offen'], ['yes', 'entschuldigt'], ['no', 'unentschuldigt']].map(([k, l]) => html`<option value="${k}" ${k === v ? 'selected' : ''}>${l}</option>`)}
  </select>`;
}

/** Aktionen, die in Kurs- und Schüler*innen-Ansicht gleich sind. */
export const absenceActions = {
  absExcuse(el) { store.put('absences', { id: el.dataset.aid, excused: { yes: true, no: false }[el.value] ?? null }); },
  absLessons(el) { store.put('absences', { id: el.dataset.aid, lessons: Math.max(1, Math.min(12, Number(el.value) || 1)) }); },
  absMinutes(el) { store.put('absences', { id: el.dataset.aid, minutes: Math.max(1, Math.min(240, Number(el.value) || 1)) }); },
  absQuick(el) { store.put('absences', { id: el.dataset.aid, excused: el.dataset.v === 'yes' }); },
  absDelete(el) { store.remove('absences', el.dataset.aid); },
};

function statusOf(a) { return !a ? 'present' : a.kind === 'late' ? 'late' : 'absent'; }

function lessonsSelect(a) {
  return html`<select data-change="absLessons" data-aid="${a.id}" aria-label="Fehlstunden">
    ${Array.from({ length: 10 }, (_, i) => i + 1).map((n) => html`<option value="${n}" ${Number(a.lessons) === n ? 'selected' : ''}>${n} Std.</option>`)}</select>`;
}

/** Reiter „Fehlzeiten“ im Kurs. */
export function courseAbsencesTab(course, query = new URLSearchParams()) {
  const today = todayISO();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(query.get('datum') ?? '') ? query.get('datum') : today;
  const pKind = PERIODS.some(([k]) => k === query.get('zeitraum')) ? query.get('zeitraum') : 'hj';
  const range = periodRange(pKind, date);
  const students = store.all('students', (s) => s.courseId === course.id && !s.archived).sort(byName);
  if (!students.length) return html`<div class="empty card"><p>Erst die Kursliste einfügen.</p></div>`;
  const all = store.all('absences', (a) => a.courseId === course.id);
  const ofDay = new Map(all.filter((a) => a.date === date).map((a) => [a.studentId, a]));
  const daySum = summarize([...ofDay.values()]);
  const planned = lessonCount(course.id, date, store.all('lessons'), timetableConfig());
  const inRange = all.filter((a) => a.date >= range.from && a.date <= range.to);
  const open = openExcuses(all);
  const name = (sid) => store.get('students', sid)?.displayName ?? '?';

  return html`
    <section class="card stack">
      <div class="abs-head">
        <label class="field"><span>Datum</span><input type="date" value="${date}" data-change="absDate" max="${today}"></label>
        <p class="small muted">${weekdayDate(date)}${planned ? ` · laut Stundenplan ${planned} Std.` : ''}<br>
          ${ofDay.size ? `${daySum.days} fehlen · ${daySum.late} verspätet` : 'Alle anwesend (noch nichts erfasst)'}</p>
      </div>
      <ul class="list roll">${students.map((s) => {
        const a = ofDay.get(s.id);
        const st = statusOf(a);
        return html`<li class="roll-${st}">
          <a class="roll-name" href="#/kurs/${course.id}/s/${s.id}">${s.displayName}</a>
          <span class="segmented small-seg" role="group" aria-label="Anwesenheit ${s.displayName}">
            ${[['present', 'da'], ['absent', 'fehlt'], ['late', 'spät']].map(([k, l]) => html`<button type="button" data-action="absStatus" data-sid="${s.id}" data-st="${k}" class="${st === k ? 'active' : ''}" aria-pressed="${st === k}">${l}</button>`)}
          </span>
          ${st === 'absent' ? html`<span class="roll-detail">${lessonsSelect(a)}${excuseSelect(a)}</span>` : ''}
          ${st === 'late' ? html`<span class="roll-detail"><label class="inline-field"><input type="number" min="1" max="240" inputmode="numeric" value="${a.minutes}" data-change="absMinutes" data-aid="${a.id}" aria-label="Minuten zu spät"> Min.</label></span>` : ''}
        </li>`;
      })}</ul>
      <p class="small muted">Nur das Fehlen selbst wird gespeichert – bitte keine Gründe oder Gesundheitsangaben notieren.</p>
    </section>

    ${open.length ? html`<section class="card">
      <h2>Entschuldigung offen <span class="muted small">${open.length}</span></h2>
      <ul class="list">${open.map((a) => html`<li>
        <span class="grow"><strong>${name(a.studentId)}</strong> <span class="small muted">${weekdayDate(a.date)} · ${a.lessons} Std.</span></span>
        <span class="list-actions">
          <button type="button" class="btn small" data-action="absQuick" data-aid="${a.id}" data-v="yes">entschuldigt</button>
          <button type="button" class="btn small ghost" data-action="absQuick" data-aid="${a.id}" data-v="no">unentschuldigt</button>
        </span></li>`)}</ul>
    </section>` : ''}

    <section class="card">
      <div class="section-head"><h2>Übersicht</h2>
        <select data-change="absPeriod" aria-label="Zeitraum">${PERIODS.map(([k, l]) => html`<option value="${k}" ${k === pKind ? 'selected' : ''}>${l}</option>`)}</select></div>
      <p class="small muted">${range.label}: ${fmtDate(range.from)} – ${fmtDate(range.to)}</p>
      <div class="table-wrap"><table class="abs-table">
        <thead><tr><th scope="col">Name</th><th scope="col" class="num">Fehlstunden</th><th scope="col" class="num">davon unent&shy;schuldigt</th>
          <th scope="col" class="num">offen</th><th scope="col" class="num">Verspätungen</th></tr></thead>
        <tbody>${students.map((s) => {
          const sum = summarize(inRange.filter((a) => a.studentId === s.id));
          return html`<tr><th scope="row"><a href="#/kurs/${course.id}/s/${s.id}">${s.displayName}</a></th>
            <td class="num">${sum.lessons || '–'}</td><td class="num ${sum.unexcused ? 'warn' : ''}">${sum.unexcused || '–'}</td>
            <td class="num">${sum.open || '–'}</td><td class="num">${sum.late ? `${sum.late} (${sum.lateMinutes} Min.)` : '–'}</td></tr>`;
        })}</tbody>
      </table></div>
      <p class="small muted">Für das Zeugnis: Fehlstunden bzw. unentschuldigte Stunden je Halbjahr.</p>
    </section>`;
}

export const courseAbsenceActions = (course, query) => ({
  ...absenceActions,
  absStatus(el) {
    const date = query.get('datum') || todayISO();
    const sid = el.dataset.sid;
    const id = absenceId(course.id, sid, date);
    const prev = store.get('absences', id);
    const st = el.dataset.st;
    if (st === 'present') { if (prev) store.remove('absences', id); return; }
    store.put('absences', {
      id, courseId: course.id, studentId: sid, date, kind: st,
      lessons: prev?.lessons ?? defaultLessons(course.id, date),
      minutes: prev?.minutes ?? 5,
      excused: prev?.excused ?? null,
    });
  },
  absDate(el) {
    const q = new URLSearchParams(query);
    if (el.value) q.set('datum', el.value); else q.delete('datum');
    location.hash = `#/kurs/${course.id}/fehlzeiten?${q}`;
  },
  absPeriod(el) {
    const q = new URLSearchParams(query);
    q.set('zeitraum', el.value);
    location.hash = `#/kurs/${course.id}/fehlzeiten?${q}`;
  },
});

/** Abschnitt in der Schüler*innen-Ansicht. */
export function studentAbsencesSection(course, sid) {
  const list = store.all('absences', (a) => a.studentId === sid).sort((a, b) => b.date.localeCompare(a.date));
  const range = periodRange('hj', todayISO());
  const sum = summarize(list.filter((a) => a.date >= range.from && a.date <= range.to));
  return html`<section class="card">
    <div class="section-head"><h2>Fehlzeiten</h2><a class="btn small" href="#/kurs/${course.id}/fehlzeiten">Anwesenheit</a></div>
    <p class="small">${range.label}: <strong>${sum.lessons} Fehlstunden</strong>${sum.unexcused ? html`, <span class="warn">${sum.unexcused} unentschuldigt</span>` : ''}${sum.open ? `, ${sum.open} offen` : ''}${sum.late ? ` · ${sum.late}× verspätet` : ''}</p>
    ${list.length ? html`<ul class="list abs-list">${list.slice(0, 30).map((a) => html`<li>
      <span class="grow">${weekdayDate(a.date)}<br><span class="small muted">${a.kind === 'late' ? `${a.minutes} Min. zu spät` : `${a.lessons} Std. gefehlt`}</span></span>
      ${a.kind === 'late' ? '' : excuseSelect(a)}
      <button type="button" class="icon-btn" data-action="absDelete" data-aid="${a.id}" title="Eintrag löschen" aria-label="Eintrag löschen">✕</button></li>`)}</ul>`
    : html`<p class="muted small">Keine Fehlzeiten erfasst.</p>`}
  </section>`;
}

/** Für die Startseite: offene Entschuldigungen je Kurs. */
export function openExcusesByCourse() {
  const courses = store.all('courses', (c) => !c.archived);
  return courses.map((c) => ({ c, open: openExcuses(store.all('absences', (a) => a.courseId === c.id)) }))
    .filter((x) => x.open.length);
}

