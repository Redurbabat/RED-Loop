/** Note pro Projekt von 1 bis 6, 6 ist die beste. Nur aus dem, was RED Loop wirklich gemessen hat. Dazu: den Tag zurückdrehen. */
const DAY = 86_400_000, clamp = v => Math.max(0, Math.min(1, v)), pct = v => `${Math.round(v * 100)} %`, many = (n, one, more) => `${n} ${n === 1 ? one : more}`;
/** Teile mit Wert 0 bis 1 und Gewicht. Ohne Teile gibt es keine Note. */
export const gradeOf = parts => parts.length ? Math.round((1 + 5 * parts.reduce((n, p) => n + p.value * p.weight, 0) / parts.reduce((n, p) => n + p.weight, 0)) * 10) / 10 : null;

export const grade = {
  async projectGrade(id) {
    const p = this.project(id), since = this.now().getTime() - 30 * DAY, {ends, steps} = this.store.stats, done = ends.filter(x => x.project === id && x.at >= since), tests = steps.filter(x => x.project === id && x.at >= since && x.step === 'test' && ['ok', 'rot'].includes(x.result)), parts = [], open = [], add = (label, value, weight, note, tip) => parts.push({label, value: clamp(value), weight, note, tip: value < .8 ? tip : null});
    if (!p.test) add('Tests', 0, 3, 'Kein Testbefehl eingetragen', 'Trag unten bei «Tests» den Testbefehl ein.');
    else if (p.health) add('Tests', p.health.ok ? 1 : 0, 3, p.health.ok ? 'Grün' : 'Rot', 'Lass die roten Tests reparieren.');
    else if (tests.length) { const share = tests.filter(x => x.result === 'ok').length / tests.length; add('Tests', share, 3, `${pct(share)} der Läufe in 30 Tagen grün`, 'Viele Läufe waren rot. Schau dir die Testausgabe an.'); } else open.push('Tests: noch nie gelaufen');
    if (done.length >= 3) { const share = done.filter(x => x.ok).length / done.length; add('Aufträge', share, 2, `${done.filter(x => x.ok).length} von ${done.length} geschafft in 30 Tagen`, 'Beschreibe Aufträge genauer oder teile sie in kleinere Teile.'); } else open.push('Aufträge: noch zu wenige');
    let code = null; try { code = await this.codeCheck(id); } catch (error) { open.push(`Code: ${error.message.split('\n')[0].slice(0, 120)}`); }
    if (code?.lines >= 50) { const k = code.lines / 1000, twice = code.duplicates.lines / code.lines, hard = code.hardAll / k; add('Doppelter Code', 1 - twice * 8, 1, many(code.duplicates.n, 'doppelte Stelle', 'doppelte Stellen'), 'Unter «Code-Qualität» kannst du das aufräumen lassen.'); add('Verständlich', 1 - hard / 8, 1, many(code.hardAll, 'schwierige Funktion', 'schwierige Funktionen'), 'Unter «Code-Qualität» kannst du sie aufteilen lassen.'); }
    else if (code) open.push('Code: noch zu wenig zum Bewerten');
    if (code?.measured?.share != null) add('Testabdeckung', code.measured.share / .8, 1, `${pct(code.measured.share)} des Codes wird getestet`, 'Lass Tests für wichtige Abläufe ergänzen.'); else open.push('Testabdeckung: noch nicht gemessen');
    // Ein einzelner Teil allein sagt zu wenig.
    return {grade: parts.length > 1 ? gradeOf(parts) : null, parts: parts.map(({weight, ...x}) => x), open};
  },
  /** Freigaben von heute, die sich noch zurücknehmen lassen, die neueste zuerst. */
  undoable() { const start = new Date(this.now()).setHours(0, 0, 0, 0); return this.state.tasks.filter(t => t.status === 'fertig' && t.commit && !t.undone && !t.undoTask && t.kind !== 'undo' && t.updated >= start).sort((a, b) => b.updated - a.updated); },
  async undoDay(ids) {
    const list = this.undoable(); if (!Array.isArray(ids) || !ids.length) throw new Error('Heute gibt es nichts zurückzunehmen'); const pick = list.filter(t => ids.includes(t.id)), failed = []; let back = 0, later = 0;
    for (const t of pick) try { (await this.undo(t.id)).done ? back++ : later++; } catch (error) { failed.push({title: t.title, error: error.message}); } return {back, later, failed};
  },
};
