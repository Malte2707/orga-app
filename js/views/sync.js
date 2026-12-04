// Abgleich zwischen Geräten (Plan c): Wolke-Datei laden → zusammenführen → zurück in die Wolke sichern.
import { store } from '../store.js';
import { html, toast, fmtDate } from '../util.js';
import { formDialog, confirmDialog } from '../ui.js';
import { WolkeProvider, SYNC_FILENAME } from '../sync/provider.js';
import { findDuplicateStudents } from '../sync/merge.js';
import { FORMAT } from '../crypto.js';
import { showGrade } from '../grades.js';

const COL_LABEL = {
  courses: 'Kurs', students: 'Schüler*in', grades: 'Note', termGrades: 'Endnote', notes: 'Notiz',
  checklists: 'Checkliste', checklistEntries: 'Listeneintrag', templates: 'Vorlage', deadlines: 'Frist',
  calendars: 'Schulkalender', absences: 'Fehlzeit', lessons: 'Stundenplan-Eintrag', config: 'Einstellung',
};

// Ergebnis des letzten Ladens in dieser Sitzung (nur im Arbeitsspeicher)
let lastResult = null;
let pulledAt = 0;
// Beim Sperren auch das Ergebnis vergessen (enthält Klartext von Datensätzen)
store.subscribe(() => { if (!store.unlocked) { lastResult = null; pulledAt = 0; } });

export function fmtWhen(ts) {
  if (!ts) return 'noch nie';
  const d = new Date(ts);
  const days = Math.floor((Date.now() - ts) / 86_400_000);
  const time = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  if (days <= 0 && new Date().toDateString() === d.toDateString()) return `heute, ${time} Uhr`;
  if (days <= 1) return `gestern, ${time} Uhr`;
  return `vor ${days} Tagen (${d.toLocaleDateString('de-DE')})`;
}

/** Soll an den Abgleich erinnert werden? Liefert einen Hinweistext oder null. */
export function syncHint() {
  const st = store.syncStatus();
  if (!st.hasData || !st.remindDays) return null;
  const limit = st.remindDays * 86_400_000;
  const last = Math.max(st.lastPullAt ?? 0, st.lastPushAt ?? 0);
  if (!last) return 'Noch nie mit der Wolke abgeglichen.';
  if (Date.now() - last > limit) return `Letzter Abgleich ${fmtWhen(last)}${st.pending ? ` · ${st.pending} Änderungen nicht gesichert` : ''}.`;
  return null;
}

function studentName(id) { return store.get('students', id)?.displayName ?? store.raw('students', id)?.displayName ?? '?'; }

/** Lesbare Beschreibung eines Konflikts (bleibt in der App, nie in Dateien/Erinnerungen). */
export function describeConflict(c) {
  const rec = c.remote.deleted ? c.local : c.remote;
  const course = (id) => store.get('courses', id);
  let what = COL_LABEL[c.col] ?? c.col;
  let detail = '';
  switch (c.col) {
    case 'courses': what += ` „${rec.name ?? ''}“`; break;
    case 'students': what += ` „${rec.displayName ?? ''}“`; break;
    case 'grades': {
      const crs = course(rec.courseId);
      const cat = crs?.categories?.find((x) => x.id === rec.categoryId)?.name ?? '';
      what += ` ${cat ? `(${cat}) ` : ''}für ${studentName(rec.studentId)}`;
      if (!c.local.deleted && !c.remote.deleted) detail = `hier ${showGrade(crs?.gradeScale, c.local.value)}, anderes Gerät ${showGrade(crs?.gradeScale, c.remote.value)}`;
      break;
    }
    case 'termGrades': {
      const crs = course(rec.courseId);
      what += ` Q${rec.term} für ${studentName(rec.studentId)}`;
      if (!c.local.deleted && !c.remote.deleted) detail = `hier ${showGrade(crs?.gradeScale, c.local.final)}, anderes Gerät ${showGrade(crs?.gradeScale, c.remote.final)}`;
      break;
    }
    case 'calendars': what += ` „${rec.name ?? ''}“`; break;
    case 'absences': what += ` von ${studentName(rec.studentId)} am ${fmtDate(rec.date)}`; break;
    case 'notes': what += ` für ${studentName(rec.studentId)} vom ${fmtDate(rec.date)}`; break;
    case 'checklists': case 'templates': case 'deadlines': what += ` „${rec.title ?? ''}“`; break;
    case 'checklistEntries': {
      const list = store.get('checklists', rec.checklistId);
      what += ` in „${list?.title ?? '?'}“${rec.studentId ? ` (${studentName(rec.studentId)})` : rec.text ? ` (${rec.text})` : ''}`;
      break;
    }
    default: break;
  }
  if (c.local.deleted !== c.remote.deleted) detail = c.local.deleted ? 'hier gelöscht, auf dem anderen Gerät geändert' : 'auf dem anderen Gerät gelöscht, hier geändert';
  return { what, detail, winner: c.winner === 'remote' ? 'Stand des anderen Geräts übernommen' : 'Stand dieses Geräts behalten' };
}

async function askForeignPassword() {
  return formDialog({
    title: 'Passwort der Wolke-Datei',
    submitLabel: 'Entschlüsseln',
    body: html`
      <p class="small">Diese Datei wurde auf einem anderen Gerät mit eigenem Schlüssel gespeichert.
        Bitte das App-Passwort dieses anderen Geräts eingeben.</p>
      <label class="field"><span>Passwort der Datei</span><input type="password" name="pw" required autocomplete="off"></label>
      <label class="check"><input type="checkbox" name="adopt" checked>
        <span>Dieses Gerät ab jetzt mit demselben Schlüssel verschlüsseln (empfohlen). Danach gilt hier das Passwort der Datei,
          und die Abfrage entfällt bei künftigen Abgleichen.</span></label>`,
  });
}

export function syncView() {
  const st = store.syncStatus();
  const recent = pulledAt && Date.now() - pulledAt < 15 * 60_000;
  const r = lastResult;
  const dups = r ? findDuplicateStudents({ students: Object.fromEntries(store.all('students').map((s) => [s.id, s])) }) : [];

  return {
    title: 'Abgleich',
    html: html`
      <div class="page-head"><div><a class="back" href="#/einstellungen">‹ Einstellungen</a><h1>Abgleich zwischen Geräten</h1>
        <p class="muted">Über die verschlüsselte Datei <code>${SYNC_FILENAME}</code> in deinem Wolke-Ordner.</p></div></div>

      <section class="card sync-status">
        <dl>
          <div><dt>Dieses Gerät</dt><dd>${st.deviceName || html`<span class="muted">ohne Namen</span>`}
            <button class="linkish small" data-action="rename">ändern</button></dd></div>
          <div><dt>Zuletzt geladen</dt><dd>${fmtWhen(st.lastPullAt)}${st.lastFile ? html`<br><span class="small muted">Datei von ${st.lastFile.deviceName || 'unbenanntem Gerät'}, Stand ${fmtWhen(st.lastFile.exportedAt)}</span>` : ''}</dd></div>
          <div><dt>Zuletzt gesichert</dt><dd>${fmtWhen(st.lastPushAt)}</dd></div>
          <div><dt>Noch nicht gesichert</dt><dd class="${st.pending ? 'warn' : 'ok'}">${st.pending ? `${st.pending} Änderungen` : 'nichts'}</dd></div>
        </dl>
      </section>

      <div class="two-col">
        <section class="card stack step ${recent ? 'step-done' : ''}">
          <h2><span class="step-no">1</span> Wolke-Datei laden</h2>
          <p class="small">Wähle <code>${SYNC_FILENAME}</code> in deinem Wolke-Ordner. Die Daten werden pro Eintrag zusammengeführt:
            die neuere Änderung gewinnt, nichts wird einfach überschrieben.</p>
          <label class="btn primary file-btn">Datei auswählen …<input type="file" accept=".json,application/json" data-change="pull"></label>
          ${recent ? html`<p class="ok small">Geladen ${fmtWhen(pulledAt)}.</p>` : ''}
        </section>
        <section class="card stack step">
          <h2><span class="step-no">2</span> In die Wolke sichern</h2>
          <p class="small">Speichert den zusammengeführten Stand als <code>${SYNC_FILENAME}</code>.
            iPhone/iPad: im Teilen-Menü <strong>„In Dateien sichern“</strong> → Wolke-Ordner → <strong>Ersetzen</strong>.
            Mac: die heruntergeladene Datei in den Wolke-Ordner ziehen und ersetzen.</p>
          <button class="btn ${recent ? 'primary' : ''}" data-action="push">In die Wolke sichern</button>
        </section>
      </div>

      ${r ? html`<section class="card stack">
        <h2>Ergebnis</h2>
        <p>${r.fromRemote} Einträge vom anderen Gerät übernommen · ${r.keptLocal} hier neuer${r.keyAdopted ? ' · Schlüssel angeglichen' : ''}.</p>
        ${r.conflicts.length ? html`<div class="conflicts">
          <h3 class="warn">${r.conflicts.length} ${r.conflicts.length === 1 ? 'Konflikt' : 'Konflikte'} – auf beiden Geräten geändert</h3>
          <p class="small muted">Automatisch gelöst: die neuere Änderung gilt. Bitte kurz prüfen und bei Bedarf korrigieren.</p>
          <ul class="list">${r.conflicts.slice(0, 30).map((c) => { const d = describeConflict(c); return html`<li><div class="grow">
            <strong>${d.what}</strong>${d.detail ? html`<br><span class="small">${d.detail}</span>` : ''}<br><span class="small muted">${d.winner}</span></div></li>`; })}</ul>
          ${r.conflicts.length > 30 ? html`<p class="small muted">… und ${r.conflicts.length - 30} weitere</p>` : ''}
        </div>` : html`<p class="ok">Keine Konflikte.</p>`}
        ${dups.length ? html`<div><h3 class="warn">Mögliche Doppelungen</h3>
          <p class="small muted">Gleicher Name im selben Kurs – vermutlich auf zwei Geräten getrennt angelegt. Eine Person archivieren
            (die Noten bleiben erhalten) oder umbenennen.</p>
          <ul class="list">${dups.map((d) => html`<li><a href="#/kurs/${d.courseId}/schueler">${d.displayName}</a>
            <span class="small muted">${store.get('courses', d.courseId)?.name ?? ''}</span></li>`)}</ul></div>` : ''}
        <p class="small">Jetzt <strong>Schritt 2</strong> ausführen, damit die anderen Geräte diesen Stand bekommen.</p>
      </section>` : ''}

      <section class="card stack">
        <h2>Erinnerung</h2>
        <label class="field"><span>An den Abgleich erinnern (Startseite)</span>
          <select data-change="remind">${[[0, 'nie'], [1, 'nach 1 Tag'], [3, 'nach 3 Tagen'], [7, 'nach 7 Tagen'], [14, 'nach 14 Tagen']].map(([v, l]) => html`<option value="${v}" ${Number(st.remindDays) === v ? 'selected' : ''}>${l}</option>`)}</select></label>
      </section>

      <details class="card prose">
        <summary><strong>Einrichtung des Wolke-Ordners</strong></summary>
        <h3>iPhone / iPad</h3>
        <ol><li>App <strong>Nextcloud</strong> aus dem App Store installieren (Dienst-iPad: ggf. über das MDM bzw. die Schule).</li>
          <li>Server: die Adresse der Schul-Wolke (z. B. <code>https://cloudfiles.…schuldock.de</code>), mit den Schuldock-Zugangsdaten anmelden
            (falls das nicht klappt: in der Wolke unter Einstellungen → Sicherheit ein App-Passwort erzeugen).</li>
          <li>In der <strong>Dateien</strong>-App unter „Orte“ Nextcloud aktivieren. Ordner z. B. <code>Orga-App</code> anlegen.</li>
          <li>Abgleich: <em>Datei auswählen</em> → Nextcloud → <code>Orga-App/${SYNC_FILENAME}</code>; danach <em>In die Wolke sichern</em>
            → „In Dateien sichern“ → derselbe Ordner → Ersetzen.</li></ol>
        <h3>Mac</h3>
        <ol><li>Finder → Gehe zu → <strong>Mit Server verbinden …</strong> (⌘K) → die WebDAV-Adresse aus der Wolke eintragen
            (<code>https://cloudfiles.…schuldock.de/remote.php/dav/files/…/</code>) – oder den Nextcloud-Desktop-Client verwenden.</li>
          <li>Abgleich: <em>Datei auswählen</em> → im Wolke-Ordner <code>${SYNC_FILENAME}</code> wählen; nach <em>In die Wolke sichern</em>
            die Datei aus „Downloads“ in den Wolke-Ordner ziehen und ersetzen.</li></ol>
        <h3>Wichtig</h3>
        <ul><li>Immer erst <strong>laden</strong>, dann <strong>sichern</strong> – und nicht auf zwei Geräten gleichzeitig abgleichen.</li>
          <li>Die Datei ist mit dem App-Passwort verschlüsselt; in der Wolke liegt nichts Lesbares.</li>
          <li>Neues Gerät: beim ersten Start „Mit vorhandener Wolke-Datei einrichten“ wählen.</li></ul>
      </details>`,
    actions: {
      async rename() {
        const fd = await formDialog({ title: 'Name dieses Geräts', body: html`<label class="field"><span>z. B. Mac, iPad, iPhone</span>
          <input name="n" value="${st.deviceName}" maxlength="30" required></label>` });
        if (fd) store.setSetting('deviceName', String(fd.get('n')).trim());
      },
      remind(el) { store.setSetting('syncRemindDays', Number(el.value)); toast('Gespeichert.'); },
      async pull(el) {
        const file = el.files?.[0];
        el.value = '';
        if (!file) return;
        let envelope;
        try { ({ envelope } = await WolkeProvider.pull(file)); } catch (e) { return toast(e.message, 'warn'); }
        if (envelope?.format !== FORMAT) return toast('Das ist keine Orga-App-Datei.', 'warn');
        let pw = null;
        let adopt = false;
        if (!store.sameKey(envelope)) {
          const fd = await askForeignPassword();
          if (!fd) return;
          pw = fd.get('pw');
          adopt = fd.get('adopt') === 'on';
        }
        try {
          const res = await store.importEnvelope(envelope, pw, 'merge', { since: st.lastPullAt ?? 0, adoptKey: adopt });
          store.markPulled(res.meta);
          lastResult = res;
          pulledAt = Date.now();
          toast([
            'Zusammengeführt.',
            res.conflicts.length ? `${res.conflicts.length} Konflikte prüfen.` : '',
            res.keyAdopted ? 'Hier gilt jetzt das Passwort der Datei.' : '',
          ].filter(Boolean).join(' '));
        } catch (e) {
          toast(e.message, 'warn');
        }
      },
      async push() {
        const recentPull = pulledAt && Date.now() - pulledAt < 15 * 60_000;
        if (!recentPull) {
          const first = !st.lastPullAt && !st.lastPushAt;
          const ok = await confirmDialog(first
            ? 'Erstes Gerät? Dann gibt es noch keine Wolke-Datei und du kannst direkt sichern. Liegt dort schon eine, bitte erst Schritt 1 ausführen – sonst gehen Änderungen der anderen Geräte verloren.'
            : 'Du hast die Wolke-Datei in den letzten 15 Minuten nicht geladen. Hat ein anderes Gerät inzwischen gesichert, gehen dessen Änderungen beim Ersetzen verloren. Trotzdem sichern?', { okLabel: 'Trotzdem sichern' });
          if (!ok) return;
        }
        const env = await store.exportEnvelope();
        const res = await WolkeProvider.push(env);
        if (res.cancelled) return;
        store.markPushed();
        toast('Gesichert. Jetzt die Datei in der Wolke ersetzen (falls nicht schon geschehen).');
      },
    },
  };
}
