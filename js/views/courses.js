// Kursübersicht und Formular „Kurs anlegen/bearbeiten“.
import { store } from '../store.js';
import { html, currentSchoolYear, uuid, toast, $, $$ } from '../util.js';
import { defaultCategories } from '../grades.js';
import { createDemoCourse } from '../demo.js';

export const SUBJECTS = ['PGW', 'Musik', 'Seminar'];

export function missingFinals(course, term = course.currentTerm ?? 1) {
  const students = store.all('students', (s) => s.courseId === course.id && !s.archived);
  const finals = new Set(store.all('termGrades', (t) => t.courseId === course.id && t.term === term && t.final != null && t.final !== '').map((t) => t.studentId));
  return { total: students.length, missing: students.filter((s) => !finals.has(s.id)).length, term };
}

export function coursesView() {
  const courses = store.all('courses', (c) => !c.archived).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const cards = courses.map((c) => {
    const m = missingFinals(c);
    return html`
      <a class="card course-card" href="#/kurs/${c.id}">
        <div class="course-card-head">
          <span class="badge subj">${c.subject || 'Kurs'}</span>
          <span class="badge">${c.level === 'SII' ? 'Oberstufe' : 'Mittelstufe'}</span>
        </div>
        <h3>${c.name}</h3>
        <p class="muted">${m.total} Schüler*innen · ${c.schoolYear}</p>
        <p class="${m.missing ? 'warn' : 'ok'} small">
          ${m.total === 0 ? 'Noch keine Kursliste' : m.missing ? `Q${m.term}: ${m.missing} ohne Endnote` : `Q${m.term}: alle Endnoten gesetzt`}
        </p>
      </a>`;
  });

  return {
    title: 'Kurse',
    html: html`
      <div class="page-head">
        <h1>Kurse &amp; Noten</h1>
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

function catRow(cat = {}) {
  return html`
    <div class="cat-row">
      <input type="hidden" name="catId" value="${cat.id ?? ''}">
      <input name="catName" placeholder="z. B. Mündlich" value="${cat.name ?? ''}" required aria-label="Kategorie">
      <span class="weight"><input name="catWeight" type="number" min="0" max="100" step="1" inputmode="numeric"
        value="${cat.weight ?? ''}" required aria-label="Gewichtung in Prozent"> %</span>
      <button type="button" class="icon-btn" data-action="delCat" aria-label="Kategorie entfernen" title="Entfernen">✕</button>
    </div>`;
}

/** Formular für neuen oder bestehenden Kurs. */
export function courseForm(course) {
  const isNew = !course;
  const c = course ?? {
    name: '', subject: '', level: 'SI', gradeScale: 'notes', schoolYear: currentSchoolYear(), cumulative: false,
    categories: defaultCategories('SI').map((x) => ({ ...x, id: '' })),
  };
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
      <div class="row-2">
        <label class="field"><span>Stufe</span>
          <select name="level" data-change="level">
            <option value="SI" ${c.level === 'SI' ? 'selected' : ''}>Mittelstufe (Sek I)</option>
            <option value="SII" ${c.level === 'SII' ? 'selected' : ''}>Oberstufe (Sek II)</option>
          </select></label>
        <label class="field"><span>Notensystem</span>
          <select name="gradeScale">
            <option value="notes" ${c.gradeScale === 'notes' ? 'selected' : ''}>Noten 1–6 mit Tendenz</option>
            <option value="points" ${c.gradeScale === 'points' ? 'selected' : ''}>Punkte 0–15</option>
          </select></label>
      </div>
      <label class="check"><input type="checkbox" name="cumulative" ${c.cumulative ? 'checked' : ''}>
        <span>Vorschlag kumuliert berechnen (alle Noten bis zum gewählten Quartal statt nur dieses Quartals)</span></label>

      <fieldset class="cats">
        <legend>Kategorien &amp; Gewichtung</legend>
        <div id="cat-rows">${c.categories.map(catRow)}</div>
        <p class="small muted" id="cat-sum"></p>
        <button type="button" class="btn ghost" data-action="addCat">+ Kategorie</button>
      </fieldset>
      <div class="form-actions">
        <button class="btn primary" type="submit">${isNew ? 'Kurs anlegen' : 'Änderungen speichern'}</button>
        ${isNew ? html`<a class="btn ghost" href="#/kurse">Abbrechen</a>` : ''}
      </div>
    </form>`;
}

export function updateCatSum(root) {
  const sum = $$('input[name=catWeight]', root).reduce((a, i) => a + (Number(i.value) || 0), 0);
  const el = $('#cat-sum', root);
  if (el) el.textContent = sum === 100 ? 'Summe: 100 %' : `Summe: ${sum} % (wird beim Berechnen auf 100 % umgerechnet)`;
}

/** Gemeinsame Aktionen des Kursformulars. */
export function courseFormActions(course) {
  return {
    addCat(_el, _ev, root) {
      $('#cat-rows', root).insertAdjacentHTML('beforeend', String(catRow()));
      $$('#cat-rows input[name=catName]', root).at(-1).focus();
      updateCatSum(root);
    },
    delCat(el, _ev, root) {
      if ($$('.cat-row', root).length <= 1) return toast('Mindestens eine Kategorie ist nötig.', 'warn');
      el.closest('.cat-row').remove();
      updateCatSum(root);
    },
    level(el, _ev, root) {
      const scale = root.querySelector('select[name=gradeScale]');
      scale.value = el.value === 'SII' ? 'points' : 'notes';
      if (!course) $('#cat-rows', root).innerHTML = String(defaultCategories(el.value).map(catRow).join(''));
      updateCatSum(root);
    },
    saveCourse(form) {
      const fd = new FormData(form);
      const ids = fd.getAll('catId');
      const names = fd.getAll('catName');
      const weights = fd.getAll('catWeight');
      const categories = names.map((n, i) => ({ id: ids[i] || uuid(), name: String(n).trim(), weight: Number(weights[i]) || 0 })).filter((c) => c.name);
      if (!categories.length) return toast('Mindestens eine Kategorie ist nötig.', 'warn');
      const saved = store.put('courses', {
        id: course?.id,
        name: String(fd.get('name')).trim(),
        subject: String(fd.get('subject')).trim(),
        level: fd.get('level'),
        gradeScale: fd.get('gradeScale'),
        schoolYear: String(fd.get('schoolYear')).trim(),
        cumulative: fd.get('cumulative') === 'on',
        categories,
        currentTerm: course?.currentTerm ?? 1,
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
    mount(root) {
      updateCatSum(root);
      root.addEventListener('input', (e) => { if (e.target.name === 'catWeight') updateCatSum(root); });
    },
  };
}

