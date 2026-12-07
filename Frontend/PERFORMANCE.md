# Start- und Tabellenladezeiten messen

Voraussetzung: aktuelles Frontend aus `main`. Für die interne Katalog-Versionsprüfung
auch den Preprocessor aktualisieren; die Komprimierung zum Browser erfolgt im Frontend.
Die Tumorboard-Abfrageoptimierung benötigt
zusätzlich das aktualisierte Apollo-Backend. Ein F5 allein aktualisiert keine Server-Container.

## Messung im Browser (Chrome / Edge)

1. OVIS öffnen, **F12 → Konsole / Console**.
2. Einmal ausführen:
   ```js
   ovisPerformance.enable();
   ```
   Die Einstellung bleibt in diesem Browser für diese OVIS-Adresse aktiviert.
3. Für **Erstanmeldung** abmelden und erneut anmelden. Die Messung beginnt beim
   Absenden des Loginformulars, ohne die Zeit beim Eingeben der Zugangsdaten.
   Für **Sitzungswiederherstellung** stattdessen angemeldet **F5** drücken.
4. Sobald Inhalte erscheinen oder während „Loading content“ noch steht:
   ```js
   ovisPerformance.report();
   ```
5. Den Bericht zum Weitergeben in die Zwischenablage kopieren:
   ```js
   copy(ovisPerformance.json());
   ```
   `copy` ist eine Funktion der Chrome-/Edge-Entwicklerkonsole. Der kopierte Text
   ist JSON und kann als Textdatei gespeichert werden. Nur diesen Bericht teilen;
   ein vollständiger Netzwerkmitschnitt kann Zugangsdaten enthalten.
6. Anschließend ausschalten:
   ```js
   ovisPerformance.disable();
   ```

Vor F5 oder einem erneuten Login den Bericht kopieren: Beide beginnen einen neuen
Messlauf. Für einen isolierten Seitenwechsel, z. B. zur Tumorboard-Seite, vorher
`ovisPerformance.clear()` ausführen. Messungen am besten zwei- bis dreimal mit
derselben Seite und denselben Filtern wiederholen. Normalen Browsercache verwenden.

## Bericht lesen

`startMs` ist der Beginn eines Schrittes relativ zum Messstart, `durationMs` seine
Dauer in Millisekunden. `status: running` zeigt eine noch ausstehende Operation,
`error` eine fehlgeschlagene. Parallele/verschachtelte Schritte **nicht addieren**.

| Phase                                     | Bedeutung                                                                                  |
| ----------------------------------------- | ------------------------------------------------------------------------------------------ |
| `login.keycloak`                          | Loginanfrage an den Anmeldedienst einschließlich Antwortverarbeitung                       |
| `login.user-profile`                      | Benutzerprofil unmittelbar nach dem Login                                                  |
| `startup.platform-config`                 | Konfiguration beim Seitenstart/F5                                                          |
| `startup.restore-session`                 | Gespeicherte Anmeldung prüfen oder erneuern                                                |
| `session.initialize`                      | Gemeinsame Wartezeit auf die Voraussetzungen für die Oberfläche                            |
| `session.user-profile`                    | Benutzerprofil während des Sitzungsaufbaus                                                 |
| `catalogue.fetch-and-decode`              | Filterkatalog einschließlich Antwortübertragung und JSON-Verarbeitung                      |
| `session.chart-code`, `session.page-code`, `session.filter-code` | Parallel geladener Programmcode |
| `session.ready`                           | Oberfläche freigegeben; Tabellen müssen noch laden                                         |
| `table.…rows`                             | Tabellenzeilen einschließlich Antwortverarbeitung                                          |
| `table.…count`, `table.…filtered-count`   | Trefferzählung; bei wiederverwendeter Zählung fehlt dieser Schritt                         |
| `table.…data`                             | Gemeinsame Wartezeit auf Zeilen und Zählung                                                |
| `table.…first-draw`                       | Erste abgeschlossene Darstellung der jeweiligen Tabelle, auch bei leerem Ergebnis          |
| `content.first-table-draw`                | Erste Tabelle dargestellt; `startMs` ist die Zeit seit Messstart                           |
| `content.first-category-chart`            | Erstes Kategoriediagramm aufgebaut; Animation kann noch laufen                             |
| `graphql.…headers`                        | Anfrage bis zu den Antwortheadern; ohne vollständiges Lesen/Verarbeiten des Antwortkörpers |

Beispiele: Ist `count` deutlich langsamer als `rows`, hält die Trefferzählung die
Tabelle auf. Ist `session.ready` früh erreicht, aber `first-draw` spät, liegt die
Wartezeit nach dem Sitzungsaufbau. Lange GraphQL-Zeiten umfassen Transport und
Serverarbeit einschließlich dessen Anmeldeprüfungen; sie trennen Datenbank und
Keycloak **nicht** voneinander. Dafür wäre anschließend eine Servermessung nötig.

Beim Katalog unterscheiden zusätzliche Phasen `catalogue.headers` (bis zum Beginn
der Antwort), `catalogue.body` (Lesen des Antwortkörpers), `catalogue.parse` und
`catalogue.serialize` die Schritte im Browser. Der gesamte Schritt enthält außerdem:

- `serverAuthMs`: Berechtigungsprüfung auf dem Frontend-Server.
- `serverSourceMs`: Quelldatei bzw. Preprocessor abfragen.
- `serverPrepareMs`, `serverCompressMs`: geschützte Antwort erstellen und komprimieren.
- `transferBytes`: vom Server angegebene Antwortgröße, bei gzip komprimiert.
- `decodedBytes`: Größe der unkomprimierten JSON-Antwort.
- `httpStatus: 304`: unverändert; der Browser behält den bereits geladenen Katalog
  im Arbeitsspeicher, ohne erneut einen Antwortkörper zu laden oder zu verarbeiten.

Serverzeiten sind Teil der übergeordneten Anfragezeit und dürfen nicht addiert werden.
Zwischenproxies können Größenheader entfernen oder die Übertragung ändern; die Werte
sind deshalb Serverangaben, keine exakte Messung aller Netzwerkbytes. Bei 304 fehlen
Größen- und Verarbeitungsschritte. Ein neuer Login/F5 lädt den Katalog erneut; es
werden keine Katalogdaten in LocalStorage oder einem dauerhaften Browsercache abgelegt.

Die Startmessung bei F5 beginnt nach dem Laden des grundlegenden Frontendcodes.
Für die Zeit davor zusätzlich **F12 → Netzwerk / Network** vor F5 öffnen und die
Ladezeiten von HTML/JavaScript ansehen. `ok` bei einer Header-Messung bedeutet
HTTP-Erfolg, nicht zwingend fachlichen GraphQL-Erfolg. Die übergeordneten
Tabellenmessungen erfassen auch Fehler beim Verarbeiten der Antwort.

Die Diagnose ist standardmäßig aus, sendet keine zusätzlichen Anfragen und führt
keine dauerhaften Serverlogs. Im Browser werden höchstens 400 Einträge gehalten;
`dropped` zeigt verdrängte Einträge an. Der Bericht enthält Version, technische
Phasennamen, Zeiten und Status, keine Benutzer-/Patientenkennungen, Token,
Passwörter, Filterwerte, Antwortdaten oder Fehlermeldungstexte.
