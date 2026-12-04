// Einfache Tests im Browser: tests/test.html öffnen (über einen lokalen Server).
import { shortenName, parseNameList, parseCsv } from '../js/names.js';
import { mergeData, findDuplicateStudents, changedSince, stripRetired, hasRetired, COLLECTIONS } from '../js/sync/merge.js';
import { divisListId, divisEntryId, divisDeadline, divisPlan, coursesForDeadline, deadlineComplete } from '../js/divis.js';
import { newKdf, deriveKey, deriveRawKey, keyFromRaw, wipeBytes, seal, open } from '../js/crypto.js';
import { wrapRawKey, unwrapRawKey } from '../js/biometric.js';
import { safeMailLink, senderName, mailFromParams, mailFromPasted, mailTitle, mailNoteText, mailRef } from '../js/mail.js';
import { esc, html } from '../js/util.js';
import { daysBetween, endOfWeek, parseLeadDays, schoolYearOf, isRelevant, alarmTrigger, buildIcs } from '../js/deadlines.js';
import { parseIcs, parseIcsDate, expandEvents, occurrenceDates, pruneEvents, normalizeCalendarUrl, rruleSupported } from '../js/ical.js';
import { normalizeMailUrl } from '../js/views/settings.js';
import { matches } from '../js/views/search.js';
import { absenceId, halfYearOf, periodRange, summarize, openExcuses } from '../js/absences.js';
import { isoWeekday, weekType, aWeekRefFor, parsePeriods, lessonsOn, groupBlocks, lessonCount, HOLIDAY_RE } from '../js/timetable.js';
import { parseEuro, fmtEuro, progress, paidState, reminderText, shortcutPayload, shortcutUrl, findStudentNames, entryId } from '../js/checklists.js';

const results = [];
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  results.push(`${ok ? '✔' : '✘'} ${name}${ok ? '' : ` — erwartet ${JSON.stringify(want)}, bekommen ${JSON.stringify(got)}`}`);
};
const near = (name, got, want) => eq(name, Math.round(got * 1000) / 1000, want);

// Namen (Datensparsamkeit)
eq('Komma-Format', shortenName('Müller, Anna'), 'Anna M.');
eq('Vor- und Nachname', shortenName('Anna Lena Schmidt'), 'Anna Lena S.');
eq('nur Vorname', shortenName('Ben'), 'Ben');
eq('schon gekürzt', shortenName('Carla K.'), 'Carla K.');
eq('Liste mit Nummern', parseNameList('1. Anna Müller\n\n- Ben\n'), ['Anna M.', 'Ben']);
eq('CSV mit Kopfzeile, Zusatzspalten verworfen', parseCsv('Nachname;Vorname;Geburtsdatum\nMüller;Anna;01.01.2012\n"Öz";Deniz;02.02.2012'), ['Anna M.', 'Deniz Ö.']);
eq('CSV Name-Spalte', parseCsv('Name,Klasse\nAnna Müller,6c'), ['Anna M.']);

// Merge
const local = { deadlines: { a: { id: 'a', updatedAt: 5, value: '1' }, b: { id: 'b', updatedAt: 9, value: '2' } } };
const remote = { deadlines: { a: { id: 'a', updatedAt: 7, value: '3' }, b: { id: 'b', updatedAt: 3, value: '4' }, c: { id: 'c', updatedAt: 1, deleted: true } } };
const m = mergeData(local, remote);
eq('Merge: neuere Remote-Änderung gewinnt', m.data.deadlines.a.value, '3');
eq('Merge: neuere lokale Änderung bleibt', m.data.deadlines.b.value, '2');
eq('Merge: Tombstone übernommen', m.data.deadlines.c.deleted, true);
eq('Merge: Zähler (ohne since: jede Abweichung)', [m.fromRemote, m.keptLocal, m.conflicts.length], [2, 1, 2]);
// echte Konflikte: nur wenn beide Seiten seit dem letzten Abgleich geändert haben
const m2 = mergeData(
  { deadlines: { x: { id: 'x', updatedAt: 120, value: '2' }, y: { id: 'y', updatedAt: 50, value: '1' } } },
  { deadlines: { x: { id: 'x', updatedAt: 130, value: '3' }, y: { id: 'y', updatedAt: 140, value: '4' } } },
  { since: 100 });
eq('Konflikt nur bei beidseitiger Änderung', m2.conflicts.map((c) => [c.id, c.winner]), [['x', 'remote']]);
eq('Einseitige Änderung wird still übernommen', m2.data.deadlines.y.value, '4');
// gleicher Zeitstempel → deterministisch, beide Richtungen gleiches Ergebnis
const A = { notes: { n: { id: 'n', updatedAt: 5, text: 'A' } } };
const B = { notes: { n: { id: 'n', updatedAt: 5, text: 'B' } } };
eq('Gleichstand konvergiert', mergeData(A, B).data.notes.n.text === mergeData(B, A).data.notes.n.text, true);
// Löschung gegen ältere Änderung
const m3 = mergeData({ notes: { n: { id: 'n', updatedAt: 200, deleted: true } } }, { notes: { n: { id: 'n', updatedAt: 150, text: 'x' } } }, { since: 100 });
eq('Neuere Löschung gewinnt', m3.data.notes.n.deleted, true);
eq('Identische Einträge kein Konflikt', mergeData({ courses: { c: { id: 'c', updatedAt: 1, name: 'A' } } }, { courses: { c: { id: 'c', updatedAt: 1, name: 'A' } } }).conflicts.length, 0);
eq('Dubletten erkannt', findDuplicateStudents({ students: { a: { id: 'a', courseId: 'k', displayName: 'Anna M.' }, b: { id: 'b', courseId: 'k', displayName: 'anna m.' }, c: { id: 'c', courseId: 'z', displayName: 'Anna M.' } } }).length, 1);
eq('Änderungen seit', changedSince({ deadlines: { a: { updatedAt: 5 }, b: { updatedAt: 15 } }, notes: { c: { updatedAt: 20 } } }, 10), 2);

// Notenmodul entfernt: alte Daten werden verworfen
const old = {
  grades: { g: { id: 'g', updatedAt: 1, value: '2' } }, termGrades: { t: { id: 't', updatedAt: 1, final: '2' } },
  courses: { c: { id: 'c', updatedAt: 3, name: 'Musik', categories: [{ id: 'm', weight: 100 }], gradeScale: 'notes', currentTerm: 2, cumulative: false } },
  notes: {},
};
const stripped = stripRetired(old);
eq('Alte Noten erkannt', hasRetired(old), true);
eq('Noten und Endnoten verworfen', ['grades', 'termGrades'].some((c) => c in stripped), false);
eq('Kursfelder der Noten verworfen, Rest bleibt', stripped.courses.c, { id: 'c', updatedAt: 3, name: 'Musik' });
eq('Original unverändert', 'categories' in old.courses.c, true);
eq('Ohne Altdaten: dasselbe Objekt', stripRetired(stripped) === stripped, true);
eq('Sammlungen ohne Noten', COLLECTIONS.includes('grades') || COLLECTIONS.includes('termGrades'), false);
const mOld = mergeData({ courses: { c: { id: 'c', updatedAt: 3, name: 'Musik' } } }, old);
eq('Merge mit altem Gerät: keine Noten, kein Konflikt', ['grades' in mOld.data, mOld.conflicts.length], [false, 0]);

// DiViS-Checkliste
const kurs = { id: 'k1', name: 'Musik 6c', schoolYear: '2026/27' };
const kurs2 = { id: 'k2', name: 'PGW S1', schoolYear: '2026/27' };
const dls = [
  { id: 'd1', category: 'noten', term: 1, date: '2026-11-20', schoolYear: '2026/27' },
  { id: 'd2', category: 'noten', term: 1, date: '2026-11-13', schoolYear: '2026/27', courseId: 'k1' },
  { id: 'd3', category: 'noten', term: 2, date: '2027-01-22', schoolYear: '2026/27' },
  { id: 'd4', category: 'noten', term: 1, date: '2025-11-20', schoolYear: '2025/26' },
  { id: 'd5', category: 'klausur', term: 1, date: '2026-10-01', schoolYear: '2026/27' },
];
eq('Listen-ID ohne Schrägstrich', divisListId('k1', '2026/27'), 'divis-k1-2026-27');
eq('Kursfrist vor allgemeiner Frist', divisDeadline(kurs, 1, dls)?.id, 'd2');
eq('Allgemeine Frist für anderen Kurs', divisDeadline(kurs2, 1, dls)?.id, 'd1');
eq('Anderes Schuljahr zählt nicht', divisDeadline({ ...kurs2, schoolYear: '2025/26' }, 2, dls), null);
eq('Frist ohne Quartal-Treffer', divisDeadline(kurs, 3, dls), null);
const store0 = {};
const raw0 = (col, id) => store0[`${col}/${id}`] ?? null;
const dvPlan = divisPlan([kurs], dls, raw0);
eq('Plan: 1 Liste + 4 Einträge', [dvPlan.filter((p) => p.col === 'checklists').length, dvPlan.filter((p) => p.col === 'checklistEntries').length], [1, 4]);
eq('Plan: Fälligkeit aus Frist', dvPlan.filter((p) => p.col === 'checklistEntries').map((p) => p.rec.dueDate), ['2026-11-13', '2027-01-22', null, null]);
dvPlan.forEach(({ col, rec }) => { store0[`${col}/${rec.id}`] = rec; });
eq('Plan idempotent', divisPlan([kurs], dls, raw0).length, 0);
const moved = dls.map((d) => (d.id === 'd3' ? { ...d, date: '2027-01-29' } : d));
eq('Verschobene Frist aktualisiert nur das Datum', divisPlan([kurs], moved, raw0), [{ col: 'checklistEntries', rec: { id: divisEntryId(divisListId('k1', '2026/27'), 2), dueDate: '2027-01-29' } }]);
store0[`checklists/${divisListId('k1', '2026/27')}`] = { id: divisListId('k1', '2026/27'), deleted: true };
eq('Gelöschte Liste wird nicht neu angelegt', divisPlan([kurs], dls, (col, id) => (col === 'checklists' ? raw0(col, id) : null)).length, 0);
eq('Archivierter Kurs bekommt keine Liste', divisPlan([{ ...kurs, archived: true }], dls, () => null).length, 0);
eq('Allgemeine Frist gilt für alle Kurse des Jahres', coursesForDeadline(dls[0], [kurs, kurs2, { ...kurs, id: 'k3', schoolYear: '2025/26' }]).map((c) => c.id), ['k1', 'k2']);
eq('Frist erledigt, wenn alle abgehakt', deadlineComplete(dls[0], [kurs, kurs2], () => true), true);
eq('Frist offen, wenn einer fehlt', deadlineComplete(dls[0], [kurs, kurs2], (id) => id === 'k1'), false);

// Mail → Orga
const mlink = 'message://%3cABC123.456@mail.schule.example%3e';
eq('Mail-Link gültig', safeMailLink(mlink), mlink);
eq('Mail-Link: andere Schemata abgelehnt', ['javascript:alert(1)', 'https://x.example/%3ca%3e', 'message://%3ca%3e" onclick="x', 'message://abc'].map(safeMailLink), [null, null, null, null]);
eq('Absender: Name aus „Name <Adresse>“', senderName('"Schulleitung Muster" <sl@schule.example>'), 'Schulleitung Muster');
eq('Absender: nur Adresse', senderName('sl@schule.example'), 'sl@schule.example');
const mq = new URLSearchParams(`titel=${encodeURIComponent('AW: Zeugniskonferenz 6c')}&von=${encodeURIComponent('Sekretariat <sek@schule.example>')}&datum=2026-12-05&link=${encodeURIComponent(mlink)}`);
const parsed = mailFromParams(mq);
eq('Mail aus Adresse gelesen', parsed, { subject: 'AW: Zeugniskonferenz 6c', from: 'Sekretariat <sek@schule.example>', date: '2026-12-05', link: mlink });
eq('Mail: Titel ohne AW/WG', mailTitle({ subject: 'AW: WG: Zeugniskonferenz 6c' }), 'Zeugniskonferenz 6c');
eq('Mail: Notiztext', mailNoteText(parsed), 'Mail von Sekretariat: Zeugniskonferenz 6c');
eq('Mail: gespeicherte Angaben', mailRef(parsed), { subject: 'AW: Zeugniskonferenz 6c', from: 'Sekretariat', date: '2026-12-05', link: mlink });
eq('Mail aus eingefügter Adresse', mailFromPasted(`https://malte.example/orga-app/#/erfassen?${mq}`)?.subject, 'AW: Zeugniskonferenz 6c');
eq('Mail: ungültiger Link wird verworfen, Rest bleibt', mailFromParams(new URLSearchParams('titel=Hallo&link=javascript%3Aalert(1)&datum=05.12.2026')), { subject: 'Hallo', from: '', date: null, link: null });
eq('Mail: ohne Betreff und Link → nichts', mailFromParams(new URLSearchParams('von=x')), null);
eq('Mail: Steuerzeichen entfernt', mailFromParams(new URLSearchParams(`titel=${encodeURIComponent('Zeile1\nZeile2')}`)).subject, 'Zeile1 Zeile2');

// Escaping
eq('esc', esc('<b>"x"</b>'), '&lt;b&gt;&quot;x&quot;&lt;/b&gt;');
eq('html escaped Werte', String(html`<p>${'<img src=x onerror=alert(1)>'}</p>`), '<p>&lt;img src=x onerror=alert(1)&gt;</p>');

// Checklisten
eq('Euro "12,50"', parseEuro('12,50'), 1250);
eq('Euro "1.234,5 €"', parseEuro('1.234,5 €'), 123450);
eq('Euro ungültig', parseEuro('abc'), null);
eq('Euro-Format', fmtEuro(1250).replace(/\s/g, ' '), '12,50 €');
const studs = [{ id: 's1' }, { id: 's2' }, { id: 's3' }];
eq('Abhaken 1/3', progress({ type: 'check' }, studs, [{ studentId: 's1', done: true }, { studentId: 's2', done: false }]), { done: 1, total: 3, open: 2, complete: false });
const ap = progress({ type: 'amount', amountCents: 1000 }, studs, [{ studentId: 's1', paidCents: 1000 }, { studentId: 's2', paidCents: 500 }]);
eq('Betrag: Summen', [ap.done, ap.paidCents, ap.dueTotal, ap.outstandingCents], [1, 1500, 3000, 1500]);
eq('Betrag: Status teilweise', paidState({ amountCents: 1000 }, { paidCents: 500 }), 'partial');
eq('To-do-Fortschritt', progress({ type: 'todo' }, [], [{ done: true }, { done: false }]).open, 1);
eq('Erinnerungstext Betrag', reminderText({ list: { type: 'amount', title: 'Klassenfahrt' }, course: { name: '6c' }, p: { open: 6, outstandingCents: 24000 } }).replace(/\s/g, ' '), '6c: Klassenfahrt – 6 Beträge offen (240,00 €)');
eq('Kurzbefehl-Text mit Datum', shortcutPayload('6c: Geld', '2026-12-18'), '6c: Geld\n18.12.2026');
eq('Kurzbefehl-Text ohne Datum', shortcutPayload('6c: Geld', null), '6c: Geld\nohne Datum');
eq('Kurzbefehl-URL', shortcutUrl('a b\nc'), 'shortcuts://run-shortcut?name=OrgaApp-Erinnerung&input=text&text=a%20b%0Ac');
eq('Namensprüfung findet Vornamen', findStudentNames('6c: Anna fehlt noch', ['Anna M.', 'Ben']), ['Anna']);
eq('Namensprüfung ignoriert Teilwörter', findStudentNames('Johannes-Passion', ['Hannes K.']), []);
eq('Namensprüfung ohne Treffer', findStudentNames('6c: 4 offen', ['Anna M.']), []);
eq('Feste Eintrags-ID', entryId('L1', 'S1'), 'L1:S1');

// Fristen
eq('Tage bis', daysBetween('2026-12-04', '2026-12-11'), 7);
eq('Tage über Zeitumstellung', daysBetween('2027-03-27', '2027-03-29'), 2);
eq('Wochenende (Fr → So)', endOfWeek('2026-12-04'), '2026-12-06');
eq('Wochenende (So bleibt So)', endOfWeek('2026-12-06'), '2026-12-06');
eq('Vorlauf parsen', parseLeadDays('2, 7; 7 x'), [7, 2]);
eq('Schuljahr Feb', schoolYearOf('2027-02-01'), '2026/27');
eq('Schuljahr Sep', schoolYearOf('2026-09-01'), '2026/27');
eq('relevant: im Vorlauf', isRelevant({ date: '2027-01-01', leadDays: [30] }, '2026-12-04'), true);
eq('relevant: zu weit weg', isRelevant({ date: '2027-01-01', leadDays: [7] }, '2026-12-04'), false);
eq('relevant: überfällig', isRelevant({ date: '2026-12-01', leadDays: [] }, '2026-12-04'), true);
eq('relevant: erledigt nie', isRelevant({ date: '2026-12-05', done: true }, '2026-12-04'), false);
eq('Alarm ganztägig 7 Tage → 8:00', alarmTrigger(7, false), '-P6DT16H');
eq('Alarm ganztägig am Tag → 8:00', alarmTrigger(0, false), 'PT8H');
eq('Alarm mit Uhrzeit 2 Tage', alarmTrigger(2, true), '-P2D');
const ics = buildIcs([
  { id: 'a1', title: 'Klausur; Teil 1, Kap. 3', date: '2026-12-18', time: '08:00', leadDays: [7, 2], category: 'klausur', courseId: 'c1', updatedAt: 0 },
  { id: 'a2', title: 'Zeugniskonferenz mit einem sehr sehr langen Titel, der über fünfundsiebzig Oktette hinausgeht – äöü', date: '2027-01-20', leadDays: [1], category: 'konferenz' },
], () => 'PGW S3', Date.UTC(2026, 11, 4));
const icsLines = ics.split('\r\n');
eq('ICS: CRLF und Rahmen', [icsLines[0], icsLines.at(-2)], ['BEGIN:VCALENDAR', 'END:VCALENDAR']);
eq('ICS: Escaping', icsLines.includes('SUMMARY:PGW S3: Klausur\\; Teil 1\\, Kap. 3'), true);
eq('ICS: Uhrzeit', icsLines.includes('DTSTART:20261218T080000'), true);
eq('ICS: ganztägig', icsLines.includes('DTSTART;VALUE=DATE:20270120') && icsLines.includes('DTEND;VALUE=DATE:20270121'), true);
eq('ICS: 3 Alarme', icsLines.filter((l) => l === 'BEGIN:VALARM').length, 3);
eq('ICS: Zeilen ≤ 75 Oktette', icsLines.every((l) => new TextEncoder().encode(l).length <= 75), true);

// ICS-Import (Schulkalender)
const cal = parseIcs([
  'BEGIN:VCALENDAR', 'VERSION:2.0', 'X-WR-CALNAME:Schule Termine',
  'BEGIN:VTIMEZONE', 'TZID:Europe/Berlin', 'BEGIN:STANDARD', 'DTSTART:19701025T030000', 'TZOFFSETTO:+0100', 'END:STANDARD', 'END:VTIMEZONE',
  'BEGIN:VEVENT', 'UID:a', 'SUMMARY:Lehrerkonferenz\\, Aula', 'DTSTART;TZID=Europe/Berlin:20261209T150000', 'DTEND;TZID=Europe/Berlin:20261209T173000',
  'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Alarm', 'SUMMARY:Falsch', 'TRIGGER:-PT15M', 'END:VALARM', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:b', 'SUMMARY:Weihnachts', ' ferien', 'DTSTART;VALUE=DATE:20261221', 'DTEND;VALUE=DATE:20270102', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:c', 'SUMMARY:Abgesagt', 'STATUS:CANCELLED', 'DTSTART;VALUE=DATE:20261210', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:d', 'SUMMARY:UTC-Termin', 'DTSTART:20261204T130000Z', 'DURATION:PT45M', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:e', 'SUMMARY:Ganztag ohne Ende', 'DTSTART;VALUE=DATE:20261211', 'LOCATION:Raum 1\\nHaus B', 'END:VEVENT',
  'END:VCALENDAR', ''].join('\r\n'));
const byUid = Object.fromEntries(cal.events.map((e) => [e.uid, e]));
const loc = (ms) => { const d = new Date(ms); const p2 = (n) => String(n).padStart(2, '0'); return { date: `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`, time: `${p2(d.getHours())}:${p2(d.getMinutes())}` }; };
eq('ICS-Import: Kalendername', cal.name, 'Schule Termine');
eq('ICS-Import: abgesagter Termin übersprungen', [cal.events.length, cal.skipped], [4, 1]);
eq('ICS-Import: Text entschärft, VALARM ignoriert', byUid.a.title, 'Lehrerkonferenz, Aula');
eq('ICS-Import: gefaltete Zeile', byUid.b.title, 'Weihnachtsferien');
eq('ICS-Import: ganztägig, Ende inklusive', [byUid.b.allDay, byUid.b.date, byUid.b.endDate], [true, '2026-12-21', '2027-01-01']);
eq('ICS-Import: ohne DTEND = 1 Tag', [byUid.e.date, byUid.e.endDate, byUid.e.loc], ['2026-12-11', '2026-12-11', 'Raum 1\nHaus B']);
eq('ICS-Import: UTC in Ortszeit + Dauer', [byUid.d.time, byUid.d.endTime], [loc(Date.UTC(2026, 11, 4, 13)).time, loc(Date.UTC(2026, 11, 4, 13, 45)).time]);
eq('ICS-Import: fremde Zeitzone umgerechnet', parseIcsDate('20261204T080000', { TZID: 'America/New_York' }), loc(Date.UTC(2026, 11, 4, 13)));
eq('ICS-Import: unbekannte Zeitzone wie geschrieben', parseIcsDate('20261204T080000', { TZID: 'W. Europe Standard Time' }), { date: '2026-12-04', time: '08:00' });
let notIcs = 'kein Fehler';
try { parseIcs('hallo'); } catch { notIcs = 'abgelehnt'; }
eq('ICS-Import: keine Kalenderdatei', notIcs, 'abgelehnt');
eq('RRULE: wöchentlich Di+Do, 5×', occurrenceDates('2026-12-01', 'FREQ=WEEKLY;BYDAY=TU,TH;COUNT=5', '2027-12-31'), ['2026-12-01', '2026-12-03', '2026-12-08', '2026-12-10', '2026-12-15']);
eq('RRULE: alle 2 Wochen bis UNTIL', occurrenceDates('2026-12-02', 'FREQ=WEEKLY;INTERVAL=2;UNTIL=20270113T230000Z', '2027-12-31'), ['2026-12-02', '2026-12-16', '2026-12-30', '2027-01-13']);
eq('RRULE: 2. Montag im Monat', occurrenceDates('2026-12-14', 'FREQ=MONTHLY;BYDAY=2MO;COUNT=3', '2027-12-31'), ['2026-12-14', '2027-01-11', '2027-02-08']);
eq('RRULE: letzter Tag im Monat', occurrenceDates('2027-01-31', 'FREQ=MONTHLY;BYMONTHDAY=-1;COUNT=3', '2027-12-31'), ['2027-01-31', '2027-02-28', '2027-03-31']);
eq('RRULE: 31. fällt in kurzen Monaten aus', occurrenceDates('2027-01-31', 'FREQ=MONTHLY;COUNT=3', '2027-12-31'), ['2027-01-31', '2027-03-31', '2027-05-31']);
eq('RRULE: jährlich', occurrenceDates('2026-10-03', 'FREQ=YEARLY', '2028-12-31'), ['2026-10-03', '2027-10-03', '2028-10-03']);
eq('RRULE: unbekannte Regel → nur erster Termin', [rruleSupported('FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU'), occurrenceDates('2027-03-28', 'FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', '2030-01-01')], [false, ['2027-03-28']]);
const series = [
  { uid: 's', title: 'AG', date: '2026-12-01', time: '14:00', endDate: '2026-12-01', endTime: '15:00', allDay: false, rrule: 'FREQ=WEEKLY', exdates: ['2026-12-08'] },
  { uid: 's', title: 'AG (verlegt)', date: '2026-12-16', time: '14:00', endDate: '2026-12-16', endTime: '15:00', allDay: false, rid: '2026-12-15' },
  { uid: 'f', title: 'Ferien', date: '2026-12-21', time: null, endDate: '2027-01-01', endTime: null, allDay: true },
];
eq('Termine: Ausnahme und verlegter Termin', expandEvents(series, '2026-12-01', '2026-12-20').map((o) => `${o.date} ${o.title}`), ['2026-12-01 AG', '2026-12-16 AG (verlegt)']);
eq('Termine: laufende Ferien im Zeitraum', expandEvents(series, '2026-12-28', '2026-12-28').map((o) => o.title), ['Ferien']);
eq('Termine: Alte Einzeltermine aussortiert', pruneEvents([{ endDate: '2026-01-01' }, { endDate: '2026-11-30' }, { endDate: '2025-01-01', rrule: 'FREQ=YEARLY' }], '2026-12-04').length, 2);
eq('Kalender-Adresse: webcal → https', normalizeCalendarUrl('webcal://example.org/k.ics'), 'https://example.org/k.ics');
eq('Kalender-Adresse: ungültig', normalizeCalendarUrl('javascript:alert(1)'), null);
eq('Mail-Adresse: ohne Schema ergänzt', normalizeMailUrl('schule.example/iserv/mail'), 'https://schule.example/iserv/mail');
eq('Mail-Adresse: nur https', [normalizeMailUrl('http://x.example'), normalizeMailUrl('javascript:alert(1)'), normalizeMailUrl('')], [null, null, '']);
eq('Merge: Schulkalender werden abgeglichen', Object.keys(mergeData({ calendars: {} }, { calendars: { k: { id: 'k', updatedAt: 1, name: 'X' } } }).data.calendars), ['k']);

// Suche
eq('Suche: Umlaute und Groß/klein egal', [matches('Jonas Müller', 'muller'), matches('Jonas Müller', 'MÜL'), matches('Straße', 'strasse')], [true, true, true]);
eq('Suche: alle Wörter müssen passen', [matches('Anna B. PGW 9a', 'anna 9a'), matches('Anna B. PGW 9a', 'anna 9b')], [true, false]);

// Fehlzeiten
eq('Fehlzeit: fester Schlüssel', absenceId('k', 's', '2026-12-04'), 'k:s:2026-12-04');
eq('Halbjahr: Dezember / Januar / Februar / Juli', ['2026-12-04', '2027-01-31', '2027-02-01', '2027-07-15'].map((d) => halfYearOf(d).half), [1, 1, 2, 2]);
eq('Zeitraum: aktuelles Halbjahr', periodRange('hj', '2027-03-10'), { from: '2027-02-01', to: '2027-07-31', label: '2. Halbjahr 2026/27' });
eq('Zeitraum: Schuljahr', [periodRange('sj', '2026-09-01').from, periodRange('sj', '2026-09-01').to], ['2026-08-01', '2027-07-31']);
const absList = [
  { kind: 'absent', lessons: 2, excused: true, date: '2026-12-01' },
  { kind: 'absent', lessons: 1, excused: false, date: '2026-12-02' },
  { kind: 'absent', lessons: 3, excused: null, date: '2026-11-30' },
  { kind: 'late', minutes: 10, date: '2026-12-03' },
];
eq('Fehlzeiten: Summen', summarize(absList), { lessons: 6, unexcused: 1, open: 3, excused: 2, days: 3, late: 1, lateMinutes: 10 });
eq('Fehlzeiten: offene Entschuldigungen', openExcuses(absList).map((a) => a.date), ['2026-11-30']);

// Stundenplan
eq('Wochentag: Fr / So', [isoWeekday('2026-12-04'), isoWeekday('2026-12-06')], [5, 7]);
const abCfg = { abWeeks: true, aWeekRef: aWeekRefFor('2026-12-02', 'B') };
eq('A/B-Woche: diese B, nächste A, übernächste B', ['2026-12-04', '2026-12-07', '2026-12-14', '2026-11-23'].map((d) => weekType(d, abCfg)), ['B', 'A', 'B', 'A']);
eq('A/B-Woche: aus', weekType('2026-12-04', { abWeeks: false }), '');
eq('Raster: Formate', parsePeriods('8.00 – 8.45\n1. 08:50-09:35\n\n09:55 bis 10:40'), [{ start: '08:00', end: '08:45' }, { start: '08:50', end: '09:35' }, { start: '09:55', end: '10:40' }]);
let badRaster = 'kein Fehler';
try { parsePeriods('08:45-08:00'); } catch { badRaster = 'abgelehnt'; }
eq('Raster: Ende vor Beginn abgelehnt', badRaster, 'abgelehnt');
const plan = [
  { id: '1', weekday: 5, period: 1, courseId: 'pgw' }, { id: '2', weekday: 5, period: 2, courseId: 'pgw' },
  { id: '3', weekday: 5, period: 3, courseId: 'mu', week: 'A' }, { id: '4', weekday: 5, period: 3, courseId: 'sem', week: 'B' },
  { id: '5', weekday: 5, period: 5, title: 'Aufsicht' }, { id: '6', weekday: 4, period: 1, courseId: 'mu' },
];
eq('Stundenplan: Freitag in B-Woche', lessonsOn('2026-12-04', plan, abCfg).map((l) => l.id), ['1', '2', '4', '5']);
eq('Stundenplan: Doppelstunde zusammengefasst', groupBlocks(lessonsOn('2026-12-04', plan, abCfg)).map((b) => `${b.from}-${b.to}:${b.courseId ?? b.title}`), ['1-2:pgw', '3-3:sem', '5-5:Aufsicht']);
eq('Stundenplan: Wochenende leer', lessonsOn('2026-12-05', plan, abCfg), []);
eq('Stundenplan: Fehlstunden-Vorschlag', [lessonCount('pgw', '2026-12-04', plan, abCfg), lessonCount('mu', '2026-12-04', plan, abCfg)], [2, 0]);
eq('Ferien erkannt', ['Weihnachtsferien', 'Unterrichtsfreier Tag', 'Elternsprechtag'].map((t) => HOLIDAY_RE.test(t)), [true, true, false]);

// Krypto
const kdf = newKdf();
const t0 = performance.now();
const key = await deriveKey('richtiges-Passwort', kdf);
const ms = Math.round(performance.now() - t0);
const env = await seal(key, kdf, { hallo: 'Welt', n: 1 });
eq('Krypto: Rundreise', await open(key, env), { hallo: 'Welt', n: 1 });
eq('Krypto: Klartext nicht im Umschlag', JSON.stringify(env).includes('Welt'), false);
let wrong = 'kein Fehler';
try { await open(await deriveKey('falsch', kdf), env); } catch (e) { wrong = e.message; }
eq('Krypto: falsches Passwort wird abgelehnt', wrong, 'Falsches Passwort oder beschädigte Daten');
let weak = 'kein Fehler';
try { await deriveKey('x', { ...kdf, iterations: 1000 }); } catch { weak = 'abgelehnt'; }
eq('Krypto: zu wenige Iterationen abgelehnt', weak, 'abgelehnt');
results.push(`ℹ PBKDF2 (${kdf.iterations} Iterationen) dauerte ${ms} ms`);

// Touch ID / Face ID: Datenschlüssel mit PRF-Geheimnis verschlüsselt (ohne echten Passkey getestet)
const raw = await deriveRawKey('richtiges-Passwort', kdf);
eq('Bio: Rohschlüssel 32 Byte', raw.length, 32);
eq('Bio: Rohschlüssel öffnet den Tresor wie das Passwort', await open(await keyFromRaw(raw), env), { hallo: 'Welt', n: 1 });
const prf = crypto.getRandomValues(new Uint8Array(32));
const prfSalt = crypto.getRandomValues(new Uint8Array(32));
const wrappedRec = { ...(await wrapRawKey(prf, prfSalt, raw, kdf.salt)), kdfSalt: kdf.salt };
eq('Bio: Hülle enthält den Schlüssel nicht im Klartext', wrappedRec.wrapped.includes(btoa(String.fromCharCode(...raw)).slice(0, 20)), false);
const back = await unwrapRawKey(prf, prfSalt, wrappedRec);
eq('Bio: Entpacken liefert denselben Schlüssel', [...back], [...raw]);
eq('Bio: entpackter Schlüssel öffnet den Tresor', await open(await keyFromRaw(back), env), { hallo: 'Welt', n: 1 });
let bioWrong = 'kein Fehler';
try { await unwrapRawKey(crypto.getRandomValues(new Uint8Array(32)), prfSalt, wrappedRec); } catch { bioWrong = 'abgelehnt'; }
eq('Bio: anderes Passkey-Geheimnis abgelehnt', bioWrong, 'abgelehnt');
let bioSalt = 'kein Fehler';
try { await unwrapRawKey(prf, prfSalt, { ...wrappedRec, kdfSalt: newKdf().salt }); } catch { bioSalt = 'abgelehnt'; }
eq('Bio: nach Passwortwechsel (anderes Salz) abgelehnt', bioSalt, 'abgelehnt');
wipeBytes(raw);
eq('Bio: Rohschlüssel nach Gebrauch gelöscht', raw.every((b) => b === 0), true);

const failed = results.filter((r) => r.startsWith('✘')).length;
document.getElementById('out').textContent = `${failed ? `${failed} FEHLGESCHLAGEN` : 'ALLE TESTS BESTANDEN'}\n\n${results.join('\n')}`;
window.testResult = { failed, results };
