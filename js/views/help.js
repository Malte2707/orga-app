// Hilfe: Installation, Datenschutz, Bedienung.
import { html, toast } from '../util.js';

/** Skript für den Kurzbefehl „Mail → Orga“ (Aktion „JavaScript für Automation ausführen“, nur Mac). */
export function mailShortcutScript(appUrl) {
  return `// Mail → Orga: liest die ausgewählte Mail und öffnet die Orga-App.
// Die eigentliche Arbeit läuft im Hintergrund, damit Mail nicht auf den Kurzbefehl warten muss
// (sonst meldet macOS „Der Dienst … konnte nicht genutzt werden“).
function orga() {
  const app = Application.currentApplication();
  app.includeStandardAdditions = true;
  try {
    const Mail = Application('Mail');
    const sel = Mail.selection();
    if (!sel || sel.length === 0) {
      app.displayNotification('Bitte zuerst in Mail eine Mail auswählen.', { withTitle: 'Mail → Orga' });
      return;
    }
    const m = sel[0];
    const d = m.dateReceived();
    const pad = (n) => String(n).padStart(2, '0');
    const q = [
      'titel=' + encodeURIComponent(m.subject() || ''),
      'von=' + encodeURIComponent(m.sender() || ''),
      'datum=' + d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()),
      'link=' + encodeURIComponent('message://%3c' + m.messageId() + '%3e'),
    ].join('&');
    const url = '${appUrl}#/erfassen?' + q;
    try { app.setTheClipboardTo(url); } catch (e) {}
    app.openLocation(url);
  } catch (e) {
    try { app.displayNotification(String(e), { withTitle: 'Mail → Orga: Fehler' }); } catch (e2) {}
  }
}

function run(input, parameters) {
  const app = Application.currentApplication();
  app.includeStandardAdditions = true;
  app.doShellScript("/usr/bin/osascript -l JavaScript - <<'ORGA' >/dev/null 2>&1 &\\n" + orga.toString() + "\\norga();\\nORGA");
  return '';
}`;
}

const appUrl = () => `${location.origin}${location.pathname}`;

export function helpView({ query } = {}) {
  const section = query?.get('abschnitt');
  return {
    title: 'Hilfe',
    mount(root) { if (section) root.querySelector(`#${CSS.escape(section)}`)?.scrollIntoView(); },
    actions: {
      async copyScript() {
        try { await navigator.clipboard.writeText(mailShortcutScript(appUrl())); toast('Skript kopiert.'); } catch { toast('Kopieren nicht möglich – bitte markieren und kopieren.', 'warn'); }
      },
    },
    html: html`
      <div class="page-head"><h1>Hilfe</h1></div>
      <div class="two-col">
        <div class="stack">
          <section class="card prose">
            <h2>Als App installieren</h2>
            <h3>iPhone &amp; iPad (Safari)</h3>
            <ol><li>Diese Seite in <strong>Safari</strong> öffnen.</li>
              <li>Teilen-Symbol (Quadrat mit Pfeil) → <strong>„Zum Home-Bildschirm“</strong>.</li>
              <li>„Als Web-App öffnen“ eingeschaltet lassen → <strong>Hinzufügen</strong>.</li>
              <li>Ab jetzt nur noch über das Symbol „Orga“ starten. Die App funktioniert dann auch offline.</li></ol>
            <h3>Mac (Safari ab macOS 14)</h3>
            <ol><li>Seite in Safari öffnen.</li>
              <li>Menü <strong>Ablage → Zum Dock hinzufügen …</strong> (oder Teilen-Symbol → „Zum Dock hinzufügen“).</li>
              <li>Die App erscheint im Dock und im Programme-Ordner und läuft in einem eigenen Fenster.</li></ol>
            <p class="small muted">Jedes Gerät hat seinen eigenen, verschlüsselten Datenbestand. Abgeglichen wird über
              <a href="#/abgleich">Einstellungen → Abgleich</a>. Neues Gerät: beim ersten Start „Mit vorhandener Wolke-Datei einrichten“.</p>
          </section>
          <section class="card prose" id="kurzbefehl">
            <h2>Kurzbefehl für Erinnerungen einrichten</h2>
            <p>Eine Web-App darf nicht direkt in die Erinnerungen-App schreiben. Deshalb übergibt „⏰ In Erinnerungen“
              den Text an einen Kurzbefehl. Einmal pro Gerät einrichten (iPhone, iPad, Mac):</p>
            <ol>
              <li>App <strong>Kurzbefehle</strong> öffnen → <strong>+</strong> (neuer Kurzbefehl).</li>
              <li>Namen exakt <code>OrgaApp-Erinnerung</code> geben.</li>
              <li>Aktion <strong>„Text teilen“</strong> hinzufügen: <em>Kurzbefehl-Eingabe</em> bei <em>Neue Zeilen</em> teilen.</li>
              <li>Aktion <strong>„Objekt aus Liste abrufen“</strong>: <em>Erstes Objekt</em> aus <em>Geteilter Text</em> → das ist der Titel.</li>
              <li>Aktion <strong>„Objekt aus Liste abrufen“</strong>: <em>Letztes Objekt</em> aus <em>Geteilter Text</em>, danach
                <strong>„Daten aus Eingabe abrufen“</strong> → das ist die Fälligkeit (Zeile 2, Format TT.MM.JJJJ).</li>
              <li>Aktion <strong>„Erinnerung hinzufügen“</strong>: Titel = Ergebnis aus Schritt 4, Fällig/Benachrichtigen = Ergebnis aus Schritt 5,
                Liste nach Wunsch (z. B. „Schule“).</li>
            </ol>
            <p class="small muted">Ohne Fälligkeit steht in Zeile 2 „ohne Datum“; dann bleibt die Erinnerung ohne Datum.
              Die Bezeichnungen der Aktionen können je nach System-Version leicht abweichen.
              Klappt der Kurzbefehl nicht (z. B. durch MDM gesperrt), wähle im Dialog „Nur in die Zwischenablage kopieren“.</p>
            <p class="small"><strong>Datenschutz:</strong> Die App blockiert die Übergabe, wenn der Text Namen von Schüler*innen enthält.
              Übergeben wird z. B. „Musik 6c: Klassenfahrt – 6 Beträge offen“.</p>
          </section>
          <section class="card prose">
            <h2>Fristen &amp; Kalender</h2>
            <ul><li><strong>Schuljahr anlegen</strong>: Vorlage (oder die Fristen des Vorjahrs) wählen, nur die neuen Daten eintragen.</li>
              <li>Fristen der Art <strong>Noteneintragung (DiViS)</strong> mit Quartal setzen die Fälligkeit in der DiViS-Checkliste
                der Kurse und lösen auf der Startseite den Hinweis „Noten in DiViS eintragen“ aus, sobald sie näher rücken.</li>
              <li><strong>Kalender-Export</strong>: erzeugt eine <code>.ics</code>-Datei mit Erinnerungen (z. B. 7 und 2 Tage vorher, jeweils 8:00 Uhr).
                <br>Mac: Datei doppelklicken → in einen eigenen Kalender „Orga-Fristen“ importieren.
                <br>iPhone/iPad: Datei öffnen → „Alle hinzufügen“.</li>
              <li>Nach Änderungen neu exportieren. Am saubersten: Kalender „Orga-Fristen“ vorher leeren bzw. löschen und neu anlegen,
                sonst können doppelte Einträge entstehen. Ein Abo über die Wolke ist wegen der fehlenden Freigabe (CORS) nicht möglich.</li>
              <li>Mitteilungen direkt aus der Web-App sind auf iPhone/iPad unzuverlässig – deshalb Kalender bzw. Erinnerungen nutzen.</li></ul>
          </section>
          <section class="card prose" id="schulkalender">
            <h2>Schulkalender einlesen</h2>
            <p>Termine aus abonnierten Schulkalendern erscheinen auf der Startseite („nächste 7 Tage“) und unter
              <a href="#/kalender">Fristen → Schulkalender</a>. Die App liest nur; mit ＋ wird ein Termin zur Frist mit Erinnerung.</p>
            <h3>Am Mac (empfohlen)</h3>
            <ol><li>App <strong>Kalender</strong> öffnen, links den Schulkalender anklicken.</li>
              <li>Menü <strong>Ablage → Exportieren → Exportieren …</strong> → <code>.ics</code>-Datei sichern.</li>
              <li>In der Orga-App: Schulkalender → <strong>.ics-Datei wählen</strong>.</li>
              <li>Danach einmal abgleichen – iPad und iPhone bekommen den Kalender über die Wolke-Datei mit.</li></ol>
            <h3>Über eine Adresse</h3>
            <p>Abo-Adressen (<code>webcal://…</code> oder <code>https://…</code>) lassen sich eintragen. Die meisten Schulserver
              erlauben Web-Apps aber keinen Abruf (wie beim WebDAV-Test). Dann die Adresse in Safari öffnen, die Datei
              herunterladen und als Datei einlesen.</p>
            <p class="small muted">Aktualisieren: Kalender neu exportieren und bei „Eingelesene Kalender“ <strong>Neue Datei</strong> wählen.
              Serien mit seltenen Regeln (z. B. „letzter Sonntag im März“) zeigt die App nur mit dem ersten Termin.</p>
          </section>
          <section class="card prose" id="stundenplan">
            <h2>Stundenplan &amp; Fehlzeiten</h2>
            <ul><li><strong>Stundenplan</strong> (Kurse → Stundenplan): Feld antippen, Kurs oder eigenen Titel (z. B. Aufsicht) und Raum eintragen.
                Doppelstunden in einem Schritt. Unter <strong>Stundenraster</strong> die Zeiten deiner Schule und ggf. A/B-Wochen einstellen.</li>
              <li>Die Startseite zeigt <strong>„Heute im Unterricht“</strong> (am Wochenende den Montag), an Ferientagen laut Schulkalender einen Hinweis.</li>
              <li><strong>Anwesenheit</strong>: über den Knopf auf der Startseite oder im Kurs → Fehlzeiten. Alle gelten als anwesend;
                nur Fehlende („fehlt“) und Verspätete („spät“) antippen. Die Zahl der Fehlstunden wird aus dem Stundenplan vorgeschlagen.</li>
              <li>Entschuldigung: zuerst „offen“, später „entschuldigt“ oder „unentschuldigt“. Offene erscheinen auf der Startseite.</li>
              <li>Die Übersicht im Kurs zählt Fehlstunden und unentschuldigte Stunden je Halbjahr – für das Zeugnis.</li>
              <li>Datenschutz: bewusst ohne Freitext. Keine Gründe oder Gesundheitsangaben speichern.</li></ul>
          </section>
          <section class="card prose" id="mail">
            <h2>Mail → Orga (Apple Mail am Mac)</h2>
            <p>Aus einer Mail wird mit einem Klick eine <strong>Aufgabe</strong>, eine <strong>Frist</strong> oder eine
              <strong>Notiz</strong> zu einer Schülerin / einem Schüler – mit Link zurück zur Mail. Gespeichert werden nur
              Betreff, Absender und Datum, nicht der Mailtext.</p>
            <h3>Einmal einrichten (Mac)</h3>
            <ol><li>App <strong>Kurzbefehle</strong> öffnen → <strong>+</strong>, Name <code>Mail → Orga</code>.</li>
              <li>Aktion <strong>„JavaScript für Automation ausführen“</strong> hinzufügen und den vorhandenen Text durch dieses Skript ersetzen:
                <button type="button" class="btn small" data-action="copyScript">Skript kopieren</button></li>
              <li>Rechts unter <strong>Details</strong> (ⓘ): <strong>„Als Schnellaktion verwenden“</strong> und
                <strong>„Tastaturkurzbefehl hinzufügen“</strong> (z. B. <kbd>⌃</kbd><kbd>⌥</kbd><kbd>⌘</kbd><kbd>O</kbd>; in Mail schon belegte Kombinationen gehen nicht).</li>
              <li>Im Kurzbefehl darf nur diese eine Aktion stehen (plus „Eingabe von Schnellaktionen erhalten“ oben) – keine „Aus Menü auswählen“-Aktion.</li>
              <li>Beim ersten Start fragt der Mac, ob Kurzbefehle <strong>Mail steuern</strong> darf → erlauben.</li></ol>
            <h3>Benutzen</h3>
            <ol><li>In Apple Mail eine Mail auswählen und den Tastaturkurzbefehl drücken (oder Menü Mail → Dienste → „Mail → Orga“).</li>
              <li>Die Orga-App öffnet „Aus Mail übernehmen“: auswählen, was daraus wird, und <strong>Übernehmen</strong>.</li>
              <li>Öffnet sich stattdessen ein Safari-Tab: Tab schließen, in der Orga-App <strong>✉︎ Aus Mail → Aus Zwischenablage übernehmen</strong>.</li></ol>
            <details><summary>Skript anzeigen</summary><pre class="code">${mailShortcutScript(appUrl())}</pre></details>
            <p class="small muted">Das Symbol ✉︎ an Aufgaben, Fristen und Notizen öffnet die Mail wieder in Apple Mail (auf dem Gerät, auf dem die Mail liegt).
              iPhone/iPad: Mails lassen sich dort (noch) nicht direkt übernehmen.</p>
          </section>
          <section class="card prose">
            <h2>Dienstmail &amp; Suche</h2>
            <ul><li><strong>Mail</strong>: Unter Einstellungen → Dienstmail die Webmail-Adresse eintragen (bei IServ z. B.
                <code>https://…/iserv/mail</code>). Dann gibt es den Knopf „✉︎ Mail“ auf der Startseite und in der Leiste am Mac.
                Die App öffnet nur die Seite, Mails bleiben im Browser.</li>
              <li><strong>Suche</strong>: findet Kurse, Schüler*innen, Notizen, Listen und Fristen. Am Mac mit <kbd>⌘</kbd> + <kbd>K</kbd> oder <kbd>/</kbd>.</li></ul>
          </section>
          <section class="card prose">
            <h2>Checklisten &amp; Vorlagen</h2>
            <ul><li><strong>Abhaken pro Schüler*in</strong>: Abgaben, Unterschriften … mit Fortschritt „18/24“.</li>
              <li><strong>Betrag pro Schüler*in</strong>: Soll-Betrag, bezahlt/teilweise/offen, Summen eingegangen/ausstehend.</li>
              <li><strong>To-do-Liste</strong>: eigene Aufgaben mit Fälligkeit, optional einem Kurs zugeordnet.</li>
              <li><strong>Vorlagen</strong> (z. B. „Klassenfahrt“) legen mit einem Klick mehrere Listen für einen Kurs an.
                Jede Liste lässt sich auch „Als Vorlage speichern“.</li></ul>
          </section>
          <section class="card prose" id="divis">
            <h2>Noten &amp; DiViS</h2>
            <ul><li>Die App speichert <strong>keine Noten</strong>. Noten trägst du direkt in <strong>DiViS</strong> ein.</li>
              <li>Jeder Kurs hat automatisch die Checkliste <strong>„Noten in DiViS eingetragen (Q1–Q4)“</strong> – zu sehen in der
                Kursübersicht und unter Checklisten. Nach dem Eintragen in DiViS das Quartal abhaken.</li>
              <li>Die Fälligkeit kommt aus den Fristen <strong>Noteneintragung (DiViS)</strong> (mit Quartal; mit Kurs nur für diesen,
                ohne Kurs für alle Kurse des Schuljahres). Haben alle betroffenen Kurse abgehakt, gilt die Frist als erledigt.</li>
              <li><strong>DiViS öffnen</strong>: unter Einstellungen → DiViS die Adresse eintragen. Der Knopf erscheint dann in der
                Kursübersicht und beim Hinweis auf der Startseite. Die App öffnet nur die Seite.</li></ul>
          </section>
        </div>
        <div class="stack">
          <section class="card prose">
            <h2>Abgleich zwischen Mac, iPad und iPhone</h2>
            <ol><li><strong>Laden:</strong> <code>orga-app.enc.json</code> aus dem Wolke-Ordner wählen. Die App führt pro Eintrag zusammen;
                die neuere Änderung gewinnt.</li>
              <li><strong>Sichern:</strong> den zusammengeführten Stand zurück in die Wolke legen (Datei ersetzen).</li></ol>
            <ul><li>Wurde derselbe Eintrag auf zwei Geräten geändert, zeigt die App das als <strong>Konflikt</strong> an
                (z. B. „Fehlzeit von Anna M. am 12.03.“) – zum Prüfen, gelöst ist er schon.</li>
              <li>Gelöschtes bleibt gelöscht, auch auf den anderen Geräten.</li>
              <li>Am einfachsten überall dasselbe App-Passwort verwenden. Beim ersten Abgleich mit einem anders eingerichteten Gerät
                bietet die App an, den Schlüssel anzugleichen.</li>
              <li>Die Uhrzeit der Geräte sollte stimmen (automatisch stellen), weil die neuere Änderung gewinnt.</li></ul>
            <p class="small muted">Einrichtung der Wolke in der Dateien-App bzw. im Finder: siehe <a href="#/abgleich">Abgleich</a> → „Einrichtung des Wolke-Ordners“.</p>
          </section>
          <section class="card prose">
            <h2>Datenschutz</h2>
            <ul><li>Gespeichert werden nur Vornamen (ggf. mit Initial des Nachnamens) und Kurse – <strong>keine Noten</strong> (die stehen nur in DiViS).</li>
              <li>Alle Daten liegen <strong>nur auf deinen Geräten</strong>, verschlüsselt mit AES-256.
                Der Schlüssel wird mit PBKDF2 (600.000 Durchläufe) aus deinem App-Passwort berechnet.</li>
              <li>Das Passwort wird nie gespeichert. <strong>Vergessenes Passwort = Daten verloren.</strong>
                Notiere es sicher (z. B. im Passwort-Manager).</li>
              <li>Keine Analyse-Tools, keine externen Schriften, keine Server-Daten. Auf GitHub Pages liegt nur der Programmcode.</li>
              <li>Die App ruft von sich aus keine fremden Server auf – nur, wenn du eine Kalender-Adresse lädst (ohne Anmeldedaten).</li>
              <li>Nach der eingestellten Zeit ohne Bedienung sperrt sich die App; das Schloss-Symbol sperrt sofort.</li></ul>
          </section>
          <section class="card prose" id="touchid">
            <h2>Entsperren mit Touch ID / Face ID</h2>
            <ol><li><a href="#/einstellungen">Einstellungen</a> → Sicherheit → <strong>Touch ID / Face ID → Einrichten</strong>.</li>
              <li>App-Passwort zur Bestätigung eingeben, dann mit Fingerabdruck bzw. Face ID bestätigen (ggf. zweimal).
                Das Gerät legt dabei einen Passkey „Orga-App“ an (zu sehen in der Passwörter-App).</li>
              <li>Ab jetzt auf dem Sperrbildschirm <strong>„Mit Touch ID / Face ID entsperren“</strong> wählen.</li></ol>
            <ul><li>Einmal <strong>je Gerät</strong> einrichten (Mac, iPad, iPhone), jeweils in der installierten App.</li>
              <li>Nötig: macOS 15 bzw. iOS/iPadOS 18 oder neuer. Auf dem Dienst-iPad kann das MDM Passkeys sperren – dann bleibt es beim Passwort.</li>
              <li>Das Passwort wird dabei nicht gespeichert. Gespeichert wird nur der Datenschlüssel, verschlüsselt mit einem Geheimnis,
                das der Passkey erst nach Fingerabdruck/Face ID herausgibt.</li>
              <li>Das <strong>Passwort bleibt nötig</strong>: als Rückfallweg, für neue Geräte, Sicherungen und den Abgleich. Nicht vergessen!</li>
              <li>Nach einem Passwortwechsel muss Touch ID / Face ID neu eingerichtet werden. Ausschalten: Einstellungen → Ausschalten,
                danach den Passkey „Orga-App“ in der Passwörter-App löschen.</li></ul>
          </section>
          <section class="card prose">
            <h2>Kursliste importieren</h2>
            <p>Entweder Namen einfügen (eine Person pro Zeile) oder eine CSV-Datei mit den Spalten
              <code>Vorname;Nachname</code> bzw. <code>Name</code>. Nachnamen werden auf das Initial gekürzt, weitere Spalten verworfen.</p>
          </section>
          <section class="card prose">
            <h2>Sicherung</h2>
            <p>Regelmäßig unter <a href="#/einstellungen">Einstellungen</a> eine Sicherung exportieren, besonders vor
              Zeugniskonferenzen. Die Datei kann in der Wolke oder auf dem Mac liegen, denn sie ist verschlüsselt.</p>
          </section>
        </div>
      </div>`,
  };
}
