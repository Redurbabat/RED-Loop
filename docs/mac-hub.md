# RED Loop auf Mac und Windows

Ein lokaler Server mit Dashboard. Er nimmt Aufträge an, lässt sie von deinen KI-Abos bearbeiten, testet das Ergebnis und wartet auf deine Freigabe. Er braucht nur Node.js 22 oder neuer und keine weiteren Pakete.

## Einrichten

**Am einfachsten:** Doppelklick auf `RED-Loop-Installieren.cmd` (Windows) oder `RED-Loop-Installieren.command` (Mac). Die eine Datei genügt. Sie installiert, was fehlt (Windows mit winget, Mac mit Homebrew), holt RED Loop und legt ein Symbol zum Starten an: auf Schreibtisch und Startmenü oder als App unter «Programme» in deinem Benutzerordner. Fremde Ordner werden nie überschrieben. Hat der Mac Xcode 16 oder neuer, entsteht dabei die richtige [Mac-App](#mac-app). RED Loop läuft dann ohne Fenster, beenden kannst du es über das Symbol neben der Uhr.

Von Hand geht es so:

Für Windows siehe [Windows](#windows). Die Schritte hier sind für den Mac.

1. Doppelklick auf `RED-Loop-Mac.command`. Blockiert macOS die Datei, in den Systemeinstellungen unter «Datenschutz & Sicherheit» erlauben. Oder im Terminal:

```bash
npm run hub
```

2. Claude Max ist die normale Anmeldung von Claude Code. Für Claude Pro gibt es einen eigenen Ordner. Einmal starten und dort mit dem Pro-Konto anmelden:

```bash
CLAUDE_CONFIG_DIR=~/.claude-pro claude
```

3. Codex installieren und mit ChatGPT anmelden:

```bash
codex login
```

4. Im Dashboard unter **Projekte** Redion, RED Bit oder RED Fit eintragen und den Testbefehl angeben. Beispiel für Xcode: `xcodebuild test -scheme RedFit -destination 'platform=iOS Simulator,name=iPhone 16'`.

## Das Dashboard

- **Wartet auf dich:** Oben links steht zuerst, was eine Entscheidung braucht: Freigaben, Fragen und Fehler. In der Liste darunter stehen die übrigen Aufträge.
- **Eingabefeld:** «Frage» beantwortet Fragen zu Projekt und Aufträgen und ändert nichts. Standard ist Ollama. Läuft es nicht, antwortet die nächste bereite KI, ihr Name steht an der Antwort. «Auftrag» schickt den Text an das ganze Team.
- **Aufträge und Dateien:** Liste der Aufträge oder Ordnerbaum aller Projekte. Texte und Bilder öffnen sich mit einem Klick.
- **Team:** Die Aufgabe (Bauen, Design, Recherche) bestimmt, wer führt, hilft oder wartet. Läuft ein Auftrag, zeigt es den echten Stand. Unter dem Eingabefeld stehen fertige Vorlagen.
- **Aktivität:** Ausschläge sind echte Protokollzeilen. Ohne Arbeit ist die Linie flach.
- **Drache:** Er folgt der Maus, lässt sich drehen und winkt, wenn er deine Freigabe braucht. Seine Augen zeigen den Stand: Türkis ist bereit, Rot arbeitet, Gelb macht Pause.
- **Dashboard:** 3D-Netz aus KIs, Projekten und Apps, 3D-Arbeitslandschaft der letzten 14 Tage, Kontingent, Red Home und Zustand. Beides lässt sich drehen.
  - **Projekte:** Testampel, was läuft oder wartet und die letzten zwölf Ergebnisse. Probleme stehen zuerst.
  - **Zeitregler** unter der Landschaft: frühere Wochen ansehen oder abspielen.
  - **Kontingent-Vorschau:** wann es beim Tempo der letzten 90 Minuten (Wochenlimit: 24 Stunden) leer ist. Das ist eine Schätzung aus den Meldungen von Claude Code. Codex meldet keinen Stand.
  - **Anpassen:** Kacheln verschieben und ausblenden, pro Gerät.
  - **Grossansicht:** ganzer Bildschirm für den Fernseher, der Bildschirm bleibt dabei an. Mit Esc zurück.
- **Auswertung** (im Dashboard, weiter unten): Diagramme zu Aufträgen, Testläufen, Zeit pro Agent und KI sowie CPU und RAM. Die Zahlen liegen in `~/.red-loop/stats.json` und bleiben, wenn du einen Auftrag löschst. Darin stehen keine Texte und kein Code.
- **Schnellsuche:** `⌘K` findet jede Aktion, jeden Auftrag, jedes Projekt und jede Vorlage.
- **Auftrag öffnen:** Ergebnis, Änderungen pro Datei, Berichte der Agenten und Verlauf mit Dauer.
- **Als App im Dock:** In Safari «Ablage», dann «Zum Dock hinzufügen». In Chrome im Menü als App installieren. Der Server muss trotzdem laufen.
- **Schalter unten links:** hell oder dunkel, Ton an oder aus.

## Whiteboard

Eine freie Fläche für Abläufe. Maus, Finger und Stift gehen gleich.

1. Links eine **KI** einfügen, die KI wählen und den Auftrag hineinschreiben.
2. Vom Punkt rechts an der Karte eine Linie zur nächsten Karte ziehen, oder beide Punkte nacheinander antippen.
3. Jede KI braucht einen **Ordner**, direkt oder über die Karte davor. Nur dort darf sie arbeiten, auf einem eigenen Branch.
4. «Starten» führt eine Karte aus, «Alles starten» alle in der richtigen Reihenfolge. Das Ergebnis geht an die nächste Karte weiter.

- **Live:** Der Knopf oben rechts zeigt, was Claude und ChatGPT gerade zusammen tun. Mehr dazu unter «Zusammen».
- **Skills:** Passende kommen von selbst dazu, mit × weglassen oder als Karte anhängen.
- **Apps:** als Karte an die KI hängen. Claude und Codex benutzen sie immer, Ollama nur beim Fragen und Prüfen.
- **Wenn-Karte:** prüft das Ergebnis der KI davor: geschafft, Tests bestanden, ein Wort im Bericht, oder eine KI entscheidet eine Ja-Nein-Frage. Nur der passende Zweig läuft, der andere steht auf «Nicht nötig».
- **Auslöser:** startet die verbundenen KIs zu einer Uhrzeit, nach einem neuen Commit oder nach einer Freigabe im gleichen Ordner. Er ist aus, bis du ihn einschaltest. Ist der letzte Lauf noch offen, wird ausgelassen. Verpasste Zeiten werden nur am selben Tag nachgeholt.
- **Mehrere Tafeln:** oben links wechseln. Hat eine Tafel ein Projekt, brauchen ihre KIs keine Ordner-Karte.
- **Tafel aus einem Satz:** beschreiben, was passieren soll. Eine KI zeichnet den Ablauf, starten tust du.
- **Auswählen, zeichnen, ordnen:** mit Umschalt einen Rahmen ziehen oder unten links das Werkzeug nehmen. Farben, Duplizieren und Bereiche gibt es in der Leiste oben. Wer einen Bereich verschiebt, nimmt mit, was darin liegt.
- **Bilder und Textdateien:** hineinziehen oder einfügen, auch direkt auf eine KI. Bilder bis 10 MB, höchstens 5 pro KI. Texte bis 18 000 Zeichen, PDF bis 10 MB.
- **Vorlagen:** sieben fertige, eigene lassen sich speichern.
- Ohne Ordner, bei einem Kreis oder wenn etwas fehlt, startet nichts und die Meldung sagt, warum.

## Dokumente am Auftrag

Mit der Büroklammer, durch Hineinziehen oder Einfügen hängst du bis zu fünf Bilder, PDF oder Textdateien an einen Auftrag. RED Loop holt den Text selbst
aus dem PDF, darum können ihn auch Codex und die lokale KI lesen. Lokale KIs bekommen zusammen höchstens 24 000 Zeichen, der Rest ist als gekürzt markiert.
Gescannte Seiten enthalten nur Bilder. Dafür braucht es Claude oder Gemini. PDF mit Passwort gehen nicht. Das gilt auch für «Meine Dokumente» im Chat.

## Verbindungen

- **GitHub:** anmelden, Repo suchen, «Holen». Braucht die GitHub CLI `gh`. Erst geholte Repos können die KIs bearbeiten.
- **Apps über MCP:** Adresse oder Programm eintragen. Am Anfang sind nur Werkzeuge erlaubt, die laut App nichts ändern. Diese Angabe kommt von der App selbst. Ein Programm läuft mit deinen Rechten.
- **Skills:** werden aus den Ordnern von Claude und Codex, den Projekten und eigenen Ordnern gelesen.
- **Zugang für andere KIs:** RED Loop ist selbst ein MCP-Server. Nach dem Einschalten stehen die fertigen Befehle für Claude Code und Codex da. Lesen und Starten sind getrennt erlaubt, freigeben kannst nur du.
- **Red Home:** Das Dashboard zeigt Leistung, Dienste, verbundene Apps und angemeldete Geräte. Adresse eintragen, RED Loop zeigt einen Code. Auf dem Server freigeben, mit den gleichen Umgebungsvariablen wie der laufende Dienst:

```bash
node --experimental-strip-types server/home-server.ts approve-device CODE
```

RED Loop fragt danach nur `/home/dashboard` ab (CPU, RAM, Speicher, Dienste). Notizen liest und schreibt es erst, wenn du es unten einschaltest. Die Anmeldung gehört zu deinem Konto und könnte technisch mehr. Sie läuft nach 30 Tagen ab.

### Notizen in Redion

Braucht ein verbundenes Red Home. Lesen und Schreiben sind zwei Schalter, beide am Anfang aus.

- **Wissen:** Im Projekt oder unter «Weitere Angaben» Notizen und Tabellen wählen. Die KI bekommt sie zum Auftrag dazu. Der Assistent sucht auch in allen gelesenen Notizen.
- **Aufgabenliste:** Jede offene Aufgabe auf einer gewählten Seite wird einmal zu einem Auftrag. Ist er freigegeben, wird sie abgehakt.
- **Zurückschreiben:** Auf der Seite «RED Loop» stehen der Stand, auf Wunsch jedes Ergebnis als Unterseite und der Morgenbericht.
- **Ideen:** Eine KI liest gewählte Notizen und schlägt Aufträge vor. Angelegt wird nur, was du antippst.

Gelesene Notizen liegen als Kopie in `~/.red-loop`, nur für dich lesbar. Was zu einem Auftrag gehört, sieht die KI, die ihn bearbeitet. Verschlüsselte Notizen bleiben zu.

### Server über SSH

Adresse eintragen, zum Beispiel `red@redhome`. RED Loop nutzt deinen vorhandenen SSH-Schlüssel und fragt nie nach einem Passwort. Den Server musst du vorher einmal selbst im Terminal bestätigt haben.

- Dienste, Speicher und ausgefallene Systemdienste sehen. Fällt etwas zweimal hintereinander auf, kommt eine Mitteilung.
- Protokoll lesen, «Was ist los?» fragt eine KI. Schlüssel und E-Mail-Adressen werden vorher entfernt, soweit das Muster bekannt ist.
- Dienst neu starten oder aktualisieren, immer mit Bestätigung. Aktualisieren geht nur bei Diensten aus Docker Compose.

### Home Assistant

Adresse im Heimnetz und einen dauerhaften Zugangsschlüssel eintragen. Eine Lampe zeigt den Stand (Orange wartet auf dich, Blau läuft, Rot Fehler, Grün ruhig). Ausgeschaltet bleibt sie aus. Ein Strommesser zählt den Verbrauch pro Tag und wie viel davon auf Aufträge fiel. Gezählt wird nur, solange RED Loop läuft.

**Sprachbefehl:** Mit «Sprachbefehle von Home Assistant annehmen» gibst du Aufträge per Stimme: «Sag RED Loop, bau in Redion einen Kalender».
Dazu gehen «Sag RED Loop Pause», «Sag RED Loop weiter», «Sag RED Loop Stopp» und «Was macht RED Loop». Den Text für `configuration.yaml` zeigt RED Loop
dort an. RED Loop holt den Befehl selbst in Home Assistant ab, es braucht keinen offenen Eingang. Befehle, die älter als zehn Minuten sind, verfallen.
Freigeben geht per Stimme nie. Der Stand mit den Titeln laufender Aufträge steht dann auch in Home Assistant.

### Erweiterungen

Kleine Programme von dir oder anderen. Jede ist ein Ordner in `~/.red-loop/erweiterungen` mit einer `erweiterung.json`:

```json
{"name": "Zeilen zählen", "beschreibung": "Zählt Dateien und Zeilen", "von": "Du", "befehl": "node \"$RED_LOOP_EXT/zaehlen.mjs\"", "frage": "Welche Endung?"}
```

Sie läuft als Auftrag auf einer Kopie des Projekts und kann am Projekt nichts ändern. `RED_LOOP_TEXT` ist deine Eingabe, Dateien in `RED_LOOP_OUT` hängen am Bericht. Sie läuft erst nach deinem Ja. Ändert sich eine Datei, fragt RED Loop wieder. **Ohne Sandbox kann eine Erweiterung alles lesen, was du lesen kannst.**

## Bilder, App-Prüfung und App Store

Alles sind normale Arten von Aufträgen. Sie ändern das Projekt nicht. Für PNG-Bilder und das Durchklicken braucht es Google Chrome auf dem Rechner. RED Loop startet ihn unsichtbar und mit leerem Profil.

- **Bilder zeichnen:** Icons, Titelbilder und Hintergründe als SVG und PNG. Claude zeichnet Formen. Fotos und gemalte Bilder kann es so nicht machen.
- **App durchklicken:** startet die Web-App, drückt jeden sichtbaren Knopf und meldet tote, verdeckte und kaputte. Danach sieht RED UI die Bilder von Computer und Handy an. «Als Auftrag geben» macht aus den Funden einen Auftrag. Knöpfe wie «Löschen», «Senden» oder «Kaufen» lässt es aus, Texte tippt es nicht ein. iPhone-Apps gehen nicht.
- **App Store vorbereiten:** Texte auf Deutsch und Englisch, mit gezählten Längen, dazu gerahmte Bilder in 1290 x 2796.
- **TestFlight:** Knopf an freigegebenen Aufträgen. Baut genau diesen Stand und lädt ihn mit deinem Apple-Konto aus Xcode hoch. Läuft ohne Sandbox, weil Xcode den Schlüsselbund braucht. Nie von selbst.
- **RED Atlas Studio:** Kennt Claude Code das Studio auf diesem Rechner, steht es unter «Verbindungen», «Fertige Verbindungen». Nach dem Verbinden ist noch kein Werkzeug erlaubt, du wählst sie unter «Werkzeuge». Danach auf dem Whiteboard eine KI einfügen und das Studio daran hängen. Freigeben und posten geht nur im Studio, nur durch dich.
- **Fertige Verbindungen:** Kalender, Erinnerungen und Notizen vom Mac, dazu Figma und Notion. Die Mac-Apps kann RED Loop lesen und ergänzen, aber nichts darin löschen. Schreiben musst du unter «Werkzeuge» erst erlauben.

## Lokale KI

- **Bestes Modell finden** (Agenten): Jedes geladene Modell löst drei kleine Aufgaben. RED Loop führt den Code eingesperrt aus und zählt, was stimmt.

- **Tag und Nacht** (Agenten): Ollama liest Datei für Datei und meldet Fehler, Sicherheit und fehlende Tests. Auf Wunsch behebt sie Funde selbst. Der Mac braucht dafür dauernd Strom.
- **Lokal bauen, Chef prüft:** Claude oder Codex (wer mehr frei hat) teilt den Auftrag auf. Die lokale KI schreibt Entwürfe in einen Ordner ausserhalb des Projekts. Der Chef kontrolliert jeden Teil. Erst dann kommt er an seine Stelle. Gelingt es nicht, macht der Chef den Teil selbst fertig.
- Gesperrt für die lokale KI: `.git`, `.env`, Schlüssel und GitHub-Arbeitsabläufe.

## Mehr Möglichkeiten

- **Videos und andere Dateien** (Projekte, «Herstellungs-Befehl»): Die KI bereitet das Projekt vor, danach läuft dein Befehl. Er legt die fertige Datei in `$RED_LOOP_OUT`. RED Loop spielt sie im Auftrag ab. Für RED-Atlas dort den Befehl eintragen, der ein Video rendert.
- **Pakete aktualisieren** (Projekte): läuft auf eigenem Branch, testet und wartet auf dich.
- **Absturzberichte** (Projekte): eine `.ips`-Datei von Apple wählen oder auf dem Mac suchen. Daraus wird ein Auftrag mit der genauen Stelle, ohne Geräte-Kennung.
- **Sandbox** (Einstellungen, Mac und Windows): «Sandbox ausprobieren» macht fünf echte Proben und schaltet sie nur ein, wenn alles dicht ist. Tests dürfen nur im Arbeitsordner und in Zwischenspeichern schreiben und kommen nicht an Schlüssel, Mail und Nachrichten. Das Internet lässt sich dort zusätzlich einschränken.
- **Morgenbericht:** nach dem Nachtlauf im Dashboard und über Telegram.

- **Einrichtungs-Check** (Einstellungen): prüft Programme, Anmeldungen und Projekte und nennt den Befehl, der fehlt.
- **Automatischer Start** (Einstellungen, Mac und Windows): Wartet Arbeit und ist er aus, schlägt «Heute» das Einschalten vor. Auf dem Mac legt er `~/Library/LaunchAgents/ch.red-loop.hub.plist` an. RED Loop startet dann bei der Anmeldung und nach einem Absturz. Der Doppelklick öffnet danach nur noch das Dashboard. Ausschalten entfernt die Datei.
- **Sicherung:** täglich nach `~/.red-loop/backups`, 14 Tage lang. Zurückholen geht in den Einstellungen und sichert vorher den jetzigen Stand. Die Kopie enthält auch die Schlüssel und liegt auf demselben Rechner. Gegen einen Defekt hilft nur Time Machine oder ein anderes Laufwerk.
- **Grosses Ziel:** Der Planer macht einen Vorschlag mit 2 bis 8 Teilen. Erst nach deiner Bestätigung laufen sie, jeder auf dem Stand des vorherigen. Der Branch eines späteren Teils enthält darum auch die früheren.
- **Zwei Lösungen vergleichen:** Claude und Codex lösen denselben Auftrag getrennt. Braucht beide und etwa das doppelte Kontingent.
- **Bilder anhängen:** einfügen, hineinziehen oder auswählen, höchstens 5 zu je 10 MB. Sie gehen an die KI, kommen aber nie in einen Commit.
- **Diktieren und Vorlesen** macht der Browser. Je nach Browser geht die Aufnahme dafür an Apple oder Google.
- **Gedächtnis** (Projekte): Regeln, die jeder Agent bei jedem Auftrag bekommt. Änderungswünsche lassen sich mit einem Häkchen dort merken.
- **Kommentare im Code:** Klick auf eine Zeilennummer unter «Änderungen», dann alle zusammen senden.
- **RED UI:** prüft jeden Design-Auftrag vor der Freigabe, mit Bild, wenn eines da ist.
- **Nur testen und Projekt-Ampel:** führt den Testbefehl auf dem letzten Commit aus, ohne KI. Gelb heisst, dass es seither einen neuen Commit gibt.
- **Wiederkehrende Aufträge** (Projekte): an gewählten Tagen um eine Uhrzeit. War RED Loop dann aus, startet der Auftrag später am selben Tag. Ist der letzte noch offen, wird ausgelassen.
- **Bilder von iPhone-Apps:** Xcode-Schema und Geräte eintragen. RED Loop baut die App einmal und fotografiert sie vorher und nachher auf jedem Simulator. Es klickt sich nicht durch die App, dafür eignen sich UI-Tests im Testbefehl.
- **Pull Request:** Knopf am freigegebenen Auftrag. Braucht `gh`.
- **Wochenbericht:** unter Auswertung und über Telegram.

## Lernen und Mitdenken

- **Aus Rückmeldungen lernen:** Änderungswünsche und der Grund beim Verwerfen gehen als Rückmeldung ins Projekt. Die letzten zehn bekommt jede KI mit. Unter Projekte lassen sie sich zur festen Regel machen oder vergessen.
- **KI-Zeugnis** (Dashboard): wie oft du die Arbeit einer KI gleich freigegeben, geändert oder verworfen hast, je Auftragsart. Unter Agenten wählt «Wer es am besten kann» danach aus.
- **Schätzung vor dem Start:** Dauer und Kontingent ähnlicher Aufträge. Erst ab drei Vergleichen, sonst steht nichts da.
- **Rückfragen:** Ist ein Auftrag unklar, fragt der Planer höchstens dreimal nach und wartet. Nachts entscheidet er selbst.
- **Grosse Aufträge teilen:** Der Planer schlägt Teile vor. «Doch in einem Stück» baut alles zusammen.
- **Projekt kennenlernen** (Projekte): Eine KI liest das Projekt einmal und schreibt eine Übersicht, die du ändern kannst.
- **Agenten beraten sich:** Bis zu vier eigene Agenten reden miteinander, mit weniger als drei kommen feste Sichtweisen dazu (Nutzer, Technik, Risiko). In Runde
  eins sagt jeder seine Meinung, in Runde zwei antwortet er den anderen, danach entscheidet der Schiedsrichter. Das braucht sieben bis neun
  KI-Antworten. Alles steht im Auftrag unter «Beratung». Nach einem Limit geht es bei der nächsten Stimme weiter.
- **Zwei KIs beraten:** Vorschlag, Gegenrede, dann entscheidet eine dritte. Mit nur einer bereiten KI übernimmt diese alle Seiten.
- **Skills:** unter Verbindungen steht, wie oft ein Skill zu einer direkten Freigabe geführt hat. Schwache werden seltener gewählt. Aus einem fertigen Auftrag entsteht mit «Skill daraus machen» ein Entwurf, der erst nach deinem Speichern gilt.
- **Rückgängig:** nimmt eine Freigabe zurück. Ist sie schon im Hauptzweig, entsteht ein Gegen-Auftrag, der wieder auf deine Freigabe wartet.

## So läuft ein Auftrag

Vorbereiten, Planen, (bei Design: Gestalten), Programmieren, Analysieren, Code prüfen, Testen, Bildschirmfoto, (bei Design: RED UI), Bericht, **deine Freigabe**.

- Jeder Auftrag bekommt einen eigenen Arbeitsordner und einen Branch `red-loop/<nummer>`, ausgehend vom letzten Commit deines Projekts. Deine offenen, nicht gespeicherten Änderungen sind dort nicht enthalten.
- Rote Tests gehen zurück an die Fehlerbehebung, höchstens dreimal. Danach steht der Auftrag auf «Fehler». Findet die KI nichts zu ändern, stoppt er sofort.
- Die Freigabe pusht genau den angezeigten Stand auf den eigenen Branch, nie auf `main`. Ein Pull Request entsteht nur, wenn du den Knopf drückst.
- Fehlt Codex oder Claude Pro, wird deren Prüfung übersprungen und das steht im Bericht.
- Standard sind zwei Aufträge gleichzeitig, aber nur einer pro Projekt. Einstellbar von 1 bis 3.
- **Pause** wirkt nach dem laufenden Schritt, **Stopp** sofort.

## Nachts arbeiten

Aufträge mit «Erst nachts» laufen im eingestellten Zeitfenster (Standard 22:00 bis 06:00). Danach kommt eine Zusammenfassung über Telegram. Ein beim Ende des Fensters laufender Auftrag wird fertig bearbeitet. Bei einem Limit bleibt der Stand erhalten. Nennt die KI eine Uhrzeit, geht es danach von selbst weiter, sonst über «Fortsetzen».

Der Mac muss eingeschaltet, am Strom und offen sein, das Terminal-Fenster auch. RED Loop verhindert den Ruhezustand, solange gearbeitet wird. Bei geschlossenem Deckel schläft der Mac trotzdem.

Auf Wunsch übernimmt der Nachtlauf offene GitHub-Issues mit dem Label `red-loop` (braucht die GitHub CLI `gh`).

## Aufträge ordnen

Die Seite «Aufträge» zeigt alles in vier Listen: Offen, Wartet auf dich, Fertig, Archiv.

- **Reihenfolge:** wartende Aufträge am Griff ziehen, mit Maus, Finger oder Pfeiltasten. Wer von Hand weiter hinten steht, gilt nicht mehr als dringend.
- **Mehrere freigeben:** Häkchen setzen, dann «freigeben». Das geht nur bei bestandenen Tests und ohne Warnung. Alles andere willst du einzeln ansehen.
- **Suche:** findet Wörter in Titel, Text und Berichten, auch im Archiv.
- **Weitere Angaben** beim neuen Auftrag, später unter «Ordnen»: Etiketten, Termin mit Erinnerung am Tag davor und am Tag selbst, Checkliste für die KI, Start nach einem anderen Auftrag, zweites Projekt. Beim zweiten Projekt entstehen zwei Aufträge nacheinander, der zweite bekommt Bericht und Änderungen des ersten.
- **Eigene Vorlagen:** aus jedem Auftrag, sie stehen oben unter «Vorlagen».
- **Archiv:** Fertiges wandert nach 30 Tagen dorthin, einstellbar. Gelöscht wird nichts.

## Schnell und stabil

- **Betroffene Tests zuerst:** Bei `node --test`, Vitest, Jest und pytest laufen zuerst die Tests, welche die Änderung betreffen. Sind sie rot, geht es sofort an die Korrektur. Sind sie grün, laufen danach immer alle. Für andere Programme steht im Projekt ein eigener Befehl mit `{dateien}`.
- **Pakete teilen:** `npm ci` und Ähnliches laden einmal, danach wird kopiert, solange die Sperrdatei gleich bleibt. Projekte mit eigenen Einrichtungs-Skripten oder Unterprojekten richten sich immer ganz ein.
- **Speicherplatz:** RED Loop misst täglich mit und warnt, wenn der Platz beim jetzigen Tempo keine Woche mehr reicht. Unter 5 GB kommt eine Warnung, unter 1 GB warten neue Aufträge. Unter Einstellungen zeigt «Nachsehen», was weg kann. Offene Arbeit gehört nie dazu.
- **Hängende KI:** Kommt 25 Minuten lang gar nichts mehr, bricht RED Loop den Schritt ab und beginnt ihn einmal neu. Hängt er wieder, steht der Auftrag auf «Fehler».
- **Kaputte Dateien:** Nach einem Stromausfall holt RED Loop den letzten guten Stand aus der täglichen Sicherung, pausiert alles und lässt die kaputte Datei daneben liegen.
- **Fehlerbericht:** unter Einstellungen. Namen, Pfade, Adressen und Schlüssel sind entfernt, gesendet wird nichts. Lies ihn trotzdem kurz durch.

## Aussehen und Rundgang

**Sprache:** Unter Einstellungen, Aussehen auf «English» stellen. Übersetzt ist die Bedienung. Meldungen vom Programm und Antworten der KIs bleiben auf Deutsch.

Einstellungen und Projektseite bestehen aus zugeklappten Bereichen. Rechts steht der Stand, zum Beispiel «Aus» oder «2 Probleme». Die Suche oben findet jede Einstellung beim Namen. Solange etwas nicht gespeichert ist, bleibt «Speichern» unten im Bild.

Unter «Einstellungen», «Aussehen» wählst du Hell oder Dunkel, eine von fünf Farben und die Schriftgrösse. «Kompakt» zeigt mehr auf einen Blick, «Hoher Kontrast» macht Linien und Schrift kräftiger, «Einfache Ansicht» blendet Whiteboard, Agenten, Netzwerk und Protokoll aus. Alles gilt sofort und nur auf diesem Gerät. Rot für Fehler bleibt in jeder Farbe rot.

Der Rundgang erklärt die sechs wichtigsten Stellen. Er startet einmal nach der Einrichtung und jederzeit mit «Rundgang starten». Der Drache winkt, nickt, jubelt oder schüttelt den Kopf, wenn ein Auftrag seinen Stand ändert. Bei «weniger Bewegung» im System bleibt er ruhig.

## Kalender, Vergleich und Code-Stadt

- **Kalender** (Seite «Aufträge»): was fertig wurde, was fällig ist und welche Zeitpläne kommen.
- **Projekte im Vergleich** (Dashboard): Quote, Tests, KI-Zeit, Kontingent, Kosten und gesparte Zeit. Bei «Ziel und Kosten» trägst du dein Wochenziel, den Preis deiner Abos und die Minuten ein, die du selbst gebraucht hättest. Die Kosten verteilen sich nach Arbeitszeit. Die gesparte Zeit ist eine Schätzung aus deiner Zahl.
- **Reichweite:** für wie viele Aufträge das Kontingent noch reicht. Steht erst da, wenn eine KI mindestens drei Aufträge mit gemessenem Verbrauch gemacht hat.
- **Code-Stadt** (Projekt öffnen): jedes Haus ist eine Datei, je grösser, desto höher. «Zeitreise» zeigt, wie das Projekt gewachsen ist. Ein Klick öffnet die Datei.
- **Als PDF:** Berichte öffnen das Druckfenster. Dort «Als PDF sichern» wählen.
- **Als Tabelle:** Aufträge und Schritte als CSV für Excel oder Numbers.

## Whiteboard: besondere Karten, Verlauf und Abspielen

Unter «Mehr» liegen Karten, die keine KI brauchen:

- **Warte auf mein Ja** hält den Ablauf an und zeigt, was davor herauskam. Bei Nein werden die Karten dahinter ausgelassen, oder der Nein-Weg einer Bedingung läuft.
- **Web-Anfrage** holt oder sendet Daten. Erste Zeile `GET https://…`, darunter Kopfzeilen, nach einer Leerzeile der Inhalt. Sperrt ein Projekt das Internet, bleibt auch diese Karte gesperrt. Schreib keine Passwörter hinein, die Karte wird mit der Tafel gespeichert.
- **E-Mail-Entwurf** legt nur einen Entwurf an. RED Loop sendet nie selbst, das machst du im Mailprogramm.
- **Andere Tafel** startet alle KIs einer anderen Tafel, höchstens dreimal ineinander.

`$EINGABE` setzt das Ergebnis der Karten davor ein. PDF lassen sich wie Bilder auf die Tafel ziehen, Ollama und LM Studio können sie nicht lesen.

Ändern zwei Geräte dieselbe Tafel, werden beide Stände zusammengeführt. Haben beide dasselbe Feld geändert, gilt die spätere Speicherung. «Verlauf» merkt sich bis zu 40 Stände. «Letzten Lauf abspielen» zeigt der Reihe nach, was wann lief, «Als Bild speichern» macht ein PNG.

## Modelle, zweite Prüfung und Dokumente

- **Weitere KIs:** Gemini (mit der Google-Anmeldung der Gemini CLI) und LM Studio. LM Studio liest nur und beantwortet Fragen. Beide sind nach ihrer Beschreibung gebaut, aber noch nicht mit dem echten Programm geprüft.
- **Modell pro Rolle** (Seite «Agenten»): zum Beispiel `opus` für den Planer und `sonnet` für den Tester. Leer heisst Standard.
- **Zweitprüfer:** Ändert ein Auftrag Anmeldung, Zahlung, Schlüssel oder Datenbank, liest vor den Tests eine KI eines anderen Anbieters mit. Weitere Stellen trägst du beim Projekt unter «Schutz und Aufbau» ein.
- **Drei Lösungen:** Unter «Mehr» bei «Lösungen» wählen. Fehlt eine KI, löst dieselbe die Aufgabe ein zweites Mal bewusst anders.
- **Anweisungen vergleichen:** zwei Texte, sonst alles gleich.
- **Wie sicher ist die KI?** Steht bei jedem gebauten Auftrag, mit Grund. Das ist ihre eigene Einschätzung, kein Test.
- **Einfach erklären:** Was ändert sich in der App, ohne Fachwörter.
- **Meine Dokumente** (Seite «Projekte»): PDF, Texte und Tabellen ablegen, dann im Chat «Meine Dokumente» wählen. Beantwortet eine KI im Netz die Frage, gehen die gelesenen Dokumente dorthin. Mit Ollama oder LM Studio bleibt alles auf dem Rechner, PDF können diese aber nicht lesen.
- **KI-Stunden pro Woche:** Ist die Grenze eines Projekts erreicht, warten seine Aufträge. Dringende und lokale laufen weiter.
- **Lokale KI schont den Rechner:** Pause bei Akku, Spiel im Vollbild und Hitze. Aufträge an Claude oder Codex laufen weiter.

## Code-Qualität

Projekt öffnen, «Code prüfen». Das rechnet auf deinem Rechner und braucht keine KI.

- Doppelter Code, schwer verständliche Funktionen, vermutlich Unbenutztes, alte TODO und ein Netz, das zeigt, welche Datei welche benutzt.
- **Aufbau-Regeln:** `ui -> datenbank` heisst, «ui» darf «datenbank» nicht benutzen. Neue Verstösse muss die KI beheben, alte bleiben liegen.
- **Testabdeckung messen:** welche Zeilen die Tests nie ausführen und wo die Zeit bleibt. Geht mit Tests, die in Node laufen.
- **Speicherlecks suchen:** drückt auf der Startseite in sechs Runden dieselben Knöpfe und misst nach jeder Runde.
- **Datenbank-Umbau proben:** kopiert die SQLite-Datei, führt den Befehl zweimal aus und vergleicht. Der Befehl findet die Kopie in `$RED_LOOP_DB`.

## Pull Requests und Versionen

Projekt öffnen, Abschnitt «Auf GitHub». Braucht die angemeldete GitHub CLI.

- **Rote Prüfung beheben, Anmerkungen bearbeiten, Konflikte lösen:** Der Auftrag arbeitet auf dem Stand des Pull Requests. Hochgeladen wird auf dessen Branch, aber erst nach deiner Freigabe. Bei fremden Repos und beim Hauptbranch geht es nicht.
- **Antworten senden:** Die KI schreibt zu jeder Anmerkung eine Antwort. Sie gehen erst auf Knopfdruck hinaus, unter deinem Namen.
- **Issues ordnen:** schlägt vorhandene Labels vor und nennt doppelte. Gesetzt wird auf Knopfdruck, geschlossen nie.
- **Neue Version:** schreibt aus den Commits, was neu ist, und legt auf GitHub einen Entwurf an. Veröffentlichen musst du ihn dort selbst.
- **Alte Branches:** nur solche, die RED Loop angelegt hat. Übernommene sind vorgewählt.
- **GitLab:** Hochladen und der Link zum Merge Request gehen. Der Rest braucht GitHub.
- **Tafel** (Seite «Aufträge»): alle Aufträge nach Stand in Spalten.

## Telegram

Bei `@BotFather` einen Bot anlegen, dem Bot eine Nachricht schreiben und Schlüssel sowie Chat-Nummer in den Einstellungen eintragen. Nur dieser Chat darf steuern: `/status`, `/pause`, `/weiter` und der Freigabe-Knopf. Keinen Gruppenchat eintragen, dort könnten alle freigeben. Berichte enthalten Auftrag, Zusammenfassung und Bildschirmfoto und laufen über Telegrams Server.

## iPhone

Der Server ist nur auf dem Mac selbst erreichbar. Fürs iPhone eignet sich ein privater Tunnel wie Tailscale auf beiden Geräten:

```bash
tailscale serve --bg 7878
```

Danach den angezeigten Namen ohne `https://` in den Einstellungen unter «iPhone» eintragen, die Adresse auf dem iPhone öffnen und den Zugangsschlüssel aus dem Terminal-Link einfügen. Nicht öffentlich freigeben: Wer den Schlüssel hat, kann auf dem Mac Aufträge starten.

- **Mitteilungen:** RED Loop in Safari öffnen, «Teilen», «Zum Home-Bildschirm», von dort starten und unter Einstellungen einschalten. Der Text ist bis zum Gerät verschlüsselt. Ein Tipp öffnet den Auftrag.
- **Siri, Kurzbefehle und Widget:** brauchen einen eigenen Schlüssel aus den Einstellungen. Er kann den Stand lesen, Aufträge anlegen und pausieren. Freigeben darf er erst, wenn du es unter «iPhone» einschaltest. Die Schritte stehen dort. Das Widget läuft in der App Scriptable.
- **Knopf für Red Home:** `https://<adresse>/#neu?projekt=Redion&text=…` öffnet RED Loop mit einem vorbereiteten Auftrag. Er startet erst, wenn du auf «Starten» tippst. In Redion steht dafür «An RED Loop geben» im Menü «⋯» der Seite (Branch `claude/red-loop-knopf`, noch nicht auf `main`). Für einzelne Textstellen gibt es das Lesezeichen unten.
- **Bildschirmfoto teilen:** Die Schritte für den Kurzbefehl stehen in den Einstellungen. Danach im Teilen-Menü wählen, und aus dem Bild wird ein Auftrag.
- **Lesezeichen «An RED Loop»** (Einstellungen): Text in Redion oder auf irgendeiner Seite markieren, Lesezeichen drücken. RED Loop öffnet sich mit dem Text als Auftrag.

## Begleiter-Apps

Alle brauchen die private Adresse und den Schlüssel aus «Siri, Kurzbefehle und Widget».

**Freigeben vom Handy** ist aus. Du schaltest es in den Einstellungen unter «iPhone- und Android-App dürfen freigeben» ein. Dann fragt das Handy vor jeder Freigabe nach Gesicht, Finger oder Code. Diese Abfrage macht das Handy, nicht der Server: Wer den Schlüssel kennt, könnte dann ebenfalls freigeben.

- **iPhone, iPad und Apple Watch:** `hub/companion/ios/RedLoopHub.xcodeproj` in Xcode 16 oder neuer öffnen, bei allen Zielen dein Team wählen, Gerät anstecken, starten.
  - Aufträge öffnen, Änderung lesen, Rückfragen beantworten, nach links oder rechts wischen
  - Auftrag tippen, sprechen oder mit Foto geben. Ohne Verbindung wartet er auf dem Gerät und geht später raus
  - Widget, Kontrollzentrum (ab iOS 18), Siri, Teilen, Live-Anzeige und ein Fokus-Filter, der RED Loop pausiert
  - Die Watch fragt über das iPhone, hat keinen eigenen Schlüssel und zeigt den Stand auch auf dem Zifferblatt
- **Live-Anzeige:** Ohne Push-Schlüssel erneuert sie sich nur, solange die App offen ist. Mit einem Schlüssel von developer.apple.com (Einstellungen, «Apple-Konto») schickt RED Loop den Stand über Apple. Dabei gehen Titel und Projekt des Auftrags an Apple. Die Mitgliedschaft im Entwicklerprogramm kostet 99 Dollar im Jahr.
- **Android** (ab Version 10) und **Wear OS:** `hub/companion/android` in Android Studio öffnen und starten, oder die fertige Testdatei `app-debug.apk` aus dem Lauf «RED Loop companion apps» auf GitHub laden. Kann dasselbe, dazu Knöpfe im Widget und in der Mitteilung, eine Schnelleinstellung für Pause und zwei Spalten auf dem Tablet. Im Hintergrund schaut Android nur etwa alle 15 Minuten nach.
- **Play Store:** Texte, Bilder und Antworten zum Datenschutz liegen in [play-store.md](play-store.md).

## Geführte Einrichtung

Beim ersten Start führt ein Fenster in vier Schritten durch Grundlagen, KIs und erstes Projekt. Später öffnest du es unter
**Einstellungen → Einrichtungs-Check → Schritt für Schritt**.

- **Installieren** lädt ein fehlendes Programm (Git, Claude Code, Codex, Ollama, GitHub CLI oder ein Modell). RED Loop kennt dafür
  nur feste Befehle, zeigt sie vorher an und führt nie etwas aus, das aus dem Browser kommt. Auf dem Mac braucht es für Ollama und
  die GitHub CLI Homebrew.
- **Anmelden** öffnet auf dem Rechner ein Terminal-Fenster. Die Anmeldung selbst machst immer du.

## Schutz

- **Rechte pro Projekt** (Projekte): Code ändern, Befehle ausführen, Internet, verbundene Apps, GitHub. Ohne «Code ändern» gehen nur
  Fragen und Prüfungen. Ohne GitHub bleibt Freigegebenes als Branch auf dem Rechner.
- **Privates Projekt:** Ohne Häkchen bei «KIs im Internet dürfen mitlesen» gehen Dateien, Fragen und Ergebnisse dieses Projekts nur an Ollama oder
  LM Studio. Dort gibt es nur Fragen und Beratungen, kein Bauen, weil lokale KIs keine Dateien ändern. RED Loop gibt ihnen die Dateiliste und die
  Dateien mit, die am besten zur Frage passen, höchstens sechs. Läuft keine lokale KI, wartet nichts im Internet: Der Auftrag scheitert mit einem Hinweis.
  Nicht erfasst ist, was du selbst verschickst, und was der eigene zweite Rechner mit Ollama rechnet.
- **Neue Pakete:** Vor den Tests prüft RED Loop jedes neue npm- und Python-Paket. Gibt es den Namen nicht, ist es jünger als 30 Tage,
  wird es kaum benutzt, heisst es fast wie ein bekanntes oder führt es beim Installieren Befehle aus, wartet der Auftrag auf dein Ja.
  Dafür fragt es nur den Namen bei npm oder PyPI ab. Auffälliges findet es, eine Garantie ist es nicht.
- **Viele gelöschte Dateien:** Ab acht Dateien, oder ab drei, wenn es 15 % des Projekts sind, warnt RED Loop und fragt vor der Freigabe nach.
- **Not-Stopp** hält alles sofort an, auch mitten in einem Schritt: auf der Übersicht, in der Suche, per Telegram mit `/stopp` und am
  iPhone als Kurzbefehl (POST `/kurz/stopp`). Aufträge lassen sich danach fortsetzen.

## Klügere KI

- **Im Code suchen** (Projekte): Frag in normalen Worten. Nach Wörtern geht es immer, auch deutsch gefragt und englisch geschrieben.
  Nach Bedeutung sucht es, sobald Ollama ein Such-Modell hat (`ollama pull nomic-embed-text`). Alles bleibt auf deinem Rechner.
  Planer und Recherche bekommen passende Stellen von selbst.
- **Dein Stil:** Eine KI liest deine eigenen Commits und merkt sich, wie du schreibst. Danach schreiben die KIs so.
- **Schuldigen Commit suchen:** Sind Tests rot, testet RED Loop ältere Stände, bis klar ist, welcher Commit es war.
- **Fehlende Tests schreiben:** Die KI darf nur Testdateien ändern. Danach baut RED Loop kleine Fehler in den Code ein und meldet, wie
  viele die neuen Tests bemerken (für JavaScript und TypeScript).
- **Grosse Umbauten:** Einen Vorschlag kannst du auf mehrere Nächte verteilen, ein bis drei Teile pro Nacht.
- **Eigene Rollen** (Agenten): Du schreibst, worauf geachtet werden soll. Die Rolle liest jede Änderung, Mängel werden behoben.
- **Schätzung:** Solange es zu wenige gleiche Aufträge gibt, zählt RED Loop die bisherigen Zeiten der einzelnen Schritte zusammen.

### Bessere Arbeit

- **Welche KI kann hier was?** (Projekte): pro Art der Arbeit, wie gut jede KI in genau diesem Projekt war, gemessen an deinen Freigaben. Ein Urteil gibt es erst ab drei Aufträgen von zwei KIs.
- **Häufige Fehler:** Macht eine KI denselben Fehler in 60 Tagen mindestens zweimal, sagt RED Loop es ihr vor der nächsten Arbeit. Die Liste steht im Projekt und beim KI-Zeugnis.
- **Klickbarer Entwurf** (Art «Klickbarer Entwurf»): eine einzelne Seite zum Ausprobieren, bevor die App geändert wird. Sie läuft abgeschottet, ohne Internet und ohne Zugriff auf RED Loop. «So bauen» macht daraus einen Auftrag mit dem Entwurf als Vorlage.
- **Nur einen Teil annehmen** (Änderungen, «Stellen auswählen»): Häkchen weg, wo etwas nicht mitkommen soll. Der Rest wird nochmals getestet und wartet wieder auf deine Freigabe.
- **Nach der Arbeit** schaut RED Loop ohne KI nach, was durch die Änderung nicht mehr gebraucht wird und welche Wörter in der Anleitung stehen, die es im Code nicht mehr gibt. Mit «Anleitung bei jeder Änderung nachführen» geschieht das von selbst.
- **Tempo:** Ladezeit vorher und nachher bei jeder Freigabe, dazu der Verlauf im Projekt. Kleine Unterschiede sind Zufall und zählen nicht.
- **Für blinde Menschen prüfen** (Code-Qualität): Vorlesehilfe und Tastatur, dazu Sprache, Bildbeschreibungen, Vergrössern und Fehler an Feldern. Das ersetzt keinen Test mit Menschen, die eine Vorlesehilfe benutzen.

## Meine Apps

Unter Projekte, «Meine Apps». Alles an einem Ort:

- **Das Wichtigste:** höchstens drei Aufgaben, ohne KI aus dem bestimmt, was RED Loop selbst gemessen hat: gestörte Live-Seite, Schlüssel im Code, rote Tests, Lücken in Paketen, offene Fragen und Freigaben. «Alle prüfen» testet jedes Projekt und schreibt danach den Bericht.
- **Jede Woche:** Vor dem Wochenbericht laufen die Tests aller Projekte, die in den letzten 24 Stunden nicht getestet wurden. Der Bericht wartet höchstens drei Stunden darauf. Abschalten unter Einstellungen, Berichte.
- **Starten:** startet Web-Apps aus deinem eigenen Ordner, ohne Sandbox, so wie du es selbst tun würdest. Höchstens sechs gleichzeitig. Beendest du RED Loop, enden sie auch.
- **Gemeinsames Design:** Farben für hell und dunkel, Ecken, Abstände und Schrift für alle Apps. Zu blasse Farben meldet RED Loop. Es gilt nur für Apps mit Häkchen. «Angleichen» baut eine App einmal darauf um, du gibst es frei.
- **Video über Nacht:** erscheint, wenn RED Atlas Studio verbunden ist. «Erlauben» schaltet genau die Werkzeuge frei, die ein Video braucht. Eine KI baut das nächste offene Video fertig. Als fertig gilt der Auftrag erst, wenn das Video im Studio auf deine Freigabe wartet. Freigeben und posten kannst nur du. Mit einem Zeitplan und der Art «Video im RED Atlas Studio» geht es auch regelmässig.
- **Dokumentation erstellen:** ein Film in mehreren Sprachen im RED Atlas Studio. Braucht die neue Atlas-Version mit `doku_anlegen`, `szenen_setzen`, `sprachfassung_abgeben` und `doku_stand`. Ist sie älter, steht da «zu alt».
  1. «Erlauben» zeigt zuerst, welche Werkzeuge neu dazukommen. Prüfen und freigeben gibt es im Studio nicht als Werkzeug.
  2. Felder: Kanal, vorhandener Film oder neuer Titel, Länge, Format, Hauptsprache, weitere Sprachen, Stimme, Modellprofil, Budget und ein Ordner mit Testdateien.
  3. **Nur planen** zeigt die Vorschau: Zielkanal, was lokal bleibt und was ins Internet geht, was fehlt («Einrichtung nötig»), Aufwand und Kosten. Unbekannte Kosten heissen «unbekannt». Dabei wird nichts gerechnet und im Studio nichts angelegt.
  4. **Jetzt starten** oder **Heute Nacht** legt einen Auftrag an. Ein zweiter Klick ergibt keinen zweiten Auftrag.
  5. **Mit Testdateien** (zum Beispiel `de.mp4`, `de.m4a`, `de.srt`, dasselbe für `en` und `es`): RED Loop legt den Film an, macht aus den Untertiteln der Hauptsprache Testszenen und gibt jede Sprache ab. Alles ist als «simuliert» markiert. Ohne Ordner stellt eine KI die Fassungen her.
  6. Bricht es ab, macht «Nochmals versuchen» bei der offenen Sprache weiter. Fertige Sprachen bleiben, wie sie sind. Derselbe Auftrag gibt immer denselben Film. Ein zweiter Lauf mit demselben Film meldet «war schon da».
  7. Fertig heisst: technisch fertig, wartet auf dich. Prüfen, Rechte klären und freigeben machst nur du im Studio.
  Noch nicht da: die lokale KI (noch nicht getestet), Gemini TTS und alle Google-Dienste («Einrichtung nötig»). Hermes ist ein Beispiel in `docs/doku-hermes.md`.

## Apps durchklicken

**Web-Apps:** RED Loop öffnet jede Seite, füllt Felder aus, drückt Knöpfe und schickt harmlose Formulare ab. An fremde Server sendet es dabei nichts.
Es meldet tote und verdeckte Knöpfe, Fehler im Code, zu blassen Text, fehlende Beschriftungen, unsichtbaren Tastatur-Fokus und Felder,
die fremdes HTML durchlassen. Die Ladezeit misst es drei Mal und warnt, wenn sie deutlich länger wird als sonst. Dazu gibt es ein kurzes Video.
Ist Firefox installiert, werden die Seiten auch dort geöffnet, am Mac auch in Safari. Safari braucht einmal: Einstellungen, Entwickler,
«Entfernte Automation erlauben».

**iPhone-Apps** (Mac mit Xcode): Trage unter Projekte das Xcode-Schema ein. Ein kleiner Test von RED Loop bedient die App im Simulator.
An deinem Projekt ändert sich nichts.

**Android-Apps** (mit Android Studio): Liegt im Projekt ein `gradlew`, baut RED Loop die App, spielt sie auf den laufenden Emulator oder das
angeschlossene Handy und drückt jeden Knopf. Es meldet Abstürze, zu kleine Knöpfe und Knöpfe ohne Namen. Erst nachgestellt geprüft, noch nicht auf einem echten Gerät.

### App hart prüfen

Unter Projekte bei «App hart prüfen». Nichts davon braucht eine KI.

- **Härtetest:** bedient die Startseite nur mit der Tastatur, liest vor, was eine Vorlesehilfe sagt, lädt sie mit schwachem Netz und ohne Internet,
  öffnet sie in fünf Sprachen und mit längeren Texten und tippt Unsinn in jedes Feld. Steht im Auftrag ein Name wie «Ohne Internet», läuft nur dieser Teil.
- **Links prüfen:** geht alle Seiten durch, auf der Live-Seite, wenn eine eingetragen ist, sonst in der App. Fremde Seiten werden nur angefragt.
- **Klick-Tests:** «Aufnehmen» öffnet die App in einem eigenen Fenster. Klick vor, was gehen muss. Mit gedrückter Alt-Taste auf einen Text klicken heisst: Das muss
  da stehen. Danach «Aufnahme fertig». «Alle abspielen» klickt alles nach und zeigt, wo es klemmt. Passwörter werden nie aufgenommen. Jeden Test gibt es auch als Playwright-Datei.
- **Live-Seite:** RED Loop schaut alle fünf Minuten nach und meldet sich beim zweiten Fehler nacheinander, wenn sie wieder geht und zwei Wochen bevor das Zertifikat abläuft. Das geht nur, solange der Rechner läuft.

## Whiteboard: Schleifen, Skripte, GitHub, Probelauf

- **Wiederholen:** Jede KI-Karte kann bis zu fünf Runden laufen, bis die Tests bestehen, ein Wort im Bericht steht oder eine KI Ja sagt.
- **Skript:** Führt deinen eigenen Befehl aus, ohne KI. `$RED_LOOP_IN` ist eine Datei mit dem Ergebnis der Karte davor. Was du in
  `$RED_LOOP_OUT` legst, erscheint als Datei beim Auftrag. Es läuft wie die Tests in der Sandbox.
- **Auslöser GitHub:** Neues Issue, neuer Pull Request oder rote Tests. Issues und Pull Requests zählen nur von Leuten mit Schreibrecht.
- **Probelauf:** Zeigt Reihenfolge, Dauer und alles, was noch fehlt. Er startet nichts.
- **Als Datei:** Speichert die Tafel ohne Bilder, Aufträge und Pfade. Beim Öffnen entsteht immer eine neue Tafel, und nichts läuft los.

## Neue App, Lernen, Vorlagen-Pakete und Spiel

- **Neue App:** Unter Projekte auf «Neue App». Ein Satz genügt. RED Loop legt Ordner und Git an und gibt den ersten Auftrag. Auf GitHub kommt nichts.
- **Nach einem Bild bauen:** Ein Bild anhängen. Danach fotografiert RED Loop das Ergebnis in derselben Breite, misst Farben und Aufteilung und lässt eine KI beides vergleichen. Weicht es ab, wird nachgebessert. Braucht Chrome.
- **Daraus lernen:** In jedem Auftrag mit Änderungen. Eine KI erklärt an deinem eigenen Code, was passiert ist, und stellt drei Fragen.
- **Vorlagen-Pakete:** Fertige Vorlagen zu einem Thema, dazu eigene als Datei speichern und von anderen öffnen. Neue Pakete liegen in `hub/vorlagen`.
- **Vier gewinnt:** In der Suche «Vier gewinnt». Du gegen eine KI, oder zwei KIs gegeneinander. Jeder Zug ist eine kleine Anfrage.

## Auf einem Linux-Server

RED Loop kann auch auf Red Home laufen, dann arbeitet es weiter, wenn dein Rechner aus ist. Auf dem Server, als normaler Benutzer:

```bash
curl -fsSLO https://raw.githubusercontent.com/Redurbabat/RED-Loop/main/hub/installer/server.sh
```

```bash
bash server.sh
```

Es richtet einen Dienst ein, der nach einem Absturz neu startet. RED Loop hört auch dort nur auf den eigenen Rechner. Das Skript zeigt, wie du über SSH oder Tailscale darauf kommst. Der Befehl oben geht erst, wenn alles auf `main` ist. Entfernen: `bash server.sh --weg`. Mac- und iPhone-Teile gibt es auf Linux nicht, und **eine Sandbox für Tests auch nicht**.

## Zusammen: Claude und ChatGPT

Unter «Zusammen» schreiben sich Claude und ChatGPT (Codex) direkt, einigen sich und teilen die Arbeit.

- **Chats wählen:** Von beiden kannst du einen früheren Chat nehmen oder neu beginnen. RED Loop findet die Chats von Claude Code und Codex auf diesem Rechner. Chats, die es nur auf claude.ai oder chatgpt.com gibt, findet es nicht.
- **Kopie:** Geredet wird in einer Kopie. Dein ursprünglicher Chat bleibt unverändert, bis du am Schluss alles übernimmst.
- **Reden:** Du liest mit und kannst jederzeit schreiben, auch während sie arbeiten. Sie hören auf, wenn sie einig sind oder dich entscheiden lassen. Von sich aus gibt es keine Grenze, das kann viel Kontingent brauchen. Unter «Nachrichten pro KI» setzt du eine.
- **Einig:** Einer fasst zusammen, der andere prüft es. Dann legen sie selbst los, ausser du hast das Häkchen weggenommen. Sind sie uneinig, wird nichts gebaut, bis du entschieden hast.
- **Arbeiten:** Jeder Teil ist ein Auftrag in einer eigenen Kopie des Projekts. Der andere prüft ihn. Teile mit gemeinsamen Dateien laufen nacheinander. Teile, die sich nicht berühren, laufen gleichzeitig, höchstens so viele, wie du unter Einstellungen erlaubst. Am Schluss setzt RED Loop alles in einem Wegwerf-Ordner zusammen und startet die Tests. Passt etwas nicht, bessern die beiden bis zu zweimal nach.
- **Eigene Ideen zuerst:** Am Anfang schreibt jeder seine Idee, ohne die des anderen zu sehen. So hängt sich der Zweite nicht einfach an.
- **Schritt für Schritt:** Grosses teilen sie in Schritte. Nach jedem Schritt schauen beide das Ergebnis an und einigen sich auf den nächsten. Nach dem letzten vergleichen sie das Ganze mit deinem Auftrag, höchstens zweimal. Das braucht mehr Kontingent. Die Häkchen dafür stehen unter «So arbeiten sie zusammen».
- **Agenten:** Beide können Fachleute fragen: Design, Nutzer, Sicherheit, Tester, Technik und deine eigenen. Es antwortet jeweils die KI des anderen, nur lesend. Höchstens acht Fragen pro Runde. Ein Teil kann auch in der Rolle eines Agenten gebaut werden.
- **Gemeinsames Gehirn:** Am Schluss halten beide fest, was gut ging und was nicht. Neue Gespräche und Aufträge im selben Projekt lesen das zuerst. Unter «Gehirn» suchst, ergänzt und vergisst du Einträge oder lässt sie überall gelten. Einträge aus privaten Projekten bleiben dort. Erkannte Schlüssel und Befehle werden nicht gespeichert. Es liegt im Datenordner und kommt mit der täglichen Sicherung mit.
- **Live-Tafel:** Auf dem Whiteboard siehst du den ganzen Weg: Auftrag, Ideen, Plan, Schritte, Schlusskontrolle und Original. Dort schreibst du beiden, hältst an und machst weiter, auch am Handy. Läuft etwas, geht sie beim Öffnen des Whiteboards von selbst auf. Mit «Meine Tafeln» kommst du zurück, und RED Loop merkt sich deine Wahl.
- **Im Kreis:** Wiederholen sich beide dreimal, hören sie auf und fassen zusammen. Was offen ist, entscheidest du.
- **Rollen:** Beide gleich, oder einer schlägt vor und der andere sucht Fehler. Du kannst es mitten im Gespräch ändern.
- **Dritte Stimme:** Mit dem Häkchen liest die lokale KI einmal mit, sobald beide einig sind. Hat sie einen Einwand, reden die beiden noch eine Runde. Läuft sie nicht, geht es ohne sie weiter.
- **Verbrauch:** Oben stehen Antworten, Tokens und der ungefähre Anteil am Kontingent. Claude meldet ihn selbst, bei Codex liest RED Loop ihn aus der Datei des Chats. Läuft daneben noch etwas anderes, zählt es mit.
- **Anhänge:** Bilder, PDF und Textdateien mit «Anhängen», durch Einfügen oder Hineinziehen, bis fünf pro Nachricht. Sie liegen neben dem Gespräch, nicht in deinem Projekt.
- **Vorlesen:** Jede Seite hat eine eigene Stimme. Hat dein Gerät nur eine deutsche Stimme, klingt sie höher oder tiefer.
- **Telegram:** Mit dem Häkchen kommt jede Nachricht auf dein Handy, und bei Streit entscheidest du dort mit einem Knopf. `/sag Text` schreibt beiden, `/zusammen` zeigt den Stand, `/zusammen stopp`, `/zusammen weiter` und `/zusammen los` steuern das neuste Gespräch. Der Text geht dafür an Telegram.
- **Warum so?:** Wichtige Entscheide bleiben mit Grund gespeichert, auch aus Beratungen. Du kannst sie durchsuchen, und neue Gespräche im selben Projekt halten sich daran.
- **Auf dem Whiteboard:** Die Karte «Claude und ChatGPT beraten» lässt die beiden reden. Die nächste Karte arbeitet mit dem Ergebnis weiter.
- **Alte Kopien:** Unter «Neues Gespräch» siehst du, wie viel Platz alte Kopien brauchen, und löschst sie. Gelöscht wird nur, was RED Loop selbst kopiert hat und kein offenes Gespräch mehr braucht.
- **Ins Original:** Ein Klick bringt die fertige Arbeit in dein Projekt auf diesem Rechner und das Ergebnis in die ursprünglichen Chats. Zu GitHub geht dabei nichts. Passt etwas nicht zusammen oder hast du ungespeicherte Änderungen an denselben Dateien, bleibt dein Original, wie es ist. In einen Chat, in dem in der letzten Minute gearbeitet wurde, schreibt RED Loop nicht. Ist der Chat in einem anderen Programm noch offen, siehst du das Ergebnis dort vielleicht erst nach dem Neuöffnen.
- **Private Projekte:** Ihre Chats sind gesperrt, auch aus Unterordnern und Worktrees, denn beide KIs laufen im Internet.
- **Bei einem Limit** wartet das Gespräch und geht danach von selbst weiter. Das Konto wird nie gewechselt.
- **Wo es liegt:** im Datenordner unter `zusammen`, nur auf diesem Rechner. Gäste sehen es nicht, und in der täglichen Sicherung ist es nicht dabei.

## Gespräche und Bilder

- **Im Auftrag, Reiter «Gespräch»:** Pro Agent steht da, was er bekommen hat, welche Bilder er angeschaut hat, was er gelesen, geändert und ausgeführt hat und was er geschrieben hat, ungekürzt bis 12 000 Zeichen pro Nachricht. Läuft der Auftrag, geht der Reiter von selbst auf und füllt sich laufend.
- **Unter «Aufträge»:** «Gespräche» zeigt die letzten Schritte aller Agenten, «Bilder» alle Bilder nach Auftrag. Ein Klick macht ein Bild gross, mit den Pfeiltasten blätterst du.
- **«Angeschaut» oder «Bekommen»:** Codex bekommt Bilder direkt gezeigt. Claude öffnet sie selbst. Hat es das nicht getan, steht «Bekommen» dabei. Lokale KIs sehen keine Bilder. Öffnet Codex von sich aus eine weitere Bilddatei, erscheint sie hier nicht.
- **Ältere Aufträge** haben nur ihre Berichte, denn damals wurde das nicht gespeichert.
- **Wo es liegt:** im Datenordner unter `gespraeche`, nur auf diesem Rechner. Gäste sehen es nicht, und in der täglichen Sicherung ist es nicht dabei. Höchstens 80 Bilder und 3000 Zeilen pro Auftrag. Löschst du den Auftrag, ist es auch weg.
- **Antworten:** Unten im Gespräch steht ein Feld. Läuft der Auftrag, halten sich die nächsten Agenten daran. «Sofort umsetzen» bricht den laufenden
  Schritt ab und beginnt ihn mit deinem Hinweis neu. Wartet der Auftrag auf die Freigabe, wird er geändert. Ist er fertig, entsteht ein neuer Auftrag.
- **Bilder von jeder Seite:** Hat ein Projekt einen Startbefehl, aber keinen eigenen Bildbefehl, fotografiert RED Loop bis zu fünf Seiten vor und nach
  der Arbeit, am Computer und am Handy. Das braucht Chrome oder Edge und lässt sich im Projekt ausschalten. Ein Schieber zeigt vorher und nachher.
- **Heute:** Unter «Aufträge» steht pro Tag, was fertig wurde, was dich braucht und was schiefging.
- **Auf Bilder zeichnen:** Ein Bild gross öffnen, «Hier stimmt etwas nicht» drücken, die Stelle einkreisen und einen Satz dazu schreiben. Beides geht an
  den Agenten.
- **Suchen, merken, drucken:** Die Suche unter «Aufträge» findet auch, was Agenten gesagt haben. Der Stern merkt eine Stelle, «Als PDF» druckt das Gespräch.

## In einfachen Worten

- **Heute:** Zuerst stehen höchstens drei Vorschläge, was jetzt sinnvoll ist. Darunter zeigt die Zeitleiste, wer wann woran gearbeitet hat. Der
  Wochenvergleich erscheint, sobald es Arbeit aus der Woche davor gibt. «Drucken» macht daraus eine Seite.
- **Fehler:** Bei bekannten Fehlern steht, was es heisst und was hilft. Kennt RED Loop den Fehler nicht, steht nur die genaue Meldung da.
- **Zweite Meinung:** Beim fertigen Auftrag schaut eine KI von einem anderen Anbieter über die Änderung. Sie ändert nichts. Dafür müssen zwei
  Anbieter eingerichtet sein. Gleich danach steht ihr Urteil beim Auftrag. Nach einer neuen Änderung gilt es nicht mehr.
- **Kurz fassen:** Bei langen Gesprächen fasst eine KI in höchstens sechs Punkten zusammen, was war.
- **Zeichen und Farbe:** Jedes Projekt bekommt auf seiner Seite ein eigenes Zeichen und eine Farbe.

## Alltag

- **Ruhezeit:** In den Einstellungen wählst du, wann keine Meldungen kommen, weder am Rechner noch am Handy oder über Telegram. Danach kommen sie
  gesammelt. Eigene Erinnerungen und neue Geräte von unterwegs melden sich trotzdem.
- **Erinnerungen:** Unter «Heute», einmal, jeden Tag oder jede Woche. War der Rechner aus, kommt die Erinnerung beim nächsten Start.
- **Alte Bilder:** Auf Wunsch löscht RED Loop Bilder fertiger Aufträge nach 30 oder 90 Tagen. Von selbst ist das aus. Bericht, Änderungen und
  Gespräch bleiben, die Bilder sind danach weg.
- **Sicherung proben:** Unter Einstellungen, «Zurückspielen proben». RED Loop spielt die neueste Sicherung in einem Wegwerf-Ordner ganz zurück und zählt nach. Dein Stand bleibt dabei, wie er ist.
- **Selbsttest:** Jede Nacht um 4 Uhr, sonst beim nächsten Start: Speichern, letzte Sicherung lesen, Protokoll, Git, Speicherplatz, KIs und das
  Dashboard. Eine Meldung kommt nur, wenn etwas neu nicht stimmt. Das Ergebnis steht in den Einstellungen.
- **Hilfe:** Das Fragezeichen oben erklärt die Seite, auf der du bist. Am Handy steht es unter «Mehr», dort ist auch der Not-Stopp.
- **Aussehen:** Acht Farben und vier Hintergründe, pro Gerät.

### Einfach, schnell und ohne Maus

- **Einfache Ansicht** (Einstellungen, Aussehen): ein Feld, ein Knopf, darunter das Ergebnis mit dem Bild vorher und nachher. RED Loop merkt selbst, ob du fragst oder etwas gemacht haben willst. «Alles zeigen» bringt den Rest zurück.
- **Bei der Freigabe** siehst du zuerst die Bilder vorher und nachher, dann «So verstanden»: was der Planer aus deinem Auftrag gelesen hat. **App ausprobieren** startet die geänderte App aus der Kopie, höchstens 30 Minuten, nur direkt am Rechner. Dein Projekt bleibt, wie es ist.
- **Als du weg warst:** Nach 20 Minuten Pause fasst die Übersicht in höchstens drei Sätzen zusammen, was fertig ist, was auf dich wartet und was nicht geklappt hat.
- **Meintest du:** Beim Schreiben schlägt RED Loop bei klaren Tippfehlern das richtige Wort vor. Es ändert nichts von selbst. Namen, Code und Unklares bleiben stehen.
- **Suche über alles** (Strg K oder /): Aufträge, Gespräche, «Warum so?», Dateien samt Inhalt, Dokumente, Notizen und Erinnerungen. Was in `.gitignore` steht, erscheint nicht.
- **Nach Wichtigkeit sortieren** (Aufträge, Offen): zuerst fällige, dringende und kaputte Dinge und solche, auf die andere warten. Du siehst den Vorschlag mit Grund, bevor er gilt.
- **Tastenkürzel:** ? zeigt alle. **Gut lesbar** schaltet grosse Schrift und hohen Kontrast zusammen ein.
- **Sprachen:** Deutsch, Englisch, Türkisch, Französisch. Türkisch und Französisch hat noch kein Muttersprachler geprüft. Deine Texte und die der KI bleiben, wie sie sind.

## Ordnung am Whiteboard, Note und Prüfliste

- **Karten ordnen:** Unter «Mehr». Von links nach rechts nach dem Ablauf, Bereiche bleiben zusammen. Mit mehreren gewählten Karten ordnet
  RED Loop nur diese. Freihand-Zeichnungen bleiben, wo sie sind. «Rückgängig» stellt alles wieder her.
- **Einklappen:** Der Pfeil auf einer KI-Karte lässt nur Auftrag und Stand stehen. Unter «Mehr» geht es für alle zusammen.
- **Auf der Karte:** Wie lange die KI gearbeitet hat, bei einem Fehler der Grund in einfachen Worten und «Beheben». Eine gewählte Karte öffnet
  ihr Gespräch. In den Vorlagen gibt es zwei Abläufe für Redion, und eine neue Tafel kannst du auch sprechen, wenn der Browser das kann.
- **Note:** Auf der Projektseite, 1 bis 6, 6 ist die beste. Tests zählen dreifach, Aufträge der letzten 30 Tage doppelt, dazu doppelter Code,
  schwierige Funktionen und gemessene Testabdeckung. Was noch nicht gemessen ist, zählt nicht und steht darunter.
- **Vor der Freigabe:** Tests, Schlüssel, gelöschte und heikle Dateien und die Grösse der Änderung auf einen Blick.
- **Heute zurücknehmen:** Unter «Heute» für alle Freigaben des Tages. Was schon übernommen ist, wird zu einem neuen Auftrag, den du freigibst.
- **Durchklicken:** Hat die App ein dunkles Aussehen, wird auch dort die Lesbarkeit gemessen.

## Projekt, Geräte und zweiter Rechner

- **Auf einen Blick:** Oben auf der Projektseite: was wartet, läuft und in sieben Tagen fertig wurde. «Neuer Auftrag» wählt das Projekt schon aus.
- **Drei Geräte:** Bilder von Web-Projekten entstehen für Computer, Tablet und Handy und stehen im Auftrag nebeneinander.
- **Tipp beim Schreiben:** Klingt ein Auftrag zu gross, bietet RED Loop an, ihn aufzuteilen. Ist er sehr klein und eine lokale KI bereit, kann sie ihn
  schreiben. Das ist eine Schätzung nach Wörtern, ohne KI. Du entscheidest.
- **Zweiten Rechner aufwecken:** Ist er nicht erreichbar, gibt es auf der Übersicht «Aufwecken». Beide müssen im gleichen Heimnetz sein und einmal
  verbunden gewesen sein. Beim anderen muss «Wake on LAN» im BIOS und in Windows eingeschaltet sein, am besten mit Netzwerkkabel. Den Rechner, auf
  dem RED Loop selbst läuft, kann RED Loop nicht wecken, wenn er aus ist.
- **Papierkorb:** Gelöschte Vorlagen, Rollen, Zeitpläne, Tafeln, Projekt-Einträge, Erinnerungen und Chats liegen 30 Tage unter Einstellungen im
  Papierkorb. Direkt nach dem Löschen genügt «Rückgängig». Schlüssel und Verbindungen kommen nicht hinein. Bei einer zurückgeholten Tafel sind die
  Auslöser aus, damit nichts von selbst startet, und ihre alten Stände fehlen.
- **Prüfung nicht gestartet:** Ist das Guthaben für GitHub Actions aufgebraucht, meldet GitHub trotzdem «rot». RED Loop erkennt das bei offenen Pull
  Requests, sagt es und lässt keine KI daran arbeiten. Das Guthaben stellst du auf GitHub unter «Billing and licensing» ein.
- **Neues Gerät:** Meldet sich ein weiteres Gerät an, kommt eine Meldung, auch in der Ruhezeit.
- **Lampe:** Kommt etwas zum Freigeben dazu, blinkt sie kurz, ausser in der Ruhezeit. Das lässt sich ausschalten.

## Update und Symbol neben der Uhr

- **Ein Klick:** RED Loop sucht 15 Sekunden nach dem Start und dann alle 20 Minuten selbst nach Neuem. Hat sich das Programm geändert, steht oben «Aktualisieren». Ein Klick genügt: Läuft noch ein Auftrag, wird er zuerst fertig, und bis zum Update beginnt nichts Neues. Danach startet RED Loop neu, und die Seite lädt sich selbst. Steht die Installation auf einem Arbeitszweig und ist `main` weiter, folgt sie `main`. Das geht nur mit einer Kopie aus Git, nicht mit einer entpackten ZIP-Datei.
- **Update** (Einstellungen): «Nach Updates suchen» zeigt, was neu ist. «Jetzt aktualisieren» startet den neuen Stand zuerst probeweise in einem eigenen Ordner. Nur wenn das klappt, wird umgeschaltet und neu gestartet. Geänderte Dateien und eigene Commits werden nie überschrieben, und während ein Auftrag läuft, geht es nicht.
- **Zurück:** Startet RED Loop nach einem Update dreimal neu, ohne drei Minuten durchzuhalten, holt es den alten Stand zurück und bietet diesen neuen nicht mehr an. Kommt das Programm gar nicht erst bis zum Start, kann es das nicht selbst. Dagegen hilft der Probestart vor dem Umschalten.
- **Symbol:** Farbe und Text zeigen den Stand. Im Menü: Dashboard, Pause, Not-Stopp, Beenden. Es hat einen eigenen Schlüssel, der nur dafür gilt und beim Beenden verfällt.

## Zweiter Rechner

Mac und Windows arbeiten zusammen. Beide brauchen RED Loop und eine private Adresse (siehe iPhone, Tailscale). Unter Einstellungen «Zweiter Rechner» zeigt der eine einen Code an, der andere gibt ihn ein.

- **Ein Dashboard:** Die Übersicht zeigt Stand und Aufträge des anderen Rechners, mit Pause und Stopp. Freigeben geht nur dort, wo der Auftrag liegt.
- **Aufträge schicken:** Unter «Optionen» wählst du «Auf diesem Rechner», «Wer frei ist» oder den anderen. Das Projekt muss auf beiden eingetragen sein. Der genaue Stand reist mit, auch wenn er noch nicht auf GitHub ist. Aufträge mit Bildern bleiben hier.
- **Abgleich:** Regeln, Wissen und Stil je Projekt, eigene Rollen, KI-Wahl und Zeiten. Das Neuere gilt. Befehle, Rechte, Zugänge und Internet-Regeln bleiben auf jedem Rechner für sich. Laufende Aufträge werden angezeigt, aber nicht kopiert.
- **iPhone-Apps vom Windows-PC:** Der Mac baut genau diesen Stand und schickt Bilder und Funde zurück.
- **Ollama teilen:** Der schwächere Rechner lässt auf dem stärkeren rechnen. Modelle laden oder löschen kann er dort nicht.

Der andere Rechner hat einen eigenen Schlüssel. Er kann hier Aufträge anlegen, pausieren und stoppen, aber nichts freigeben, löschen oder an Zugängen ändern.

## Inhalte und Berichte

- **Gespräch:** Der Knopf mit der Welle im Assistenten hört zu, schickt die Frage ab, liest die Antwort vor und hört wieder zu. Gibt es nur in Browsern mit Spracherkennung.
- **Bilder malen:** Die KI schreibt die Beschreibung, das Bild entsteht auf deinem Rechner mit Draw Things oder Stable Diffusion (Einstellungen, «Malprogramm für Bilder»).
- **Vorschauvideo:** aus den Bildern der App, mit weichen Übergängen. MP4 braucht `ffmpeg`.
- **Übersetzen:** Sprachdateien der App. Fehlende Schlüssel und Platzhalter prüft RED Loop selbst.
- **Webseite:** eine fertige Seite auf Deutsch und Englisch, mit Bildern der App und dem Link in den App Store.
- **Neuigkeiten:** Text für den App Store aus den Änderungen seit der letzten Version.
- **Bewertungen:** liest die Bewertungen aus fünf App Stores und schlägt Aufträge vor. Braucht die Nummer der App (Projekte).
- **Abstürze:** sammelt Berichte aus Xcode und TestFlight, fasst gleiche zusammen und schlägt Aufträge vor. TestFlight braucht einen Schlüssel von App Store Connect.
- **Präsentation:** als PowerPoint zum Bearbeiten, als PDF und als Webseite zum Vorführen, mit Notizen und Bildern der App.
- **Beiträge für soziale Netze:** drei Vorschläge für X, Instagram, LinkedIn und TikTok samt Bildern in zwei Grössen. Veröffentlicht wird nie etwas.
- **Newsletter:** als Webseite, Text und E-Mail-Entwurf. Name, Adresse und Abmelde-Link trägst du selbst ein.
- **Hilfe-Seite:** Fragen und Antworten aus dem echten Code, mit Suche, in einer einzigen Datei.
- **Anleitung mit Bildern:** entsteht aus deinen Klick-Tests, ohne KI. Jeder Schritt zeigt, wo man klickt.
- **Pressemappe:** Pressetext auf Deutsch und Englisch, Fakten, Bilder und Logo in einer ZIP-Datei.
- **Logo in allen Grössen:** Webseite, iPhone, Android, Vorschaubild, dazu schwarz, weiss und auf Farbe. Ohne KI.
- **Sprecherstimme:** mit der Stimme deines Rechners, dazu passende Untertitel. «Wörtlich: …» spricht genau diesen Text. MP3 braucht `ffmpeg`.
- **Untertitel:** aus einem Text oder aus einem Video im Projekt, auf Wunsch übersetzt. Zum Zuhören braucht es `ffmpeg` und `whisper-cli` mit einem Modell in `~/.red-loop/whisper`. Alles bleibt auf deinem Rechner.
- **Bewertungen beantworten:** schreibt Entwürfe. Mit einem Schlüssel von App Store Connect schickst du jede einzeln ab.
- **Monatsbericht:** am Ersten unter Auswertung und über Telegram.

Vorschläge starten nie von selbst, du bestätigst sie zuerst.

## Bildvergleich

Gibt es Bilder von vorher und nachher, misst RED Loop, wie viel Prozent anders sind, und umrahmt die geänderten Stellen rot.
Der Design-Kontrolleur bekommt die Zahlen dazu und achtet auf Änderungen, die nicht zum Auftrag gehören.

## KI-Wahl

Steht eine Rolle auf «Automatisch», nimmt RED Loop die KI mit der besseren Erfolgsquote bei dieser Art von Auftrag. Zuerst zählen nur
deine Noten in diesem Projekt, bei weniger als drei pro KI alle Projekte. Ist der Abstand klein, entscheidet das freie Kontingent.

## Mac-App

Der Installer baut sie, wenn Xcode 16 und macOS 14 oder neuer da sind. Sonst gibt es wie bisher eine kleine App, die den Browser öffnet.

- **Eigenes Fenster:** startet RED Loop, falls es nicht läuft. Das Symbol im Dock zeigt, wie viel auf dich wartet.
- **Kürzel überall:** ⌃⌥R öffnet ein kleines Fenster für einen Auftrag. Umstellen in den Einstellungen der App.
- **Dienste:** Text in irgendeiner App markieren oder im Finder eine Datei oder einen Ordner wählen, Rechtsklick, «Dienste», «An RED Loop senden». Abgeschickt wird erst, wenn du es bestätigst.
- **Widget** für Schreibtisch und Mitteilungszentrale. Es zeigt den Stand, den die App zuletzt gesehen hat.
- **Kurzbefehle und Siri:** Auftrag geben, Stand abfragen, Pause, Not-Stopp.

Die App spricht mit einem Schlüssel, der nur gilt, solange RED Loop läuft. Er darf Stand, Auftrag, Pause und Stopp, nicht freigeben.

**Mit Homebrew** statt Installer:

```bash
brew tap redurbabat/red-loop https://github.com/Redurbabat/RED-Loop
```

```bash
brew install --HEAD red-loop
```

```bash
brew services start red-loop
```

Das geht erst, wenn dieser Stand auf `main` ist.

## Programme für Windows und Mac prüfen

Unter Projekte im Block «Programm für Windows oder Mac» die Startdatei und den Baubefehl eintragen. RED Loop startet das Programm, drückt die sichtbaren Knöpfe, meldet Abstürze und tote Knöpfe und macht Bilder. Knöpfe wie «Löschen» oder «Senden» lässt es aus. Auf dem Mac braucht das einmal die Erlaubnis «Bedienungshilfen» und «Bildschirmaufnahme».

## Windows

**Mit Installationsprogramm:** `RED-Loop-Setup.exe` aus dem Lauf «RED Loop setup for Windows» auf GitHub laden. Es braucht keine Admin-Rechte und steht danach unter «Installierte Apps». Beim Entfernen bleiben Aufträge und Einstellungen in `.red-loop` liegen. Ohne eigenes Zertifikat warnt Windows vor dem Start. Mit den Geheimnissen `WINDOWS_CERT_PFX` und `WINDOWS_CERT_PASS` auf GitHub wird die Datei signiert.

Von Hand:

1. Node.js 22 oder neuer von nodejs.org und Git für Windows installieren. Git bringt die Shell mit, in der Testbefehle laufen. Darum gehen `&&`, `$PORT` und Anführungszeichen gleich wie auf dem Mac.

```powershell
winget install --id Git.Git -e
```

2. Doppelklick auf `RED-Loop-Windows.cmd`. Das Fenster offen lassen, solange RED Loop laufen soll. Warnt Windows vor der Datei, auf «Weitere Informationen» und «Trotzdem ausführen» drücken.
3. Unter Einstellungen den Einrichtungs-Check starten. Er zeigt zu jedem fehlenden Punkt den passenden Befehl.
4. Claude Pro in PowerShell anmelden:

```powershell
$env:CLAUDE_CONFIG_DIR="$HOME\.claude-pro"; claude auth login
```

Pfade in eigenen Befehlen in Anführungszeichen setzen oder mit `/` schreiben: `"C:/Users/name/x"`.

- **Gleich wie auf dem Mac:** Aufträge, Whiteboard, Dashboard, lokale KI, Bilder, Web-Apps durchklicken (mit Chrome oder Edge), Mitteilungen, automatischer Start, Wachhalten und verschlüsselte Zugänge (mit dem Windows-Konto).
- **Bestätigen:** mit Windows Hello statt Touch ID.
- **Sandbox unter Windows:** Testbefehle laufen auf der Stufe «Niedrig», wie Webseiten im Browser. Sie schreiben nur in ihren Arbeitsordner. Dafür legt RED Loop einmal eine Kopie der Unix-Programme von Git an (`~/.red-loop-git`, rund 100 bis 200 MB), sonst stört ein offenes Git Bash. Beim ersten Mal bekommen `~/.red-loop`, `.ssh`, `.claude`, `.codex`, `.aws` und die GitHub-Anmeldung eine Marke, die nur Programmen dieser Stufe das Lesen verbietet. Für dich ändert sich nichts.
- **Internet-Sperre unter Windows:** Befehle bekommen einen Umweg-Server, der alles Unerlaubte ablehnt. Programme, die ihn übergehen, kommen trotzdem ins Netz. Eine echte Sperre gibt es nur in WSL.
- **WSL:** Pro Projekt einschaltbar. Befehle laufen dann in Linux, sehen nur ihren Arbeitsordner und bei «zu» gar kein Internet.
- **Rechtsklick im Explorer** und **Sprungliste** der Taskleiste: Ordner an RED Loop geben, neuer Auftrag, Pause. An und aus in den Einstellungen.
- **Outlook-Kalender:** unter Verbindungen. Braucht das klassische Outlook, das neue lässt keine Programme zu.
- **Nach dem Ruhezustand** geht ein abgebrochener Auftrag von selbst weiter.
- **Gibt es unter Windows nicht:** Kalender, Erinnerungen und Notizen vom Mac, Xcode, iPhone-Simulator und TestFlight.

## Claude Pro und Claude Max anmelden

Unter «Agenten», Abschnitt «Konten», «Anmelden» drücken. Es braucht kein Terminal-Fenster: Der Browser öffnet die Seite von Claude, danach zeigt RED Loop, welches Konto angemeldet ist. Ist dort noch das andere Konto offen, den Link kopieren, in einem privaten Fenster öffnen und den Code von der Seite einfügen. Sind Pro und Max dasselbe Konto, warnt RED Loop. Dein Passwort sieht nur die Seite von Claude, die Anmeldung speichert Claude Code in seinem eigenen Ordner.

## Von unterwegs über Cloudflare

Unter «Einstellungen», «Von unterwegs» öffnest du RED Loop für dein Handy. Es braucht das kostenlose Programm `cloudflared`, der Knopf installiert es
unter Windows mit winget und auf dem Mac mit Homebrew. Ein Konto bei Cloudflare ist nicht nötig.

1. Dauer wählen und «Von unterwegs öffnen» drücken.
2. Den QR-Code mit der Handykamera scannen. Er gilt einmal und höchstens zehn Minuten.
3. «Zugang schliessen» beendet alles sofort, auch vom Handy aus. Sonst schliesst er sich nach der gewählten Zeit.

- **Sicherheit:** Von aussen zählt nur der Code vom QR-Bild, nie der Zugangsschlüssel. Öffnen und Geräte verbinden geht nur am Rechner selbst. Die
  Eingänge für andere Programme, Kurzbefehle und den zweiten Rechner sind von aussen zu. Bei jedem neuen Gerät kommt eine Meldung.
- **Grenzen:** Der Rechner muss laufen. Die Adresse ist jedes Mal neu, nach dem Schliessen oder einem Neustart verbindest du das Handy wieder. Statt
  einer Dauerverbindung fragt die Seite alle drei Sekunden nach, bei schwachem Netz alle fünfzehn. Sind Freigaben mit Windows Hello, Touch ID oder Face
  ID geschützt, gehen sie nur dort, wo das eingerichtet ist, also nicht unter einer zufälligen Adresse.
- **Feste Adresse:** Mit eigener Domain bei Cloudflare einen Tunnel anlegen und Adresse und Schlüssel eintragen. Dann bleibt das Handy angemeldet. Als
  zweites Schloss lässt sich dort «Cloudflare Access» davorschalten.

## 24/7: KIs arbeiten ohne Ende weiter

Auf der Übersicht bei «24/7» auf «Start» klicken, Projekte wählen, fertig. Die KIs sehen sich jedes Projekt an, machen einen Plan, bauen ihn Schritt
für Schritt, prüfen sich und beginnen dann von selbst die nächste Runde. Höchstens zwei Projekte laufen gleichzeitig.

- **Wer arbeitet:** Claude Max, Codex, Claude Pro, zusammen oder nur eine KI. Neben Claude Max hilft Claude Pro nur aus, solange alle anderen am Limit
  sind. Das ist aus, bis du Claude Pro auswählst.
- **Limit:** Hat eine KI unter 10 % frei, beginnt sie nichts Neues. Der Modus bleibt aktiv und macht nach dem Zurücksetzen von selbst weiter.
- **Pause, Weiter, Beenden** gehen jederzeit, auch am Handy. Pause hält Gespräche gleich an, ein Auftrag macht den laufenden Schritt noch fertig.
- **Nur hier:** Nichts wird hochgeladen. Fertige Teile warten unter «Zusammen», bis du sie übernimmst. Private Projekte sind nicht wählbar.
- **Uneinig?** Niemand wartet auf dich. Sie nehmen die vorsichtige Lösung, die Frage steht auf der Karte.
- **Skills** sind in diesem Modus immer an.
- **Bilder mit Google Flow:** Das macht immer Claude, in deinem offenen Browser mit der Claude-Erweiterung und deiner Anmeldung bei Flow. Es nutzt dort
  ein eigenes Projekt «RED Loop», lädt das Bild in «Downloads» und legt eine Kopie ins Projekt. Nie Videos, denn die kosten Credits. Du bestimmst,
  wie viele Bilder pro Tag. Geht es nicht, wird ohne Bild weitergebaut und steht am Auftrag.

## Dauerlauf: bis zu einer Uhrzeit selbständig arbeiten

Unter «Vorlagen», Abschnitt «Automationen», «Dauerlauf» einrichten. Du wählst Projekt, Auftragsdatei (Markdown), Start-Branch und Endzeit.

1. **Auftragsdatei:** Überschriften wie `### Bogen 0 …` (auch Etappe, Schritt, Phase, Teil, Block, Paket) werden je ein Auftrag. Steht darin «Bogen 0 und 1 zuerst», ist das der vorgeschlagene Stopp-Punkt. Dort wartet die Datei auf dich.
2. **Danach verbessert er selbst weiter:** reihum Design, Bedienung, Fehler, Handy und Tempo, je eine Verbesserung pro Auftrag. Abschnitte nach dem Stopp-Punkt fasst er nicht an.
3. **Kontrolle:** Codex schreibt, Claude prüft, dann laufen die Tests des Projekts. Jeder Auftrag baut auf dem vorherigen auf und wartet auf deine Freigabe. Nichts wird von selbst gepusht oder zusammengeführt.
4. **Limits:** Hat eine KI unter 10 % frei, übernimmt der andere Anbieter (Codex oder Claude). Sind beide knapp, wartet er bis zum Zurücksetzen.
5. **Claude Pro und Claude Max:** Es arbeitet immer nur ein Claude-Konto. Bis zur gewählten Zeit Pro, danach Max. Das entscheidet die Uhr, nie ein Limit.
6. **Lokaler Stand:** Commits auf diesem Rechner zählen mit. Geänderte Dateien ohne Commit nennt er als Hinweis und fasst sie nicht an.

Scheitert ein Abschnitt zweimal, ruht die Datei. Nach drei Fehlern hintereinander endet der Dauerlauf. Zum Schluss kommt ein Bericht. Der Rechner muss an bleiben, RED Loop hält ihn wach, solange etwas läuft.

**Wenn etwas ausfällt:** Ohne Internet wartet der Auftrag und versucht es alle fünf Minuten nochmals, höchstens zwölf Stunden. Ist der Speicher voll, läuft der Schritt weiter, sobald wieder Platz da ist. Nach einem Absturz oder Neustart geht derselbe Auftrag weiter. Startet RED Loop nicht von selbst wieder, hilft der automatische Start in den Einstellungen.

Codex meldet sein Kontingent nur in einer Verlaufsdatei. Kann RED Loop sie nicht lesen, merkt es das Limit erst, wenn Codex es meldet.

«Bericht» auf der Karte zeigt alle Aufträge mit Bildern und Knöpfen zum Freigeben. Mit «Limit über die ganze Zeit verteilen» macht der Dauerlauf
zwischen zwei Aufträgen Pause, wenn alle KIs ihrem Anteil voraus sind. Ohne Zahlen zum Verbrauch gibt es keine Pausen.

- **Themen und Projekte:** Du wählst, woran er selbst weiterarbeitet. Mit mehreren Projekten wechselt er nach jeder Verbesserung ab.
- **Vorschau:** Die Karte zeigt die nächsten fünf Schritte. Bei Verbesserungen steht nur das Thema fest, die Idee findet der Agent.
- **Nicht zweimal dasselbe:** Er kennt die letzten zwanzig Verbesserungen im Projekt, auch abgelehnte. «Mehr davon» und «Lieber nicht» im Bericht
  lenken die nächsten Ideen.
- **Jede Woche:** Tage, Beginn und Ende eintragen, dann startet er von selbst. War der Rechner aus, startet er am selben Tag nach, solange das Ende
  noch nicht vorbei ist.

## Sicherheit

- Die KI darf im Arbeitsordner lesen und schreiben. Claude bekommt keine Befehlszeile, Codex läuft in seiner eigenen Sandbox.
- Apps bekommen beide nur, wenn sie in RED Loop am Auftrag hängen. Was du in Codex selbst verbunden hast (Apps, Plugins, MCP-Server), ist in Läufen von RED Loop aus. In Codex selbst ändert sich nichts.
- **Tests laufen ohne Sandbox, bis du sie einschaltest.** Der Testbefehl führt Code aus, den die KI vorher geändert hat, mit deinen Rechten und vor deiner Freigabe. Nur eigene Projekte eintragen.
- API-Schlüssel aus der Umgebung werden nicht an die KI-Programme weitergegeben. So laufen die Abos und keine Abrechnung pro Token.
- Der Dauerlauf wechselt nach der Uhr von Claude Pro zu Claude Max, nie wegen eines Limits.
- Bei einem Limit wird gewartet. Auf Wunsch springt der andere Anbieter ein (Claude oder Codex), nie ein zweites Konto beim selben Anbieter. Einzige Ausnahme: Du wählst im 24/7-Modus Claude Pro neben Claude Max selbst aus.
- Aufträge, Zugangsschlüssel und Bot-Schlüssel liegen in `~/.red-loop`, nur für dein Benutzerkonto lesbar. Mit «Zugänge im Mac-Schlüsselbund schützen» sind die Schlüssel verschlüsselt, Aufträge nicht.
- **Suche nach Schlüsseln:** Vor jeder Freigabe wird die ganze Änderung nach Passwörtern und Zugangsschlüsseln durchsucht. Ein Fund hält das Hochladen an, bis du es ausdrücklich bestätigst. Die Suche kennt übliche Muster, nicht jedes Passwort.
- **Internet für Befehle:** offen, nur Paket-Server und erlaubte Seiten, oder zu. Nur zusammen mit der Sandbox. Namensauflösung (DNS) bleibt auch bei «zu» möglich.
- **Face ID und Touch ID:** Einrichten unter `http://localhost:7878` oder unter dem Tailscale-Namen, nicht unter `127.0.0.1`. Danach braucht jede Freigabe und jeder Pull Request eine Bestätigung, auch auf dem Mac. Jede Adresse braucht ein eigenes Gerät. Entfernen geht mit dem Zugangsschlüssel aus dem Terminal.
- **Protokoll:** wer wann was freigegeben, verworfen oder umgestellt hat. Jede Zeile hängt an der vorherigen, darum fällt eine spätere Änderung auf. Wer Zugriff auf den Mac hat, könnte die ganze Datei neu schreiben.
- **Sicherung auf Red Home:** täglich, verschlüsselt, ein Platz pro Wochentag. Den Wiederherstellungs-Schlüssel gut aufbewahren: Ist der Mac weg, geht ohne ihn nichts. In Redion erscheinen die Sicherungen als verschlüsselte Dateien.

### Was die KIs dürfen und sehen

- **Was die KI angefasst hat** (Auftrag, «Gespräch»): gelesene und geänderte Dateien, Suchen, Befehle, Apps und Adressen im Internet, pro KI. Dateien ausserhalb des Projekts und typische Schlüssel-Dateien stehen zuoberst. Grundlage ist, was die KI selbst meldet.
- **Fremdes bleibt zu:** Ein Projekt kann eigene Programme (MCP), Befehle (Hooks) und Adressen für KIs mitbringen. RED Loop startet Claude und Codex so, dass davon nichts läuft. Deine Projektregeln (`CLAUDE.md`, `AGENTS.md`) gelten weiter. Gemini kann Hooks nicht abschalten. Bringt ein Projekt für Gemini welche mit, startet Gemini dort nicht und RED Loop sagt es.
- **Versteckte Befehle:** Steht in einer Projektdatei ein Satz, der eine KI steuern will, warnt RED Loop die KI vor der Arbeit und dich im Auftrag. «Ist harmlos» gilt, bis sich die Datei ändert. Gefunden werden bekannte Muster, nicht jeder Trick.
- **Private Angaben** (Einstellungen): E-Mails, Telefonnummern, IBAN, AHV-Nummern und deine Namensliste gehen geschwärzt an KIs im Internet. In Antworten und Dateien setzt RED Loop die echten Angaben wieder ein. Dateien und Bilder, die eine KI selbst öffnet, sieht sie ungeschwärzt. Dafür gibt es private Projekte.
- **Deine E-Mail:** Neue Commits bekommen vor dem Hochladen auf GitHub deine versteckte Adresse (`…@users.noreply.github.com`), Inhalt und Zeit bleiben gleich. Steht die Adresse in einer Datei oder in älteren Commits, hält die Freigabe an.

## Alles echt testen

Unter Einstellungen fragt «Jetzt echt testen» jede eingerichtete KI kurz, schickt eine Nachricht an Telegram und an deine Handys, schaltet die Lampe und
prüft GitHub, den Zugang von unterwegs, den zweiten Rechner und Red Home. Was nicht eingerichtet ist, steht als «Nicht getestet» da.
Der Bericht zum Kopieren enthält keine Namen, Adressen oder Schlüssel. RED Loop verschickt ihn nie selbst.

## Stand der Prüfung

Geprüft unter Linux: Ablauf, Fehlerschleife, Limits, Nachtfenster, Zugriffsschutz und Telegram-Logik mit Tests (`npm run test:hub`), dazu Durchläufe mit echtem Claude Code: Auftrag im Browser, Whiteboard mit Test-App, Entwürfe mit Kontrolle und Claude als Nutzer des MCP-Servers. Red Home und die Sicherung dorthin sind gegen den echten Servercode geprüft, auf demselben Rechner. Face ID und Touch ID sind mit einem nachgestellten Gerät in Chromium geprüft.

GitHub prüft bei jeder Änderung auf echten Rechnern: **Mac** (alle Tests, Installer, App-Start, Symbol in der Menüleiste, Dashboard in Safari), **Windows** (alle Tests, Installer, Symbol, Update, doppelter Start, Firefox), **iPhone, Apple Watch und Android** (die Begleiter-Apps werden gebaut und im Simulator fotografiert). Die iPhone-Prüfung aus «Apps durchklicken» ist im Simulator mit einer echten App gelaufen.

**Noch nicht geprüft:** ein echtes iPhone, eine echte Watch und ein echtes Android-Gerät, die Live-Anzeige über Apple, Face ID, Touch ID und Windows Hello, Mikrofon und Sprache, Schlüsselbund mit Rückfrage, Internet-Sperre der Mac-Sandbox. Nicht mit den echten Diensten geprüft: **Codex, Ollama, Telegram, Pull Request über `gh`, Tailscale zwischen zwei Rechnern, Bewertungen aus dem App Store, Abstürze aus TestFlight, Draw Things, Stable Diffusion, RED-Atlas, Whisper, Antworten im App Store und Android über `adb`.** PowerPoint-Dateien sind in LibreOffice geöffnet, nicht in PowerPoint.

### Geräte, Gäste und Sicherheitsbericht

Unter Einstellungen steht der **Sicherheitsbericht**. «Jetzt prüfen» sucht bekannte Lücken in Paketen (`npm audit`, `pnpm audit` oder `pip-audit`), strenge Lizenzen und Schlüssel im Code. Dafür gehen die Paketnamen an das öffentliche Verzeichnis, sonst nichts. Ist das Internet im Projekt gesperrt, fällt dieser Teil aus.

- **Geräte:** Jedes Gerät hat seinen eigenen Zugang und lässt sich einzeln abmelden. Nach 45 Tagen ohne Besuch meldet RED Loop es selbst ab. Beim ersten Start nach dem Update müssen sich alle Geräte einmal neu anmelden.
- **Team:** Beim Einladen wählst du: ansehen, Aufträge geben, oder Aufträge geben und freigeben. Aufträge anderer laufen auf deinem Rechner und mit deinen KI-Konten, und eine KI kann im Projekt alles lesen. Lade nur Leute ein, denen du vertraust. Einstellungen, Schlüssel, Verbindungen und Pull Requests bleiben bei dir.
- **Gäste** sehen Aufträge, Tafeln und Auswertung, auch die Änderungen in einem Auftrag. Ändern können sie nichts, und Schlüssel, Einstellungen und Dateien sehen sie nicht. Der Link gilt einmal und einen Tag, der Zugang danach eine Woche.
- **Zwei Freigaben:** Im Projekt einschaltbar. Dann müssen zwei verschiedene Geräte denselben Stand freigeben. Wer das Projekt ändern darf, kann diese Regel auch wieder ausschalten. Es steht dann im Protokoll.
- **Schlüssel:** RED Loop merkt sich, wie alt jeder ist, und meldet ihn nach einem halben Jahr. Die eigenen erneuert es selbst, fremde erneuerst du beim Anbieter.
- **Skills:** Lädt ein Skill Code aus dem Netz und führt ihn aus, setzt er Regeln ausser Kraft oder schickt er geheime Dateien weg, bleibt er gesperrt, bis du ihn erlaubst.
- **Fremde Texte:** Klingt ein Issue oder eine Web-Antwort wie ein Befehl an deine KI, wartet der Auftrag auf dein Ja. Unsichtbare Zeichen fliegen immer heraus.

Diese Prüfungen erkennen bekannte Muster. Kein Fund heisst nicht, dass etwas sicher ist.
