// Die Rollen aus dem Plan. `role` = braucht eine KI, `builtin` = macht der Server selbst,
// `planned` = noch nicht gebaut und wird in der Oberfläche auch so angezeigt.
export const ROLES = {
  planner:   {label: 'Planer',           group: 'Leitung',     engine: 'claude-max', does: 'Teilt den Auftrag in Schritte auf'},
  developer: {label: 'Programmierer',    group: 'Entwicklung', engine: 'claude-max', does: 'Schreibt den Code', writes: true},
  fixer:     {label: 'Fehlerbehebung',   group: 'Entwicklung', engine: 'claude-max', does: 'Behebt Befunde und rote Tests', writes: true},
  reviewer:  {label: 'Codeprüfung',      group: 'Entwicklung', engine: 'codex',      does: 'Prüft die Änderungen auf Fehler', optional: true},
  analyst:   {label: 'Analyst',          group: 'Entwicklung', engine: 'claude-pro', does: 'Vergleicht Ergebnis und Auftrag', optional: true},
  designer:  {label: 'UI/UX-Designer',   group: 'Kreativität', engine: 'claude-max', does: 'Plant die Oberfläche bei Design-Aufträgen'},
  research:  {label: 'Recherche',        group: 'Kreativität', engine: 'claude-pro', does: 'Beantwortet Fragen, ändert nichts'},
};
export const BUILTIN = [
  {id: 'tester',   label: 'Tester',            group: 'Entwicklung', does: 'Führt den Testbefehl des Projekts aus'},
  {id: 'github',   label: 'GitHub-Manager',    group: 'Verwaltung',  does: 'Eigener Branch, Push erst nach Freigabe'},
  {id: 'files',    label: 'Dateimanager',      group: 'Verwaltung',  does: 'Zeigt Projektdateien, nur lesend'},
  {id: 'system',   label: 'Systemüberwachung', group: 'Verwaltung',  does: 'Misst CPU und RAM, hält den Mac wach'},
  {id: 'telegram', label: 'Telegram-Manager',  group: 'Verwaltung',  does: 'Meldet Ergebnisse, nimmt Freigaben an'},
  {id: 'image',    label: 'Bildgenerierung',   group: 'Kreativität', does: 'Noch nicht gebaut', planned: true},
  {id: 'video',    label: 'Videoproduktion',   group: 'Kreativität', does: 'Noch nicht gebaut', planned: true},
];
export const KINDS = {
  build:    {label: 'Bauen',     steps: ['setup', 'plan', 'develop', 'analyse', 'review', 'test', 'shot', 'report']},
  design:   {label: 'Design',    steps: ['setup', 'plan', 'design', 'develop', 'analyse', 'review', 'test', 'shot', 'report']},
  research: {label: 'Recherche', steps: ['setup', 'research', 'report']},
};
export const STEPS = {
  setup: {label: 'Vorbereiten'}, plan: {label: 'Planen', role: 'planner'}, design: {label: 'Gestalten', role: 'designer'},
  develop: {label: 'Programmieren', role: 'developer'}, analyse: {label: 'Analysieren', role: 'analyst'},
  review: {label: 'Code prüfen', role: 'reviewer'}, fix: {label: 'Fehler beheben', role: 'fixer'},
  test: {label: 'Testen', builtin: 'tester'}, shot: {label: 'Bildschirmfoto', builtin: 'tester'},
  research: {label: 'Recherchieren', role: 'research'}, report: {label: 'Bericht', builtin: 'telegram'},
};
