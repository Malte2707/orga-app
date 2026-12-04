# Orga-App (Lehrkraft-Cockpit)

Persönliche Organisations-App als Progressive Web App: Kurse & Kurslisten (Stufe 1), Checklisten & Vorlagen
mit Übergabe an die Erinnerungen-App (Stufe 2), Fristen, Startseite „Heute“ und Kalender-Export (Stufe 3), Abgleich zwischen Geräten über die Wolke (Stufe 4), Schulkalender-Import, Mail-Schnellzugriff und Suche (Stufe 5), Fehlzeiten und Stundenplan (Stufe 6). Seit v1.6 speichert die App **keine Noten** mehr: Noten kommen direkt in DiViS, jeder Kurs hat dafür die Checkliste „Noten in DiViS eingetragen (Q1–Q4)“, gekoppelt an die Fristen, und es gibt einen Button „DiViS öffnen“. Seit v1.8 lassen sich Mails aus Apple Mail per Kurzbefehl als Aufgabe, Frist oder Notiz übernehmen (mit Link zurück zur Mail). Alle Daten bleiben verschlüsselt auf dem Gerät; auf dem Server liegt nur der Programmcode.

- Konzept: liegt nur lokal im Projektordner (wird nicht veröffentlicht)
- CORS-Test Schuldock-WebDAV: [docs/CORS-Test.md](docs/CORS-Test.md) → **blockiert**, Plan (c) für Stufe 4: verschlüsselte Datei über den Wolke-Ordner

## Technik

- Reines HTML/CSS/JavaScript (ES-Module), **kein Build-Schritt, keine Abhängigkeiten, keine CDNs**.
- Verschlüsselung: AES-GCM 256 (WebCrypto), Schlüssel per PBKDF2-SHA-256 mit 600.000 Iterationen
  aus dem App-Passwort. In IndexedDB liegt nur der verschlüsselte Umschlag.
- Optional Touch ID / Face ID: Ein Passkey (WebAuthn mit PRF-Erweiterung) liefert nach Fingerabdruck/Face ID ein Geheimnis;
  daraus wird per HKDF ein Schlüssel abgeleitet, der den Datenschlüssel umhüllt. Das Passwort wird nie gespeichert.
- Offline über Service Worker (`sw.js`). **Bei jeder Code-Änderung `VERSION` in `sw.js` erhöhen**, sonst
  bekommen installierte Geräte das Update nicht.
- Content-Security-Policy erlaubt nur eigene Skripte/Styles.

```
index.html, manifest.webmanifest, sw.js
css/app.css
js/app.js          Router, Ereignisse, Service-Worker-Registrierung
js/crypto.js       PBKDF2 + AES-GCM
js/store.js        Datenhaltung (verschlüsselt), Export/Import
js/mail.js         „Mail → Orga“: Angaben aus Apple Mail prüfen (nur message://-Links, kein Mailtext)
js/biometric.js    Entsperren mit Touch ID / Face ID (Passkey mit WebAuthn-PRF, umhüllt den Datenschlüssel)
js/divis.js        DiViS-Checkliste je Kurs (Q1–Q4), Kopplung an die Fristen
js/names.js        Kurslisten-Import (datensparsam)
js/checklists.js   Checklisten-Logik, Standardvorlagen, Kurzbefehl-Übergabe
js/deadlines.js    Fristen, Schuljahresvorlage, ICS-Export
js/ical.js         ICS-Import (Parser, Zeitzonen, Wiederholungen)
js/absences.js     Fehlzeiten (Halbjahre, Summen)
js/timetable.js    Stundenplan (Raster, A/B-Wochen, Doppelstunden)
js/sync/           merge.js (Zusammenführen, Konflikte, Dubletten), provider.js (Datei-/Wolke-Provider)
js/views/          Ansichten
tests/test.html    Tests im Browser
tools/             cors-test.html, make-icons.py
```

## Lokal starten

```bash
cd ~/Desktop/Orga-App && python3 -m http.server 8123
```

Dann <http://localhost:8123> öffnen. Tests: <http://localhost:8123/tests/test.html>.

## Auf GitHub Pages veröffentlichen

1. Auf github.com ein **öffentliches** Repository anlegen, z. B. `orga-app` (ohne README).
2. Im Projektordner:
   ```bash
   git remote add origin https://github.com/<BENUTZERNAME>/orga-app.git
   git push -u origin main
   ```
3. Im Repository: **Settings → Pages → Source: Deploy from a branch → Branch `main` / `(root)` → Save**.
4. Nach 1–2 Minuten läuft die App unter `https://<BENUTZERNAME>.github.io/orga-app/`.

Hinweis: Die git-Autorangabe ist neutral gesetzt (`Orga-App <orga-app@localhost>`). Bei Bedarf ändern:
`git config user.name "…"` und `git config user.email "<id>+<name>@users.noreply.github.com"`.

## Installation auf den Geräten

Siehe Hilfe in der App bzw. Abschnitt „Installation“ unten.

### Mac (Safari, macOS 14 oder neuer)
1. `https://<BENUTZERNAME>.github.io/orga-app/` in **Safari** öffnen.
2. **Ablage → Zum Dock hinzufügen …** → Hinzufügen.
3. „Orga“ startet ab jetzt wie ein Programm aus Dock, Launchpad oder Programme-Ordner.

### iPad und iPhone (Safari)
1. Adresse in **Safari** öffnen (nicht in Chrome o. Ä.).
2. **Teilen-Symbol → Zum Home-Bildschirm** → „Als Web-App öffnen“ an → Hinzufügen.
3. Nur noch über das Home-Bildschirm-Symbol starten. Dann gilt der Speicherschutz und die App läuft offline.

### Wichtig
- Jedes Gerät hat seinen **eigenen** verschlüsselten Datenbestand und beim ersten Start ein eigenes
  App-Passwort (am besten überall dasselbe, dann funktioniert der Import ohne Passwortabfrage).
- Abgleich: Einstellungen → **Abgleich** → Wolke-Datei laden → in die Wolke sichern.
  Neues Gerät: beim ersten Start **„Mit vorhandener Wolke-Datei einrichten“**.
- Dienst-iPad: Ob das MDM Web-Apps auf dem Home-Bildschirm erlaubt, ist mit der Schule zu klären.
