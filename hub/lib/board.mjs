import {KINDS} from './roles.mjs';
import {ENGINES} from './engines.mjs';

export const PARTS = {ai: 'KI', folder: 'Ordner', skill: 'Skill', app: 'App', note: 'Notiz', when: 'Bedingung', clock: 'Auslöser', image: 'Bild', file: 'Datei', area: 'Bereich'};
/** Was eine Bedingung prüfen kann. `yes` und `no` stehen auf den Linien. */
export const TESTS = {klappt: 'Auftrag geschafft', tests: 'Tests bestanden', text: 'Bericht enthält', frage: 'Eine KI entscheidet'};
export const EVENTS = {zeit: 'Zu einer Uhrzeit', commit: 'Nach einem neuen Commit', freigabe: 'Nach einer Freigabe', issue: 'Neues Issue auf GitHub', pr: 'Neuer Pull Request', rot: 'Tests auf GitHub rot'};
export const COLORS = ['rot', 'gelb', 'gruen', 'blau', 'violett'];
/** Wann eine Schleife aufhört. */
export const UNTIL = ['tests', 'text', 'frage'];
const LIVE = ['wartet', 'laeuft', 'pausiert', 'limit', 'frage'], TEAM = ['build', 'design', 'research', 'video', 'debate', 'image', 'walk', 'script', 'web', 'mail', 'ja', 'tafel'], ONLY = ['research', 'debate', 'image', 'walk', 'script', 'web', 'mail', 'ja'];
/** Diese Karten brauchen keine KI. */
export const BARE = ['script', 'web', 'mail', 'ja', 'tafel'];
const id = v => typeof v === 'string' && /^[0-9a-f]{8}$/.test(v), text = (v, max) => typeof v === 'string' ? v.slice(0, max) : '', pickOf = (v, list, other) => list.includes(v) ? v : other;
const clock = v => /^([01]\d|2[0-3]):[0-5]\d$/.test(v ?? '') ? v : '08:00';
/** An jeder Linie hängt mindestens eine KI. Bereiche verbinden sich nicht. */
export const fits = (a, b) => (a.type === 'ai' || b.type === 'ai') && a.type !== 'area' && b.type !== 'area';

/** Übernimmt nur bekannte Felder. Welcher Auftrag zu einer Karte gehört und wann ein Auslöser zuletzt lief, bestimmt der Server. */
export function cleanBoard(input, old) {
  if (!Array.isArray(input?.nodes) || !Array.isArray(input?.edges) || input.nodes.length > 300 || input.edges.length > 800 || (input.strokes ?? []).length > 600) throw new Error('Das Whiteboard ist zu gross oder nicht lesbar');
  const nodes = new Map(), at = v => Number.isFinite(v) ? Math.round(Math.max(-1e6, Math.min(1e6, v))) : 0, size = (v, min) => Math.max(min, Math.min(6000, at(v)));
  for (const n of input.nodes) {
    if (!id(n?.id) || !Object.hasOwn(PARTS, n.type) || nodes.has(n.id)) throw new Error('Unbekannte Karte');
    const was = old?.nodes.find(o => o.id === n.id && o.type === n.type), base = {id: n.id, type: n.type, x: at(n.x), y: at(n.y), ...(COLORS.includes(n.color) ? {color: n.color} : {})};
    nodes.set(n.id, {...base, ...{
      ai: () => ({engine: Object.hasOwn(ENGINES, n.engine) ? n.engine : 'claude-max', kind: pickOf(n.kind, TEAM, 'build'), text: text(n.text, 8000), auto: n.auto !== false, without: (Array.isArray(n.without) ? n.without : []).filter(x => typeof x === 'string').slice(0, 50).map(x => x.slice(0, 20)), max: Number.isInteger(n.max) ? Math.max(1, Math.min(5, n.max)) : 1, until: pickOf(n.until, UNTIL, 'tests'), goal: text(n.goal, 1000), ...(n.small === true ? {small: true} : {}), ...(n.kind === 'tafel' ? {ref: id(n.ref) ? n.ref : '', ...(was?.inner && was.ref === n.ref ? {inner: was.inner} : {})} : {}), task: was?.task ?? null}),
      note: () => ({text: text(n.text, 4000)}), when: () => ({test: pickOf(n.test, Object.keys(TESTS), 'klappt'), text: text(n.text, 1000)}),
      clock: () => ({on: n.on === true, event: pickOf(n.event, Object.keys(EVENTS), 'zeit'), days: [...new Set(Array.isArray(n.days) ? n.days.filter(d => Number.isInteger(d) && d >= 0 && d <= 6) : [1, 2, 3, 4, 5])].sort(), time: clock(n.time), last: was?.last ?? null, ...(was?.note ? {note: was.note} : {})}),
      image: () => ({ref: /^[0-9a-f]{16}\.(png|jpg|gif|webp)$/.test(n.ref) ? n.ref : '', name: text(n.name, 80)}), file: () => ({name: text(n.name, 80), text: text(n.text, 40_000), ...(/^[0-9a-f]{16}\.pdf$/.test(n.ref) ? {ref: n.ref} : {})}),
      area: () => ({text: text(n.text, 80), w: size(n.w, 160), h: size(n.h, 120)}), folder: () => ({ref: text(n.ref, 20)}), skill: () => ({ref: text(n.ref, 20)}), app: () => ({ref: text(n.ref, 20)}),
    }[n.type]()});
  }
  const edges = [], seen = new Set();
  for (const e of input.edges) {
    const a = nodes.get(e?.from), b = nodes.get(e?.to); if (!a || !b || a === b || !fits(a, b)) continue;
    // Beiwerk zeigt immer auf die KI, egal in welche Richtung gezogen wurde. Eine Bedingung hat genau einen Eingang.
    const [from, to] = a.type === 'ai' && !['ai', 'when'].includes(b.type) ? [b, a] : [a, b]; if (to.type === 'when' && edges.some(x => x.to === to.id)) continue;
    const side = from.type === 'when' ? pickOf(e.side, ['ja', 'nein'], 'ja') : null, key = `${from.id}>${to.id}`; if (!seen.has(key)) { seen.add(key); edges.push({from: from.id, to: to.id, ...(side ? {side} : {})}); }
  }
  const strokes = (input.strokes ?? []).filter(s => id(s?.id) && Array.isArray(s.points) && s.points.length >= 4 && s.points.length <= 1600 && s.points.length % 2 === 0 && s.points.every(Number.isFinite)).map(s => ({id: s.id, color: pickOf(s.color, COLORS, null), w: [3, 7].includes(s.w) ? s.w : 3, points: s.points.map(at)}));
  const board = {nodes: [...nodes.values()], edges, strokes}; order(board); return board;
}
const into = (board, node) => board.edges.filter(e => e.to === node.id).map(e => ({edge: e, node: board.nodes.find(n => n.id === e.from)}));
/** Die KIs direkt davor. Steht eine Bedingung dazwischen, kommt sie mit. */
const parents = (board, node) => into(board, node).flatMap(({edge, node: b}) => b.type === 'ai' ? [{ai: b}] : b.type === 'when' ? into(board, b).filter(x => x.node.type === 'ai').map(x => ({ai: x.node, when: b, side: edge.side})) : []);
/** Reihenfolge der KI-Karten. Ein Kreis hätte keinen Anfang. */
export function order(board) {
  const left = new Set(board.nodes.filter(n => n.type === 'ai')), done = [];
  while (left.size) {
    const next = [...left].filter(n => !parents(board, n).some(b => left.has(b.ai))); if (!next.length) throw new Error('Die Linien bilden einen Kreis. Ein Ablauf braucht einen Anfang');
    for (const n of next) { left.delete(n); done.push(n); }
  }
  return done;
}
/** Welches Projekt für welche KI gilt: der eigene Ordner, sonst der von davor, sonst der Ordner der Tafel. */
export function folders(board, projects) {
  const map = new Map(), home = projects.find(p => p.id === board.project);
  for (const n of order(board)) { const own = into(board, n).find(b => b.node.type === 'folder'), found = own ? projects.find(p => p.id === own.node.ref) : parents(board, n).map(p => map.get(p.ai)).find(Boolean) ?? home; if (found) map.set(n, found); }
  return map;
}
/** Die KIs, die ein Auslöser startet. */
export const targets = (board, clock) => board.edges.filter(e => e.from === clock.id).map(e => board.nodes.find(n => n.id === e.to)).filter(n => n?.type === 'ai');
/** Macht aus Karten und Linien eine Liste von Aufträgen. `start` sind die Karten, ab denen es losgeht, sonst alles. */
export function planBoard(board, {start = null, projects, skills, apps, tasks, engines, pick, check = null, problems = null}) {
  // Beim Probelauf werden alle Mängel gesammelt, sonst hält der erste auf.
  const bad = text => { if (!problems) throw new Error(text); if (!problems.includes(text)) problems.push(text); };
  const all = order(board), wanted = new Set(all), plans = [], from = start === null ? null : [start].flat(), name = n => `«${(n.text.trim().split('\n')[0] || kindLabel(n.kind)).slice(0, 40)}»`;
  if (from) { wanted.clear(); for (const n of all) if (from.includes(n.id) || parents(board, n).some(b => wanted.has(b.ai))) wanted.add(n); }
  const folder = folders(board, projects), base = new Map();
  for (const n of all) {
    const near = into(board, n).map(x => x.node), before = parents(board, n), ais = [...new Set(before.map(b => b.ai))], project = folder.get(n), same = ais.filter(a => folder.get(a) === project);
    base.set(n, same.find(a => !ONLY.includes(a.kind)) ?? same.map(a => base.get(a)).find(Boolean) ?? null);
    if (!wanted.has(n)) continue;
    if (!n.text.trim()) bad({script: 'Bei einem Skript fehlt der Befehl', web: 'Bei einer Web-Anfrage fehlt die Adresse', mail: 'Bei einer E-Mail fehlt der Text', ja: 'Bei «Warte auf mein Ja» fehlt die Frage'}[n.kind] ?? `Bei einer Karte mit ${ENGINES[n.engine].label} fehlt der Auftrag`);
    if (!project) { bad(`${name(n)}: Verbinde die KI mit einem Ordner. Nur dort darf sie arbeiten`); continue; }
    if (!BARE.includes(n.kind) && ENGINES[n.engine].readOnly && n.kind === 'video') bad(`${name(n)}: Videos gehen nur mit Claude oder Codex`);
    if (check && ['web', 'mail'].includes(n.kind) && n.text.trim()) try { check(n); } catch (error) { bad(`${name(n)}: ${error.message}`); }
    if (!BARE.includes(n.kind) && !engines[n.engine].ready) bad(`${name(n)}: ${ENGINES[n.engine].label} ist nicht bereit (${engines[n.engine].note})`);
    for (const b of before) if (b.when && ['text', 'frage'].includes(b.when.test) && !b.when.text.trim()) bad(`${name(n)}: Bei der Bedingung davor fehlt der Text`);
    for (const w of near.filter(b => b.type === 'when')) if (!into(board, w).length) bad(`${name(n)}: Die Bedingung davor braucht eine KI, deren Ergebnis sie prüft`);
    for (const a of [...ais, base.get(n)].filter(Boolean)) if (!wanted.has(a)) { const t = tasks.find(x => x.id === a.task), gated = before.some(b => b.ai === a && b.when); if (!t || !['freigabe', 'fertig', ...(gated ? ['fehler'] : [])].includes(t.status)) bad(`${name(n)} braucht zuerst das Ergebnis von ${name(a)}`); }
    const live = tasks.find(t => t.id === n.task); if (live && !problems && LIVE.includes(live.status)) bad(`${name(n)} läuft schon`);
    const fixed = near.filter(b => b.type === 'skill').map(b => skills.find(s => s.id === b.ref)).filter(Boolean), notes = near.filter(b => b.type === 'note' && b.text.trim()).map(b => b.text.trim()), files = near.filter(b => b.type === 'file' && b.text.trim()).map(b => `DATEI ${b.name}:\n${b.text}`);
    const images = near.filter(b => ['image', 'file'].includes(b.type) && b.ref).map(b => b.ref); if (images.length > 5) bad(`${name(n)}: Höchstens 5 Bilder und PDF pro KI`); if (images.some(x => x.endsWith('.pdf')) && ENGINES[n.engine].readOnly && !BARE.includes(n.kind)) bad(`${name(n)}: ${ENGINES[n.engine].label} kann keine PDF lesen. Nimm Claude oder Codex`);
    const words = [n.text.trim(), notes.length && `INFOS DAZU:\n${notes.join('\n\n')}`].filter(Boolean).join('\n\n'), full = [words, ...files].join('\n\n'), used = near.filter(b => b.type === 'app').map(b => apps.find(a => a.id === b.ref)).filter(Boolean);
    if (full.length > 20_000) bad(`${name(n)}: Auftrag, Notizen und Dateien sind zusammen zu lang (${full.length} von 20 000 Zeichen)`);
    if (used.length && ENGINES[n.engine].readOnly && !ONLY.includes(n.kind)) bad(`${name(n)}: ${ENGINES[n.engine].label} kann Apps nur beim Fragen und Prüfen benutzen, nicht beim Bauen`);
    if (n.max > 1 && n.until !== 'tests' && !n.goal.trim()) bad(`${name(n)}: Bei der Wiederholung fehlt das Ziel`); if (n.max > 1 && n.until === 'tests' && ONLY.includes(n.kind)) bad(`${name(n)}: Diese Karte ändert nichts und testet nicht. Wähle bei der Wiederholung ein anderes Ziel`);
    const auto = n.auto && !BARE.includes(n.kind) ? pick({text: words, kind: n.kind, project, without: [...n.without, ...fixed.map(s => s.id)], max: Math.max(0, 3 - fixed.length)}) : [];
    plans.push({node: n, text: BARE.includes(n.kind) ? n.text.trim() : full, loop: n.max > 1 ? {max: n.max, until: n.until, text: n.goal.trim(), n: 1} : null, kind: n.kind, project: project.id, engine: n.engine, base: base.get(n), inputs: ais, gates: before.filter(b => b.when).map(b => ({ai: b.ai, when: {id: b.when.id, test: b.when.test, text: b.when.text.trim()}, side: b.side})), images, skills: [...fixed.map(({id, name}) => ({id, name})), ...auto], apps: used.map(a => a.id)});
  }
  if (!plans.length && !problems?.length) throw new Error('Füge zuerst eine KI ein');
  return plans;
}
export const kindLabel = kind => kind === 'research' ? 'Fragen und prüfen' : kind === 'tafel' ? 'Andere Tafel' : KINDS[kind].label;

/** Liest einen Ablauf aus der Antwort einer KI und stellt die Karten von links nach rechts auf. */
export function readDraft(answer, newId) {
  let x; try { x = JSON.parse(answer.slice(answer.indexOf('{'), answer.lastIndexOf('}') + 1)); } catch { return null; } if (!Array.isArray(x?.cards) || !Array.isArray(x.lines)) return null;
  const ids = new Map(), nodes = []; for (const c of x.cards.slice(0, 20)) if (['ai', 'when', 'clock', 'note'].includes(c?.type) && c.id !== undefined && !ids.has(String(c.id))) { const id = newId(); ids.set(String(c.id), id); nodes.push({...c, id, on: false, x: 0, y: 0, ...(BARE.includes(c.kind) && c.kind !== 'ja' ? {kind: 'research'} : {})}); }
  const edges = x.lines.slice(0, 60).filter(Array.isArray).map(([a, b, side]) => ({from: ids.get(String(a)), to: ids.get(String(b)), side})).filter(e => e.from && e.to); let board; try { board = cleanBoard({nodes, edges}, null); } catch { return null; } if (!board.nodes.some(n => n.type === 'ai' && n.text.trim())) return null;
  const depth = new Map(); for (const n of order(board)) depth.set(n.id, Math.max(0, ...parents(board, n).map(p => depth.get(p.ai.id) + (p.when ? 2 : 1))));
  for (const n of board.nodes) if (n.type !== 'ai') { const [e] = board.edges.filter(e => n.type === 'when' ? e.to === n.id : e.from === n.id); depth.set(n.id, !e ? 0 : n.type === 'when' ? depth.get(e.from) + 1 : depth.get(e.to) - 1); }
  const low = Math.min(...depth.values()), fill = new Map(); for (const n of board.nodes) { const col = depth.get(n.id) - low, y = fill.get(col) ?? 0; n.x = col * 390; n.y = y; fill.set(col, y + (n.type === 'ai' ? 330 : n.type === 'clock' ? 280 : 210)); }
  const tall = Math.max(...fill.values()); for (const n of board.nodes) n.y = Math.round(n.y + (tall - fill.get(depth.get(n.id) - low)) / 2);
  return {nodes: board.nodes, edges: board.edges};
}
/** Früher gab es nur eine Tafel. */
export function openBoards(raw) {
  if (Array.isArray(raw.boards) && raw.boards.length) return {saved: raw.saved ?? [], boards: raw.boards.map(b => ({strokes: [], project: null, ...b}))};
  return {saved: raw.saved ?? [], boards: [{id: '00000001', name: 'Tafel 1', project: null, rev: raw.rev ?? 0, nodes: raw.nodes ?? [], edges: raw.edges ?? [], strokes: []}]};
}
