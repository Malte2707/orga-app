// Dialoge auf Basis von <dialog>.
import { html } from './util.js';

/**
 * Zeigt ein Formular in einem modalen Dialog.
 * @returns {Promise<FormData|null>} null bei Abbruch
 */
export function formDialog({ title, body, submitLabel = 'Speichern', danger = false, validate }) {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'dialog';
    dlg.innerHTML = String(html`
      <form method="dialog" class="dialog-form">
        <h2>${title}</h2>
        <div class="dialog-body">${body}</div>
        <p class="form-error" hidden></p>
        <div class="dialog-actions">
          <button type="button" class="btn ghost" data-cancel>Abbrechen</button>
          <button type="submit" class="btn ${danger ? 'danger' : 'primary'}">${submitLabel}</button>
        </div>
      </form>`);
    document.body.appendChild(dlg);
    const form = dlg.querySelector('form');
    const err = dlg.querySelector('.form-error');
    let result = null;
    form.addEventListener('submit', (e) => {
      const fd = new FormData(form);
      const msg = validate?.(fd);
      if (msg) {
        e.preventDefault();
        err.textContent = msg;
        err.hidden = false;
        return;
      }
      result = fd;
    });
    dlg.querySelector('[data-cancel]').addEventListener('click', () => dlg.close());
    dlg.addEventListener('close', () => { dlg.remove(); resolve(result); });
    dlg.showModal();
    dlg.querySelector('input:not([type=hidden]), select, textarea')?.focus();
  });
}

export async function confirmDialog(text, { title = 'Bitte bestätigen', okLabel = 'OK', danger = false } = {}) {
  const fd = await formDialog({ title, body: html`<p>${text}</p>`, submitLabel: okLabel, danger });
  return !!fd;
}
