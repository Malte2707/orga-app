// Detailansicht einer Schülerin / eines Schülers: offene Checklisten, Notizen, Fehlzeiten (keine Noten – die stehen in DiViS).
import { store } from '../store.js';
import { html, fmtDate, todayISO } from '../util.js';
import { formDialog, confirmDialog } from '../ui.js';
import { entryId, paidState, fmtEuro } from '../checklists.js';
import { studentAbsencesSection, absenceActions } from './absences.js';
import { mailLinkHtml } from './capture.js';

export function studentView({ id, sid }) {
  const course = store.get('courses', id);
  const s = store.get('students', sid);
  if (!course || !s) return { title: 'Nicht gefunden', html: html`<p>Nicht gefunden. <a href="#/kurse">Zur Übersicht</a></p>` };
  const notes = store.all('notes', (n) => n.studentId === sid).sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || b.updatedAt - a.updatedAt);

  const openLists = store.all('checklists', (l) => l.courseId === id && !l.archived && l.type !== 'todo').filter((l) => {
    const e = store.get('checklistEntries', entryId(l.id, sid));
    return l.type === 'amount' ? paidState(l, e) !== 'paid' : !e?.done;
  }).map((l) => {
    const e = store.get('checklistEntries', entryId(l.id, sid));
    return { l, info: l.type === 'amount' ? `${fmtEuro(e?.paidCents ?? 0)} von ${fmtEuro(l.amountCents)}` : 'offen' };
  });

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
          <section class="card">
            <h2>Offen in Checklisten</h2>
            ${openLists.length ? html`<ul class="list">${openLists.map(({ l, info }) => html`<li><a href="#/liste/${l.id}">${l.title}</a><span class="small warn">${info}</span></li>`)}</ul>`
            : html`<p class="muted small">Nichts offen.</p>`}
          </section>
          ${studentAbsencesSection(course, sid)}
        </div>
        <section class="card">
          <h2>Notizen</h2>
          <form data-submit="addNote" class="stack note-form">
            <input type="date" name="date" value="${todayISO()}" aria-label="Datum" required>
            <textarea name="text" rows="3" required placeholder="Kurze, sachliche Beobachtung"></textarea>
            <button class="btn primary" type="submit">Notiz speichern</button>
          </form>
          <ul class="list notes">${notes.map((n) => html`<li>
            <div class="grow"><span class="muted small">${fmtDate(n.date)}</span>${n.mail ? html` ${mailLinkHtml(n.mail)}` : ''}<p class="note-text">${n.text}</p></div>
            <button type="button" class="icon-btn" data-action="delNote" data-nid="${n.id}" aria-label="Notiz löschen" title="Löschen">✕</button></li>`)}</ul>
          <p class="small muted">Nur sachliche, unterrichtsbezogene Beobachtungen notieren.</p>
        </section>
      </div>`,
    actions: {
      ...absenceActions,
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
