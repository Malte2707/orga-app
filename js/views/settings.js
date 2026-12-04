// Einstellungen: Sperre, Passwort, Sicherung (Export/Import), Sync-Status, Speicher, Löschen.
import { store } from '../store.js';
import { html, toast, fmtDate } from '../util.js';
import { formDialog, confirmDialog } from '../ui.js';
import { FileProvider } from '../sync/provider.js';
import { fmtWhen } from './sync.js';

const LOCK_OPTIONS = [1, 2, 5, 10, 15, 30, 60];

/** Nur https-Adressen als Schnellzugriff (Mail, DiViS). */
export function normalizeMailUrl(input) {
  const s = String(input ?? '').trim();
  if (!s) return '';
  try {
    const u = new URL(/^[a-z]+:\/\//i.test(s) ? s : `https://${s}`);
    return u.protocol === 'https:' ? u.href : null;
  } catch { return null; }
}

/** Schnellzugriff-Button für die Dienstmail (öffnet das Webmail in einem neuen Tab/Safari). */
export function mailButton() {
  const url = store.settings.mailUrl;
  return url ? html`<a class="btn" href="${url}" target="_blank" rel="noopener noreferrer" title="Dienstmail im Browser öffnen">✉︎ Mail</a>` : '';
}

/** Schnellzugriff-Button für DiViS (öffnet die Seite in einem neuen Tab/Safari). */
export function divisButton(cls = 'btn small') {
  const url = store.settings.divisUrl;
  return url ? html`<a class="${cls}" href="${url}" target="_blank" rel="noopener noreferrer" title="DiViS im Browser öffnen">DiViS öffnen ↗</a>` : '';
}

export function settingsView(_params, { onWiped } = {}) {
  const st = store.settings;
  const counts = store.counts();
  const sync = store.syncStatus();
  return {
    title: 'Einstellungen',
    html: html`
      <div class="page-head"><h1>Einstellungen</h1><a class="btn" href="#/hilfe">? Hilfe &amp; Anleitungen</a></div>
      <div class="two-col">
        <div class="stack">
          <section class="card stack">
            <h2>Sicherheit</h2>
            <label class="field"><span>Automatisch sperren nach</span>
              <select data-change="lockMinutes">${LOCK_OPTIONS.map((m) => html`<option value="${m}" ${Number(st.lockMinutes) === m ? 'selected' : ''}>${m} Minute${m === 1 ? '' : 'n'} ohne Bedienung</option>`)}</select></label>
            <form data-submit="changePw" class="stack">
              <h3>App-Passwort ändern</h3>
              <label class="field"><span>Aktuelles Passwort</span><input type="password" name="old" required autocomplete="current-password"></label>
              <label class="field"><span>Neues Passwort (mind. 8 Zeichen)</span><input type="password" name="pw" required minlength="8" autocomplete="new-password"></label>
              <label class="field"><span>Neues Passwort wiederholen</span><input type="password" name="pw2" required autocomplete="new-password"></label>
              <button class="btn" type="submit">Passwort ändern</button>
            </form>
          </section>
          <section class="card stack">
            <h2>Dienstmail</h2>
            <p class="small">Schnellzugriff auf das Webmail (z. B. IServ). Die App öffnet nur die Seite – Mails werden nicht gelesen oder gespeichert.</p>
            <form class="stack" data-submit="saveMail">
              <label class="field"><span>Adresse des Webmails</span>
                <input name="mail" type="text" inputmode="url" autocapitalize="off" spellcheck="false" value="${st.mailUrl}" placeholder="https://…/iserv/mail" autocomplete="off"></label>
              <div class="head-actions"><button class="btn" type="submit">Speichern</button>${mailButton()}</div>
            </form>
          </section>
          <section class="card stack">
            <h2>DiViS</h2>
            <p class="small">Schnellzugriff auf DiViS für die Noteneintragung. Die App öffnet nur die Seite – Noten werden hier nicht gespeichert.</p>
            <form class="stack" data-submit="saveDivis">
              <label class="field"><span>Adresse von DiViS</span>
                <input name="divis" type="text" inputmode="url" autocapitalize="off" spellcheck="false" value="${st.divisUrl}" placeholder="https://…" autocomplete="off"></label>
              <div class="head-actions"><button class="btn" type="submit">Speichern</button>${divisButton('btn')}</div>
            </form>
          </section>
          <section class="card stack">
            <h2>Abgleich zwischen Geräten</h2>
            <p class="small">Zuletzt abgeglichen: <strong>${fmtWhen(Math.max(sync.lastPullAt ?? 0, sync.lastPushAt ?? 0) || null)}</strong>
              ${sync.pending ? html` · <span class="warn">${sync.pending} Änderungen nicht gesichert</span>` : ''}</p>
            <p class="small muted">Über die verschlüsselte Datei <code>orga-app.enc.json</code> im Wolke-Ordner
              (der direkte WebDAV-Zugriff ist laut CORS-Test vom ${fmtDate('2026-12-04')} gesperrt).</p>
            <a class="btn primary" href="#/abgleich">Jetzt abgleichen</a>
          </section>
        </div>
        <div class="stack">
          <section class="card stack">
            <h2>Sicherung</h2>
            <p class="small">Exportiert alle Daten als verschlüsselte Datei (<code>.enc.json</code>, AES-256, dein App-Passwort).
              Ohne Passwort ist die Datei wertlos, mit Passwort vollständig wiederherstellbar.</p>
            <button class="btn primary" data-action="export">Sicherung exportieren</button>
            <label class="field"><span>Sicherung importieren</span>
              <input type="file" accept=".json,application/json" data-change="import"></label>
            <p class="small muted">Beim Import wählst du: <em>zusammenführen</em> (pro Datensatz gewinnt die neueste Änderung)
              oder <em>ersetzen</em>.</p>
          </section>
          <section class="card stack">
            <h2>Speicher auf diesem Gerät</h2>
            <p class="small">${counts.courses} Kurse · ${counts.students} Schüler*innen ·
              ${counts.notes} Notizen · ${counts.checklists} Listen · ${counts.deadlines} Fristen ·
              ${counts.calendars} Schulkalender · ${counts.absences} Fehlzeiten · ${counts.lessons} Stundenplan-Einträge</p>
            <p class="small" id="persist-info">Prüfe Speicherschutz …</p>
          </section>
          <section class="card danger-zone stack">
            <h2>Alle Daten löschen</h2>
            <p class="small">Löscht alle Daten und das Passwort auf <strong>diesem</strong> Gerät. Vorher exportieren!</p>
            <button class="btn danger" data-action="wipe">Alles löschen …</button>
          </section>
        </div>
      </div>`,
    async mount(root) {
      const el = root.querySelector('#persist-info');
      try {
        const persisted = await navigator.storage?.persisted?.();
        const est = await navigator.storage?.estimate?.();
        const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
        el.textContent = [
          persisted ? 'Daten sind vor automatischem Löschen durch den Browser geschützt.' : (standalone ? 'Als App installiert.' : 'Hinweis: Im normalen Safari-Tab kann iOS Daten nach 7 Tagen ohne Nutzung löschen. Bitte zum Home-Bildschirm hinzufügen und regelmäßig exportieren.'),
          est?.usage != null ? `Belegt: ${(est.usage / 1024).toFixed(0)} KB.` : '',
        ].join(' ');
      } catch { el.textContent = ''; }
    },
    actions: {
      saveMail(form) {
        const url = normalizeMailUrl(new FormData(form).get('mail'));
        if (url === null) return toast('Bitte eine https-Adresse eingeben.', 'warn');
        store.setSetting('mailUrl', url);
        toast(url ? 'Mail-Schnellzugriff gespeichert.' : 'Mail-Schnellzugriff entfernt.');
      },
      saveDivis(form) {
        const url = normalizeMailUrl(new FormData(form).get('divis'));
        if (url === null) return toast('Bitte eine https-Adresse eingeben.', 'warn');
        store.setSetting('divisUrl', url);
        toast(url ? 'DiViS-Schnellzugriff gespeichert.' : 'DiViS-Schnellzugriff entfernt.');
      },
      lockMinutes(el) { store.setSetting('lockMinutes', Number(el.value)); toast('Gespeichert.'); },
      async changePw(form) {
        const fd = new FormData(form);
        if (fd.get('pw') !== fd.get('pw2')) return toast('Die neuen Passwörter stimmen nicht überein.', 'warn');
        try {
          await store.changePassword(fd.get('old'), fd.get('pw'));
          form.reset();
          toast('Passwort geändert. Bitte eine neue Sicherung exportieren.');
        } catch (e) { toast(e.message, 'warn'); }
      },
      async export() {
        const env = await store.exportEnvelope();
        const r = await FileProvider.push(env);
        if (!r.cancelled) toast('Sicherung erstellt.');
      },
      async import(el) {
        const file = el.files?.[0];
        el.value = '';
        if (!file) return;
        try {
          const { envelope } = await FileProvider.pull(file);
          const fd = await formDialog({
            title: 'Sicherung importieren',
            submitLabel: 'Importieren',
            body: html`<p class="small">Datei: ${file.name}</p>
              <label class="field"><span>Passwort der Sicherung (leer lassen, wenn es das aktuelle ist)</span>
                <input type="password" name="pw" autocomplete="off"></label>
              <label class="check"><input type="radio" name="mode" value="merge" checked><span>Zusammenführen (empfohlen)</span></label>
              <label class="check"><input type="radio" name="mode" value="replace"><span>Alle Daten auf diesem Gerät ersetzen</span></label>`,
          });
          if (!fd) return;
          const mode = fd.get('mode');
          if (mode === 'replace' && !(await confirmDialog('Wirklich alle Daten auf diesem Gerät durch die Sicherung ersetzen?', { okLabel: 'Ersetzen', danger: true }))) return;
          const r = await store.importEnvelope(envelope, fd.get('pw') || null, mode);
          toast(r.replaced ? 'Daten ersetzt.' : `Zusammengeführt: ${r.fromRemote} Datensätze übernommen${r.conflicts.length ? `, ${r.conflicts.length} abweichende Einträge (neuere Änderung gewinnt)` : ''}.`);
        } catch (e) {
          toast(e.code === 'NEED_PASSWORD' ? 'Diese Sicherung hat ein anderes Passwort. Bitte eingeben.' : e.message, 'warn');
        }
      },
      async wipe() {
        const fd = await formDialog({
          title: 'Alle Daten löschen',
          danger: true,
          submitLabel: 'Endgültig löschen',
          body: html`<p>Zum Bestätigen <strong>LÖSCHEN</strong> eintippen.</p><input name="c" autocomplete="off" aria-label="Bestätigung">`,
          validate: (f) => (f.get('c') === 'LÖSCHEN' ? null : 'Bitte genau LÖSCHEN eintippen.'),
        });
        if (!fd) return;
        await store.wipe();
        onWiped?.();
      },
    },
  };
}
