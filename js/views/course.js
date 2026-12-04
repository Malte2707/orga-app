// Kursansicht mit Reitern: Übersicht · Noten eintragen · Schüler*innen · Kurs bearbeiten.
import { store } from '../store.js';
import { html, raw, todayISO, byName, toast, readFileText, $ } from '../util.js';
import {
  gradeOptions, showGrade, categoryAverages, weightedSuggestion, gradesForTerm, formatAvg, roundSuggestion, parseGrade,
} from '../grades.js';
import { parseNameList, parseCsv } from '../names.js';
import { confirmDialog, formDialog } from '../ui.js';
import { courseForm, courseFormActions, updateCatSum } from './courses.js';
import { courseListsSection, deleteList } from './lists.js';
import { courseAbsencesTab, courseAbsenceActions } from './absences.js';

const TABS = [
  ['', 'Übersicht'],
  ['eintragen', 'Noten eintragen'],
  ['schueler', 'Schüler*innen'],
  ['fehlzeiten', 'Fehlzeiten'],
  ['listen', 'Checklisten'],
  ['bearbeiten', 'Kurs bearbeiten'],
];

export function studentsOf(courseId, { archived = false } = {}) {
  return store.all('students', (s) => s.courseId === courseId && !!s.archived === archived).sort(byName);
}

export function termGradeOf(studentId, term) {
  return store.all('termGrades', (t) => t.studentId === studentId && t.term === term)[0] ?? null;
}

export function suggestionFor(course, studentId, term) {
  const grades = gradesForTerm(course, store.all('grades', (g) => g.studentId === studentId), term);
  return { grades, avgs: categoryAverages(course, grades), suggestion: weightedSuggestion(course, grades) };
}

export function finalSelect(course, value, attrs) {
  return html`<select class="final-select" ${raw(attrs)} aria-label="Endnote">
    <option value="">–</option>
    ${gradeOptions(course.gradeScale).map((v) => html`<option value="${v}" ${String(value) === String(v) ? 'selected' : ''}>${showGrade(course.gradeScale, v)}</option>`)}
  </select>`;
}

/** Endnote setzen/entfernen. Der Vorschlag wird zum Zeitpunkt der Festlegung mitgespeichert. */
export function setFinal(course, studentId, term, value) {
  const tg = termGradeOf(studentId, term);
  const { suggestion } = suggestionFor(course, studentId, term);
  if (value === '' || value == null) {
    if (tg) store.remove('termGrades', tg.id);
    return;
  }
  store.put('termGrades', {
    id: tg?.id,
    studentId,
    courseId: course.id,
    term,
    suggested: suggestion,
    final: course.gradeScale === 'points' ? Number(value) : value,
  });
}

function header(course, tab) {
  const term = course.currentTerm ?? 1;
  return html`
    <div class="page-head course-head">
      <div>
        <a class="back" href="#/kurse">‹ Kurse</a>
        <h1>${course.name}</h1>
        <p class="muted">${[course.subject, course.level === 'SII' ? 'Oberstufe · 0–15 Punkte' : 'Mittelstufe · Noten 1–6', course.schoolYear].filter(Boolean).join(' · ')}</p>
      </div>
      <div class="segmented" role="group" aria-label="Quartal">
        ${[1, 2, 3, 4].map((t) => html`<button type="button" data-action="term" data-term="${t}" class="${t === term ? 'active' : ''}" aria-pressed="${t === term}">Q${t}</button>`)}
      </div>
    </div>
    <nav class="tabs" aria-label="Kursbereiche">
      ${TABS.map(([slug, label]) => html`<a href="#/kurs/${course.id}${slug ? `/${slug}` : ''}" class="${slug === tab ? 'active' : ''}">${label}</a>`)}
    </nav>`;
}

// ---------------- Übersicht ----------------
function overview(course) {
  const term = course.currentTerm ?? 1;
  const students = studentsOf(course.id);
  if (!students.length) {
    return html`<div class="empty card"><p>Noch keine Schüler*innen in diesem Kurs.</p>
      <a class="btn primary" href="#/kurs/${course.id}/schueler">Kursliste einfügen</a></div>`;
  }
  let missing = 0;
  const rows = students.map((s) => {
    const { avgs, suggestion } = suggestionFor(course, s.id, term);
    const tg = termGradeOf(s.id, term);
    const hasFinal = tg && tg.final != null && tg.final !== '';
    if (!hasFinal) missing++;
    const rounded = roundSuggestion(course.gradeScale, suggestion);
    return html`
      <tr class="${hasFinal ? '' : 'missing'}">
        <th scope="row"><a href="#/kurs/${course.id}/s/${s.id}">${s.displayName}</a></th>
        ${course.categories.map((c) => {
          const a = avgs.get(c.id);
          return html`<td class="num">${formatAvg(course.gradeScale, a?.avg)}<span class="count">${a?.count ? `(${a.count})` : ''}</span></td>`;
        })}
        <td class="num sugg">${suggestion == null ? '–' : html`${formatAvg(course.gradeScale, suggestion)} <span class="pill">${showGrade(course.gradeScale, rounded)}</span>`}</td>
        <td class="final">
          ${finalSelect(course, hasFinal ? tg.final : '', `data-change="final" data-sid="${s.id}"`)}
          ${!hasFinal && rounded != null ? html`<button type="button" class="linkish small" data-action="takeSuggestion" data-sid="${s.id}" data-val="${rounded}" title="Vorschlag als Endnote übernehmen">übernehmen</button>` : ''}
        </td>
      </tr>`;
  });
  return html`
    <p class="${missing ? 'warn' : 'ok'}">${missing ? `Q${term}: ${missing} von ${students.length} Schüler*innen ohne Endnote (markiert).` : `Q${term}: Alle Endnoten gesetzt.`}
      <span class="muted small">${course.cumulative ? 'Vorschlag kumuliert bis zu diesem Quartal.' : 'Vorschlag aus den Noten dieses Quartals.'}</span></p>
    <div class="table-wrap">
      <table class="grade-table">
        <thead><tr>
          <th scope="col">Name</th>
          ${course.categories.map((c) => html`<th scope="col" class="num">${c.name}<br><span class="muted small">${c.weight} %</span></th>`)}
          <th scope="col" class="num">Vorschlag</th>
          <th scope="col">Endnote</th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <p class="small muted">Durchschnitt je Kategorie (Anzahl Noten). Die Endnote legst du selbst fest; der Vorschlag ist nur eine Rechenhilfe.</p>`;
}

// ---------------- Noten eintragen ----------------
function entry(course) {
  const students = studentsOf(course.id);
  if (!students.length) return html`<div class="empty card"><p>Erst die Kursliste einfügen.</p></div>`;
  const term = course.currentTerm ?? 1;
  return html`
    <form data-submit="saveBulk" class="stack">
      <div class="card stack">
        <div class="row-3">
          <label class="field"><span>Kategorie</span>
            <select name="categoryId" required>${course.categories.map((c) => html`<option value="${c.id}">${c.name}</option>`)}</select></label>
          <label class="field"><span>Datum</span><input type="date" name="date" value="${todayISO()}" required></label>
          <label class="field"><span>Quartal</span>
            <select name="term">${[1, 2, 3, 4].map((t) => html`<option value="${t}" ${t === term ? 'selected' : ''}>Q${t}</option>`)}</select></label>
        </div>
        <label class="field"><span>Kommentar für alle (optional)</span><input name="comment" placeholder="z. B. Test Kapitel 3, Referat …" autocomplete="off"></label>
      </div>
      <div class="card">
        <ul class="entry-list">
          ${students.map((s) => html`<li><span>${s.displayName}</span>
            <select name="g_${s.id}" aria-label="Note für ${s.displayName}">
              <option value="">–</option>
              ${gradeOptions(course.gradeScale).map((v) => html`<option value="${v}">${showGrade(course.gradeScale, v)}</option>`)}
            </select></li>`)}
        </ul>
      </div>
      <div class="form-actions sticky-actions"><button class="btn primary" type="submit">Noten speichern</button></div>
    </form>`;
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
  const body = { '': overview, eintragen: entry, schueler: studentsTab, fehlzeiten: (c) => courseAbsencesTab(c, query), listen: courseListsSection, bearbeiten: (c) => html`
      <div class="card">${courseForm(c)}</div>
      <div class="card danger-zone"><h2>Kurs löschen</h2>
        <p class="small">Löscht den Kurs mit allen Schüler*innen, Noten, Notizen, Fehlzeiten, Checklisten, Stundenplan-Einträgen und kursbezogenen Fristen.</p>
        <button type="button" class="btn danger" data-action="deleteCourse">Kurs löschen …</button></div>` }[tab] ?? overview;

  return {
    title: course.name,
    html: html`${header(course, tab)}<div class="tab-body">${body(course)}</div>`,
    mount(root) {
      // Aktiven Reiter auf schmalen Bildschirmen sichtbar machen
      const tabs = root.querySelector('.tabs');
      const active = tabs?.querySelector('a.active');
      if (active && active.offsetLeft + active.offsetWidth > tabs.clientWidth) tabs.scrollLeft = active.offsetLeft - 16;
      if (tab === 'bearbeiten') {
        updateCatSum(root);
        root.addEventListener('input', (e) => { if (e.target.name === 'catWeight') updateCatSum(root); });
      }
    },
    actions: {
      ...courseFormActions(course),
      ...courseAbsenceActions(course, query),
      term(el) { store.put('courses', { id, currentTerm: Number(el.dataset.term) }); },
      final(el) { setFinal(course, el.dataset.sid, course.currentTerm ?? 1, el.value); },
      takeSuggestion(el) { setFinal(course, el.dataset.sid, course.currentTerm ?? 1, el.dataset.val); },
      saveBulk(form) {
        const fd = new FormData(form);
        let n = 0;
        for (const [k, v] of fd.entries()) {
          if (!k.startsWith('g_') || v === '') continue;
          const value = parseGrade(course.gradeScale, v);
          if (value == null) continue;
          store.put('grades', {
            studentId: k.slice(2), courseId: id, categoryId: fd.get('categoryId'), value,
            date: fd.get('date'), term: Number(fd.get('term')), comment: String(fd.get('comment') ?? '').trim(),
          });
          n++;
        }
        if (!n) return toast('Keine Noten ausgewählt.', 'warn');
        toast(`${n} Noten gespeichert.`);
        location.hash = `#/kurs/${id}`;
      },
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
      archive(el) { store.put('students', { id: el.dataset.sid, archived: true }); toast('Archiviert. Noten bleiben erhalten.'); },
      unarchive(el) { store.put('students', { id: el.dataset.sid, archived: false }); },
      async deleteCourse() {
        if (!(await confirmDialog(`„${course.name}“ mit allen Schüler*innen, Noten und Notizen löschen? Das lässt sich nicht rückgängig machen.`, { okLabel: 'Endgültig löschen', danger: true }))) return;
        const sids = new Set(store.all('students', (s) => s.courseId === id).map((s) => s.id));
        for (const col of ['grades', 'termGrades', 'notes', 'absences']) store.all(col, (r) => sids.has(r.studentId)).forEach((r) => store.remove(col, r.id));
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
