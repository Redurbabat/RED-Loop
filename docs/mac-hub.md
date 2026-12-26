# RED Loop auf dem Mac

Ein lokaler Server mit Dashboard. Er nimmt Aufträge an, lässt sie von deinen KI-Abos bearbeiten, testet das Ergebnis und wartet auf deine Freigabe. Er braucht nur Node.js 22 oder neuer und keine weiteren Pakete.

## Einrichten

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

- **KI-Assistent:** «Frage» beantwortet Fragen zu Projekt und Aufträgen und ändert nichts. Standard ist Ollama. Läuft es nicht, antwortet die nächste bereite KI, ihr Name steht an der Antwort. «Auftrag» schickt den Text an das ganze Team.
- **Aufträge und Dateien:** Liste der Aufträge oder Ordnerbaum aller Projekte. Texte und Bilder öffnen sich mit einem Klick.
- **Agenten-Netzwerk:** Die Aufgabe (Bauen, Design, Recherche) bestimmt, wer führt, hilft oder wartet. Läuft ein Auftrag, zeigt es den echten Stand. Darunter stehen fertige Vorlagen.
- **Aktivität:** Ausschläge sind echte Protokollzeilen. Ohne Arbeit ist die Linie flach.
- **Roboter:** Er folgt der Maus, lässt sich drehen und winkt, wenn er deine Freigabe braucht.
- **Auswertung:** Diagramme zu Aufträgen, Testläufen, Zeit pro Agent und KI sowie CPU und RAM. Die Zahlen liegen in `~/.red-loop/stats.json` und bleiben, wenn du einen Auftrag löschst. Darin stehen keine Texte und kein Code.
- **Schnellsuche:** `⌘K` findet jede Aktion, jeden Auftrag, jedes Projekt und jede Vorlage.
- **Auftrag öffnen:** Ergebnis, Änderungen pro Datei, Berichte der Agenten und Verlauf mit Dauer.
- **Als App im Dock:** In Safari «Ablage», dann «Zum Dock hinzufügen». In Chrome im Menü als App installieren. Der Server muss trotzdem laufen.
- **Schalter unten links:** hell oder dunkel, Ton an oder aus.

## So läuft ein Auftrag

Vorbereiten, Planen, (bei Design: Gestalten), Programmieren, Analysieren, Code prüfen, Testen, Bildschirmfoto, Bericht, **deine Freigabe**.

- Jeder Auftrag bekommt einen eigenen Arbeitsordner und einen Branch `red-loop/<nummer>`, ausgehend vom letzten Commit deines Projekts. Deine offenen, nicht gespeicherten Änderungen sind dort nicht enthalten.
- Rote Tests gehen zurück an die Fehlerbehebung, höchstens dreimal. Danach steht der Auftrag auf «Fehler». Findet die KI nichts zu ändern, stoppt er sofort.
- Die Freigabe pusht genau den angezeigten Stand auf den eigenen Branch, nie auf `main`. Ein Pull Request wird nicht automatisch eröffnet.
- Fehlt Codex oder Claude Pro, wird deren Prüfung übersprungen und das steht im Bericht.
- Es läuft immer nur ein Auftrag, eine Rolle nach der anderen.
- **Pause** wirkt nach dem laufenden Schritt, **Stopp** sofort.

## Nachts arbeiten

Aufträge mit «Erst nachts» laufen im eingestellten Zeitfenster (Standard 22:00 bis 06:00). Danach kommt eine Zusammenfassung über Telegram. Ein beim Ende des Fensters laufender Auftrag wird fertig bearbeitet. Bei einem Limit bleibt der Stand erhalten. Nennt die KI eine Uhrzeit, geht es danach von selbst weiter, sonst über «Fortsetzen».

Der Mac muss eingeschaltet, am Strom und offen sein, das Terminal-Fenster auch. RED Loop verhindert den Ruhezustand, solange gearbeitet wird. Bei geschlossenem Deckel schläft der Mac trotzdem.

Auf Wunsch übernimmt der Nachtlauf offene GitHub-Issues mit dem Label `red-loop` (braucht die GitHub CLI `gh`).

## Telegram

Bei `@BotFather` einen Bot anlegen, dem Bot eine Nachricht schreiben und Schlüssel sowie Chat-Nummer in den Einstellungen eintragen. Nur dieser Chat darf steuern: `/status`, `/pause`, `/weiter` und der Freigabe-Knopf. Keinen Gruppenchat eintragen, dort könnten alle freigeben. Berichte enthalten Auftrag, Zusammenfassung und Bildschirmfoto und laufen über Telegrams Server.

## iPhone

Der Server ist nur auf dem Mac selbst erreichbar. Fürs iPhone eignet sich ein privater Tunnel wie Tailscale auf beiden Geräten:

```bash
tailscale serve --bg 7878
```

Danach den angezeigten Namen ohne `https://` in den Einstellungen unter «iPhone» eintragen, die Adresse auf dem iPhone öffnen und den Zugangsschlüssel aus dem Terminal-Link einfügen. Nicht öffentlich freigeben: Wer den Schlüssel hat, kann auf dem Mac Aufträge starten.

## Sicherheit

- Die KI darf im Arbeitsordner lesen und schreiben. Claude bekommt keine Befehlszeile, Codex läuft in seiner eigenen Sandbox.
- **Tests laufen ohne Sandbox.** Der Testbefehl führt Code aus, den die KI vorher geändert hat, mit deinen Rechten und vor deiner Freigabe. Nur eigene Projekte eintragen.
- API-Schlüssel aus der Umgebung werden nicht an die KI-Programme weitergegeben. So laufen die Abos und keine Abrechnung pro Token.
- Bei einem Limit wird gewartet, nicht auf ein anderes Konto gewechselt.
- Aufträge, Zugangsschlüssel und Bot-Schlüssel liegen unverschlüsselt in `~/.red-loop`, nur für dein Benutzerkonto lesbar.

## Stand der Prüfung

Geprüft unter Linux: Ablauf, Fehlerschleife, Limits, Nachtfenster, Zugriffsschutz und Telegram-Logik mit Tests (`node --test tests/mac-hub.test.mjs`), dazu ein ganzer Durchlauf mit echtem Claude Code im Browser.

**Noch nicht auf einem Mac geprüft:** Startdatei, Wachhalten, RAM-Anzeige, Xcode und Simulator, getrennte Anmeldung für Claude Pro. **Codex, Ollama, Telegram und Tailscale** sind nicht mit den echten Diensten geprüft.

**Noch nicht gebaut:** Bildgenerierung, Videoproduktion, Browsersteuerung, feste Zeitpläne ausser dem Nachtfenster, Fernsteuerung über BABAT RED.
