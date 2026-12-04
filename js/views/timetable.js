// Stundenplan: Wochenraster bearbeiten, A/B-Wochen, „Heute im Unterricht“ für die Startseite.
import { store } from '../store.js';
import { html, todayISO, toast } from '../util.js';
import { formDialog, confirmDialog } from '../ui.js';
import {
  CONFIG_ID, WEEKDAYS, WEEKDAYS_SHORT, weekType, isoWeekday, aWeekRefFor, parsePeriods, periodsText, lessonsOn, groupBlocks, HOLIDAY_RE,
} from '../timetable.js';
import { addDays } from '../deadlines.js';
import { timetableConfig } from './absences.js';
import { calendarOccurrences } from './calendar.js';

const courseLabel = (l) => (l.courseId ? store.get('courses', l.courseId)?.name ?? '(gelöschter Kurs)' : l.title || '–');

function courseOptions(selected) {
  const courses = store.all('courses', (c) => !c.archived).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  return html`<option value="">– kein Kurs (eigener Titel) –</option>${courses.map((c) => html`<option value="${c.id}" ${c.id === selected ? 'selected' : ''}>${c.name}</option>`)}`;
}

async function editSlot(weekday, period, existing, config, viewWeek) {
  const l = existing ?? { courseId: '', title: '', room: '', week: '' };
  const periods = config.periods;
  const fd = await formDialog({
    title: `${WEEKDAYS[weekday - 1]}, ${period}. Stunde`,
    submitLabel: 'Speichern',
    body: html`
      <label class="field"><span>Kurs</span><select name="courseId">${courseOptions(l.courseId)}</select></label>
      <div class="row-2">
        <label class="field"><span>… oder Titel (z. B. Aufsicht, Konferenz)</span><input name="title" value="${l.title ?? ''}" autocomplete="off"></label>
        <label class="field"><span>Raum</span><input name="room" value="${l.room ?? ''}" autocomplete="off"></label>
      </div>
      ${config.abWeeks ? html`<label class="field"><span>Woche</span><select name="week">
        ${[['', 'jede Woche'], ['A', 'nur A-Woche'], ['B', 'nur B-Woche']].map(([k, t]) => html`<option value="${k}" ${(existing ? l.week : '') === k ? 'selected' : ''}>${t}</option>`)}</select></label>` : ''}
      ${!existing && period < periods.length ? html`<label class="check"><input type="checkbox" name="double"><span>Doppelstunde (auch ${period + 1}. Stunde)</span></label>` : ''}
      ${existing ? html`<label class="check"><input type="checkbox" name="remove"><span>Diese Stunde aus dem Plan entfernen</span></label>` : ''}`,
    validate: (f) => (f.get('remove') || f.get('courseId') || String(f.get('title')).trim() ? null : 'Bitte einen Kurs wählen oder einen Titel eingeben.'),
  });
  if (!fd) return;
  if (fd.get('remove')) { store.remove('lessons', existing.id); return; }
  const rec = {
    weekday, courseId: fd.get('courseId') || null, title: fd.get('courseId') ? '' : String(fd.get('title')).trim(),
    room: String(fd.get('room')).trim(), week: config.abWeeks ? fd.get('week') ?? '' : (existing?.week ?? ''),
  };
  store.put('lessons', { id: existing?.id, ...rec, period });
  if (fd.get('double')) {
    const clash = store.all('lessons', (x) => x.weekday === weekday && x.period === period + 1 && (!x.week || !rec.week || x.week === rec.week));
    if (!clash.length) store.put('lessons', { ...rec, period: period + 1 });
    else toast(`Die ${period + 1}. Stunde ist schon belegt.`, 'warn');
  }
}

async function editConfig(config) {
  const today = todayISO();
  const fd = await formDialog({
    title: 'Stundenraster',
    body: html`
      <label class="field"><span>Zeiten je Stunde (eine Zeile pro Stunde)</span>
        <textarea name="periods" rows="10" spellcheck="false">${periodsText(config.periods)}</textarea></label>
      <label class="check"><input type="checkbox" name="ab" ${config.abWeeks ? 'checked' : ''}><span>A/B-Wochen (Stunden nur in jeder zweiten Woche)</span></label>
      <label class="field"><span>Diese Woche ist eine …</span><select name="thisWeek">
        ${['A', 'B'].map((t) => html`<option value="${t}" ${(weekType(today, config) || 'A') === t ? 'selected' : ''}>${t}-Woche</option>`)}</select></label>`,
    validate: (f) => { try { parsePeriods(f.get('periods')); return null; } catch (e) { return e.message; } },
  });
  if (!fd) return;
  const periods = parsePeriods(fd.get('periods'));
  const beyond = store.all('lessons', (l) => l.period > periods.length);
  if (beyond.length && !(await confirmDialog(`${beyond.length} Einträge liegen nach der ${periods.length}. Stunde und werden entfernt. Fortfahren?`, { okLabel: 'Fortfahren', danger: true }))) return;
  beyond.forEach((l) => store.remove('lessons', l.id));
  const ab = fd.get('ab') === 'on';
  store.put('config', { id: CONFIG_ID, periods, abWeeks: ab, aWeekRef: ab ? aWeekRefFor(today, fd.get('thisWeek')) : config.aWeekRef });
  toast('Stundenraster gespeichert.');
}

export function timetableView({ query }) {
  const config = timetableConfig();
  const today = todayISO();
  const currentWeek = weekType(today, config);
  const viewWeek = config.abWeeks ? (['A', 'B'].includes(query.get('woche')) ? query.get('woche') : currentWeek) : '';
  const lessons = store.all('lessons');
  const todayWd = isoWeekday(today);
  const cell = (wd, p) => lessons.filter((l) => l.weekday === wd && l.period === p && (!viewWeek || !l.week || l.week === viewWeek));

  return {
    title: 'Stundenplan',
    html: html`
      <div class="page-head">
        <div><a class="back" href="#/kurse">‹ Kurse</a><h1>Stundenplan</h1></div>
        <div class="head-actions">
          ${config.abWeeks ? html`<div class="segmented" role="group" aria-label="Woche">${['A', 'B'].map((w) => html`<a href="#/stundenplan?woche=${w}" class="seg-link ${w === viewWeek ? 'active' : ''}" aria-current="${w === viewWeek ? 'true' : 'false'}">${w}-Woche${w === currentWeek ? ' (jetzt)' : ''}</a>`)}</div>` : ''}
          <button class="btn" data-action="config">Stundenraster</button>
        </div>
      </div>
      ${lessons.length ? '' : html`<p class="muted">Tippe auf ein Feld, um eine Stunde einzutragen. Doppelstunden lassen sich in einem Schritt anlegen.</p>`}
      <div class="table-wrap"><table class="tt">
        <thead><tr><th scope="col" class="tt-p">Std.</th>${WEEKDAYS_SHORT.map((d, i) => html`<th scope="col" class="${i + 1 === todayWd ? 'today' : ''}">${d}</th>`)}</tr></thead>
        <tbody>${config.periods.map((per, pi) => {
          const p = pi + 1;
          return html`<tr><th scope="row" class="tt-p">${p}.<br><span class="small muted">${per.start}<br>${per.end}</span></th>
            ${[1, 2, 3, 4, 5].map((wd) => {
              const ls = cell(wd, p);
              return html`<td class="${wd === todayWd ? 'today' : ''}">${ls.length
                ? ls.map((l) => html`<button type="button" class="tt-slot ${l.courseId ? '' : 'other'}" data-action="slot" data-wd="${wd}" data-p="${p}" data-lid="${l.id}">
                    <span class="tt-name">${courseLabel(l)}</span>${l.room ? html`<span class="tt-room">${l.room}</span>` : ''}${l.week && !viewWeek ? html`<span class="tt-room">${l.week}</span>` : ''}${l.week && viewWeek ? html`<span class="tt-room">nur ${l.week}</span>` : ''}</button>`)
                : html`<button type="button" class="tt-empty" data-action="slot" data-wd="${wd}" data-p="${p}" aria-label="${WEEKDAYS[wd - 1]}, ${p}. Stunde eintragen">＋</button>`}</td>`;
            })}</tr>`;
        })}</tbody>
      </table></div>
      <p class="small muted">Der Stundenplan wird mit abgeglichen. Auf der Startseite erscheint „Heute im Unterricht“ mit Abkürzung zur Anwesenheit;
        bei der Anwesenheit wird die Zahl der Stunden aus dem Plan vorgeschlagen.</p>`,
    actions: {
      async slot(el) {
        const existing = el.dataset.lid ? store.get('lessons', el.dataset.lid) : null;
        await editSlot(Number(el.dataset.wd), Number(el.dataset.p), existing, config, viewWeek);
      },
      async config() { await editConfig(config); },
    },
  };
}

/** Freier Tag laut Schulkalender? → Titel des Termins */
function holidayToday(today) {
  try {
    return calendarOccurrences(today, today).find((o) => o.allDay && HOLIDAY_RE.test(o.title))?.title ?? null;
  } catch { return null; }
}

/** Karte „Heute im Unterricht“ (oder nächster Schultag am Wochenende) für die Startseite. */
export function todayLessonsCard(today = todayISO()) {
  const lessons = store.all('lessons');
  if (!lessons.length) return '';
  const config = timetableConfig();
  let day = today;
  while (isoWeekday(day) > 5) day = addDays(day, 1); // am Wochenende: nächster Montag
  const isToday = day === today;
  const holiday = holidayToday(day);
  const blocks = groupBlocks(lessonsOn(day, lessons, config));
  const per = config.periods;
  const wt = weekType(day, config);
  const heading = isToday ? 'Heute im Unterricht' : `${new Date(`${day}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'long' })} im Unterricht`;
  return html`<section class="card today-card">
    <div class="section-head"><h2>${heading}${wt ? html` <span class="badge">${wt}-Woche</span>` : ''}</h2><a class="small" href="#/stundenplan">Stundenplan</a></div>
    ${holiday ? html`<p class="muted">Laut Schulkalender: ${holiday}</p>`
    : blocks.length ? html`<ul class="list lesson-list">${blocks.map((b) => {
      const time = per[b.from - 1] && per[b.to - 1] ? `${per[b.from - 1].start}–${per[b.to - 1].end}` : '';
      return html`<li>
        <span class="lesson-p small muted">${b.from === b.to ? `${b.from}.` : `${b.from}.–${b.to}.`} Std.<br>${time}</span>
        <span class="grow">${b.courseId ? html`<a href="#/kurs/${b.courseId}">${courseLabel(b)}</a>` : html`<strong>${b.title}</strong>`}${b.room ? html`<br><span class="small muted">Raum ${b.room}</span>` : ''}</span>
        ${b.courseId && isToday ? html`<a class="btn small" href="#/kurs/${b.courseId}/fehlzeiten?datum=${day}">Anwesenheit</a>` : ''}
      </li>`;
    })}</ul>` : html`<p class="muted">Kein Unterricht eingetragen.</p>`}
  </section>`;
}
