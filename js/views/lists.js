// Checklisten: Übersicht, Detail, neue Liste, Vorlagen, Übergabe an die Erinnerungen-App.
import { store } from '../store.js';
import { html, fmtDate, todayISO, byName, toast, uuid, $, $$ } from '../util.js';
import { formDialog, confirmDialog } from '../ui.js';
import {
  TYPES, entryId, parseEuro, fmtEuro, euroInput, progress, paidState, reminderText, shortcutPayload, shortcutUrl,
  findStudentNames, BUILTIN_TEMPLATES,
} from '../checklists.js';
import { toggleEntry } from './divis.js';
import { mailLinkHtml } from './capture.js';

// ---------------- Daten-Helfer ----------------
export function studentsForList(list) {
  if (!list.courseId) return [];
  return store.all('students', (s) => s.courseId === list.courseId && !s.archived).sort(byName);
}
export const entriesOf = (listId) => store.all('checklistEntries', (e) => e.checklistId === listId);
export const todoItems = (listId) => entriesOf(listId).sort((a, b) => (a.pos ?? 0) - (b.pos ?? 0));
export const progressOf = (list) => progress(list, studentsForList(list), entriesOf(list.id));

export function allTemplates() {
  const stored = store.all('templates');
  const builtins = BUILTIN_TEMPLATES.filter((t) => !store.raw('templates', t.id));
  return [...builtins, ...stored].sort((a, b) => a.title.localeCompare(b.title, 'de'));
}
const getTemplate = (id) => store.get('templates', id) ?? (store.raw('templates', id) ? null : BUILTIN_TEMPLATES.find((t) => t.id === id) ?? null);

export function deleteList(id) {
  entriesOf(id).forEach((e) => store.remove('checklistEntries', e.id));
  store.remove('checklists', id);
}

function createList({ title, type, courseId, amountCents, dueDate, templateId, items = [] }) {
  const list = store.put('checklists', {
    title, type, courseId: courseId || null, amountCents: type === 'amount' ? amountCents ?? 0 : null,
    dueDate: dueDate || null, templateId: templateId ?? null, archived: false,
  });
  items.forEach((text, i) => store.put('checklistEntries', { checklistId: list.id, text, done: false, pos: Date.now() + i }));
  return list;
}

const isOverdue = (d) => d && d < todayISO();
const courseName = (id) => (id ? store.get('courses', id)?.name ?? '' : '');
const courseOptions = (selected, { allowNone }) => {
  const courses = store.all('courses', (c) => !c.archived).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  return html`${allowNone ? html`<option value="">– ohne Kurs –</option>` : ''}
    ${courses.map((c) => html`<option value="${c.id}" ${c.id === selected ? 'selected' : ''}>${c.name}</option>`)}`;
};

// ---------------- Übergabe an Erinnerungen ----------------
/** Öffnet den Dialog zur Übergabe; prüft, dass keine Schüler*innennamen enthalten sind. */
export async function sendToReminders(text, dueDate) {
  const names = store.all('students').map((s) => s.displayName);
  const fd = await formDialog({
    title: 'In Erinnerungen übernehmen',
    submitLabel: 'Übernehmen',
    body: html`
      <label class="field"><span>Text der Erinnerung</span><input name="text" value="${text}" required autocomplete="off"></label>
      <label class="field"><span>Fällig am (optional)</span><input type="date" name="due" value="${dueDate ?? ''}"></label>
      <label class="check"><input type="radio" name="how" value="shortcut" checked><span>Über den Kurzbefehl „OrgaApp-Erinnerung“ anlegen</span></label>
      <label class="check"><input type="radio" name="how" value="copy"><span>Nur in die Zwischenablage kopieren</span></label>
      <p class="small muted">Datenschutz: Es werden keine Namen von Schüler*innen übergeben. Einrichtung des Kurzbefehls: <a href="#/hilfe">Hilfe</a>.</p>`,
    validate: (f) => {
      const hits = findStudentNames(f.get('text'), names);
      return hits.length ? `Bitte ohne Namen von Schüler*innen (gefunden: ${hits.join(', ')}).` : null;
    },
  });
  if (!fd) return;
  const payload = shortcutPayload(String(fd.get('text')).trim(), fd.get('due'));
  if (fd.get('how') === 'copy') {
    try { await navigator.clipboard.writeText(payload); toast('In die Zwischenablage kopiert.'); } catch { toast('Kopieren nicht möglich.', 'warn'); }
    return;
  }
  location.href = shortcutUrl(payload);
}

// ---------------- Bausteine ----------------
function progressBar(p) {
  return html`<progress max="${Math.max(p.total, 1)}" value="${p.done}" aria-label="Fortschritt"></progress>`;
}

export function listCard(list) {
  const p = progressOf(list);
  const amountInfo = list.type === 'amount' ? html` · ${fmtEuro(p.paidCents)} von ${fmtEuro(p.dueTotal)}` : '';
  return html`
    <a class="card list-card ${p.complete ? 'complete' : ''}" href="#/liste/${list.id}">
      <div class="list-card-head"><span class="badge">${TYPES[list.type]}</span>
        ${list.dueDate ? html`<span class="badge ${isOverdue(list.dueDate) && !p.complete ? 'warn-badge' : ''}">bis ${fmtDate(list.dueDate)}</span>` : ''}</div>
      <h3>${list.title}</h3>
      ${progressBar(p)}
      <p class="small ${p.complete ? 'ok' : 'muted'}">${p.complete ? 'Erledigt' : `${p.done}/${p.total}`}${amountInfo}</p>
    </a>`;
}

/** Liste der Checklisten eines Kurses (für den Kurs-Reiter). */
export function courseListsSection(course) {
  const lists = store.all('checklists', (l) => l.courseId === course.id && !l.archived).sort(sortLists);
  return html`
    <div class="section-head"><p class="muted small">${lists.length} aktive Listen</p>
      <div class="head-actions"><a class="btn small" href="#/vorlagen?kurs=${course.id}">Vorlage anwenden</a>
        <a class="btn small primary" href="#/liste/neu?kurs=${course.id}">+ Neue Liste</a></div></div>
    ${lists.length ? html`<div class="grid">${lists.map(listCard)}</div>` : html`<div class="empty card"><p>Noch keine Checklisten für diesen Kurs.</p></div>`}`;
}

const sortLists = (a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || a.title.localeCompare(b.title, 'de');

// ---------------- Übersicht ----------------
export function listsView({ query }) {
  const showArchived = query.has('archiv');
  const lists = store.all('checklists', (l) => !!l.archived === showArchived).sort(sortLists);
  const openTodos = showArchived ? [] : store.all('checklists', (l) => l.type === 'todo' && !l.archived)
    .flatMap((l) => todoItems(l.id).filter((e) => !e.done).map((e) => ({ e, l })))
    .sort((a, b) => (a.e.dueDate ?? a.l.dueDate ?? '9999').localeCompare(b.e.dueDate ?? b.l.dueDate ?? '9999'));
  const groups = new Map();
  for (const l of lists) {
    const key = l.courseId ?? '';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(l);
  }
  const groupKeys = [...groups.keys()].sort((a, b) => (a === '' ? 1 : b === '' ? -1 : courseName(a).localeCompare(courseName(b), 'de')));
  const archivedCount = store.all('checklists', (l) => l.archived).length;

  return {
    title: 'Checklisten',
    html: html`
      <div class="page-head">
        <h1>${showArchived ? 'Archivierte Listen' : 'Checklisten'}</h1>
        <div class="head-actions">
          <a class="btn" href="#/vorlagen">Vorlagen</a>
          <a class="btn primary" href="#/liste/neu">+ Neue Liste</a>
        </div>
      </div>
      ${openTodos.length ? html`<section class="card">
        <h2>Offene To-dos</h2>
        <ul class="list todo-list">${openTodos.slice(0, 15).map(({ e, l }) => {
          const due = e.dueDate ?? l.dueDate;
          return html`<li>
            <input type="checkbox" data-change="toggleItem" data-eid="${e.id}" aria-label="Erledigt: ${e.text}">
            <span class="grow">${e.text}${e.mail ? html` ${mailLinkHtml(e.mail)}` : ''}<br><a class="small muted" href="#/liste/${l.id}">${[courseName(l.courseId), l.title].filter(Boolean).join(' · ')}</a></span>
            ${due ? html`<span class="small ${isOverdue(due) ? 'warn' : 'muted'}">${fmtDate(due)}</span>` : ''}</li>`;
        })}</ul>
        ${openTodos.length > 15 ? html`<p class="small muted">… und ${openTodos.length - 15} weitere</p>` : ''}
      </section>` : ''}
      ${lists.length ? groupKeys.map((k) => html`<section class="list-group">
          <h2>${k ? html`<a href="#/kurs/${k}/listen">${courseName(k)}</a>` : 'Ohne Kurs'}</h2>
          <div class="grid">${groups.get(k).map(listCard)}</div></section>`)
        : html`<div class="empty card">
            <h2>${showArchived ? 'Keine archivierten Listen' : 'Noch keine Checklisten'}</h2>
            ${showArchived ? '' : html`<p>Lege eine Liste an (z. B. „Einverständniserklärung“, „Geld Theaterbesuch“, eigene To-dos)
              oder wende eine Vorlage wie „Klassenfahrt“ auf einen Kurs an.</p>
            <p><a class="btn primary" href="#/liste/neu">Neue Liste</a> <a class="btn ghost" href="#/vorlagen">Vorlagen ansehen</a></p>`}</div>`}
      <p class="small">${showArchived ? html`<a href="#/listen">‹ Zurück zu den aktiven Listen</a>` : archivedCount ? html`<a href="#/listen?archiv">Archiv (${archivedCount})</a>` : ''}</p>`,
    actions: {
      toggleItem(el) { toggleEntry(el.dataset.eid, el.checked); },
    },
  };
}

// ---------------- Neue Liste ----------------
export function newListView({ query }) {
  const preCourse = query.get('kurs') ?? '';
  const hasCourses = store.all('courses', (c) => !c.archived).length > 0;
  return {
    title: 'Neue Liste',
    html: html`
      <div class="page-head"><div>
        <a class="back" href="${preCourse ? `#/kurs/${preCourse}/listen` : '#/listen'}">‹ Zurück</a><h1>Neue Liste</h1></div></div>
      <form class="card stack form-wide" data-submit="create">
        <label class="field"><span>Titel</span><input name="title" required placeholder="z. B. Einverständniserklärung, Geld Theaterbesuch" autocomplete="off"></label>
        <fieldset><legend>Art</legend>
          ${Object.entries(TYPES).map(([k, label], i) => html`<label class="check"><input type="radio" name="type" value="${k}" data-change="ltype" ${i === (hasCourses ? 0 : 2) ? 'checked' : ''}>
            <span><strong>${label}</strong><br><span class="small muted">${{
              check: 'Für jede Person abhaken, z. B. Abgabe, Unterschrift. Fortschritt „18/24“.',
              amount: 'Soll-Betrag je Person, bezahlt/offen, Summen.',
              todo: 'Eigene Aufgaben mit Fälligkeit, ohne Bezug zu Schüler*innen.',
            }[k]}</span></span></label>`)}
        </fieldset>
        <label class="field"><span>Kurs</span><select name="courseId">${courseOptions(preCourse, { allowNone: true })}</select></label>
        <label class="field" data-only="amount" hidden><span>Betrag je Person (€)</span><input name="amount" inputmode="decimal" placeholder="z. B. 12,50"></label>
        <label class="field"><span>Fällig am (optional)</span><input type="date" name="dueDate"></label>
        <label class="field" data-only="todo" hidden><span>Aufgaben (eine pro Zeile, optional)</span><textarea name="items" rows="5"></textarea></label>
        <div class="form-actions"><button class="btn primary" type="submit">Liste anlegen</button></div>
      </form>`,
    mount(root) { syncTypeFields(root); },
    actions: {
      ltype(_el, _ev, root) { syncTypeFields(root); },
      create(form) {
        const fd = new FormData(form);
        const type = fd.get('type');
        const courseId = fd.get('courseId');
        if (type !== 'todo' && !courseId) return toast('Für diese Art bitte einen Kurs wählen.', 'warn');
        let amountCents = null;
        if (type === 'amount') {
          amountCents = parseEuro(fd.get('amount'));
          if (!amountCents) return toast('Bitte einen gültigen Betrag eingeben, z. B. 12,50.', 'warn');
        }
        const items = type === 'todo' ? String(fd.get('items') ?? '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean) : [];
        const list = createList({ title: String(fd.get('title')).trim(), type, courseId, amountCents, dueDate: fd.get('dueDate'), items });
        location.hash = `#/liste/${list.id}`;
      },
    },
  };
}

function syncTypeFields(root) {
  const type = $('input[name=type]:checked', root)?.value;
  $$('[data-only]', root).forEach((el) => { el.hidden = el.dataset.only !== type; });
}

// ---------------- Detail ----------------
const filterState = { onlyOpen: false };

export function listView({ id }) {
  const list = store.get('checklists', id);
  if (!list) return { title: 'Nicht gefunden', html: html`<p>Liste nicht gefunden. <a href="#/listen">Zur Übersicht</a></p>` };
  const course = list.courseId ? store.get('courses', list.courseId) : null;
  const students = studentsForList(list);
  const entries = entriesOf(id);
  const byStudent = new Map(entries.map((e) => [e.studentId, e]));
  const p = progress(list, students, entries);
  const back = course ? html`<a class="back" href="#/kurs/${course.id}/listen">‹ ${course.name}</a>` : html`<a class="back" href="#/listen">‹ Checklisten</a>`;

  let body;
  if (list.type === 'check') {
    const shown = filterState.onlyOpen ? students.filter((s) => !byStudent.get(s.id)?.done) : students;
    body = html`
      <label class="check filter"><input type="checkbox" data-change="onlyOpen" ${filterState.onlyOpen ? 'checked' : ''}><span>Nur offene anzeigen</span></label>
      ${students.length ? html`<ul class="check-grid">${shown.map((s) => {
        const done = !!byStudent.get(s.id)?.done;
        return html`<li><button type="button" class="check-row ${done ? 'done' : ''}" data-action="toggle" data-sid="${s.id}" aria-pressed="${done}">
          <span class="box" aria-hidden="true">${done ? '✓' : ''}</span><span>${s.displayName}</span></button></li>`;
      })}</ul>` : html`<p class="muted">Der Kurs hat noch keine Schüler*innen.</p>`}`;
  } else if (list.type === 'amount') {
    const shown = filterState.onlyOpen ? students.filter((s) => paidState(list, byStudent.get(s.id)) !== 'paid') : students;
    body = html`
      <div class="sums">
        <div><span class="muted small">Je Person</span><strong>${fmtEuro(list.amountCents)}</strong></div>
        <div><span class="muted small">Eingegangen</span><strong class="ok">${fmtEuro(p.paidCents)}</strong></div>
        <div><span class="muted small">Ausstehend</span><strong class="${p.outstandingCents ? 'warn' : 'ok'}">${fmtEuro(p.outstandingCents)}</strong></div>
      </div>
      <label class="check filter"><input type="checkbox" data-change="onlyOpen" ${filterState.onlyOpen ? 'checked' : ''}><span>Nur offene anzeigen</span></label>
      <ul class="list pay-list">${shown.map((s) => {
        const e = byStudent.get(s.id);
        const st = paidState(list, e);
        return html`<li>
          <span class="grow name">${s.displayName}</span>
          <span class="pay-state ${st}">${{ paid: 'bezahlt', partial: 'teilweise', open: 'offen' }[st]}</span>
          <input class="euro" inputmode="decimal" value="${euroInput(e?.paidCents ?? 0)}" data-change="pay" data-sid="${s.id}" aria-label="Bezahlt von ${s.displayName} in Euro">
          <button type="button" class="btn small ${st === 'paid' ? 'ghost' : ''}" data-action="payFull" data-sid="${s.id}">${st === 'paid' ? 'zurücksetzen' : 'voll bezahlt'}</button>
        </li>`;
      })}</ul>`;
  } else {
    const items = todoItems(id);
    body = html`
      <form class="add-item" data-submit="addItem">
        <input name="text" required placeholder="Neue Aufgabe" autocomplete="off" aria-label="Neue Aufgabe">
        <input type="date" name="dueDate" aria-label="Fällig am">
        <button class="btn primary" type="submit">Hinzufügen</button>
      </form>
      <ul class="list todo-list">${items.map((e) => html`<li class="${e.done ? 'done' : ''}">
        <input type="checkbox" data-change="toggleItem" data-eid="${e.id}" ${e.done ? 'checked' : ''} aria-label="Erledigt: ${e.text}">
        <span class="grow item-text">${e.text}${e.mail ? html` ${mailLinkHtml(e.mail)}` : ''}</span>
        ${e.dueDate ? html`<span class="small ${isOverdue(e.dueDate) && !e.done ? 'warn' : 'muted'}">${fmtDate(e.dueDate)}</span>` : ''}
        <span class="list-actions">
          <button type="button" class="icon-btn" data-action="itemReminder" data-eid="${e.id}" title="In Erinnerungen übernehmen" aria-label="In Erinnerungen übernehmen">⏰</button>
          <button type="button" class="icon-btn" data-action="editItem" data-eid="${e.id}" title="Bearbeiten" aria-label="Bearbeiten">✎</button>
          <button type="button" class="icon-btn" data-action="delItem" data-eid="${e.id}" title="Löschen" aria-label="Löschen">✕</button>
        </span></li>`)}</ul>
      ${items.length ? '' : html`<p class="muted">Noch keine Aufgaben.</p>`}`;
  }

  return {
    title: list.title,
    html: html`
      <div class="page-head">
        <div>${back}<h1>${list.title}${list.archived ? html` <span class="badge">archiviert</span>` : ''}</h1>
          <p class="muted">${[TYPES[list.type], course?.name, list.dueDate ? `fällig ${fmtDate(list.dueDate)}` : ''].filter(Boolean).join(' · ')}</p></div>
        <div class="head-actions">
          <button class="btn" data-action="reminder">⏰ In Erinnerungen</button>
          <button class="btn ghost" data-action="edit">Bearbeiten</button>
        </div>
      </div>
      <div class="card stack">
        <div class="progress-line">${progressBar(p)}<strong class="${p.complete ? 'ok' : ''}">${p.done}/${p.total}</strong></div>
        ${body}
      </div>
      <div class="card more-actions">
        <button class="btn ghost small" data-action="saveTemplate">Als Vorlage speichern</button>
        <button class="btn ghost small" data-action="archive">${list.archived ? 'Wieder aktivieren' : 'Archivieren'}</button>
        <button class="btn ghost small danger-text" data-action="delete">Liste löschen</button>
      </div>`,
    actions: {
      onlyOpen(el) { filterState.onlyOpen = el.checked; dispatchEvent(new Event('orga:rerender')); },
      toggle(el) {
        const sid = el.dataset.sid;
        store.put('checklistEntries', { id: entryId(id, sid), checklistId: id, studentId: sid, done: !byStudent.get(sid)?.done });
      },
      pay(el) {
        const cents = parseEuro(el.value === '' ? '0' : el.value);
        if (cents == null) { toast('Ungültiger Betrag.', 'warn'); el.focus(); return; }
        store.put('checklistEntries', { id: entryId(id, el.dataset.sid), checklistId: id, studentId: el.dataset.sid, paidCents: cents });
      },
      payFull(el) {
        const sid = el.dataset.sid;
        const paid = paidState(list, byStudent.get(sid)) === 'paid';
        store.put('checklistEntries', { id: entryId(id, sid), checklistId: id, studentId: sid, paidCents: paid ? 0 : list.amountCents });
      },
      addItem(form) {
        const fd = new FormData(form);
        const text = String(fd.get('text')).trim();
        if (!text) return;
        store.put('checklistEntries', { checklistId: id, text, dueDate: fd.get('dueDate') || null, done: false, pos: Date.now() });
        setTimeout(() => $('.add-item input[name=text]')?.focus(), 0);
      },
      toggleItem(el) { toggleEntry(el.dataset.eid, el.checked); },
      async editItem(el) {
        const e = store.get('checklistEntries', el.dataset.eid);
        const fd = await formDialog({ title: 'Aufgabe bearbeiten', body: html`
          <label class="field"><span>Aufgabe</span><input name="text" value="${e.text}" required></label>
          <label class="field"><span>Fällig am</span><input type="date" name="dueDate" value="${e.dueDate ?? ''}"></label>` });
        if (fd) store.put('checklistEntries', { id: e.id, text: String(fd.get('text')).trim(), dueDate: fd.get('dueDate') || null });
      },
      async delItem(el) {
        if (await confirmDialog('Diese Aufgabe löschen?', { okLabel: 'Löschen', danger: true })) store.remove('checklistEntries', el.dataset.eid);
      },
      itemReminder(el) {
        const e = store.get('checklistEntries', el.dataset.eid);
        return sendToReminders(reminderText({ list, course, item: e }), e.dueDate ?? list.dueDate);
      },
      reminder() { return sendToReminders(reminderText({ list, course, p }), list.dueDate); },
      async edit() {
        const fd = await formDialog({
          title: 'Liste bearbeiten',
          body: html`
            <label class="field"><span>Titel</span><input name="title" value="${list.title}" required></label>
            ${list.type === 'todo' ? html`<label class="field"><span>Kurs</span><select name="courseId">${courseOptions(list.courseId, { allowNone: true })}</select></label>` : ''}
            ${list.type === 'amount' ? html`<label class="field"><span>Betrag je Person (€)</span><input name="amount" inputmode="decimal" value="${euroInput(list.amountCents)}" required></label>` : ''}
            <label class="field"><span>Fällig am</span><input type="date" name="dueDate" value="${list.dueDate ?? ''}"></label>`,
          validate: (f) => (list.type === 'amount' && !parseEuro(f.get('amount')) ? 'Bitte einen gültigen Betrag eingeben.' : null),
        });
        if (!fd) return;
        store.put('checklists', {
          id, title: String(fd.get('title')).trim(), dueDate: fd.get('dueDate') || null,
          ...(list.type === 'amount' ? { amountCents: parseEuro(fd.get('amount')) } : {}),
          ...(list.type === 'todo' ? { courseId: fd.get('courseId') || null } : {}),
        });
      },
      async saveTemplate() {
        const fd = await formDialog({ title: 'Als Vorlage speichern', body: html`
          <label class="field"><span>Name der Vorlage</span><input name="t" value="${list.title}" required></label>
          <p class="small muted">Gespeichert werden Titel, Art${list.type === 'amount' ? ', Betrag' : ''}${list.type === 'todo' ? ' und Aufgaben' : ''} – keine Häkchen und keine Namen.</p>` });
        if (!fd) return;
        store.put('templates', { title: String(fd.get('t')).trim(), lists: [{
          title: list.title, type: list.type, amountCents: list.amountCents ?? null,
          items: list.type === 'todo' ? todoItems(id).map((e) => e.text) : [],
        }] });
        toast('Vorlage gespeichert.');
      },
      archive() { store.put('checklists', { id, archived: !list.archived }); },
      async delete() {
        if (!(await confirmDialog(`Liste „${list.title}“ mit allen Häkchen löschen?`, { okLabel: 'Löschen', danger: true }))) return;
        deleteList(id);
        location.hash = course ? `#/kurs/${course.id}/listen` : '#/listen';
      },
    },
  };
}

// ---------------- Vorlagen ----------------
export function templatesView({ query }) {
  const preCourse = query.get('kurs') ?? '';
  const tpls = allTemplates();
  return {
    title: 'Vorlagen',
    html: html`
      <div class="page-head"><div><a class="back" href="${preCourse ? `#/kurs/${preCourse}/listen` : '#/listen'}">‹ Zurück</a><h1>Vorlagen</h1></div>
        <a class="btn primary" href="#/vorlage/neu">+ Neue Vorlage</a></div>
      <p class="muted">Wiederkehrende Checklisten. „Anwenden“ legt alle Listen der Vorlage für einen Kurs an.</p>
      <div class="grid">${tpls.map((t) => html`<div class="card tpl-card">
        <h3>${t.title}${t.builtin ? html` <span class="badge">Standard</span>` : ''}</h3>
        <ul class="small tpl-lists">${t.lists.map((l) => html`<li>${l.title} <span class="muted">· ${TYPES[l.type]}${l.type === 'todo' && l.items?.length ? ` (${l.items.length})` : ''}</span></li>`)}</ul>
        <div class="form-actions">
          <button class="btn primary small" data-action="apply" data-tid="${t.id}">Anwenden</button>
          <a class="btn ghost small" href="#/vorlage/${t.id}">Bearbeiten</a>
        </div></div>`)}</div>`,
    actions: {
      async apply(el) {
        const t = getTemplate(el.dataset.tid);
        const needsCourse = t.lists.some((l) => l.type !== 'todo');
        const fd = await formDialog({
          title: `„${t.title}“ anwenden`,
          submitLabel: 'Listen anlegen',
          body: html`
            <label class="field"><span>Kurs${needsCourse ? '' : ' (optional)'}</span>
              <select name="courseId" ${needsCourse ? 'required' : ''}>${needsCourse ? html`<option value="">Bitte wählen …</option>` : ''}${courseOptions(preCourse, { allowNone: !needsCourse })}</select></label>
            <label class="field"><span>Fällig am (optional)</span><input type="date" name="dueDate"></label>
            ${t.lists.map((l, i) => (l.type === 'amount' ? html`<label class="field"><span>${l.title}: Betrag je Person (€)</span>
              <input name="amt_${i}" inputmode="decimal" value="${l.amountCents ? euroInput(l.amountCents) : ''}" required></label>` : ''))}`,
          validate: (f) => {
            if (needsCourse && !f.get('courseId')) return 'Bitte einen Kurs wählen.';
            const bad = t.lists.some((l, i) => l.type === 'amount' && !parseEuro(f.get(`amt_${i}`)));
            return bad ? 'Bitte gültige Beträge eingeben.' : null;
          },
        });
        if (!fd) return;
        const courseId = fd.get('courseId') || null;
        t.lists.forEach((l, i) => createList({
          title: l.title, type: l.type, courseId, dueDate: fd.get('dueDate'), templateId: t.id,
          amountCents: l.type === 'amount' ? parseEuro(fd.get(`amt_${i}`)) : null, items: l.type === 'todo' ? l.items ?? [] : [],
        }));
        toast(`${t.lists.length} Listen angelegt.`);
        location.hash = courseId ? `#/kurs/${courseId}/listen` : '#/listen';
      },
    },
  };
}

function tplListRow(l = { title: '', type: 'check', items: [] }) {
  return html`<fieldset class="tpl-row">
    <div class="row-2">
      <label class="field"><span>Listentitel</span><input name="lt" value="${l.title}" required></label>
      <label class="field"><span>Art</span><select name="ly">${Object.entries(TYPES).map(([k, v]) => html`<option value="${k}" ${l.type === k ? 'selected' : ''}>${v}</option>`)}</select></label>
    </div>
    <label class="field"><span>Betrag je Person (€, nur bei „Betrag“)</span><input name="la" inputmode="decimal" value="${l.amountCents ? euroInput(l.amountCents) : ''}"></label>
    <label class="field"><span>Aufgaben (nur bei „To-do“, eine pro Zeile)</span><textarea name="li" rows="3">${(l.items ?? []).join('\n')}</textarea></label>
    <button type="button" class="btn ghost small" data-action="delRow">Liste entfernen</button>
  </fieldset>`;
}

export function templateEditView({ id }) {
  const isNew = id === 'neu';
  const t = isNew ? { title: '', lists: [{ title: '', type: 'todo', items: [] }] } : getTemplate(id);
  if (!t) return { title: 'Nicht gefunden', html: html`<p>Vorlage nicht gefunden. <a href="#/vorlagen">Zurück</a></p>` };
  return {
    title: isNew ? 'Neue Vorlage' : t.title,
    html: html`
      <div class="page-head"><div><a class="back" href="#/vorlagen">‹ Vorlagen</a><h1>${isNew ? 'Neue Vorlage' : 'Vorlage bearbeiten'}</h1></div></div>
      <form class="card stack form-wide" data-submit="save">
        <label class="field"><span>Name der Vorlage</span><input name="title" value="${t.title}" required placeholder="z. B. Theaterbesuch"></label>
        <div id="tpl-rows" class="stack">${t.lists.map(tplListRow)}</div>
        <button type="button" class="btn ghost" data-action="addRow">+ Weitere Liste</button>
        <div class="form-actions"><button class="btn primary" type="submit">Speichern</button></div>
      </form>
      ${isNew ? '' : html`<div class="card danger-zone"><button class="btn danger" data-action="del">Vorlage löschen</button>
        ${t.builtin ? html`<p class="small muted">Standardvorlage – gelöscht bleibt sie auf allen Geräten weg, die abgeglichen werden.</p>` : ''}</div>`}`,
    actions: {
      addRow(_el, _ev, root) { $('#tpl-rows', root).insertAdjacentHTML('beforeend', String(tplListRow())); },
      delRow(el, _ev, root) {
        if ($$('.tpl-row', root).length <= 1) return toast('Mindestens eine Liste.', 'warn');
        el.closest('.tpl-row').remove();
      },
      save(form) {
        const rows = $$('.tpl-row', form);
        const lists = rows.map((r) => ({
          title: r.querySelector('[name=lt]').value.trim(),
          type: r.querySelector('[name=ly]').value,
          amountCents: parseEuro(r.querySelector('[name=la]').value),
          items: r.querySelector('[name=li]').value.split(/\r?\n/).map((x) => x.trim()).filter(Boolean),
        })).map((l) => ({ ...l, amountCents: l.type === 'amount' ? l.amountCents ?? 0 : null, items: l.type === 'todo' ? l.items : [] }));
        store.put('templates', { id: isNew ? uuid() : t.id, title: form.querySelector('[name=title]').value.trim(), builtin: !!t.builtin, lists });
        toast('Vorlage gespeichert.');
        location.hash = '#/vorlagen';
      },
      async del() {
        if (!(await confirmDialog(`Vorlage „${t.title}“ löschen? Bereits angelegte Listen bleiben erhalten.`, { okLabel: 'Löschen', danger: true }))) return;
        if (!store.raw('templates', t.id)) store.put('templates', { ...t });
        store.remove('templates', t.id);
        location.hash = '#/vorlagen';
      },
    },
  };
}
