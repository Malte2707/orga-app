// Kursansicht mit Reitern: Übersicht (DiViS-Checkliste) · Schüler*innen · Fehlzeiten · Checklisten · Kurs bearbeiten.
// Noten werden nicht in der App gespeichert – sie kommen direkt in DiViS.
import { store } from '../store.js';
import { html, byName, toast, readFileText, $ } from '../util.js';
import { parseNameList, parseCsv } from '../names.js';
import { confirmDialog, formDialog } from '../ui.js';
import { courseForm, courseFormActions, levelLabel } from './courses.js';
import { courseListsSection, deleteList } from './lists.js';
import { courseAbsencesTab, courseAbsenceActions } from './absences.js';
import { divisCard, divisActions } from './divis.js';

const TABS = [
  ['', 'Übersicht'],
  ['schueler', 'Schüler*innen'],
  ['fehlzeiten', 'Fehlzeiten'],
  ['listen', 'Checklisten'],
  ['bearbeiten', 'Kurs bearbeiten'],
];

export function studentsOf(courseId, { archived = false } = {}) {
  return store.all('students', (s) => s.courseId === courseId && !!s.archived === archived).sort(byName);
}

function header(course, tab) {
  return html`
    <div class="page-head course-head">
      <div>
        <a class="back" href="#/kurse">‹ Kurse</a>
        <h1>${course.name}</h1>
        <p class="muted">${[course.subject, levelLabel(course.level), course.schoolYear].filter(Boolean).join(' · ')}</p>
      </div>
    </div>
    <nav class="tabs" aria-label="Kursbereiche">
      ${TABS.map(([slug, label]) => html`<a href="#/kurs/${course.id}${slug ? `/${slug}` : ''}" class="${slug === tab ? 'active' : ''}">${label}</a>`)}
    </nav>`;
}

// ---------------- Übersicht ----------------
function overview(course) {
  const students = studentsOf(course.id);
  const lists = store.all('checklists', (l) => l.courseId === course.id && !l.archived && !l.divis).length;
  return html`
    ${divisCard(course)}
    <section class="card">
      <h2>Kurs</h2>
      ${students.length ? html`<p>${students.length} Schüler*innen · ${lists} weitere Checkliste${lists === 1 ? '' : 'n'}</p>
        <p class="head-actions"><a class="btn small" href="#/kurs/${course.id}/schueler">Kursliste</a>
          <a class="btn small" href="#/kurs/${course.id}/fehlzeiten">Anwesenheit</a>
          <a class="btn small" href="#/kurs/${course.id}/listen">Checklisten</a></p>`
      : html`<p class="muted">Noch keine Schüler*innen in diesem Kurs.</p>
        <a class="btn primary" href="#/kurs/${course.id}/schueler">Kursliste einfügen</a>`}
    </section>`;
}

// ---------------- Schüler*innen ----------------
function studentsTab(course) {
  const active = studentsOf(course.id);
  const archived = studentsOf(course.id, { archived: true });
  return html`
    <div class="two-col">
      <section class="card stack">
        <h2>Hinzufügen</h2>
        <form data-submit="addNames" class="stack">
          <label class="field"><span>Namen einfügen (eine Person pro Zeile)</span>
            <textarea name="names" rows="7" placeholder="Anna M.&#10;Ben&#10;Müller, Carla"></textarea></label>
          <label class="check"><input type="checkbox" name="shorten" checked>
            <span>Nachnamen auf Initial kürzen (Datenschutz: „Müller, Carla“ → „Carla M.“)</span></label>
          <button class="btn primary" type="submit">Hinzufügen</button>
        </form>
        <div class="stack">
          <label class="field"><span>… oder CSV-Datei importieren</span>
            <input type="file" accept=".csv,text/csv,text/plain" data-change="csv"></label>
          <p class="small muted">Erkannt werden Spalten „Vorname“ und „Nachname“ oder „Name“ (Trennzeichen ; oder ,).
            Alle anderen Spalten werden verworfen, Nachnamen auf das Initial gekürzt.</p>
        </div>
      </section>
      <section class="card">
        <h2>Kursliste (${active.length})</h2>
        ${active.length ? html`<ul class="list">${active.map((s) => html`
          <li><a href="#/kurs/${course.id}/s/${s.id}">${s.displayName}</a>
            <span class="list-actions">
              <button type="button" class="btn small ghost" data-action="rename" data-sid="${s.id}">Umbenennen</button>
              <button type="button" class="btn small ghost" data-action="archive" data-sid="${s.id}">Archivieren</button>
            </span></li>`)}</ul>` : html`<p class="muted">Noch leer.</p>`}
        ${archived.length ? html`<details class="archived"><summary>Archiviert (${archived.length})</summary>
          <ul class="list">${archived.map((s) => html`<li><span class="muted">${s.displayName}</span>
            <span class="list-actions"><button type="button" class="btn small ghost" data-action="unarchive" data-sid="${s.id}">Wiederherstellen</button></span></li>`)}</ul>
          </details>` : ''}
      </section>
    </div>`;
}

function addStudents(course, names) {
  const existing = new Set(studentsOf(course.id).map((s) => s.displayName.toLowerCase()));
  let added = 0;
  let skipped = 0;
  for (const n of names) {
    if (existing.has(n.toLowerCase())) { skipped++; continue; }
    store.put('students', { courseId: course.id, displayName: n, archived: false });
    existing.add(n.toLowerCase());
    added++;
  }
  toast(`${added} hinzugefügt${skipped ? `, ${skipped} doppelt übersprungen` : ''}.`);
}

async function renameStudent(id) {
  const s = store.get('students', id);
  const fd = await formDialog({
    title: 'Umbenennen',
    body: html`<label class="field"><span>Anzeigename</span><input name="n" value="${s.displayName}" required></label>
      <p class="small muted">Nur Vorname, ggf. mit Initial des Nachnamens.</p>`,
  });
  if (fd) store.put('students', { id, displayName: String(fd.get('n')).trim() });
}

export function courseView({ id, tab = '', query = new URLSearchParams() }) {
  const course = store.get('courses', id);
  if (!course) return { title: 'Nicht gefunden', html: html`<p>Kurs nicht gefunden. <a href="#/kurse">Zur Übersicht</a></p>` };
  const body = { '': overview, schueler: studentsTab, fehlzeiten: (c) => courseAbsencesTab(c, query), listen: courseListsSection, bearbeiten: (c) => html`
      <div class="card">${courseForm(c)}</div>
      <div class="card danger-zone"><h2>Kurs löschen</h2>
        <p class="small">Löscht den Kurs mit allen Schüler*innen, Notizen, Fehlzeiten, Checklisten, Stundenplan-Einträgen und kursbezogenen Fristen.</p>
        <button type="button" class="btn danger" data-action="deleteCourse">Kurs löschen …</button></div>` }[tab] ?? overview;

  return {
    title: course.name,
    html: html`${header(course, tab)}<div class="tab-body">${body(course)}</div>`,
    mount(root) {
      // Aktiven Reiter auf schmalen Bildschirmen sichtbar machen
      const tabs = root.querySelector('.tabs');
      const active = tabs?.querySelector('a.active');
      if (active && active.offsetLeft + active.offsetWidth > tabs.clientWidth) tabs.scrollLeft = active.offsetLeft - 16;
    },
    actions: {
      ...courseFormActions(course),
      ...courseAbsenceActions(course, query),
      ...divisActions,
      addNames(form) {
        const fd = new FormData(form);
        const names = parseNameList(fd.get('names'), { shorten: fd.get('shorten') === 'on' });
        if (!names.length) return toast('Keine Namen gefunden.', 'warn');
        addStudents(course, names);
      },
      async csv(el, _ev, root) {
        const file = el.files?.[0];
        if (!file) return;
        const shorten = $('input[name=shorten]', root)?.checked ?? true;
        const names = parseCsv(await readFileText(file), { shorten });
        el.value = '';
        if (!names.length) return toast('In der Datei wurden keine Namen erkannt.', 'warn');
        const ok = await confirmDialog(html`${names.length} Namen erkannt: ${names.slice(0, 8).join(', ')}${names.length > 8 ? ' …' : ''}`, { title: 'CSV importieren', okLabel: 'Importieren' });
        if (ok) addStudents(course, names);
      },
      rename(el) { return renameStudent(el.dataset.sid); },
      archive(el) { store.put('students', { id: el.dataset.sid, archived: true }); toast('Archiviert. Fehlzeiten und Häkchen bleiben erhalten.'); },
      unarchive(el) { store.put('students', { id: el.dataset.sid, archived: false }); },
      async deleteCourse() {
        if (!(await confirmDialog(`„${course.name}“ mit allen Schüler*innen, Notizen, Fehlzeiten und Checklisten löschen? Das lässt sich nicht rückgängig machen.`, { okLabel: 'Endgültig löschen', danger: true }))) return;
        const sids = new Set(store.all('students', (s) => s.courseId === id).map((s) => s.id));
        for (const col of ['notes', 'absences']) store.all(col, (r) => sids.has(r.studentId)).forEach((r) => store.remove(col, r.id));
        store.all('lessons', (l) => l.courseId === id).forEach((l) => store.remove('lessons', l.id));
        sids.forEach((sid) => store.remove('students', sid));
        store.all('checklists', (l) => l.courseId === id).forEach((l) => deleteList(l.id));
        store.all('deadlines', (d) => d.courseId === id).forEach((d) => store.remove('deadlines', d.id));
        store.remove('courses', id);
        toast('Kurs gelöscht.');
        location.hash = '#/kurse';
      },
    },
  };
}
