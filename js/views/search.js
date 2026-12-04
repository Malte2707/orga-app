// Suche über Kurse, Schüler*innen, Notizen, Listen und Fristen (nur im Arbeitsspeicher, nichts wird protokolliert).
import { store } from '../store.js';
import { html, fmtDate } from '../util.js';

let lastQuery = ''; // bleibt beim Neuzeichnen erhalten, wird beim Sperren geleert
store.subscribe(() => { if (!store.unlocked) lastQuery = ''; });

/** Kleinbuchstaben, ohne Akzente/Umlaut-Punkte: „Müller“ findet auch „muller“. */
export function fold(s) {
  return String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/ß/g, 'ss');
}

/** Alle Suchbegriffe müssen vorkommen. */
export function matches(text, query) {
  const t = fold(text);
  return fold(query).split(/\s+/).filter(Boolean).every((w) => t.includes(w));
}

const LIMIT = 30;

export function searchAll(query) {
  const q = query.trim();
  if (!q) return null;
  const courses = new Map(store.all('courses').map((c) => [c.id, c]));
  const cName = (id) => courses.get(id)?.name ?? '';
  const take = (arr) => arr.slice(0, LIMIT);
  return {
    courses: take(store.all('courses', (c) => matches(`${c.name} ${c.subject ?? ''} ${c.schoolYear ?? ''}`, q))
      .sort((a, b) => Number(!!a.archived) - Number(!!b.archived) || a.name.localeCompare(b.name, 'de'))),
    students: take(store.all('students', (s) => courses.has(s.courseId) && matches(`${s.displayName} ${cName(s.courseId)}`, q))
      .sort((a, b) => Number(!!a.archived) - Number(!!b.archived) || a.displayName.localeCompare(b.displayName, 'de'))),
    notes: take(store.all('notes', (n) => matches(n.text, q)).sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))),
    lists: take(store.all('checklists', (l) => matches(`${l.title} ${cName(l.courseId)}`, q))),
    deadlines: take(store.all('deadlines', (d) => matches(`${d.title} ${cName(d.courseId)}`, q)).sort((a, b) => b.date.localeCompare(a.date))),
    cName,
  };
}

function resultsHtml(query) {
  const r = searchAll(query);
  if (!r) return html`<p class="muted">Name, Kurs, Notiz, Liste oder Frist eingeben.</p>`;
  const student = (id) => store.get('students', id);
  const groups = [
    ['Kurse', r.courses, (c) => html`<li><a href="#/kurs/${c.id}">${c.name}</a><span class="small muted">${c.schoolYear}${c.archived ? ' · archiviert' : ''}</span></li>`],
    ['Schüler*innen', r.students, (s) => html`<li><a href="#/kurs/${s.courseId}/s/${s.id}">${s.displayName}</a><span class="small muted">${r.cName(s.courseId)}${s.archived ? ' · archiviert' : ''}</span></li>`],
    ['Notizen', r.notes, (n) => {
      const s = student(n.studentId);
      return s ? html`<li><a href="#/kurs/${s.courseId}/s/${s.id}">${s.displayName}: ${n.text.length > 80 ? `${n.text.slice(0, 80)} …` : n.text}</a><span class="small muted">${fmtDate(n.date)}</span></li>` : '';
    }],
    ['Listen', r.lists, (l) => html`<li><a href="#/liste/${l.id}">${l.title}</a><span class="small muted">${r.cName(l.courseId)}${l.archived ? ' · archiviert' : ''}</span></li>`],
    ['Fristen', r.deadlines, (d) => html`<li><a href="#/fristen">${d.title}</a><span class="small muted">${fmtDate(d.date)}${d.done ? ' · erledigt' : ''}</span></li>`],
  ].filter(([, list]) => list.length);
  if (!groups.length) return html`<p class="muted">Nichts gefunden.</p>`;
  return html`${groups.map(([title, list, row]) => html`<section class="card search-group"><h2>${title} <span class="muted small">${list.length >= LIMIT ? `${LIMIT}+` : list.length}</span></h2>
    <ul class="list">${list.map(row)}</ul></section>`)}`;
}

export function searchView() {
  return {
    title: 'Suche',
    html: html`
      <div class="page-head"><h1>Suche</h1></div>
      <input class="search-input" type="search" id="q" value="${lastQuery}" placeholder="Suchen …" aria-label="Suchen"
        autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search">
      <div id="search-results">${resultsHtml(lastQuery)}</div>
      <p class="small muted">Tipp am Mac: <kbd>⌘</kbd> + <kbd>K</kbd> öffnet die Suche von überall.</p>`,
    mount(root) {
      const input = root.querySelector('#q');
      const out = root.querySelector('#search-results');
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
      input.addEventListener('input', () => {
        lastQuery = input.value;
        out.innerHTML = String(resultsHtml(lastQuery));
      });
    },
  };
}
