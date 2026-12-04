// DiViS: Checkliste je Kurs (Q1–Q4), Kopplung an die Fristen, Hinweise für Start- und Kursseite.
import { store } from '../store.js';
import { html, todayISO, fmtDate } from '../util.js';
import { daysBetween, relativeDay, isRelevant } from '../deadlines.js';
import {
  TERMS, TERM_LABEL, divisListId, divisEntryId, divisDeadline, divisPlan, coursesForDeadline, deadlineComplete,
} from '../divis.js';
import { divisButton } from './settings.js';

const TERM_NOTE = { 2: 'Halbjahr', 4: 'Schuljahresende' };
const activeCourses = () => store.all('courses', (c) => !c.archived);

/** Legt fehlende DiViS-Listen an und gleicht Fälligkeiten mit den Fristen ab (schreibt nur bei Abweichungen). */
export function ensureDivis() {
  const plan = divisPlan(activeCourses(), store.all('deadlines'), (col, id) => store.raw(col, id));
  for (const { col, rec } of plan) store.put(col, rec);
}

export function divisEntry(course, term) {
  return store.get('checklistEntries', divisEntryId(divisListId(course.id, course.schoolYear), term));
}

export const isDivisList = (l) => !!l?.divis;

/** Abhaken und die zugehörige Frist mitführen (erledigt, sobald alle betroffenen Kurse eingetragen haben). */
export function setDivisDone(entryId, done) {
  const e = store.get('checklistEntries', entryId);
  if (!e) return;
  store.put('checklistEntries', { id: entryId, done });
  const list = store.get('checklists', e.checklistId);
  const course = list && store.get('courses', list.courseId);
  if (!course || !e.divisTerm) return;
  const courses = activeCourses();
  for (const d of store.all('deadlines', (x) => x.category === 'noten' && Number(x.term) === e.divisTerm)) {
    if (!coursesForDeadline(d, courses).some((c) => c.id === course.id)) continue;
    const complete = deadlineComplete(d, courses, (cid) => !!divisEntry(store.get('courses', cid), e.divisTerm)?.done);
    if (!!d.done !== complete) store.put('deadlines', { id: d.id, done: complete });
  }
}

function dueText(date, today) {
  if (!date) return html`<span class="small muted">keine Frist</span>`;
  const days = daysBetween(today, date);
  return html`<span class="small ${days < 0 ? 'warn' : 'muted'}">Frist ${fmtDate(date)} · ${relativeDay(days)}</span>`;
}

/** Karte „Noten in DiViS“ für die Kursübersicht. */
export function divisCard(course) {
  const today = todayISO();
  const deadlines = store.all('deadlines');
  const rows = TERMS.map((t) => {
    const e = divisEntry(course, t);
    const d = divisDeadline(course, t, deadlines);
    const due = d?.date ?? e?.dueDate ?? null;
    if (!e) return '';
    return html`<li class="${e.done ? 'done' : ''}">
      <input type="checkbox" id="dv-${t}" data-change="divisToggle" data-eid="${e.id}" ${e.done ? 'checked' : ''} aria-label="${TERM_LABEL[t]} in DiViS eingetragen">
      <label for="dv-${t}" class="grow"><strong>Q${t}</strong>${TERM_NOTE[t] ? html` <span class="small muted">${TERM_NOTE[t]}</span>` : ''}</label>
      ${e.done ? html`<span class="small ok">erledigt</span>` : dueText(due, today)}
    </li>`;
  });
  const missing = TERMS.filter((t) => !divisDeadline(course, t, deadlines)).length;
  return html`<section class="card stack divis-card">
    <div class="section-head"><h2>Noten in DiViS</h2>${divisButton()}</div>
    ${rows.some(Boolean) ? html`<ul class="list todo-list">${rows}</ul>`
    : html`<p class="muted small">Die DiViS-Liste dieses Kurses wurde gelöscht.</p>`}
    <p class="small muted">Nach dem Eintragen in DiViS das Quartal abhaken – die Noten selbst speichert die App nicht.
      ${missing ? html`${missing} Quartal${missing === 1 ? '' : 'e'} ohne Frist – <a href="#/fristen">Noteneintragungen unter Fristen anlegen</a>.` : 'Die Fälligkeiten kommen aus den Fristen „Noteneintragung“.'}
      ${store.settings.divisUrl ? '' : html` <a href="#/einstellungen">DiViS-Adresse eintragen</a>.`}</p>
  </section>`;
}

/** Kurzinfo für die Kurskarte. */
export function divisSummary(course) {
  const deadlines = store.all('deadlines');
  const entries = TERMS.map((t) => ({ t, e: divisEntry(course, t), d: divisDeadline(course, t, deadlines) })).filter((x) => x.e);
  if (!entries.length) return null;
  const next = entries.find((x) => !x.e.done);
  if (!next) return { ok: true, text: 'DiViS: alle Quartale eingetragen' };
  const due = next.d?.date ?? next.e.dueDate;
  return { ok: false, text: `DiViS: Q${next.t} offen${due ? ` · Frist ${fmtDate(due)}` : ''}` };
}

/** Für die Startseite: anstehende Noteneintragungen, bei denen Kurse noch nicht abgehakt sind. */
export function divisAlerts(today = todayISO()) {
  const courses = activeCourses();
  const out = [];
  for (const d of store.all('deadlines', (x) => x.category === 'noten' && x.term && isRelevant(x, today))) {
    for (const c of coursesForDeadline(d, courses)) {
      // Allgemeine Frist nur, wenn der Kurs keine eigene Frist für dieses Quartal hat
      if (!d.courseId && divisDeadline(c, Number(d.term), store.all('deadlines'))?.id !== d.id) continue;
      const e = divisEntry(c, Number(d.term));
      if (e && !e.done) out.push({ c, d, e });
    }
  }
  return out.sort((a, b) => a.d.date.localeCompare(b.d.date) || a.c.name.localeCompare(b.c.name, 'de'));
}

export function divisAlertCard(alerts, today = todayISO()) {
  if (!alerts.length) return '';
  return html`<section class="card alert-card">
    <div class="section-head"><h2>Noten in DiViS eintragen</h2>${divisButton()}</div>
    <ul class="list todo-list">${alerts.map(({ c, d, e }) => html`<li>
      <input type="checkbox" data-change="divisToggle" data-eid="${e.id}" aria-label="${c.name}: Q${d.term} in DiViS eingetragen">
      <span class="grow"><a href="#/kurs/${c.id}">${c.name}</a> · Q${d.term}</span>
      ${dueText(d.date, today)}</li>`)}</ul>
  </section>`;
}

/** Abhaken eines beliebigen To-do-Eintrags; DiViS-Einträge führen ihre Frist mit. */
export function toggleEntry(id, done) {
  if (store.get('checklistEntries', id)?.divisTerm) setDivisDone(id, done);
  else store.put('checklistEntries', { id, done });
}

export const divisActions = {
  divisToggle(el) { setDivisDone(el.dataset.eid, el.checked); },
};
