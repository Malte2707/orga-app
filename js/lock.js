// Sperrbildschirm (Passwort anlegen / entsperren) und automatische Sperre bei Inaktivität.
import { store } from './store.js';
import { html, $, readFileText } from './util.js';
import { FORMAT } from './crypto.js';
import { bioUsable, bioRecord, bioUnlockRaw } from './biometric.js';

const MIN_PW = 8;
let lastActivity = Date.now();
let timer = null;

function renderLock(root, { firstRun, onUnlocked, bio = null }) {
  root.hidden = false;
  root.innerHTML = String(html`
    <div class="lock-card">
      <div class="lock-logo" aria-hidden="true"><img src="icons/icon-192.png" alt="" width="72" height="72"></div>
      <h1>Orga</h1>
      ${firstRun
        ? html`<p>Lege ein App-Passwort fest. Alle Daten werden damit auf diesem Gerät verschlüsselt.
            <strong>Das Passwort wird nirgends gespeichert. Wer es vergisst, kann die Daten nicht mehr öffnen.</strong></p>`
        : html`<p>Gesperrt. Bitte App-Passwort eingeben.</p>`}
      <form id="lock-form" autocomplete="off">
        <label class="field">
          <span>App-Passwort</span>
          <input type="password" name="pw" required minlength="${firstRun ? MIN_PW : 1}"
            autocomplete="${firstRun ? 'new-password' : 'current-password'}" ${bio ? '' : 'autofocus'}>
        </label>
        ${firstRun ? html`<label class="field"><span>Passwort wiederholen</span>
          <input type="password" name="pw2" required autocomplete="new-password"></label>` : ''}
        <p class="form-error" id="lock-error" hidden></p>
        <button class="btn primary block" type="submit">${firstRun ? 'Passwort festlegen' : 'Entsperren'}</button>
      </form>
      ${bio ? html`<button type="button" class="btn block bio-btn" id="lock-bio">Mit Touch ID / Face ID entsperren</button>` : ''}
      ${firstRun ? html`<div class="lock-alt">
        <p class="small muted">Schon auf einem anderen Gerät eingerichtet?</p>
        <label class="btn block file-btn">Mit vorhandener Wolke-Datei einrichten
          <input type="file" id="lock-file" accept=".json,application/json"></label>
      </div>` : ''}
      ${firstRun ? '' : html`<p class="muted small">Passwort vergessen? Dann bleibt nur „Alle Daten löschen“
        und das Wiederherstellen einer Sicherung, deren Passwort du kennst.
        <button type="button" class="linkish" id="lock-reset">Alle Daten auf diesem Gerät löschen …</button></p>`}
    </div>`);

  const form = $('#lock-form', root);
  const err = $('#lock-error', root);
  const btn = form.querySelector('button[type=submit]');
  const showErr = (m) => { err.textContent = m; err.hidden = false; };
  const done = () => {
    root.hidden = true;
    root.innerHTML = '';
    lastActivity = Date.now();
    onUnlocked();
  };

  const bioBtn = $('#lock-bio', root);
  bioBtn?.addEventListener('click', async () => {
    err.hidden = true;
    bioBtn.disabled = true;
    try {
      await store.unlockWithRawKey(await bioUnlockRaw(bio));
      done();
    } catch (ex) {
      bioBtn.disabled = false;
      if (ex.code !== 'CANCELLED') showErr(ex.message || 'Entsperren fehlgeschlagen. Bitte das Passwort verwenden.');
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const pw = fd.get('pw');
    err.hidden = true;
    if (firstRun) {
      if (pw.length < MIN_PW) return showErr(`Mindestens ${MIN_PW} Zeichen.`);
      if (pw !== fd.get('pw2')) return showErr('Die Passwörter stimmen nicht überein.');
    }
    btn.disabled = true;
    btn.textContent = firstRun ? 'Wird eingerichtet …' : 'Entschlüssele …';
    try {
      if (firstRun) await store.setup(pw); else await store.unlock(pw);
      done();
    } catch (ex) {
      btn.disabled = false;
      btn.textContent = firstRun ? 'Passwort festlegen' : 'Entsperren';
      showErr(ex.message || 'Entsperren fehlgeschlagen.');
      form.pw.select();
    }
  });

  $('#lock-file', root)?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    let env;
    try { env = JSON.parse(await readFileText(file)); } catch { env = null; }
    if (env?.format !== FORMAT) return showErr('Das ist keine Orga-App-Datei (orga-app.enc.json).');
    renderSetupFromFile(root, env, file.name, onUnlocked);
  });

  $('#lock-reset', root)?.addEventListener('click', async () => {
    const typed = prompt('Wirklich ALLE Daten auf diesem Gerät löschen? Zum Bestätigen LÖSCHEN eintippen.');
    if (typed === 'LÖSCHEN') {
      await store.wipe();
      renderLock(root, { firstRun: true, onUnlocked });
    }
  });
}

/** Neues Gerät: Passwort der Wolke-Datei eingeben, Daten und Schlüssel übernehmen. */
function renderSetupFromFile(root, env, fileName, onUnlocked) {
  root.innerHTML = String(html`
    <div class="lock-card">
      <div class="lock-logo" aria-hidden="true"><img src="icons/icon-192.png" alt="" width="72" height="72"></div>
      <h1>Einrichten aus Datei</h1>
      <p>Datei: <strong>${fileName}</strong></p>
      <p class="small">Gib das App-Passwort ein, mit dem die Datei gespeichert wurde. Es gilt danach auch auf diesem Gerät.</p>
      <form id="lock-form" autocomplete="off">
        <label class="field"><span>App-Passwort der Datei</span><input type="password" name="pw" required autofocus autocomplete="current-password"></label>
        <p class="form-error" id="lock-error" hidden></p>
        <button class="btn primary block" type="submit">Entschlüsseln und einrichten</button>
      </form>
      <button type="button" class="linkish small" id="lock-back">Zurück</button>
    </div>`);
  const form = $('#lock-form', root);
  const err = $('#lock-error', root);
  const btn = form.querySelector('button[type=submit]');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.hidden = true;
    btn.disabled = true;
    btn.textContent = 'Entschlüssele …';
    try {
      await store.setupFromEnvelope(env, new FormData(form).get('pw'));
      root.hidden = true;
      root.innerHTML = '';
      lastActivity = Date.now();
      onUnlocked();
    } catch (ex) {
      btn.disabled = false;
      btn.textContent = 'Entschlüsseln und einrichten';
      err.textContent = ex.message || 'Fehlgeschlagen.';
      err.hidden = false;
    }
  });
  $('#lock-back', root).addEventListener('click', () => renderLock(root, { firstRun: true, onUnlocked }));
}

export async function showLock(root, onUnlocked) {
  const firstRun = !(await store.hasVault());
  let bio = null; // vorab geladen, damit die Abfrage direkt aus dem Klick startet (Safari)
  if (!firstRun) { try { if (await bioUsable(await store.vaultKdfSalt())) bio = await bioRecord(); } catch { bio = null; } }
  renderLock(root, { firstRun, onUnlocked, bio });
}

export function lockNow(root, onUnlocked) {
  document.querySelectorAll('dialog').forEach((d) => d.close());
  return store.lock().then(() => showLock(root, onUnlocked));
}

/** Startet die Inaktivitäts-Überwachung. */
export function startAutoLock(root, onUnlocked) {
  const bump = () => { lastActivity = Date.now(); };
  ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach((ev) => addEventListener(ev, bump, { passive: true }));
  const check = () => {
    if (!store.unlocked) return;
    const minutes = Number(store.settings.lockMinutes) || 10;
    if (Date.now() - lastActivity > minutes * 60_000) lockNow(root, onUnlocked);
  };
  clearInterval(timer);
  timer = setInterval(check, 15_000);
  // iOS pausiert Timer im Hintergrund: beim Zurückkehren sofort prüfen.
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
}
