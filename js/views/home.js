// Startseite „Heute / Diese Woche“: Fristen, fehlende Endnoten vor Stichtagen, offene Checklisten.
import { store } from '../store.js';
import { html, todayISO, fmtDate } from '../util.js';
import { daysBetween, endOfWeek, isRelevant, addDays } from '../deadlines.js';
import { deadlineRow, deadlineActions, sortDeadlines, editDeadline } from './deadlines.js';
import { missingFinals } from './courses.js';
import { listCard, progressOf, todoItems } from './lists.js';
import { syncHint } from './sync.js';
import { calendarOccurrences, agendaHtml, calendarActions, hasCalendars } from './calendar.js';
import { mailButton } from './settings.js';
import { todayLessonsCard } from './timetable.js';
import { openExcusesByCourse } from './absences.js';

export function homeView() {
  const today = todayISO();
  const weekEnd = endOfWeek(today);
  const relevant = store.all('deadlines', (d) => isRelevant(d, today)).sort(sortDeadlines);
  const thisWeek = relevant.filter((d) => d.date <= weekEnd);
  const later = relevant.filter((d) => d.date > weekEnd);

  // Kurse ohne Endnote vor anstehenden Noteneintragungen
  const courses = store.all('courses', (c) => !c.archived);
  const gradeAlerts = [];
  for (const d of relevant.filter((x) => x.category === 'noten' && x.term)) {
    for (const c of courses.filter((x) => !d.courseId || x.id === d.courseId)) {
      const m = missingFinals(c, d.term);
      if (m.total && m.missing) gradeAlerts.push({ c, d, m });
    }
  }

  // Offene Checklisten (nicht archiviert, nicht vollständig), zuerst mit Fälligkeit
  const openLists = store.all('checklists', (l) => !l.archived && l.type !== 'todo')
    .filter((l) => !progressOf(l).complete)
    .sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'));
  const dueTodos = store.all('checklists', (l) => l.type === 'todo' && !l.archived)
    .flatMap((l) => todoItems(l.id).filter((e) => !e.done && (e.dueDate ?? l.dueDate) && daysBetween(today, e.dueDate ?? l.dueDate) <= 7).map((e) => ({ e, l })))
    .sort((a, b) => (a.e.dueDate ?? a.l.dueDate).localeCompare(b.e.dueDate ?? b.l.dueDate));

  const showCal = hasCalendars();
  const calOcc = showCal ? calendarOccurrences(today, addDays(today, 6)) : [];
  const excuses = openExcusesByCourse();
  const hint = syncHint();
  const dateLabel = new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
  const nothing = !relevant.length && !gradeAlerts.length && !openLists.length && !dueTodos.length && !calOcc.length && !excuses.length && !store.all('lessons').length;
  const hasDeadlines = store.all('deadlines').length > 0;

  return {
    title: 'Heute',
    html: html`
      <div class="page-head"><div><p class="muted">${dateLabel}</p><h1>Heute &amp; diese Woche</h1></div>
        <div class="head-actions"><a class="btn" href="#/suche" aria-label="Suchen">⌕ Suchen</a>${mailButton()}<button class="btn" data-action="addDeadline">+ Frist</button></div></div>

      ${hint ? html`<a class="sync-banner" href="#/abgleich"><span aria-hidden="true">⇅</span>
        <span class="grow">${hint}</span><strong>Jetzt abgleichen</strong></a>` : ''}

      ${todayLessonsCard(today)}

      ${gradeAlerts.length ? html`<section class="card alert-card">
        <h2>Endnoten fehlen</h2>
        <ul class="list">${gradeAlerts.map(({ c, d, m }) => html`<li>
          <a href="#/kurs/${c.id}" data-action="openTerm" data-cid="${c.id}" data-term="${d.term}">${c.name}</a>
          <span class="small warn">${m.missing} von ${m.total} ohne Endnote Q${d.term}</span>
          <span class="small muted">Frist ${fmtDate(d.date)}</span></li>`)}</ul>
      </section>` : ''}

      ${excuses.length ? html`<section class="card">
        <h2>Entschuldigungen offen</h2>
        <ul class="list">${excuses.map(({ c, open }) => html`<li><a href="#/kurs/${c.id}/fehlzeiten">${c.name}</a>
          <span class="small muted">${open.length} offen, älteste vom ${fmtDate(open[0].date)}</span></li>`)}</ul>
      </section>` : ''}

      <div class="two-col">
        <section class="card">
          <h2>Fristen diese Woche</h2>
          ${thisWeek.length ? html`<ul class="list dl-list">${thisWeek.map((d) => deadlineRow(d, today))}</ul>` : html`<p class="muted">Keine Fristen bis Sonntag.</p>`}
          ${later.length ? html`<h3>Demnächst</h3><ul class="list dl-list">${later.map((d) => deadlineRow(d, today))}</ul>` : ''}
          <p class="small"><a href="#/fristen">Alle Fristen</a>${hasDeadlines ? '' : html` · <a href="#/fristen/schuljahr">Schuljahr anlegen</a>`}</p>
        </section>
        <section class="card">
          <h2>Fällige To-dos</h2>
          ${dueTodos.length ? html`<ul class="list todo-list">${dueTodos.map(({ e, l }) => {
            const due = e.dueDate ?? l.dueDate;
            return html`<li><input type="checkbox" data-change="toggleItem" data-eid="${e.id}" aria-label="Erledigt: ${e.text}">
              <span class="grow">${e.text}<br><a class="small muted" href="#/liste/${l.id}">${l.title}</a></span>
              <span class="small ${due < today ? 'warn' : 'muted'}">${fmtDate(due)}</span></li>`;
          })}</ul>` : html`<p class="muted">Nichts fällig in den nächsten 7 Tagen.</p>`}
          <p class="small"><a href="#/listen">Alle Listen</a></p>
        </section>
      </div>

      ${showCal ? html`<section class="card cal-card">
        <h2>Schulkalender · nächste 7 Tage</h2>
        ${calOcc.length ? agendaHtml(calOcc, today, { showCal: store.all('calendars', (c) => !c.hidden).length > 1 }) : html`<p class="muted">Keine Termine.</p>`}
        <p class="small"><a href="#/kalender">Alle Termine &amp; Kalender</a></p>
      </section>` : ''}

      ${openLists.length ? html`<section class="list-group"><h2>Offene Checklisten</h2>
        <div class="grid">${openLists.slice(0, 6).map(listCard)}</div>
        ${openLists.length > 6 ? html`<p class="small"><a href="#/listen">… alle ${openLists.length} offenen Listen</a></p>` : ''}</section>` : ''}

      ${nothing ? html`<div class="empty card"><h2>Alles erledigt</h2>
        <p>Keine anstehenden Fristen, fehlenden Endnoten oder offenen Listen.</p>
        <p><a class="btn" href="#/kurse">Zu den Kursen</a></p></div>` : ''}`,
    actions: {
      ...deadlineActions,
      ...calendarActions,
      toggleItem(el) { store.put('checklistEntries', { id: el.dataset.eid, done: el.checked }); },
      async addDeadline() { await editDeadline(); },
      openTerm(el) {
        // Kurs direkt im passenden Quartal öffnen
        store.put('courses', { id: el.dataset.cid, currentTerm: Number(el.dataset.term) });
        location.hash = `#/kurs/${el.dataset.cid}`;
      },
    },
  };
}
