// Einstellungen: Sperre, Passwort, Sicherung (Export/Import), Sync-Status, Speicher, Löschen.
import { store } from '../store.js';
import { html, toast, fmtDate } from '../util.js';
import { formDialog, confirmDialog } from '../ui.js';
import { FileProvider } from '../sync/provider.js';
import { fmtWhen } from './sync.js';
import { bioAvailable, bioRecord, bioUsable, bioCreate, bioFinish, evaluatePrf, bioDisable } from '../biometric.js';
import { wipeBytes } from '../crypto.js';

// Laufendes Einrichten von Touch ID / Face ID (nur im Arbeitsspeicher, höchstens 2 Minuten)
let pending = null; // { rawKey, kdfSalt, credId?, prfSalt?, label?, timer }
function clearPending() {
  if (!pending) return;
  clearTimeout(pending.timer);
  wipeBytes(pending.rawKey);
  pending = null;
}
store.subscribe(() => { if (!store.unlocked) clearPending(); });
const rerender = () => dispatchEvent(new Event('orga:rerender'));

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

async function finishBio(out) {
  const p = pending;
  pending = null;
  clearTimeout(p.timer);
  await bioFinish({ rawKey: p.rawKey, kdfSalt: p.kdfSalt, credId: p.credId, prfSalt: p.prfSalt, out, label: p.label });
  toast('Touch ID / Face ID eingerichtet. Beim nächsten Entsperren den neuen Knopf verwenden.');
}

function deviceLabel() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iPad';
  return /Macintosh/.test(ua) ? 'Mac' : '';
}

/** Abschnitt Touch ID / Face ID (Zustand wird asynchron ermittelt). */
async function renderBioBox(box) {
  if (!box) return;
  const [avail, rec, usable] = await Promise.all([bioAvailable(), bioRecord(), store.vaultKdfSalt().then(bioUsable)]);
  let body;
  if (pending && !pending.credId) {
    body = html`<p class="small">Passwort bestätigt. Jetzt Fingerabdruck bzw. Face ID bestätigen – das Gerät legt dabei den Passkey „Orga-App“ an.</p>
      <div class="head-actions"><button type="button" class="btn primary" data-action="bioCreate">Touch ID / Face ID bestätigen</button>
        <button type="button" class="btn ghost" data-action="bioCancel">Abbrechen</button></div>`;
  } else if (pending) {
    body = html`<p class="small">Passkey angelegt. Bitte noch einmal bestätigen, um das Entsperren freizuschalten.</p>
      <div class="head-actions"><button type="button" class="btn primary" data-action="bioPrf">Noch einmal bestätigen</button>
        <button type="button" class="btn ghost" data-action="bioCancel">Abbrechen</button></div>`;
  } else if (usable) {
    body = html`<p class="small ok">Eingerichtet (${rec.label}). Auf dem Sperrbildschirm „Mit Touch ID / Face ID entsperren“ wählen.</p>
      <div><button type="button" class="btn" data-action="bioOff">Ausschalten</button></div>`;
  } else if (!avail) {
    body = html`<p class="small muted">Auf diesem Gerät bzw. in diesem Browser nicht verfügbar. Nötig: Touch ID oder Face ID,
      macOS 15 bzw. iOS/iPadOS 18 oder neuer, und die App über https geöffnet (am besten installiert).</p>`;
  } else {
    body = html`${rec ? html`<p class="small warn">Die Einrichtung passt nicht mehr zum aktuellen Schlüssel – bitte neu einrichten.</p>` : ''}
      <p class="small">Statt des Passworts per Fingerabdruck bzw. Face ID entsperren – einmal je Gerät einrichten.</p>
      <div><button type="button" class="btn primary" data-action="bioEnable">Einrichten …</button></div>`;
  }
  box.innerHTML = String(html`<h3>Touch ID / Face ID</h3>${body}`);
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
            <div class="stack" id="bio-box"><h3>Touch ID / Face ID</h3><p class="small muted">Prüfe …</p></div>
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
      renderBioBox(root.querySelector('#bio-box'));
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
      async bioEnable() {
        const fd = await formDialog({
          title: 'Touch ID / Face ID einrichten',
          submitLabel: 'Weiter',
          body: html`<p class="small">Zur Bestätigung dein App-Passwort. Danach bestätigst du mit Fingerabdruck bzw. Face ID;
              das Gerät legt dabei einen Passkey „Orga-App“ an.</p>
            <label class="field"><span>App-Passwort</span><input type="password" name="pw" required autocomplete="current-password"></label>
            <p class="small muted">Das Passwort wird nicht gespeichert. Es bleibt nötig, falls Touch ID / Face ID nicht klappt, für neue Geräte und Sicherungen.</p>`,
        });
        if (!fd) return;
        try {
          const { raw, kdfSalt } = await store.rawKeyForPassword(fd.get('pw'));
          clearPending();
          pending = { rawKey: raw, kdfSalt, timer: setTimeout(() => { clearPending(); rerender(); }, 120_000) };
        } catch (e) { toast(e.message || 'Falsches Passwort.', 'warn'); }
        rerender();
      },
      async bioCreate() {
        if (!pending) return rerender();
        try {
          // Direkt aus dem Klick: vor dem Passkey-Dialog kein await (Safari)
          const c = await bioCreate(store.settings.deviceName || deviceLabel());
          Object.assign(pending, { credId: c.credId, prfSalt: c.prfSalt, label: c.label });
          if (c.out) await finishBio(c.out);
        } catch (e) {
          if (e.code !== 'CANCELLED') { clearPending(); toast(e.message, 'warn'); }
        }
        rerender();
      },
      async bioPrf() {
        if (!pending?.credId) return rerender();
        try {
          await finishBio(await evaluatePrf(pending.credId, pending.prfSalt));
        } catch (e) {
          if (e.code !== 'CANCELLED') { clearPending(); toast(e.message, 'warn'); }
        }
        rerender();
      },
      bioCancel() { clearPending(); rerender(); },
      async bioOff() {
        const rec = await bioRecord();
        if (!(await confirmDialog(html`Entsperren mit Touch ID / Face ID ausschalten? Den Passkey „${rec?.label ?? 'Orga-App'}“ kannst du danach in der Passwörter-App löschen.`, { okLabel: 'Ausschalten' }))) return;
        await bioDisable();
        toast('Touch ID / Face ID ausgeschaltet.');
        dispatchEvent(new Event('orga:rerender'));
      },
      lockMinutes(el) { store.setSetting('lockMinutes', Number(el.value)); toast('Gespeichert.'); },
      async changePw(form) {
        const fd = new FormData(form);
        if (fd.get('pw') !== fd.get('pw2')) return toast('Die neuen Passwörter stimmen nicht überein.', 'warn');
        try {
          const hadBio = !!(await bioRecord());
          await store.changePassword(fd.get('old'), fd.get('pw'));
          form.reset();
          toast(`Passwort geändert. Bitte eine neue Sicherung exportieren.${hadBio ? ' Touch ID / Face ID bitte neu einrichten.' : ''}`);
          dispatchEvent(new Event('orga:rerender'));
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
