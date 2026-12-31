# Tests zum Doku-Auftrag RED-DOKU-PRO-311226

Stand 31.12.2026. Geschrieben, aber von mir **nicht ausgeführt**. RED Loop führt sie aus.

## Befehle

```powershell
# Bestehender Vergleichstest, muss grün bleiben
node --test --test-name-pattern="Video über Nacht" .\tests\mac-hub-familie.test.mjs

# Neu
node --test --test-name-pattern="Dokumentation erstellen" .\tests\mac-hub-familie.test.mjs

# Jeder sichtbare Text in en, fr und tr
node --test .\tests\mac-hub-sprache.test.mjs
```

Alle Tests laufen in einem eigenen Temp-Ordner mit eigenem RED-Loop-Profil. RED Atlas Studio ist nachgebaut (`fakeAtlas` im Test), es startet kein echtes Studio und keine KI.

## Neue Prüfungen

| Test | Prüft |
|---|---|
| Formular, Schema und Kanäle | Felder werden geprüft (Länge, Format, Sprachen, Stimme, Budget, Ordnerpfad, Film-ID). Kanäle aus `kanaele_zeigen` oder der Übersicht. Nur Felder aus dem Schema gehen mit, fehlende Pflichtfelder fallen auf. SRT und VTT werden gelesen. |
| Nur planen, drei Sprachen, Abbruch, kein zweiter Lauf | Ohne Atlas: «Verbinde zuerst». Neue Werkzeuge werden angezeigt, «Erlauben» schaltet keine fremden frei. «Nur planen» legt keinen Auftrag an und schreibt nichts ins Studio. Gemini TTS: «Einrichtung nötig», Kosten «unbekannt». Lokale KI: noch nicht getestet. Falscher Kanal: abgewiesen. Zwei Klicks: ein Auftrag. Abbruch mitten in Englisch: Deutsch bleibt, Neustart macht bei Englisch weiter, ein Film, alle Aufrufe mit derselben Auftrags-ID, Meldungen mit der neuesten Version. Testszenen aus den Untertiteln, als simuliert markiert. Bericht beginnt mit «SIMULIERT», nie «live» oder «freigegeben». Zweiter Lauf mit demselben Film: «war schon da», nichts Neues abgelegt. Anderer Auftrag auf demselben Film: «Kein zweiter Lauf». |
| Dasselbe Formular ohne Film-ID, Startzeit | Abbruch in Englisch, danach nochmals «Jetzt starten» statt «Nochmals versuchen»: derselbe Auftrag macht weiter, kein zweiter Auftrag, ein Film. Ist der erste fertig, nimmt ein neuer gleicher Lauf denselben Film und dieselbe Auftrags-ID: kein `doku_anlegen`, nichts neu abgelegt, «war schon da». Startzeit: kaputt, in der Vergangenheit oder mehr als 31 Tage weg wird abgewiesen. Sonst wartet der Auftrag («Startet am … um …», in «Meine Apps» «Geplant») und läuft danach. |
| Alte Atlas-Version | Werkzeuge ohne `auftrag` oder `sprache` im Schema: Auftrag bricht mit «zu alt» ab, bevor etwas geschrieben wird. Fehlen Doku-Werkzeuge ganz, zeigt «Meine Apps» «zu alt». |

## Ergebnis

Noch offen. Das Ergebnis trägt RED Loop nach dem Testlauf ein.

## Nicht geprüft

- Oberfläche in 390, 768, 1366 und 1920 px, hell und dunkel, Tastatur und 125 % Skalierung. Kein Browser hier.
- Verbindung mit dem echten RED Atlas Studio und seinen echten Schemas.
- Hermes.
- Die Startzeit nutzt die Ortszeit des Rechners. Sommer- und Winterzeit sind nicht eigens geprüft.
