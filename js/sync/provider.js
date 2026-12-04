// Austauschbare Sync-Schicht.
//
// Ein SyncProvider transportiert ausschließlich den verschlüsselten Umschlag (siehe crypto.js),
// nie Klartext. Interface:
//
//   interface SyncProvider {
//     id: string; label: string;
//     /** Liest den entfernten Umschlag. null, wenn noch keiner existiert. */
//     pull(): Promise<{ envelope: object|null, etag?: string }>
//     /** Schreibt den Umschlag. etag: für If-Match (Konflikterkennung), wenn unterstützt. */
//     push(envelope: object, etag?: string): Promise<{ etag?: string }>
//   }
//
// FileProvider:  Sicherungen mit Datum im Namen (Einstellungen → Sicherung).
// WolkeProvider: Abgleich (Plan c, docs/CORS-Test.md) über EINE feste Datei `orga-app.enc.json`
//                im Wolke-Ordner, die die Dateien-App (iOS) bzw. der Finder (Mac) bereitstellt.
//                WebDAV direkt ist aus dem Browser blockiert (CORS).

import { downloadBlob, readFileText, todayISO } from '../util.js';

export const SYNC_FILENAME = 'orga-app.enc.json';

export const FileProvider = {
  id: 'file',
  label: 'Datei (Export/Import)',

  /** Öffnet einen Dateiauswahldialog und liefert den Umschlag. */
  pull(file) {
    return readFileText(file).then((txt) => {
      let envelope;
      try { envelope = JSON.parse(txt); } catch { throw new Error('Die Datei ist keine gültige Orga-App-Sicherung.'); }
      return { envelope };
    });
  },

  async push(envelope, name = `orga-app-${todayISO()}.enc.json`) {
    const blob = new Blob([JSON.stringify(envelope)], { type: 'application/json' });
    const file = new File([blob], name, { type: 'application/json' });
    // Auf iPad/iPhone: Teilen-Menü („In Dateien sichern“ → Wolke/Nextcloud). Sonst Download.
    if (navigator.canShare?.({ files: [file] }) && matchMedia('(pointer: coarse)').matches) {
      try {
        await navigator.share({ files: [file], title: 'Orga-App-Sicherung' });
        return {};
      } catch (e) {
        if (e.name === 'AbortError') return { cancelled: true };
      }
    }
    downloadBlob(blob, name);
    return {};
  },
};

export const WolkeProvider = {
  id: 'wolke',
  label: 'Wolke-Datei (Dateien-App / Finder)',
  pull: (file) => FileProvider.pull(file),
  /** Immer derselbe Dateiname, damit die Datei in der Wolke ersetzt wird. */
  push: (envelope) => FileProvider.push(envelope, SYNC_FILENAME),
};
