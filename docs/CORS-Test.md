# CORS-Test Schuldock-WebDAV

**Datum:** 04.12.2026
**Ziel-URL:** `https://cloudfiles.<schule>.schuldock.de/remote.php/dav/files/<Benutzer-ID>/`
**Server:** Nextcloud 33.0.11 hinter einem IServ-Proxy (`Server: IServ`, `WWW-Authenticate: Basic realm="Wolke"`)

## Vorgehen

Ein Browser schickt vor jedem WebDAV-Zugriff mit `PROPFIND`/`PUT` oder mit `Authorization`-Header
automatisch einen **CORS-Preflight** (`OPTIONS`, ohne Zugangsdaten). Nur wenn dieser mit `2xx`
und passenden `Access-Control-Allow-*`-Headern beantwortet wird, führt der Browser die eigentliche
Anfrage aus. Das lässt sich ohne Passwort prüfen:

```bash
curl -i -X OPTIONS "https://cloudfiles.<schule>.schuldock.de/remote.php/dav/files/<ID>/" \
  -H "Origin: https://example.github.io" \
  -H "Access-Control-Request-Method: PROPFIND" \
  -H "Access-Control-Request-Headers: authorization,content-type,depth,if-match"
```

## Ergebnis

| Anfrage | Status | `Access-Control-Allow-Origin` |
|---|---|---|
| Preflight für `PROPFIND` | 401 Unauthorized | fehlt |
| Preflight für `PUT` | 401 Unauthorized | fehlt |
| Preflight für `GET` | 401 Unauthorized | fehlt |
| `GET` ohne Login | 401 Unauthorized | fehlt |
| `/remote.php/webdav/`, `/public.php/webdav/` | 401 Unauthorized | fehlt |
| `/status.php` (nur Info) | 200 | `*` (irrelevant für Dateien) |

**→ Blockiert.** Der Preflight wird abgewiesen, bevor der Browser überhaupt Zugangsdaten senden
darf. Eine Web-App (PWA) von GitHub Pages kann daher **nicht direkt** mit dem Schuldock-WebDAV
synchronisieren. Das gilt für Safari auf Mac, iPad und iPhone gleichermaßen.

## Gegenprobe im Browser (optional)

`tools/cors-test.html` lokal oder von GitHub Pages öffnen, WebDAV-URL, Benutzername und
Passwort selbst eintragen und „Testen“ drücken. Erwartetes Ergebnis: „Netzwerk-/CORS-Fehler“.
Die Zugangsdaten verlassen dabei nur in Richtung des Schuldock-Servers das Gerät und werden
nicht gespeichert.

## Konsequenz (laut Konzept Abschnitt 4)

Plan B ist mit dem Nutzer zu besprechen, spätestens vor Ausbaustufe 4. Optionen:

- **(a)** Mac-Version als Desktop-App (z. B. Tauri, kein CORS) + iPad/iPhone per Export/Import der
  verschlüsselten Datei.
- **(b)** Sync nur für nicht personenbezogene Daten über einen anderen Weg.
- **(c) Halbautomatisch über die Dateien-App:** verschlüsselte Datei aus der App in den
  Wolke-/Nextcloud-Ordner sichern und auf dem anderen Gerät von dort importieren (die App
  führt die Daten pro Datensatz zusammen). Funktioniert mit der Nextcloud-App bzw. der
  Finder-Einbindung ohne CORS. Grundlage dafür ist ab Stufe 1 vorhanden.
- **(d)** Schuldock-Support bitten, CORS für WebDAV freizugeben (z. B. Nextcloud-App
  „WebAppPassword“ mit erlaubter Origin `https://<name>.github.io`). Unwahrscheinlich, aber
  die sauberste Lösung.

Die Sync-Schicht ist austauschbar gebaut (`js/sync/provider.js`).

## Entscheidung (04.12.2026)

**Plan (c), umgesetzt in Ausbaustufe 4:** halbautomatischer Abgleich über die verschlüsselte Datei
`orga-app.enc.json` im Wolke-Ordner (Dateien-App mit Nextcloud-App bzw. Finder).

- Ablauf „Laden → Zusammenführen → Sichern“ (Einstellungen → Abgleich), Warnung beim Sichern ohne vorheriges Laden.
- Zusammenführen pro Datensatz (neuester Zeitstempel gewinnt, Tombstones für Löschungen, deterministischer Gleichstand).
- Konflikte = auf beiden Geräten seit dem letzten Abgleich geändert → automatisch gelöst und angezeigt.
- Hinweis auf mögliche Dubletten (gleicher Name im selben Kurs).
- Unterschiedliche Passwörter: Passwort der Datei abfragen, optional Schlüssel angleichen.
- Neues Gerät direkt aus der Wolke-Datei einrichten.
- Erinnerung „Letzter Abgleich vor X Tagen“ auf der Startseite.
- Grenze: Ohne Server-ETag kann ein gleichzeitiges Sichern zweier Geräte nicht erkannt werden → in der App
  dokumentiert („nicht auf zwei Geräten gleichzeitig abgleichen“).
