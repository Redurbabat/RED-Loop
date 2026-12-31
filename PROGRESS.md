# PROGRESS · RED Loop · Doku-Produktion [RED-DOKU-PRO-311226]

- **Datum und Bearbeiter:** 31.12.2026, Claude Pro (über RED Loop)
- **Projekt:** RED Loop, installierter Stand. Arbeitskopie `C:\Users\redur\.red-loop\worktrees\17354b8894`, Branch `red-loop/17354b8894`, Basis `3a5014e`
- **Etappe:** 1 (Loop-Teil) gebaut, ungetestet. Letzter geprüfter Schritt: keiner, ich konnte keine Befehle ausführen.

## Erledigt (gebaut, Tests geschrieben)

- [x] Neue Auftragsart `doku` («Dokumentation erstellen»), Schritte setup, doku, report. «Video über Nacht» unverändert.
- [x] Formular unter «Meine Apps» mit Kanal, Film oder neuem Titel, Thema, Länge, Format, Hauptsprache, weiteren Sprachen (18), Stimme, Modellprofil, Budget, Ordner mit Testdateien.
- [x] Vorschau («Nur planen»): Zielkanal, Zugriffe lokal oder Internet, was fehlt, Aufwand, Kosten («unbekannt», wenn unbekannt), Budget-Hinweis. Rechnet nichts, legt nichts an.
- [x] «Jetzt starten», «Heute Nacht» und «Zur Startzeit» (Feld «Startzeit», Datum und Uhrzeit, höchstens 31 Tage voraus). Doppelklick ergibt einen Auftrag.
- [x] Kein zweiter Film bei gleichem Formular ohne Film-ID (Nachbesserung): Ist der frühere Auftrag abgebrochen (`fehler`, `gestoppt`), macht «Jetzt starten» ihn weiter wie «Nochmals versuchen». Ist er fertig, nimmt der neue Auftrag denselben Film und dieselbe Auftrags-ID. Gleich heisst: gleicher Kanal, Titel, Thema, Sprachen und Testordner.
- [x] Werkzeuge: neue Berechtigungen werden einzeln gezeigt, «Erlauben» schaltet nur die Doku-Werkzeuge frei. Schemas werden bei jedem Verbinden frisch gelesen. Alte Version: «zu alt».
- [x] Ablauf mit Testdateien: Film anlegen mit Auftrags-ID, Lauf nehmen, Testszenen aus Untertiteln, je Sprache abgeben, Fortschritt mit neuester Version melden. Wiederanlauf an der offenen Sprache. `schon_da` und vorhandene Fassungen werden erkannt.
- [x] Ablauf ohne Testdateien: eine KI (Rolle «Recherche») arbeitet mit den Studio-Werkzeugen, RED Loop liest danach den Stand.
- [x] Stand je Sprache in «Meine Apps» und im Auftrag. Simuliert ist deutlich markiert.
- [x] Dokumente: `docs/mac-hub.md`, `docs/doku-hermes.md`, `GOOGLE-STATUS.md`, `TESTS.md`, `UEBERGABE.md`, Neuigkeiten, Übersetzungen en/fr/tr.

## Offen, konkret

1. **Tests laufen lassen** (`TESTS.md`) und Fehler beheben. Erwartet: «Video über Nacht» grün, vier neue Doku-Tests grün, Sprachtest grün.
2. **Echte Schemas abgleichen:** Die Feldnamen (`id`, `szenen`, `sprache`, `bild`, `ton`, `untertitel`, `auftrag`, `version`, `wer`) sind aus dem Atlas-Bericht abgeleitet. Die Atlas-Änderungen lagen nur gekürzt vor. RED Loop filtert nach Schema, aber verlangt ein Werkzeug ein anderes Pflichtfeld, bricht der Auftrag ab. Prüfen mit dem isolierten Atlas-Testprofil: `tools/list` lesen, dann den 15-Sekunden-Test mit den Probedateien (DE, EN, ES).
3. **`wer` im Studio:** Kennt Atlas nur feste Namen (Aufzählung im Schema), nimmt RED Loop den passendsten (enthält «Loop», sonst «Claude»). Ohne Aufzählung schickt es «RED Loop». Prüfen, ob Atlas das annimmt.
4. **Lauf beenden:** Nach allen Sprachen bleibt der Lauf im Studio aktiv, bis RED oder ein Werkzeug ihn beendet. Ein neuer Auftrag auf demselben Film mit offener Sprache wird darum abgewiesen. Klären, welches Atlas-Werkzeug einen Doku-Lauf beendet (z. B. `auftrag_zurueckgeben`), und dann einbauen.
5. **Oberfläche ansehen** mit `red-ui`: 390, 768, 1366, 1920 px, hell und dunkel, Tastatur, Fokus der Vorschau, 44-px-Knöpfe, 125 % Skalierung. Gebaut darauf ausgelegt, nicht angesehen.
6. **Meldungen vom Server** (Vorschau, Fehler) sind nur auf Deutsch. Die Oberflächentexte sind übersetzt.
7. **Hermes:** Eintrag nur als Beispiel in `docs/doku-hermes.md`, `config.yaml` unverändert. Lesetest und Schreibtest im Testprofil fehlen.
8. **Gleicher Auftrag, anderes Formular:** Ändert man Titel, Thema oder Sprachen, gilt es als neuer Auftrag und es gibt einen neuen Film. Wer einen vorhandenen Film weiterführen will, trägt die Film-ID ein. Ein archivierter abgebrochener Auftrag wird nicht weitergeführt, der neue nimmt aber seinen Film und seine Auftrags-ID.
9. **Startzeit:** Ortszeit des Rechners. Sommer-/Winterzeit nicht eigens geprüft. Die Startzeit lässt sich nach dem Anlegen nicht ändern, nur der Auftrag stoppen.
10. **Stimme und Modellprofil:** «Nur lokal» ist für KI-Fassungen gesperrt, bis die lokale KI getestet ist. Supertonic wird nur an die KI weitergegeben, RED Loop ruft es nicht selbst auf.

## Spätere Etappen

- **Etappe 2:** Startübersicht mit «Läuft», «Wartet auf dich», «Pausiert», «Fehler», «Fertig»; «Nur diesen Schritt wiederholen». Doku-Aufträge zeigen heute Stand je Sprache, Fehler und nächsten Schritt, aber noch keine eigene Übersicht. Modell, Laufzeit, Kosten und Abbruchgrund pro Auftrag gibt es nur über die bestehende Auftragsansicht.
- **Etappe 3:** Datenmodell ist im Atlas-Teil. In Loop fehlt nur die Anzeige von Belegen und Rechten (bleibt im Studio).
- **Etappe 4:** Seite «Verbindungen → Google» fehlt ganz. Stand je Dienst in `GOOGLE-STATUS.md`.
- **Etappe 5:** Bild, Animation und Ton sind Werkstatt-Sache in Atlas. In Loop nichts gebaut.
- **Etappe 6:** Pilot «Tunnel im Eis»: zuerst 15-Sekunden-Probe aus `RED-Atlas-Probe` (Ordner im Formular angeben), dann die ganze Folge.

## Nächste konkrete Aktion

Tests laufen lassen. Danach im isolierten Atlas-Testprofil «Nur planen» und dann «Jetzt starten» mit dem Ordner `RED-Atlas-Probe` (Dateien vorher in `de.mp4`, `de.m4a`, `de.srt` usw. umbenennen oder kopieren). Erwartet: ein Film, drei Fassungen «technisch fertig, simuliert», gleicher Stand in Loop und Studio.

## Was unverändert bleiben muss

Original-App unter `%LOCALAPPDATA%\RED-Loop`, Nutzerdaten `%USERPROFILE%\.red-loop`, Hermes `config.yaml`, bisheriges Atlas-Studio. «Video über Nacht».

## Rückweg

Branch `red-loop/17354b8894` nicht übernehmen. Der installierte Stand `3a5014e` bleibt.
