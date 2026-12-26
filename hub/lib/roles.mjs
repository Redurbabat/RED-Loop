// Die Rollen aus dem Plan. `role` = braucht eine KI, `builtin` = macht der Server selbst,
// `planned` = noch nicht gebaut und wird in der Oberfläche auch so angezeigt.
export const ROLES = {
  assistant: {label: 'Assistent',        group: 'Leitung',     engine: 'ollama',     does: 'Beantwortet Fragen im Chat, ändert nichts'},
  planner:   {label: 'Planer',           group: 'Leitung',     engine: 'claude-max', does: 'Teilt den Auftrag in Schritte auf'},
  developer: {label: 'Programmierer',    group: 'Entwicklung', engine: 'claude-max', does: 'Schreibt den Code', writes: true},
  fixer:     {label: 'Fehlerbehebung',   group: 'Entwicklung', engine: 'claude-max', does: 'Behebt Befunde und rote Tests', writes: true},
  reviewer:  {label: 'Codeprüfung',      group: 'Entwicklung', engine: 'codex',      does: 'Prüft die Änderungen auf Fehler', optional: true},
  analyst:   {label: 'Analyst',          group: 'Entwicklung', engine: 'claude-pro', does: 'Vergleicht Ergebnis und Auftrag', optional: true},
  designer:  {label: 'UI/UX-Designer',   group: 'Kreativität', engine: 'claude-max', does: 'Plant die Oberfläche bei Design-Aufträgen'},
  uicheck:   {label: 'RED UI',           group: 'Kreativität', engine: 'claude-max', does: 'Prüft Design-Aufträge streng vor deiner Freigabe', optional: true},
  boss:      {label: 'Chef',             group: 'Leitung',     engine: 'auto',       does: 'Gibt der lokalen KI Aufgaben und kontrolliert ihren Code', auto: true},
  coder:     {label: 'Lokaler Programmierer', group: 'Entwicklung', engine: 'ollama', does: 'Schreibt Entwürfe, die der Chef kontrolliert'},
  research:  {label: 'Recherche',        group: 'Kreativität', engine: 'claude-pro', does: 'Beantwortet Fragen, ändert nichts'},
};
export const BUILTIN = [
  {id: 'tester',   label: 'Tester',            group: 'Entwicklung', does: 'Führt den Testbefehl des Projekts aus'},
  {id: 'github',   label: 'GitHub-Manager',    group: 'Verwaltung',  does: 'Eigener Branch, Push erst nach Freigabe'},
  {id: 'files',    label: 'Dateimanager',      group: 'Verwaltung',  does: 'Zeigt Projektdateien, nur lesend'},
  {id: 'system',   label: 'Systemüberwachung', group: 'Verwaltung',  does: 'Misst CPU und RAM, hält den Mac wach'},
  {id: 'telegram', label: 'Telegram-Manager',  group: 'Verwaltung',  does: 'Meldet Ergebnisse, nimmt Freigaben an'},
  {id: 'image',    label: 'Bilder',            group: 'Kreativität', does: 'Noch nicht gebaut', planned: true},
  {id: 'video',    label: 'Videos',            group: 'Kreativität', does: 'Startet den Herstellungs-Befehl des Projekts'},
];
export const KINDS = {
  build:    {label: 'Bauen',     steps: ['setup', 'plan', 'develop', 'analyse', 'review', 'test', 'shot', 'report']},
  design:   {label: 'Design',    steps: ['setup', 'plan', 'design', 'develop', 'analyse', 'review', 'test', 'shot', 'uicheck', 'report']},
  research: {label: 'Recherche', steps: ['setup', 'research', 'report']},
  goal:     {label: 'Grosses Ziel', steps: ['setup', 'split', 'report']},
  local:    {label: 'Lokal bauen', steps: ['setup', 'brief', 'local', 'accept', 'test', 'shot', 'report']},
  video:    {label: 'Video', steps: ['setup', 'plan', 'develop', 'test', 'make', 'report']},
  update:   {label: 'Pakete aktualisieren', steps: ['setup', 'update', 'test', 'report']},
  check:    {label: 'Nur testen', steps: ['setup', 'test', 'report']},
};
/** Vorlagen: füllen das Auftragsfeld. Sie sind normale Texte und lassen sich vor dem Start ändern. */
export const SKILLS = [
  {kind: 'build', name: 'Fehler beheben', does: 'Ursache suchen statt Symptom überdecken', text: 'Suche die Ursache für diesen Fehler und behebe sie. Ergänze einen Test, der den Fehler ohne die Änderung zeigt.\n\nFehler: '},
  {kind: 'build', name: 'Tests ergänzen', does: 'Wichtige Lücken in den Tests schliessen', text: 'Finde die wichtigsten Abläufe ohne Test und ergänze Tests dafür. Ändere kein Verhalten.\n\nBereich: '},
  {kind: 'build', name: 'Aufräumen', does: 'Toten und doppelten Code entfernen', text: 'Entferne ungenutzten und doppelten Code. Das Verhalten muss genau gleich bleiben.\n\nBereich: '},
  {kind: 'build', name: 'Neue Funktion', does: 'Klein bauen, mit Test', text: 'Baue diese Funktion möglichst einfach und passend zum vorhandenen Code. Ergänze einen Test.\n\nFunktion: '},
  {kind: 'design', name: 'Handy-Ansicht', does: 'Für kleine Bildschirme verbessern', text: 'Verbessere diese Ansicht für das Handy: nichts abgeschnitten, Knöpfe mindestens 44 px hoch, Eingaben nicht von der Tastatur verdeckt.\n\nAnsicht: '},
  {kind: 'design', name: 'Einheitliches Design', does: 'Abstände, Farben und Knöpfe angleichen', text: 'Gleiche Abstände, Farben, Ecken und Knöpfe dieser Ansicht an den Rest der App an.\n\nAnsicht: '},
  {kind: 'design', name: 'Leere Zustände', does: 'Leer, lädt und Fehler gestalten', text: 'Gestalte die Zustände leer, lädt und Fehler. Jeder Text sagt kurz, was man als Nächstes tun kann.\n\nAnsicht: '},
  {kind: 'goal', name: 'Neuer Bereich', does: 'Der Planer macht daraus kleine Aufträge', text: 'Baue diesen neuen Bereich in die App. Teile die Arbeit so auf, dass jeder Teil für sich getestet werden kann.\n\nBereich: '},
  {kind: 'local', name: 'Kleine Funktion lokal', does: 'Spart Kontingent: Ollama schreibt, Claude oder Codex prüft', text: 'Baue diese kleine Funktion mit Test.\n\nFunktion: '},
  {kind: 'research', name: 'App-Store-Texte', does: 'Name, Untertitel, Beschreibung, Neuigkeiten', text: 'Schreibe die Texte für den App Store auf Deutsch und Englisch: Name (30 Zeichen), Untertitel (30), Werbetext (170), Beschreibung, Stichwörter (100) und Neuigkeiten der letzten Änderungen. Behaupte nur, was die App wirklich kann.'},
  {kind: 'research', name: 'Projekt erklären', does: 'Aufbau und wichtigste Dateien', text: 'Erkläre den Aufbau dieses Projekts: wichtigste Teile, wie sie zusammenhängen, wo man anfängt.'},
  {kind: 'research', name: 'Sicherheit prüfen', does: 'Risiken finden, nach Schwere geordnet', text: 'Suche Sicherheitsrisiken in diesem Projekt. Ordne sie nach Schwere und nenne Datei, Zeile und Lösung.'},
  {kind: 'research', name: 'Nächste Schritte', does: 'Die drei lohnendsten Verbesserungen', text: 'Nenne die drei Verbesserungen mit dem grössten Nutzen für dieses Projekt, je mit Begründung und Aufwand.'},
];
export const STEPS = {
  setup: {label: 'Vorbereiten'}, plan: {label: 'Planen', role: 'planner'}, design: {label: 'Gestalten', role: 'designer'},
  develop: {label: 'Programmieren', role: 'developer'}, analyse: {label: 'Analysieren', role: 'analyst'},
  review: {label: 'Code prüfen', role: 'reviewer'}, fix: {label: 'Fehler beheben', role: 'fixer'},
  split: {label: 'Aufteilen', role: 'planner'}, uicheck: {label: 'Design prüfen', role: 'uicheck'},
  test: {label: 'Testen', builtin: 'tester'}, shot: {label: 'Bildschirmfoto', builtin: 'tester'},
  brief: {label: 'Aufgaben verteilen', role: 'boss'}, local: {label: 'Lokal schreiben', role: 'coder'}, accept: {label: 'Kontrollieren', role: 'boss'},
  takeover: {label: 'Selbst fertig machen', role: 'developer'}, update: {label: 'Pakete aktualisieren', builtin: 'tester'},
  make: {label: 'Herstellen', builtin: 'video'},
  research: {label: 'Recherchieren', role: 'research'}, report: {label: 'Bericht', builtin: 'telegram'},
};
