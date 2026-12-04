// Fristen: Liste, Anlegen/Bearbeiten, Schuljahr aus Vorlage befüllen, Kalender-Export.
import { store } from '../store.js';
import { html, fmtDate, todayISO, toast, downloadBlob, currentSchoolYear, $$ } from '../util.js';
import { formDialog, confirmDialog } from '../ui.js';
import {
  CATEGORIES, DEFAULT_LEAD, SCHOOL_YEAR_TEMPLATE, daysBetween, relativeDay, weekdayDate, parseLeadDays, schoolYearOf, buildIcs,
} from '../deadlines.js';
import { findStudentNames } from '../checklists.js';
import { sendToReminders } from './lists.js';
import { mailLinkHtml } from './capture.js';

const courseName = (id) => (id ? store.get('courses', id)?.name ?? '' : '');
const studentNames = () => store.all('students').map((s) => s.displayName);
export const sortDeadlines = (a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? '');

function courseOptions(selected) {
  const courses = store.all('courses', (c) => !c.archived).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  return html`<option value="">– alle / ohne Kurs –</option>${courses.map((c) => html`<option value="${c.id}" ${c.id === selected ? 'selected' : ''}>${c.name}</option>`)}`;
}

/** Dialog zum Anlegen/Bearbeiten. */
export async function editDeadline(dl = null, preset = {}) {
  const d = dl ?? { title: '', date: '', time: '', category: 'termin', leadDays: DEFAULT_LEAD, courseId: '', term: '', ...preset };
  const fd = await formDialog({
    title: dl ? 'Frist bearbeiten' : 'Neue Frist',
    body: html`
      <label class="field"><span>Titel</span><input name="title" value="${d.title}" required placeholder="z. B. Klausur PGW, Zeugniskonferenz 6c" autocomplete="off"></label>
      <div class="row-2">
        <label class="field"><span>Datum</span><input type="date" name="date" value="${d.date}" required></label>
        <label class="field"><span>Uhrzeit (optional)</span><input type="time" name="time" value="${d.time ?? ''}"></label>
      </div>
      <div class="row-2">
        <label class="field"><span>Art</span><select name="category">${Object.entries(CATEGORIES).map(([k, v]) => html`<option value="${k}" ${d.category === k ? 'selected' : ''}>${v}</option>`)}</select></label>
        <label class="field"><span>Quartal (bei Noteneintragung)</span><select name="term"><option value="">–</option>
          ${[1, 2, 3, 4].map((t) => html`<option value="${t}" ${Number(d.term) === t ? 'selected' : ''}>Q${t}</option>`)}</select></label>
      </div>
      <label class="field"><span>Kurs</span><select name="courseId">${courseOptions(d.courseId)}</select></label>
      <label class="field"><span>Erinnern … Tage vorher (z. B. „7, 2“)</span><input name="lead" value="${(d.leadDays ?? []).join(', ')}" inputmode="numeric"></label>
      <p class="small muted">Eine Noteneintragung setzt die Fälligkeit in der DiViS-Checkliste – mit Kurs nur für diesen, ohne Kurs für alle Kurse des Schuljahres.</p>
      <p class="small muted">Fristen landen beim Kalender-Export außerhalb der verschlüsselten App: bitte keine Namen von Schüler*innen.</p>`,
    validate: (f) => {
      const hits = findStudentNames(f.get('title'), studentNames());
      if (hits.length) return `Bitte ohne Namen von Schüler*innen (gefunden: ${hits.join(', ')}).`;
      if (f.get('category') === 'noten' && !f.get('term')) return 'Bei einer Noteneintragung bitte das Quartal wählen.';
      return null;
    },
  });
  if (!fd) return null;
  const date = fd.get('date');
  return store.put('deadlines', {
    id: dl?.id,
    title: String(fd.get('title')).trim(),
    date,
    time: fd.get('time') || null,
    category: fd.get('category'),
    term: fd.get('term') ? Number(fd.get('term')) : null,
    courseId: fd.get('courseId') || null,
    leadDays: parseLeadDays(fd.get('lead')),
    schoolYear: schoolYearOf(date),
    done: dl?.done ?? false,
  });
}

/** Eine Zeile in Fristenlisten (auch auf der Startseite). */
export function deadlineRow(dl, today = todayISO()) {
  const days = daysBetween(today, dl.date);
  const cls = dl.done ? 'done' : days < 0 ? 'overdue' : days <= 7 ? 'soon' : '';
  return html`<li class="deadline ${cls}">
    <input type="checkbox" data-change="dlDone" data-did="${dl.id}" ${dl.done ? 'checked' : ''} aria-label="Erledigt: ${dl.title}">
    <div class="grow">
      <div class="dl-title">${dl.title}</div>
      <div class="small muted">${weekdayDate(dl.date)}${dl.time ? ` · ${dl.time} Uhr` : ''}${dl.courseId ? ` · ${courseName(dl.courseId)}` : ''}
        · <span class="dl-cat">${CATEGORIES[dl.category]}${dl.term ? ` Q${dl.term}` : ''}</span>${dl.mail ? html` · ${mailLinkHtml(dl.mail)}` : ''}</div>
    </div>
    <span class="dl-rel">${dl.done ? 'erledigt' : relativeDay(days)}</span>
    <span class="list-actions">
      <button type="button" class="icon-btn" data-action="dlReminder" data-did="${dl.id}" title="In Erinnerungen übernehmen" aria-label="In Erinnerungen übernehmen">⏰</button>
      <button type="button" class="icon-btn" data-action="dlEdit" data-did="${dl.id}" title="Bearbeiten" aria-label="Bearbeiten">✎</button>
    </span>
  </li>`;
}

/** Gemeinsame Aktionen für Fristenzeilen. */
export const deadlineActions = {
  dlDone(el) { store.put('deadlines', { id: el.dataset.did, done: el.checked }); },
  async dlEdit(el) {
    const dl = store.get('deadlines', el.dataset.did);
    const fd = await editDeadline(dl);
    if (fd) toast('Frist gespeichert.');
  },
  dlReminder(el) {
    const dl = store.get('deadlines', el.dataset.did);
    const cn = courseName(dl.courseId);
    return sendToReminders(cn ? `${cn}: ${dl.title}` : dl.title, dl.date);
  },
};

function exportIcs(onlyUpcoming) {
  const today = todayISO();
  const names = studentNames();
  let list = store.all('deadlines').sort(sortDeadlines);
  if (onlyUpcoming) list = list.filter((d) => d.date >= today);
  const blocked = list.filter((d) => findStudentNames(d.title, names).length);
  list = list.filter((d) => !blocked.includes(d));
  if (!list.length) return toast('Keine Fristen zum Exportieren.', 'warn');
  const ics = buildIcs(list, courseName);
  downloadBlob(new Blob([ics], { type: 'text/calendar;charset=utf-8' }), `orga-fristen-${today}.ics`);
  toast(`${list.length} Fristen exportiert${blocked.length ? `, ${blocked.length} mit Namen übersprungen` : ''}.`);
}

// ---------------- Fristen-Übersicht ----------------
export function deadlinesView({ query }) {
  const today = todayISO();
  const showPast = query.has('alle');
  const all = store.all('deadlines').sort(sortDeadlines);
  const upcoming = all.filter((d) => !d.done && d.date >= today);
  const overdue = all.filter((d) => !d.done && d.date < today);
  const past = all.filter((d) => d.done || d.date < today).filter((d) => !overdue.includes(d)).reverse();

  const byMonth = new Map();
  for (const d of upcoming) {
    const key = d.date.slice(0, 7);
    if (!byMonth.has(key)) byMonth.set(key, []);
    byMonth.get(key).push(d);
  }
  const monthLabel = (key) => new Date(`${key}-01T12:00:00`).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });

  return {
    title: 'Fristen',
    html: html`
      <div class="page-head">
        <h1>Fristen</h1>
        <div class="head-actions">
          <a class="btn" href="#/fristen/schuljahr">Schuljahr anlegen</a>
          <a class="btn" href="#/kalender">Schulkalender</a>
          <button class="btn" data-action="ics">Kalender-Export (.ics)</button>
          <button class="btn primary" data-action="add">+ Frist</button>
        </div>
      </div>
      ${all.length ? '' : html`<div class="empty card">
        <h2>Noch keine Fristen</h2>
        <p>Am schnellsten: <strong>Schuljahr anlegen</strong>. Die Vorlage enthält Noteneintragungen Q1–Q4,
          Zeugniskonferenzen und Zeugnisausgaben – du trägst nur noch die Daten ein.</p>
        <p><a class="btn primary" href="#/fristen/schuljahr">Schuljahr anlegen</a></p></div>`}
      ${overdue.length ? html`<section class="card"><h2 class="warn">Überfällig</h2><ul class="list dl-list">${overdue.map((d) => deadlineRow(d, today))}</ul></section>` : ''}
      ${[...byMonth.entries()].map(([k, list]) => html`<section class="card"><h2>${monthLabel(k)}</h2><ul class="list dl-list">${list.map((d) => deadlineRow(d, today))}</ul></section>`)}
      ${past.length ? html`<p class="small"><a href="${showPast ? '#/fristen' : '#/fristen?alle'}">${showPast ? 'Vergangene ausblenden' : `Vergangene und erledigte anzeigen (${past.length})`}</a></p>` : ''}
      ${showPast && past.length ? html`<section class="card"><h2>Vergangen / erledigt</h2><ul class="list dl-list">${past.map((d) => html`${deadlineRow(d, today)}`)}</ul>
        <button class="btn ghost small" data-action="purge">Erledigte älter als 1 Jahr löschen</button></section>` : ''}
      <p class="small muted">Kalender: Die .ics-Datei enthält alle kommenden Fristen mit Erinnerungen (Vorlauf um 8:00 Uhr).
        Am besten in einen eigenen Kalender „Orga-Fristen“ importieren. Details in der <a href="#/hilfe">Hilfe</a>.</p>`,
    actions: {
      ...deadlineActions,
      async add() { if (await editDeadline()) toast('Frist angelegt.'); },
      async ics() {
        const fd = await formDialog({
          title: 'Kalender-Export',
          submitLabel: 'Exportieren',
          body: html`<label class="check"><input type="radio" name="w" value="up" checked><span>Nur kommende Fristen</span></label>
            <label class="check"><input type="radio" name="w" value="all"><span>Alle Fristen</span></label>
            <p class="small muted">Fristen mit Namen von Schüler*innen werden nicht exportiert.</p>`,
        });
        if (fd) exportIcs(fd.get('w') === 'up');
      },
      async purge() {
        const limit = new Date(); limit.setFullYear(limit.getFullYear() - 1);
        const old = store.all('deadlines', (d) => d.date < todayISO(limit));
        if (!old.length) return toast('Nichts zu löschen.');
        if (await confirmDialog(`${old.length} Fristen löschen, die älter als ein Jahr sind?`, { okLabel: 'Löschen', danger: true })) old.forEach((d) => store.remove('deadlines', d.id));
      },
    },
  };
}

// ---------------- Schuljahr anlegen ----------------
function nextSchoolYear(sy) {
  const y = Number(sy.slice(0, 4)) + 1;
  return `${y}/${String((y + 1) % 100).padStart(2, '0')}`;
}

export function schoolYearView({ query }) {
  const years = [...new Set(store.all('deadlines').map((d) => d.schoolYear).filter(Boolean))].sort();
  const source = query.get('von') ?? 'vorlage';
  const rows = source === 'vorlage'
    ? SCHOOL_YEAR_TEMPLATE.map((r) => ({ ...r, courseId: null, time: null }))
    : store.all('deadlines', (d) => d.schoolYear === source).sort(sortDeadlines)
      .map((d) => ({ title: d.title, category: d.category, term: d.term, leadDays: d.leadDays, courseId: d.courseId, time: d.time, oldDate: d.date }));
  const cur = currentSchoolYear();
  const target = query.get('fuer') ?? (source !== 'vorlage' ? nextSchoolYear(source) : cur);

  return {
    title: 'Schuljahr anlegen',
    html: html`
      <div class="page-head"><div><a class="back" href="#/fristen">‹ Fristen</a><h1>Schuljahr anlegen</h1></div></div>
      <div class="card stack">
        <p>Wähle die Grundlage und trage für das neue Schuljahr nur noch die Daten ein. Zeilen ohne Datum werden übersprungen.</p>
        <div class="row-2">
          <label class="field"><span>Grundlage</span><select data-change="source">
            <option value="vorlage" ${source === 'vorlage' ? 'selected' : ''}>Standardvorlage</option>
            ${years.map((y) => html`<option value="${y}" ${source === y ? 'selected' : ''}>Fristen aus ${y} übernehmen</option>`)}
          </select></label>
          <label class="field"><span>Für Schuljahr</span><select data-change="target">
            ${[...new Set([cur, nextSchoolYear(cur), target])].sort().map((y) => html`<option value="${y}" ${y === target ? 'selected' : ''}>${y}</option>`)}
          </select></label>
        </div>
      </div>
      <form class="card" data-submit="create">
        <ul class="list sy-list">${rows.map((r, i) => html`<li class="sy-row">
          <input type="checkbox" name="use_${i}" checked aria-label="Übernehmen">
          <div class="grow">
            <input name="title_${i}" value="${r.title}" aria-label="Titel">
            <div class="small muted">${CATEGORIES[r.category]}${r.term ? ` Q${r.term}` : ''}${r.courseId ? ` · ${courseName(r.courseId)}` : ''}
              · Erinnerung ${(r.leadDays ?? []).join(' + ') || '–'} Tage vorher${r.oldDate ? ` · bisher ${fmtDate(r.oldDate)}` : ''}</div>
          </div>
          <input type="date" name="date_${i}" aria-label="Datum für ${r.title}">
        </li>`)}</ul>
        <div class="form-actions"><button class="btn primary" type="submit">Fristen anlegen</button></div>
      </form>`,
    actions: {
      source(el) {
        const target = el.value === 'vorlage' ? cur : nextSchoolYear(el.value);
        location.hash = `#/fristen/schuljahr?von=${encodeURIComponent(el.value)}&fuer=${encodeURIComponent(target)}`;
      },
      target(el) {
        location.hash = `#/fristen/schuljahr?von=${encodeURIComponent(source)}&fuer=${encodeURIComponent(el.value)}`;
      },
      create(form) {
        const fd = new FormData(form);
        const names = studentNames();
        let n = 0;
        rows.forEach((r, i) => {
          const date = fd.get(`date_${i}`);
          if (!date || fd.get(`use_${i}`) !== 'on') return;
          const title = String(fd.get(`title_${i}`)).trim() || r.title;
          if (findStudentNames(title, names).length) return;
          store.put('deadlines', {
            title, date, time: r.time ?? null, category: r.category, term: r.term ?? null, courseId: r.courseId ?? null,
            leadDays: r.leadDays ?? DEFAULT_LEAD, schoolYear: schoolYearOf(date), done: false,
          });
          n++;
        });
        if (!n) return toast('Bitte mindestens ein Datum eintragen.', 'warn');
        toast(`${n} Fristen angelegt.`);
        location.hash = '#/fristen';
      },
    },
    mount(root) {
      // Datumsfelder auf das Zielschuljahr begrenzen (1.8. bis 31.7.)
      const y = Number(target.slice(0, 4));
      $$('input[type=date]', root).forEach((i) => { i.min = `${y}-08-01`; i.max = `${y + 1}-07-31`; });
    },
  };
}
