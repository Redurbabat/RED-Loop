# Dokumentation: RED Loop, RED Atlas Studio und Hermes

Stand 31.12.2026. Auftrag RED-DOKU-PRO-311226.

## Wer macht was

- **RED Loop** vergibt die Auftrags-ID, plant, startet, zeigt den Stand je Sprache und macht nach einem Abbruch weiter.
- **RED Atlas Studio** hält Film, Szenen, Belege, Bildrechte, Sprachfassungen und Prüfungen. Prüfen und freigeben kann nur RED im Fenster.
- **Hermes** startet nichts selbst. Hermes arbeitet nur an einem Auftrag, den RED Loop angelegt hat, und benutzt dafür dieselbe Auftrags-ID.

## Die Auftrags-ID

RED Loop schreibt jedem Doku-Auftrag die ID `loop-<Auftrag>` mit, zum Beispiel `loop-3f9a1c2b7d`. Startet jemand dasselbe Formular nochmals, nachdem der erste Auftrag fertig ist, übernimmt der neue Auftrag Film und ID des ersten. Ist der erste abgebrochen, macht er selbst weiter. So entsteht nie ein zweiter Film. Die ID geht an:

| Werkzeug | Feld | Wirkung im Studio |
|---|---|---|
| `doku_anlegen` | `auftrag` | Pro Kanal und Auftrags-ID gibt es genau einen Film. Ein zweiter Aufruf gibt denselben Film zurück (`neu: false`). |
| `auftrag_nehmen` | `auftrag` | Pro Film ein aktiver Lauf. Ein anderer Auftrag oder eine andere KI wird abgewiesen («Kein zweiter Lauf»). |
| `arbeit_melden` | `auftrag`, `version` | Nur mit der neuesten `rev` aus `doku_stand`. Eine verspätete Meldung wird abgewiesen. |
| `sprachfassung_abgeben` | `sprache`, `simuliert` | Film-ID, Sprache und Prüfsummen sind der Schlüssel. Dieselben Dateien nochmals ergeben `schon_da: true`. |

Die genauen Felder liest RED Loop bei jedem Verbinden aus dem Schema der Werkzeuge (`tools/list`). Felder, die das Studio nicht kennt, schickt RED Loop nicht mit. Verlangt ein Werkzeug ein Feld, das RED Loop nicht kennt, bricht der Auftrag mit einer klaren Meldung ab. Fehlt bei `doku_anlegen` das Feld `auftrag` oder bei `sprachfassung_abgeben` das Feld `sprache`, gilt die Atlas-Version als zu alt.

## Ablauf mit Testdateien (Etappe 1)

```text
RED Loop                                   RED Atlas Studio
--------                                   ----------------
kanaele_zeigen                         ->  Kanal prüfen
doku_anlegen {kanal, titel, ..., auftrag}  ->  {id: "v…", neu: true}
doku_stand {id}                        ->  Stand je Sprache, rev
auftrag_nehmen {id, auftrag}           ->  Lauf gehört diesem Auftrag
szenen_setzen {id, szenen}             ->  Testszenen aus den Untertiteln (nur wenn keine da sind)
je offene Sprache:
  sprachfassung_abgeben {id, sprache, bild, ton, untertitel, simuliert: true}
  doku_stand {id}                      ->  neueste rev
  arbeit_melden {id, auftrag, version, text}
doku_stand {id}                        ->  Schlussstand in den Auftrag
```

Bricht die Verbindung mitten in Englisch ab, steht der Auftrag in RED Loop auf «Fehler». «Nochmals versuchen» liest `doku_stand` neu. Deutsch ist dort schon «technisch fertig» und wird nicht nochmals geschickt. Es geht bei Englisch weiter.

## Beispiel: Hermes nimmt einen Auftrag aus RED Loop

Nicht live geprüft. So sähe es aus, wenn Hermes über MCP mit dem Studio verbunden ist:

```json
{"name": "auftrag_nehmen", "arguments": {"id": "v1a2b3c4d5e6", "wer": "Hermes", "auftrag": "loop-3f9a1c2b7d"}}
{"name": "doku_stand", "arguments": {"id": "v1a2b3c4d5e6"}}
{"name": "arbeit_melden", "arguments": {"id": "v1a2b3c4d5e6", "wer": "Hermes", "auftrag": "loop-3f9a1c2b7d", "version": 7, "text": "Spanisch: Ton fertig, Untertitel folgen."}}
```

Arbeitet RED Loop schon selbst an diesem Film (Testdateien), sagt das Studio bei Hermes nein. Umgekehrt gilt dasselbe. So startet niemand denselben Auftrag zweimal.

## Beispiel: Hermes-Eintrag

Nur ein Beispiel. `config.yaml` von Hermes wurde nicht geändert. Vor dem Eintragen die Hermes-Anleitung zu MCP lesen und die Pfade prüfen. Für Tests immer ein eigenes Testprofil des Studios.

```yaml
mcp_servers:
  red-atlas-test:
    command: "C:\\Users\\redur\\Desktop\\RED Atlas - REDHome\\RED Atlas Studio Test\\RED Atlas Studio.exe"
    args: ["--mcp"]
    env:
      REDATLAS_TEST: "1"
      REDATLAS_ORDNER: "C:\\Users\\redur\\RED-Atlas-Testprofil"
```

Zuerst nur lesen (`uebersicht`, `doku_stand`). Schreiben erst im Testprofil.

## Was simuliert heisst

Fassungen aus Testdateien tragen `simuliert: true`. RED Loop zeigt dann «Simuliert» und schreibt «SIMULIERT: Testdaten, kein echtes Ergebnis» an den Anfang des Berichts. Ein simuliertes Ergebnis ist nie ein Live-Ergebnis.
