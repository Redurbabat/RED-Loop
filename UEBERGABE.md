# Übergabe · RED Loop · Doku-Produktion [RED-DOKU-PRO-311226]

- **Datum und Bearbeiter:** 31.12.2026, Claude Pro
- **Arbeitskopie:** `C:\Users\redur\.red-loop\worktrees\17354b8894`, Branch `red-loop/17354b8894`, Basis `3a5014e`
- **Etappe:** 1, Loop-Teil gebaut. Nichts ausgeführt, nichts getestet.

## Geänderte Dateien

| Datei | Grund |
|---|---|
| `hub/lib/familie.mjs` | Formular prüfen, Vorschau, Start ohne Doppelte, Ablauf `do_doku` mit Wiederanlauf, Schema-Abgleich, Stand für «Meine Apps» |
| `hub/lib/roles.mjs` | Auftragsart `doku` und Schritt «Sprachfassungen herstellen» |
| `hub/lib/hub.mjs` | `doku` liest nur (keine Codeänderung, keine Pakete, keine Skills) |
| `hub/server.mjs` | `POST /api/familie/doku/plan`, `POST /api/familie/doku`, `POST /api/familie/doku/erlauben` |
| `hub/ui/familie.js`, `hub/ui/style.css` | Abschnitt «Dokumentation erstellen» mit Formular, Vorschau, Stand je Sprache |
| `hub/ui/app.js` | Doku-Aufträge zeigen keine Testzeile |
| `hub/sprachen/en.json`, `fr.json`, `tr.json`, `hub/neues.json` | Texte und Neuigkeit |
| `tests/mac-hub-familie.test.mjs` | drei neue Tests mit nachgebautem Studio |
| `docs/mac-hub.md`, `docs/doku-hermes.md` | Bedienhilfe, Schnittstelle und Hermes-Beispiel |
| `PROGRESS.md`, `TESTS.md`, `GOOGLE-STATUS.md`, `UEBERGABE.md` | Stand und Übergabe |

## Tests

Siehe `TESTS.md`. Ergebnis noch offen.

## Offene Fehler und fehlende Zugänge

Siehe `PROGRESS.md`, Abschnitt «Offen». Google: alles «Einrichtung nötig». Hermes: nicht verbunden.

## Nächste Aktion

Tests laufen lassen, dann 15-Sekunden-Probe im isolierten Atlas-Testprofil.

## Rückweg

Branch nicht übernehmen. Installierter Stand und Daten sind nicht verändert.
