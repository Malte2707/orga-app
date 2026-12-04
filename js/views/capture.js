// „Aus Mail“: eine Mail aus Apple Mail als Aufgabe, Frist oder Notiz übernehmen (Route /erfassen).
import { store } from '../store.js';
import { html, todayISO, fmtDate, byName, toast } from '../util.js';
import { CATEGORIES, DEFAULT_LEAD, schoolYearOf } from '../deadlines.js';
import { findStudentNames } from '../checklists.js';
import { safeMailLink, mailFromParams, mailFromPasted, mailTitle, mailNoteText, mailRef } from '../mail.js';

export const MAIL_LIST_ID = 'mail-todos';

/** Kleiner Link zurück zur Mail (für Aufgaben, Fristen, Notizen). */
export function mailLinkHtml(ref) {
  if (!ref) return '';
  const link = safeMailLink(ref.link);
  const label = `✉︎ ${ref.from || 'Mail'}`;
  return link
    ? html`<a class="mail-ref small" href="${link}" title="In Apple Mail öffnen: ${ref.subject ?? ''}">${label}</a>`
    : html`<span class="mail-ref small muted" title="${ref.subject ?? ''}">${label}</span>`;
}

const activeCourses = () => store.all('courses', (c) => !c.archived).sort((a, b) => a.name.localeCompare(b.name, 'de'));

function todoListOptions() {
  const lists = store.all('checklists', (l) => l.type === 'todo' && !l.archived && !l.divis)
    .sort((a, b) => (a.id === MAIL_LIST_ID ? -1 : b.id === MAIL_LIST_ID ? 1 : a.title.localeCompare(b.title, 'de')));
  const cname = (id) => (id ? store.get('courses', id)?.name : '');
  const hasInbox = lists.some((l) => l.id === MAIL_LIST_ID);
  return html`${hasInbox ? '' : html`<option value="${MAIL_LIST_ID}">Aus Mails (neue Liste)</option>`}
    ${lists.map((l) => html`<option value="${l.id}">${[l.title, cname(l.courseId)].filter(Boolean).join(' · ')}</option>`)}`;
}

function studentOptions(courseId) {
  if (!courseId) return html`<option value="">– erst Kurs wählen –</option>`;
  const st = store.all('students', (s) => s.courseId === courseId && !s.archived).sort(byName);
  return st.length ? html`<option value="">– bitte wählen –</option>${st.map((s) => html`<option value="${s.id}">${s.displayName}</option>`)}`
    : html`<option value="">– keine Kursliste –</option>`;
}

function pasteView() {
  return html`
    <div class="page-head"><h1>Aus Mail übernehmen</h1></div>
    <section class="card stack">
      <p>In <strong>Apple Mail</strong> eine Mail auswählen und den Kurzbefehl <strong>„Mail → Orga“</strong> starten.
        Die App öffnet sich dann mit Betreff, Absender und einem Link zurück zur Mail.</p>
      <p class="small muted">Öffnet sich stattdessen ein Safari-Tab, liegt die Adresse in der Zwischenablage:
        hier einfügen und übernehmen.</p>
      <div><button type="button" class="btn primary" data-action="readClipboard">Aus Zwischenablage übernehmen</button></div>
      <form class="stack" data-submit="pasteMail">
        <label class="field"><span>… oder Adresse hier einfügen</span>
          <textarea name="text" rows="3" spellcheck="false" placeholder="https://…/orga-app/#/erfassen?titel=…"></textarea></label>
        <div><button class="btn" type="submit">Übernehmen</button></div>
      </form>
      <p class="small"><a href="#/hilfe?abschnitt=mail">Kurzbefehl „Mail → Orga“ einrichten</a></p>
    </section>`;
}

function captureForm(mail) {
  const today = todayISO();
  const courseSel = (name, { allowNone, label }) => html`<label class="field"><span>${label}</span>
    <select name="${name}" data-change="${name === 'noteCourse' ? 'noteCourse' : ''}">${allowNone ? html`<option value="">${allowNone}</option>` : html`<option value="">– bitte wählen –</option>`}
      ${activeCourses().map((c) => html`<option value="${c.id}">${c.name}</option>`)}</select></label>`;
  return html`
    <div class="page-head"><h1>Aus Mail übernehmen</h1></div>
    <section class="card mail-card">
      <p><strong>${mail.subject}</strong></p>
      <p class="small muted">${[mail.from, mail.date ? fmtDate(mail.date) : ''].filter(Boolean).join(' · ')}
        ${mail.link ? html` · <a href="${mail.link}">in Apple Mail öffnen</a>` : ''}</p>
    </section>
    <form class="card stack" data-submit="saveCapture">
      <fieldset class="seg-choice"><legend>Daraus wird …</legend>
        ${[['todo', 'eine Aufgabe'], ['deadline', 'eine Frist'], ['note', 'eine Notiz zu Schüler*in']].map(([k, l], i) => html`
          <label class="check"><input type="radio" name="kind" value="${k}" data-change="kind" ${i === 0 ? 'checked' : ''}><span>${l}</span></label>`)}
      </fieldset>

      <fieldset data-kind="todo" class="stack">
        <label class="field"><span>Aufgabe</span><input name="todoText" required value="${mailTitle(mail)}" autocomplete="off"></label>
        <div class="row-2">
          <label class="field"><span>In Liste</span><select name="todoList">${todoListOptions()}</select></label>
          <label class="field"><span>Fällig am (optional)</span><input type="date" name="todoDue"></label>
        </div>
      </fieldset>

      <fieldset data-kind="deadline" class="stack" hidden disabled>
        <label class="field"><span>Titel</span><input name="dlTitle" required value="${mailTitle(mail)}" autocomplete="off"></label>
        <div class="row-2">
          <label class="field"><span>Datum</span><input type="date" name="dlDate" required></label>
          <label class="field"><span>Art</span><select name="dlCategory">${Object.entries(CATEGORIES).map(([k, v]) => html`<option value="${k}" ${k === 'termin' ? 'selected' : ''}>${v}</option>`)}</select></label>
        </div>
        ${courseSel('dlCourse', { allowNone: '– alle / ohne Kurs –', label: 'Kurs' })}
        <p class="small muted">Fristen landen beim Kalender-Export außerhalb der App: bitte keine Namen von Schüler*innen im Titel.</p>
      </fieldset>

      <fieldset data-kind="note" class="stack" hidden disabled>
        <div class="row-2">
          ${courseSel('noteCourse', { label: 'Kurs' })}
          <label class="field"><span>Schüler*in</span><select name="noteStudent" required>${studentOptions('')}</select></label>
        </div>
        <label class="field"><span>Datum</span><input type="date" name="noteDate" value="${mail.date ?? today}" required></label>
        <label class="field"><span>Notiz</span><textarea name="noteText" rows="3" required>${mailNoteText(mail)}</textarea></label>
        <p class="small muted">Nur sachliche, unterrichtsbezogene Angaben. Der Mailtext selbst wird nicht übernommen.</p>
      </fieldset>

      <p class="small muted">Gespeichert werden Betreff, Absender, Datum und der Link zur Mail – nicht der Inhalt.</p>
      <div class="form-actions"><button class="btn primary" type="submit">Übernehmen</button>
        <a class="btn ghost" href="#/">Abbrechen</a></div>
    </form>`;
}

export function captureView({ query }) {
  const mail = mailFromParams(query);
  return {
    title: 'Aus Mail',
    html: mail ? captureForm(mail) : pasteView(),
    actions: {
      kind(el, _ev, root) {
        root.querySelectorAll('fieldset[data-kind]').forEach((fs) => {
          const on = fs.dataset.kind === el.value;
          fs.hidden = !on;
          fs.disabled = !on; // ausgeblendete Pflichtfelder nicht prüfen
        });
      },
      noteCourse(el, _ev, root) {
        root.querySelector('select[name=noteStudent]').innerHTML = String(studentOptions(el.value));
      },
      async readClipboard() {
        let text = '';
        try { text = await navigator.clipboard.readText(); } catch { return toast('Kein Zugriff auf die Zwischenablage – bitte unten einfügen.', 'warn'); }
        openPasted(text);
      },
      pasteMail(form) { openPasted(new FormData(form).get('text')); },
      saveCapture(form) {
        const fd = new FormData(form);
        const ref = mailRef(mail);
        const kind = fd.get('kind');
        if (kind === 'todo') {
          const listId = fd.get('todoList') || MAIL_LIST_ID;
          if (listId === MAIL_LIST_ID && !store.get('checklists', MAIL_LIST_ID)) {
            store.put('checklists', { id: MAIL_LIST_ID, title: 'Aus Mails', type: 'todo', courseId: null, dueDate: null, archived: false });
          }
          store.put('checklistEntries', { checklistId: listId, text: String(fd.get('todoText')).trim(), dueDate: fd.get('todoDue') || null, done: false, pos: Date.now(), mail: ref });
          toast('Aufgabe angelegt.');
          location.hash = `#/liste/${listId}`;
        } else if (kind === 'deadline') {
          const title = String(fd.get('dlTitle')).trim();
          const hits = findStudentNames(title, store.all('students').map((s) => s.displayName));
          if (hits.length) return toast(`Bitte ohne Namen von Schüler*innen (gefunden: ${hits.join(', ')}).`, 'warn');
          const date = fd.get('dlDate');
          store.put('deadlines', {
            title, date, time: null, category: fd.get('dlCategory'), term: null, courseId: fd.get('dlCourse') || null,
            leadDays: DEFAULT_LEAD, schoolYear: schoolYearOf(date), done: false, mail: ref,
          });
          toast('Frist angelegt.');
          location.hash = '#/fristen';
        } else {
          const courseId = fd.get('noteCourse');
          const sid = fd.get('noteStudent');
          if (!courseId || !sid) return toast('Bitte Kurs und Schüler*in wählen.', 'warn');
          store.put('notes', { studentId: sid, courseId, date: fd.get('noteDate'), text: String(fd.get('noteText')).trim(), mail: ref });
          toast('Notiz gespeichert.');
          location.hash = `#/kurs/${courseId}/s/${sid}`;
        }
      },
    },
  };
}

function openPasted(text) {
  const mail = mailFromPasted(text);
  if (!mail) return toast('Das ist keine Adresse vom Kurzbefehl „Mail → Orga“.', 'warn');
  const q = new URLSearchParams({ titel: mail.subject, von: mail.from, ...(mail.date ? { datum: mail.date } : {}), ...(mail.link ? { link: mail.link } : {}) });
  location.hash = `#/erfassen?${q}`;
}
