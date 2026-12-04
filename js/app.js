// Einstieg: Router, Ereignis-Delegation, Sperre, Service Worker.
import { store } from './store.js';
import { $, toast } from './util.js';
import { showLock, startAutoLock, lockNow } from './lock.js';
import { coursesView, newCourseView } from './views/courses.js';
import { courseView } from './views/course.js';
import { studentView } from './views/student.js';
import { settingsView } from './views/settings.js';
import { helpView } from './views/help.js';
import { homeView } from './views/home.js';
import { deadlinesView, schoolYearView } from './views/deadlines.js';
import { syncView } from './views/sync.js';
import { calendarView } from './views/calendar.js';
import { searchView } from './views/search.js';
import { captureView } from './views/capture.js';
import { timetableView } from './views/timetable.js';
import { ensureDivis } from './views/divis.js';
import { listsView, listView, newListView, templatesView, templateEditView } from './views/lists.js';

const main = $('#view');
const lockRoot = $('#lock');
const shell = $('#shell');
let current = null;
let renderQueued = false;

const routes = [
  [/^\/?$/, () => homeView()],
  [/^\/kurse$/, () => coursesView()],
  [/^\/fristen$/, (m, query) => deadlinesView({ query })],
  [/^\/kalender$/, () => calendarView()],
  [/^\/suche$/, () => searchView()],
  [/^\/erfassen$/, (m, query) => captureView({ query })],
  [/^\/stundenplan$/, (m, query) => timetableView({ query })],
  [/^\/fristen\/schuljahr$/, (m, query) => schoolYearView({ query })],
  [/^\/kurs\/neu$/, () => newCourseView()],
  [/^\/kurs\/([\w-]+)$/, (m) => courseView({ id: m[1] })],
  [/^\/kurs\/([\w-]+)\/(schueler|fehlzeiten|listen|bearbeiten)$/, (m, query) => courseView({ id: m[1], tab: m[2], query })],
  [/^\/kurs\/([\w-]+)\/s\/([\w-]+)$/, (m) => studentView({ id: m[1], sid: m[2] })],
  [/^\/einstellungen$/, () => settingsView({}, { onWiped: () => showLock(lockRoot, onUnlocked) })],
  [/^\/hilfe$/, (m, query) => helpView({ query })],
  [/^\/abgleich$/, () => syncView()],
  [/^\/listen$/, (m, query) => listsView({ query })],
  [/^\/liste\/neu$/, (m, query) => newListView({ query })],
  [/^\/liste\/([\w-]+)$/, (m) => listView({ id: m[1] })],
  [/^\/vorlagen$/, (m, query) => templatesView({ query })],
  [/^\/vorlage\/([\w-]+)$/, (m) => templateEditView({ id: m[1] })],
];

function resolve() {
  const [rawPath, qs = ''] = location.hash.replace(/^#/, '').split('?');
  const path = decodeURIComponent(rawPath) || '/';
  const query = new URLSearchParams(qs);
  const SECTIONS = { kurs: 'kurse', '': 'start', liste: 'listen', vorlagen: 'listen', vorlage: 'listen', abgleich: 'einstellungen', kalender: 'fristen', stundenplan: 'kurse' };
  for (const [re, make] of routes) {
    const m = path.match(re);
    if (m) {
      const first = path.split('/')[1] ?? '';
      return { view: make(m, query), section: SECTIONS[first] ?? first };
    }
  }
  return { view: homeView(), section: 'start' };
}

function render() {
  renderQueued = false;
  if (!store.unlocked) {
    shell.hidden = true;
    main.replaceChildren(); // keine Klartextreste im DOM, solange gesperrt
    document.title = 'Orga';
    current = null;
    return;
  }
  shell.hidden = false;
  try { ensureDivis(); } catch (e) { console.error('DiViS-Listen', e); } // schreibt nur bei Abweichungen
  const { view, section } = resolve();
  current = view;
  const wrap = document.createElement('div');
  wrap.className = 'view';
  wrap.innerHTML = String(view.html);
  const prevScroll = scrollY;
  const sameRoute = main.dataset.route === location.hash;
  main.replaceChildren(wrap);
  main.dataset.route = location.hash;
  if (sameRoute) scrollTo(0, prevScroll);
  else {
    scrollTo(0, 0);
    main.focus({ preventScroll: true }); // Screenreader/Tastatur starten auf der neuen Seite
  }
  document.title = view.title ? `${view.title} · Orga` : 'Orga';
  const mail = $('[data-mail]');
  mail.classList.toggle('hidden', !store.settings.mailUrl);
  mail.href = store.settings.mailUrl || '#';
  document.querySelectorAll('[data-nav]').forEach((a) => {
    const nav = a.dataset.nav;
    a.classList.toggle('active', nav === section);
  });
  view.mount?.(wrap);
}

function queueRender() {
  if (renderQueued) return;
  renderQueued = true;
  queueMicrotask(render);
}

async function run(name, el, ev) {
  const fn = current?.actions?.[name];
  if (!fn) return;
  try {
    await fn(el, ev, main.firstElementChild);
  } catch (e) {
    console.error(e);
    toast(e.message || 'Fehler', 'warn');
  }
}

// Ereignis-Delegation für alle Ansichten
main.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-action]');
  if (el && main.contains(el)) { ev.preventDefault(); run(el.dataset.action, el, ev); }
});
main.addEventListener('change', (ev) => {
  const el = ev.target.closest('[data-change]');
  if (el) run(el.dataset.change, el, ev);
});
main.addEventListener('submit', (ev) => {
  const form = ev.target.closest('form[data-submit]');
  if (form) { ev.preventDefault(); run(form.dataset.submit, form, ev); }
});

function onUnlocked() { render(); }

addEventListener('hashchange', queueRender);
addEventListener('orga:rerender', queueRender);
store.subscribe(queueRender);

// Tastatur (Mac): ⌘K / Strg+K oder „/“ öffnet die Suche
addEventListener('keydown', (ev) => {
  if (!store.unlocked || document.querySelector('dialog[open]')) return;
  const typing = ev.target.closest?.('input, textarea, select, [contenteditable]');
  if (((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k') || (ev.key === '/' && !typing)) {
    ev.preventDefault();
    if (location.hash === '#/suche') $('#q')?.focus(); else location.hash = '#/suche';
  }
});
document.querySelectorAll('[data-lock]').forEach((b) => b.addEventListener('click', () => lockNow(lockRoot, onUnlocked)));

startAutoLock(lockRoot, onUnlocked);
showLock(lockRoot, onUnlocked);

// ---------- Service Worker (offline + Updates) ----------
if ('serviceWorker' in navigator && !new URLSearchParams(location.search).has('nosw')) {
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    const offer = (w) => {
      const bar = $('#update-bar');
      bar.hidden = false;
      bar.querySelector('button').onclick = () => w.postMessage('skipWaiting');
    };
    if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w); });
    });
    // Beim Zurückkehren in die App nach Updates schauen
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  }).catch((e) => console.warn('Service Worker nicht registriert', e));
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloaded) return;
    reloaded = true;
    store.lock().finally(() => location.reload());
  });
}
