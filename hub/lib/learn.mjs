import {ENGINES} from './engines.mjs';

/** Eine Note pro Auftrag: ja = freigegeben, anders = Änderung verlangt, nein = verworfen, fehler = gescheitert. */
const WORTH = {ja: 1, anders: .5, nein: 0, fehler: 0}, MIN = 3;
const score = list => list.reduce((n, m) => n + Math.max(0, WORTH[m.result] - (m.result === 'ja' ? Math.min(.45, .15 * (m.wishes ?? 0)) : 0)), 0) / list.length;
const middle = list => { const x = [...list].sort((a, b) => a - b); return x.length ? (x[Math.floor((x.length - 1) / 2)] + x[Math.ceil((x.length - 1) / 2)]) / 2 : null; };
const live = marks => [...new Map(marks.map(m => [m.task, m])).values()];

/** Zeugnis: pro KI und Art, wie gut du ihre Arbeit fandest. */
export function report(marks) {
  const rows = [];
  for (const [id, e] of Object.entries(ENGINES)) {
    const mine = live(marks).filter(m => m.engine === id); if (!mine.length) continue;
    const kinds = {}; for (const kind of new Set(mine.map(m => m.kind))) { const list = mine.filter(m => m.kind === kind); kinds[kind] = {n: list.length, score: Math.round(100 * score(list))}; }
    rows.push({engine: id, label: e.label, n: mine.length, score: Math.round(100 * score(mine)), yes: mine.filter(m => m.result === 'ja').length, redo: mine.filter(m => m.result === 'anders' || m.wishes).length, no: mine.filter(m => ['nein', 'fehler'].includes(m.result)).length, ms: middle(mine.map(m => m.ms).filter(Boolean)), kinds});
  }
  return rows.sort((a, b) => b.score - a.score);
}
/** Die beste von mehreren KIs für eine Art. null, solange nicht jede genug Noten hat: dann wäre es nur Zufall. */
export function best(marks, kind, ids, project = null) {
  // Zählt zuerst nur dieses Projekt. Reichen die Noten dort nicht, alle zusammen.
  if (project) { const here = marks.filter(m => m.project === project); if (ids.every(id => live(here).filter(m => m.engine === id && m.kind === kind).length >= MIN)) return best(here, kind, ids); }
  const list = ids.map(id => { const mine = live(marks).filter(m => m.engine === id && m.kind === kind).slice(-20); return {id, n: mine.length, score: mine.length ? score(mine) : 0}; });
  if (list.length < 2 || list.some(x => x.n < MIN)) return null;
  list.sort((a, b) => b.score - a.score); return list[0].score - list[1].score >= .1 ? list[0].id : null;
}
/** Wie oft ein Skill geholfen hat. Der Faktor senkt nur Skills, bei denen es oft nicht passte. */
export function skillMarks(marks) {
  const all = {};
  for (const m of live(marks)) for (const name of m.skills ?? []) (all[name] ??= []).push(m);
  return Object.fromEntries(Object.entries(all).map(([name, list]) => { const s = score(list); return [name, {n: list.length, good: list.filter(m => m.result === 'ja').length, factor: list.length < MIN ? 1 : s >= .6 ? 1 + (s - .6) / 2 : .4 + s}]; }));
}
/** Dauer und Verbrauch ähnlicher Aufträge. Median, damit ein Ausreisser nichts verzerrt. */
export function guess(ends, {kind, project, engine, steps = [], done = []}) {
  const fit = live(ends).filter(m => m.kind === kind && m.ms && m.ok), near = fit.filter(m => m.project === project), list = (near.length >= MIN ? near : fit).slice(-30); if (list.length < MIN) {
    // Noch zu wenige gleiche Aufträge: dann zusammengezählt aus den einzelnen Schritten.
    const known = steps.map(s => middle(done.filter(d => d.step === s && d.result === 'ok').slice(-30).map(d => d.ms))), sure = known.filter(x => x !== null).length; return sure >= 3 && sure >= steps.length * .6 ? {n: list.length, ms: known.reduce((n, x) => n + (x ?? 0), 0), rough: true} : {n: list.length};
  }
  const shares = list.filter(m => m.engine === engine && typeof m.share === 'number').map(m => m.share);
  return {n: list.length, ms: middle(list.map(m => m.ms)), share: shares.length >= MIN ? middle(shares) : null, here: near.length >= MIN};
}
