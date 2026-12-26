import {KINDS} from './roles.mjs';
import {ENGINES} from './engines.mjs';

export const PARTS = {ai: 'KI', folder: 'Ordner', skill: 'Skill', app: 'App', note: 'Notiz'};
const id = v => typeof v === 'string' && /^[0-9a-f]{8}$/.test(v), text = (v, max) => typeof v === 'string' ? v.slice(0, max) : '';
/** Nur KI-Karten verbinden sich untereinander. Alles andere hängt an einer KI. */
export const fits = (a, b) => a.type === 'ai' || b.type === 'ai';

/** Übernimmt nur bekannte Felder. Welcher Auftrag zu einer Karte gehört, bestimmt der Server. */
export function cleanBoard(input, old) {
  if (!Array.isArray(input?.nodes) || !Array.isArray(input?.edges) || input.nodes.length > 200 || input.edges.length > 600) throw new Error('Das Whiteboard ist zu gross oder nicht lesbar');
  const nodes = new Map(), at = v => Number.isFinite(v) ? Math.round(Math.max(-1e6, Math.min(1e6, v))) : 0;
  for (const n of input.nodes) {
    if (!id(n?.id) || !Object.hasOwn(PARTS, n.type) || nodes.has(n.id)) throw new Error('Unbekannte Karte');
    const base = {id: n.id, type: n.type, x: at(n.x), y: at(n.y)};
    nodes.set(n.id, n.type === 'ai' ? {...base, engine: Object.hasOwn(ENGINES, n.engine) ? n.engine : 'claude-max', kind: ['build', 'design', 'research'].includes(n.kind) ? n.kind : 'build', text: text(n.text, 8000), auto: n.auto !== false, without: (Array.isArray(n.without) ? n.without : []).filter(x => typeof x === 'string').slice(0, 50).map(x => x.slice(0, 20)), task: old?.nodes.find(o => o.id === n.id)?.task ?? null}
      : n.type === 'note' ? {...base, text: text(n.text, 4000)} : {...base, ref: text(n.ref, 20)});
  }
  const edges = [], seen = new Set();
  for (const e of input.edges) {
    const a = nodes.get(e?.from), b = nodes.get(e?.to); if (!a || !b || a === b || !fits(a, b)) continue;
    // Beiwerk zeigt immer auf die KI, egal in welche Richtung gezogen wurde.
    const [from, to] = a.type === 'ai' && b.type !== 'ai' ? [b.id, a.id] : [a.id, b.id], key = `${from}>${to}`;
    if (!seen.has(key)) { seen.add(key); edges.push({from, to}); }
  }
  const board = {nodes: [...nodes.values()], edges}; order(board); return board;
}
const before = (board, node) => board.edges.filter(e => e.to === node.id).map(e => board.nodes.find(n => n.id === e.from));
/** Reihenfolge der KI-Karten. Ein Kreis hätte keinen Anfang. */
export function order(board) {
  const left = new Set(board.nodes.filter(n => n.type === 'ai')), done = [];
  while (left.size) {
    const next = [...left].filter(n => !before(board, n).some(b => left.has(b))); if (!next.length) throw new Error('Die Linien bilden einen Kreis. Ein Ablauf braucht einen Anfang');
    for (const n of next) { left.delete(n); done.push(n); }
  }
  return done;
}
/** Macht aus Karten und Linien eine Liste von Aufträgen. `start` ist die Karte, ab der es losgeht, sonst alles. */
export function planBoard(board, {start = null, projects, skills, apps, tasks, engines, pick}) {
  const all = order(board), wanted = new Set(all), plans = [], name = n => `«${(n.text.trim().split('\n')[0] || ENGINES[n.engine].label).slice(0, 40)}»`;
  if (start) { wanted.clear(); for (const n of all) if (n.id === start || before(board, n).some(b => wanted.has(b))) wanted.add(n); }
  const folder = new Map(), base = new Map();
  for (const n of all) {
    const near = before(board, n), ais = near.filter(b => b.type === 'ai'), own = near.find(b => b.type === 'folder');
    const project = own ? projects.find(p => p.id === own.ref) : ais.map(a => folder.get(a)).find(Boolean); if (project) folder.set(n, project);
    const builders = ais.filter(a => a.kind !== 'research' && folder.get(a) === project);
    base.set(n, builders[0] ?? ais.filter(a => folder.get(a) === project).map(a => base.get(a)).find(Boolean) ?? null);
    if (!wanted.has(n)) continue;
    if (!n.text.trim()) throw new Error(`Bei einer Karte mit ${ENGINES[n.engine].label} fehlt der Auftrag`);
    if (!project) throw new Error(`${name(n)}: Verbinde die KI mit einem Ordner. Nur dort darf sie arbeiten`);
    if (ENGINES[n.engine].readOnly && n.kind !== 'research') throw new Error(`${name(n)}: ${ENGINES[n.engine].label} kann keine Dateien ändern. Wähle «Fragen und prüfen»`);
    if (!engines[n.engine].ready) throw new Error(`${name(n)}: ${ENGINES[n.engine].label} ist nicht bereit (${engines[n.engine].note})`);
    for (const a of [...ais, base.get(n)].filter(Boolean)) if (!wanted.has(a)) { const t = tasks.find(x => x.id === a.task); if (!t || !['freigabe', 'fertig'].includes(t.status)) throw new Error(`${name(n)} braucht zuerst das Ergebnis von ${name(a)}`); }
    const live = tasks.find(t => t.id === n.task); if (live && ['wartet', 'laeuft', 'pausiert', 'limit'].includes(live.status)) throw new Error(`${name(n)} läuft schon`);
    const fixed = near.filter(b => b.type === 'skill').map(b => skills.find(s => s.id === b.ref)).filter(Boolean), notes = near.filter(b => b.type === 'note' && b.text.trim()).map(b => b.text.trim());
    const text = [n.text.trim(), notes.length && `INFOS DAZU:\n${notes.join('\n\n')}`].filter(Boolean).join('\n\n'), used = near.filter(b => b.type === 'app').map(b => apps.find(a => a.id === b.ref)).filter(Boolean);
    if (used.length && ENGINES[n.engine].kind !== 'claude') throw new Error(`${name(n)}: Apps gehen im Moment nur mit Claude`);
    const auto = n.auto ? pick({text, kind: n.kind, project, without: [...n.without, ...fixed.map(s => s.id)], max: Math.max(0, 3 - fixed.length)}) : [];
    plans.push({node: n, text, kind: n.kind, project: project.id, engine: n.engine, base: base.get(n), inputs: ais, skills: [...fixed.map(({id, name}) => ({id, name})), ...auto], apps: used.map(a => a.id)});
  }
  if (!plans.length) throw new Error('Füge zuerst eine KI ein');
  return plans;
}
export const kindLabel = kind => kind === 'research' ? 'Fragen und prüfen' : KINDS[kind].label;
