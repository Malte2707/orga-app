// Schulkalender: .ics-Datei oder -Adresse einlesen (nur lesend), Termine anzeigen, als Frist übernehmen.
//
// Calendar { id, name, source: 'file'|'url', url?, fileName?, importedAt, hidden?, events: Event[] }  (siehe ical.js)

import { store } from '../store.js';
import { html, todayISO, toast, readFileText } from '../util.js';
import { formDialog, confirmDialog } from '../ui.js';
import { parseIcs, pruneEvents, expandEvents, rruleSupported, normalizeCalendarUrl } from '../ical.js';
import { addDays, daysBetween, weekdayDate } from '../deadlines.js';
import { editDeadline } from './deadlines.js';

const shortDay = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' });

/** Alle sichtbaren Kalendertermine im Zeitraum, mit Kalendername. */
export function calendarOccurrences(from, to) {
  return store.all('calendars', (c) => !c.hidden).flatMap((c) => expandEvents(c.events ?? [], from, to).map((o) => ({ ...o, cal: c.name })))
    .sort((a, b) => a.date.localeCompare(b.date) || Number(!a.allDay) - Number(!b.allDay) || (a.time ?? '').localeCompare(b.time ?? ''));
}

export const hasCalendars = () => store.all('calendars', (c) => !c.hidden).length > 0;

function when(o) {
  const multi = o.endDate !== o.date;
  if (o.allDay) return multi ? `${shortDay(o.date)} – ${shortDay(o.endDate)}` : 'ganztägig';
  const t = o.endTime && o.endTime !== o.time ? `${o.time}–${o.endTime} Uhr` : `${o.time} Uhr`;
  return multi ? `${shortDay(o.date)} ${o.time} – ${shortDay(o.endDate)} ${o.endTime}` : t;
}

/** Termine nach Tagen gruppiert (laufende mehrtägige Termine erscheinen am ersten Tag des Zeitraums). */
export function agendaHtml(occ, from, { showCal = true } = {}) {
  const today = todayISO();
  const days = new Map();
  for (const o of occ) {
    const d = o.date < from ? from : o.date;
    if (!days.has(d)) days.set(d, []);
    days.get(d).push(o);
  }
  const label = (d) => {
    const n = daysBetween(today, d);
    return n === 0 ? 'Heute' : n === 1 ? 'Morgen' : weekdayDate(d);
  };
  return html`<div class="agenda">${[...days.entries()].map(([d, list]) => html`
    <h3 class="agenda-day ${d === today ? 'today' : ''}">${label(d)}</h3>
    <ul class="list ev-list">${list.map((o) => html`<li>
      <span class="ev-time small">${when(o)}</span>
      <span class="grow"><span class="ev-title">${o.title}</span>
        ${o.loc || (showCal && o.cal) ? html`<br><span class="small muted">${[o.loc, showCal ? o.cal : ''].filter(Boolean).join(' · ')}</span>` : ''}</span>
      <button type="button" class="icon-btn" data-action="evToDeadline" data-title="${o.title}" data-date="${o.date}" data-time="${o.allDay ? '' : o.time}"
        title="Als Frist übernehmen" aria-label="Als Frist übernehmen: ${o.title}">＋</button>
    </li>`)}</ul>`)}</div>`;
}

/** Aktion für alle Ansichten mit Agenda. */
export const calendarActions = {
  async evToDeadline(el) {
    const { title, date, time } = el.dataset;
    if (await editDeadline(null, { title, date, time, category: 'termin' })) toast('Als Frist übernommen.');
  },
};

// ---------------- Import ----------------

async function fetchIcs(url) {
  let res;
  try {
    res = await fetch(url, { credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' });
  } catch {
    const e = new Error('Die Adresse lässt sich aus der App nicht abrufen (Server erlaubt keinen Zugriff von Web-Apps). Bitte die .ics-Datei herunterladen und als Datei importieren.');
    e.code = 'CORS';
    throw e;
  }
  if (!res.ok) throw new Error(`Abruf fehlgeschlagen (HTTP ${res.status}).`);
  return res.text();
}

/**
 * Liest Kalendertext ein und legt den Kalender an bzw. ersetzt einen vorhandenen.
 * @returns {object} gespeicherter Kalender
 */
export function saveCalendar(text, { id, name, source, url, fileName }) {
  const parsed = parseIcs(text);
  const events = pruneEvents(parsed.events, todayISO());
  if (!parsed.events.length) throw new Error('Die Datei enthält keine Termine.');
  const prev = id ? store.get('calendars', id) : null;
  return store.put('calendars', {
    id,
    name: prev?.name || name || parsed.name || 'Kalender',
    source,
    url: url ?? prev?.url ?? null,
    fileName: fileName ?? prev?.fileName ?? null,
    importedAt: Date.now(),
    hidden: prev?.hidden ?? false,
    events,
  });
}

function importedToast(cal) {
  const unsupported = cal.events.filter((e) => e.rrule && !rruleSupported(e.rrule)).length;
  toast(`„${cal.name}“: ${cal.events.length} Termine eingelesen${unsupported ? `, ${unsupported} Serien mit unbekannter Regel (nur erster Termin)` : ''}.`);
}

// ---------------- Ansicht ----------------

export function calendarView() {
  const today = todayISO();
  const cals = store.all('calendars').sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const to = addDays(today, 30);
  const occ = calendarOccurrences(today, to);
  const fmtImported = (ms) => new Date(ms).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

  return {
    title: 'Schulkalender',
    html: html`
      <div class="page-head"><div><p class="muted"><a href="#/fristen">← Fristen</a></p><h1>Schulkalender</h1></div></div>
      <div class="two-col">
        <section class="card stack">
          <h2>Kalender einlesen</h2>
          <p class="small">Die Termine erscheinen auf der Startseite und hier. Die App liest nur – im Kalender selbst ändert sich nichts.</p>
          <label class="btn primary file-btn">.ics-Datei wählen …
            <input type="file" accept=".ics,text/calendar" data-change="importFile"></label>
          <form class="stack" data-submit="importUrl">
            <label class="field"><span>… oder Adresse (https:// oder webcal://)</span>
              <input name="url" type="text" inputmode="url" autocapitalize="off" spellcheck="false" placeholder="https://…/kalender.ics" autocomplete="off" required></label>
            <button class="btn" type="submit">Von Adresse laden</button>
          </form>
          <p class="small muted">Viele Schulserver erlauben Web-Apps keinen Abruf. Dann: Datei herunterladen bzw. am Mac in
            Kalender exportieren und hier als Datei einlesen. Anleitung in der <a href="#/hilfe">Hilfe</a>.</p>
        </section>
        <section class="card stack">
          <h2>Eingelesene Kalender</h2>
          ${cals.length ? html`<ul class="list cal-list">${cals.map((c) => html`<li>
            <span class="grow"><strong class="${c.hidden ? 'muted' : ''}">${c.name}</strong>${c.hidden ? html` <span class="small muted">(ausgeblendet)</span>` : ''}<br>
              <span class="small muted">${c.events?.length ?? 0} Termine · ${c.source === 'url' ? 'Adresse' : c.fileName || 'Datei'} · Stand ${fmtImported(c.importedAt)}</span></span>
            <span class="list-actions">
              ${c.source === 'url'
                ? html`<button type="button" class="btn small" data-action="refresh" data-cid="${c.id}">Aktualisieren</button>`
                : html`<label class="btn small file-btn">Neue Datei<input type="file" accept=".ics,text/calendar" data-change="replaceFile" data-cid="${c.id}"></label>`}
              <button type="button" class="btn small ghost" data-action="toggle" data-cid="${c.id}">${c.hidden ? 'Einblenden' : 'Ausblenden'}</button>
              <button type="button" class="icon-btn" data-action="rename" data-cid="${c.id}" title="Umbenennen" aria-label="Umbenennen">✎</button>
              <button type="button" class="icon-btn" data-action="removeCal" data-cid="${c.id}" title="Entfernen" aria-label="Entfernen">✕</button>
            </span></li>`)}</ul>`
          : html`<p class="muted">Noch kein Kalender eingelesen.</p>`}
          <p class="small muted">Eingelesene Kalender liegen verschlüsselt in der App und werden beim Abgleich mit übertragen.
            Am Mac einlesen genügt.</p>
        </section>
      </div>
      ${cals.length ? html`<section class="card">
        <h2>Nächste 30 Tage</h2>
        ${occ.length ? agendaHtml(occ, today, { showCal: cals.length > 1 }) : html`<p class="muted">Keine Termine in den nächsten 30 Tagen.</p>`}
      </section>` : ''}`,
    actions: {
      ...calendarActions,
      async importFile(el) {
        const file = el.files?.[0];
        el.value = '';
        if (!file) return;
        const text = await readFileText(file);
        const base = file.name.replace(/\.ics$/i, '');
        const parsedName = parseIcs(text).name || base;
        const same = store.all('calendars', (c) => c.name === parsedName || (c.fileName && c.fileName === file.name));
        let id;
        if (same.length && await confirmDialog(`Es gibt schon „${same[0].name}“. Durch die neue Datei ersetzen?`, { okLabel: 'Ersetzen' })) id = same[0].id;
        importedToast(saveCalendar(text, { id, name: parsedName, source: 'file', fileName: file.name }));
      },
      async replaceFile(el) {
        const file = el.files?.[0];
        el.value = '';
        if (!file) return;
        importedToast(saveCalendar(await readFileText(file), { id: el.dataset.cid, source: 'file', fileName: file.name }));
      },
      async importUrl(form) {
        const url = normalizeCalendarUrl(new FormData(form).get('url'));
        if (!url) return toast('Bitte eine gültige Adresse (https:// oder webcal://) eingeben.', 'warn');
        const btn = form.querySelector('button');
        btn.disabled = true;
        try {
          const text = await fetchIcs(url);
          const existing = store.all('calendars', (c) => c.url === url)[0];
          importedToast(saveCalendar(text, { id: existing?.id, name: new URL(url).hostname, source: 'url', url }));
        } finally { btn.disabled = false; }
      },
      async refresh(el) {
        const cal = store.get('calendars', el.dataset.cid);
        el.disabled = true;
        try { importedToast(saveCalendar(await fetchIcs(cal.url), { id: cal.id, source: 'url' })); } finally { el.disabled = false; }
      },
      toggle(el) {
        const cal = store.get('calendars', el.dataset.cid);
        store.put('calendars', { id: cal.id, hidden: !cal.hidden });
      },
      async rename(el) {
        const cal = store.get('calendars', el.dataset.cid);
        const fd = await formDialog({
          title: 'Kalender umbenennen',
          body: html`<label class="field"><span>Name</span><input name="name" value="${cal.name}" required autocomplete="off"></label>`,
        });
        if (fd) store.put('calendars', { id: cal.id, name: String(fd.get('name')).trim() || cal.name });
      },
      async removeCal(el) {
        const cal = store.get('calendars', el.dataset.cid);
        if (await confirmDialog(`„${cal.name}“ aus der App entfernen? (Der Kalender selbst bleibt unverändert.)`, { okLabel: 'Entfernen', danger: true })) {
          store.remove('calendars', cal.id);
        }
      },
    },
  };
}
