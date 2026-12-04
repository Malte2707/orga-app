// Service Worker: hält die App offline verfügbar. Es werden nur Programmdateien gecacht, keine Daten.
// Bei jeder Änderung an einer Datei VERSION erhöhen, damit Geräte das Update bekommen.
const VERSION = 'orga-v1.8.0';

const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/app.js',
  './js/util.js',
  './js/crypto.js',
  './js/db.js',
  './js/store.js',
  './js/divis.js',
  './js/biometric.js',
  './js/mail.js',
  './js/views/capture.js',
  './js/views/divis.js',
  './js/names.js',
  './js/ui.js',
  './js/lock.js',
  './js/demo.js',
  './js/checklists.js',
  './js/views/lists.js',
  './js/deadlines.js',
  './js/views/deadlines.js',
  './js/views/home.js',
  './js/views/sync.js',
  './js/ical.js',
  './js/views/calendar.js',
  './js/views/search.js',
  './js/absences.js',
  './js/timetable.js',
  './js/views/absences.js',
  './js/views/timetable.js',
  './js/sync/merge.js',
  './js/sync/provider.js',
  './js/views/courses.js',
  './js/views/course.js',
  './js/views/student.js',
  './js/views/settings.js',
  './js/views/help.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ASSETS)));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (e) => {
  if (e.data === 'skipWaiting') self.skipWaiting();
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // fremde Server (z. B. WebDAV) nie cachen
  if (req.mode === 'navigate' && (url.pathname.endsWith('/') || url.pathname.endsWith('/index.html'))) {
    e.respondWith(caches.match('./index.html').then((r) => r || fetch(req)));
    return;
  }
  e.respondWith(caches.match(req, { ignoreSearch: true }).then((r) => r || fetch(req)));
});
