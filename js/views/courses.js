// Kursübersicht und Formular „Kurs anlegen/bearbeiten“.
import { store } from '../store.js';
import { html, currentSchoolYear, toast } from '../util.js';
import { createDemoCourse } from '../demo.js';
import { divisSummary } from './divis.js';

export const SUBJECTS = ['PGW', 'Musik', 'Seminar'];
export const levelLabel = (level) => (level === 'SII' ? 'Oberstufe' : 'Mittelstufe');

export function coursesView() {
  const courses = store.all('courses', (c) => !c.archived).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const cards = courses.map((c) => {
    const total = store.all('students', (s) => s.courseId === c.id && !s.archived).length;
    const dv = divisSummary(c);
    return html`
      <a class="card course-card" href="#/kurs/${c.id}">
        <div class="course-card-head">
          <span class="badge subj">${c.subject || 'Kurs'}</span>
          <span class="badge">${levelLabel(c.level)}</span>
        </div>
        <h3>${c.name}</h3>
        <p class="muted">${total} Schüler*innen · ${c.schoolYear}</p>
        ${total === 0 ? html`<p class="warn small">Noch keine Kursliste</p>` : dv ? html`<p class="${dv.ok ? 'ok' : 'muted'} small">${dv.text}</p>` : ''}
      </a>`;
  });

  return {
    title: 'Kurse',
    html: html`
      <div class="page-head">
        <h1>Kurse</h1>
        <div class="head-actions"><a class="btn" href="#/suche">⌕ Suchen</a><a class="btn" href="#/stundenplan">Stundenplan</a><a class="btn primary" href="#/kurs/neu">+ Neuer Kurs</a></div>
      </div>
      ${courses.length
        ? html`<div class="grid">${cards}</div>`
        : html`<div class="empty card">
            <h2>Noch keine Kurse</h2>
            <p>Lege deinen ersten Kurs an, z. B. „PGW S3 eA“ oder „Musik 6c“. Danach fügst du die Kursliste ein
               (nur Vornamen, ggf. mit Initial des Nachnamens).</p>
            <p><a class="btn primary" href="#/kurs/neu">Kurs anlegen</a>
               <button class="btn ghost" data-action="demo">Beispielkurs mit fiktiven Daten</button></p>
          </div>`}`,
    actions: {
      demo() {
        const id = createDemoCourse();
        toast('Beispielkurs angelegt (fiktive Namen).');
        location.hash = `#/kurs/${id}`;
      },
    },
  };
}

/** Formular für neuen oder bestehenden Kurs. */
export function courseForm(course) {
  const isNew = !course;
  const c = course ?? { name: '', subject: '', level: 'SI', schoolYear: currentSchoolYear() };
  return html`
    <form data-submit="saveCourse" class="stack form-wide">
      <label class="field"><span>Kursname</span>
        <input name="name" required value="${c.name}" placeholder="z. B. PGW S3 eA, Musik 6c" autocomplete="off"></label>
      <div class="row-2">
        <label class="field"><span>Fach</span>
          <input name="subject" list="subjects" value="${c.subject}" placeholder="PGW, Musik, Seminar …" autocomplete="off">
          <datalist id="subjects">${SUBJECTS.map((s) => html`<option value="${s}">`)}</datalist></label>
        <label class="field"><span>Schuljahr</span>
          <input name="schoolYear" value="${c.schoolYear}" pattern="\\d{4}/\\d{2}" placeholder="2026/27" required></label>
      </div>
      <label class="field"><span>Stufe</span>
        <select name="level">
          <option value="SI" ${c.level === 'SI' ? 'selected' : ''}>Mittelstufe (Sek I)</option>
          <option value="SII" ${c.level === 'SII' ? 'selected' : ''}>Oberstufe (Sek II)</option>
        </select></label>
      <p class="small muted">Noten werden nicht in der App gespeichert, sondern direkt in DiViS eingetragen.
        Jeder Kurs bekommt automatisch die Checkliste „Noten in DiViS eingetragen (Q1–Q4)“.</p>
      <div class="form-actions">
        <button class="btn primary" type="submit">${isNew ? 'Kurs anlegen' : 'Änderungen speichern'}</button>
        ${isNew ? html`<a class="btn ghost" href="#/kurse">Abbrechen</a>` : ''}
      </div>
    </form>`;
}

/** Gemeinsame Aktionen des Kursformulars. */
export function courseFormActions(course) {
  return {
    saveCourse(form) {
      const fd = new FormData(form);
      const saved = store.put('courses', {
        id: course?.id,
        name: String(fd.get('name')).trim(),
        subject: String(fd.get('subject')).trim(),
        level: fd.get('level'),
        schoolYear: String(fd.get('schoolYear')).trim(),
      });
      toast(course ? 'Kurs gespeichert.' : 'Kurs angelegt. Jetzt die Kursliste einfügen.');
      location.hash = course ? `#/kurs/${saved.id}` : `#/kurs/${saved.id}/schueler`;
    },
  };
}

export function newCourseView() {
  return {
    title: 'Neuer Kurs',
    html: html`<div class="page-head"><h1>Neuer Kurs</h1></div><div class="card">${courseForm(null)}</div>`,
    actions: courseFormActions(null),
  };
}

