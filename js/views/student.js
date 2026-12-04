// Detailansicht einer Schülerin / eines Schülers: Quartalsnoten, Einzelnoten, Notizen.
import { store } from '../store.js';
import { html, fmtDate, todayISO, toast } from '../util.js';
import { gradeOptions, showGrade, formatAvg, roundSuggestion, parseGrade } from '../grades.js';
import { formDialog, confirmDialog } from '../ui.js';
import { suggestionFor, termGradeOf, finalSelect, setFinal } from './course.js';
import { entryId, paidState, fmtEuro } from '../checklists.js';
import { studentAbsencesSection, absenceActions } from './absences.js';

function gradeForm(course, g = {}) {
  return html`
    <div class="row-2">
      <label class="field"><span>Kategorie</span>
        <select name="categoryId">${course.categories.map((c) => html`<option value="${c.id}" ${g.categoryId === c.id ? 'selected' : ''}>${c.name}</option>`)}</select></label>
      <label class="field"><span>Note</span>
        <select name="value" required><option value="">–</option>
        ${gradeOptions(course.gradeScale).map((v) => html`<option value="${v}" ${String(g.value) === String(v) ? 'selected' : ''}>${showGrade(course.gradeScale, v)}</option>`)}</select></label>
    </div>
    <div class="row-2">
      <label class="field"><span>Datum</span><input type="date" name="date" value="${g.date ?? todayISO()}" required></label>
      <label class="field"><span>Quartal</span>
        <select name="term">${[1, 2, 3, 4].map((t) => html`<option value="${t}" ${(g.term ?? course.currentTerm ?? 1) === t ? 'selected' : ''}>Q${t}</option>`)}</select></label>
    </div>
    <label class="field"><span>Kommentar</span><input name="comment" value="${g.comment ?? ''}" autocomplete="off"></label>`;
}

export function studentView({ id, sid }) {
  const course = store.get('courses', id);
  const s = store.get('students', sid);
  if (!course || !s) return { title: 'Nicht gefunden', html: html`<p>Nicht gefunden. <a href="#/kurse">Zur Übersicht</a></p>` };
  const scale = course.gradeScale;
  const term = course.currentTerm ?? 1;
  const grades = store.all('grades', (g) => g.studentId === sid).sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  const notes = store.all('notes', (n) => n.studentId === sid).sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || b.updatedAt - a.updatedAt);

  const openLists = store.all('checklists', (l) => l.courseId === id && !l.archived && l.type !== 'todo').filter((l) => {
    const e = store.get('checklistEntries', entryId(l.id, sid));
    return l.type === 'amount' ? paidState(l, e) !== 'paid' : !e?.done;
  }).map((l) => {
    const e = store.get('checklistEntries', entryId(l.id, sid));
    return { l, info: l.type === 'amount' ? `${fmtEuro(e?.paidCents ?? 0)} von ${fmtEuro(l.amountCents)}` : 'offen' };
  });

  const termRows = [1, 2, 3, 4].map((t) => {
    const { suggestion } = suggestionFor(course, sid, t);
    const tg = termGradeOf(sid, t);
    return html`<tr class="${t === term ? 'current' : ''}">
      <th scope="row">Q${t}</th>
      <td class="num">${suggestion == null ? '–' : html`${formatAvg(scale, suggestion)} <span class="pill">${showGrade(scale, roundSuggestion(scale, suggestion))}</span>`}</td>
      <td>${finalSelect(course, tg?.final ?? '', `data-change="final" data-term="${t}"`)}</td>
    </tr>`;
  });

  const byCat = course.categories.map((c) => {
    const list = grades.filter((g) => g.categoryId === c.id);
    return html`<section class="cat-block">
      <h3>${c.name} <span class="muted small">${c.weight} %</span></h3>
      ${list.length ? html`<ul class="list grades">${list.map((g) => html`
        <li><span class="grade-val">${showGrade(scale, g.value)}</span>
          <span class="grow">${fmtDate(g.date)} · Q${g.term ?? 1}${g.comment ? html` · <span class="muted">${g.comment}</span>` : ''}</span>
          <span class="list-actions">
            <button type="button" class="icon-btn" data-action="editGrade" data-gid="${g.id}" aria-label="Note bearbeiten" title="Bearbeiten">✎</button>
            <button type="button" class="icon-btn" data-action="delGrade" data-gid="${g.id}" aria-label="Note löschen" title="Löschen">✕</button>
          </span></li>`)}</ul>` : html`<p class="muted small">Keine Noten.</p>`}
    </section>`;
  });

  const saveGrade = (fd, gid) => {
    const value = parseGrade(scale, fd.get('value'));
    if (value == null) return toast('Bitte eine Note wählen.', 'warn');
    store.put('grades', {
      id: gid, studentId: sid, courseId: id, categoryId: fd.get('categoryId'), value,
      date: fd.get('date'), term: Number(fd.get('term')), comment: String(fd.get('comment') ?? '').trim(),
    });
  };

  return {
    title: s.displayName,
    html: html`
      <div class="page-head">
        <div><a class="back" href="#/kurs/${id}">‹ ${course.name}</a>
          <h1>${s.displayName}${s.archived ? html` <span class="badge">archiviert</span>` : ''}</h1></div>
        <div class="head-actions">
          <button class="btn ghost" data-action="rename">Umbenennen</button>
          <button class="btn ghost" data-action="toggleArchive">${s.archived ? 'Wiederherstellen' : 'Archivieren'}</button>
        </div>
      </div>
      <div class="two-col">
        <div class="stack">
          ${openLists.length ? html`<section class="card">
            <h2>Offen in Checklisten</h2>
            <ul class="list">${openLists.map(({ l, info }) => html`<li><a href="#/liste/${l.id}">${l.title}</a><span class="small warn">${info}</span></li>`)}</ul>
          </section>` : ''}
          <section class="card">
            <h2>Quartalsnoten</h2>
            <table class="term-table"><thead><tr><th></th><th class="num">Vorschlag</th><th>Endnote</th></tr></thead>
              <tbody>${termRows}</tbody></table>
          </section>
          <section class="card">
            <div class="section-head"><h2>Einzelnoten</h2><button class="btn primary small" data-action="addGrade">+ Note</button></div>
            ${byCat}
          </section>
        </div>
        <section class="card">
          <h2>Notizen</h2>
          <form data-submit="addNote" class="stack note-form">
            <input type="date" name="date" value="${todayISO()}" aria-label="Datum" required>
            <textarea name="text" rows="3" required placeholder="Kurze Beobachtung, z. B. für die mündliche Note"></textarea>
            <button class="btn primary" type="submit">Notiz speichern</button>
          </form>
          <ul class="list notes">${notes.map((n) => html`<li>
            <div class="grow"><span class="muted small">${fmtDate(n.date)}</span><p class="note-text">${n.text}</p></div>
            <button type="button" class="icon-btn" data-action="delNote" data-nid="${n.id}" aria-label="Notiz löschen" title="Löschen">✕</button></li>`)}</ul>
          <p class="small muted">Nur sachliche, unterrichtsbezogene Beobachtungen notieren.</p>
        </section>
      </div>
      ${studentAbsencesSection(course, sid)}`,
    actions: {
      ...absenceActions,
      final(el) { setFinal(course, sid, Number(el.dataset.term), el.value); },
      async addGrade() {
        const fd = await formDialog({ title: `Note für ${s.displayName}`, body: gradeForm(course), validate: (f) => (f.get('value') ? null : 'Bitte eine Note wählen.') });
        if (fd) { saveGrade(fd); toast('Note gespeichert.'); }
      },
      async editGrade(el) {
        const g = store.get('grades', el.dataset.gid);
        const fd = await formDialog({ title: 'Note bearbeiten', body: gradeForm(course, g) });
        if (fd) saveGrade(fd, g.id);
      },
      async delGrade(el) {
        if (await confirmDialog('Diese Note löschen?', { okLabel: 'Löschen', danger: true })) store.remove('grades', el.dataset.gid);
      },
      addNote(form) {
        const fd = new FormData(form);
        const text = String(fd.get('text')).trim();
        if (!text) return;
        store.put('notes', { studentId: sid, courseId: id, date: fd.get('date'), text });
      },
      async delNote(el) {
        if (await confirmDialog('Diese Notiz löschen?', { okLabel: 'Löschen', danger: true })) store.remove('notes', el.dataset.nid);
      },
      async rename() {
        const fd = await formDialog({ title: 'Umbenennen', body: html`<label class="field"><span>Anzeigename</span><input name="n" value="${s.displayName}" required></label>` });
        if (fd) store.put('students', { id: sid, displayName: String(fd.get('n')).trim() });
      },
      toggleArchive() { store.put('students', { id: sid, archived: !s.archived }); },
    },
  };
}
