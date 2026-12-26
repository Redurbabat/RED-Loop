import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {cleanBoard, openBoards, readDraft} from '../hub/lib/board.mjs';
import {edge, good, node, setup, settle, sh, until} from './mac-hub-helfer.mjs';

const line = (a, b, side) => ({...edge(a, b), ...(side ? {side} : {})}), ai = (id, text, more) => node(id, 'ai', {text, engine: 'claude-max', kind: 'research', ...more});
const says = (table, seen = []) => async (id, o) => { seen.push(o.prompt); for (const [k, v] of table) if (o.prompt.includes(k)) return typeof v === 'function' ? v(id, o) : {ok: true, text: v}; return good(id, o); };

test('Tafel: neue Karten, eine Bedingung hat einen Eingang, Kreise über Bedingungen fallen auf', () => {
  const nodes = [ai('a', 'x', {color: 'rot'}), node('b', 'when', {test: 'quatsch'}), ai('c', 'y', {color: 'url(x)'}), node('d', 'clock', {on: 1, time: '25:00', days: [9, 1, 1], last: 'erfunden'}), node('e', 'area', {w: 5, h: 1e9}), node('f', 'image', {ref: '../../etc'})];
  const b = cleanBoard({nodes, edges: [line('a', 'b'), line('c', 'b'), line('b', 'c', 'nein'), line('c', 'd'), line('a', 'e')], strokes: [{id: '1'.repeat(8), points: [0, 0, 1, 1.4], color: 'rot', w: 99}, {id: 'x', points: [1, 2, 3, 4]}]}, null);
  assert.deepEqual(b.edges, [line('a', 'b'), line('b', 'c', 'nein'), line('d', 'c')]); assert.equal(b.nodes[0].color, 'rot'); assert.equal(b.nodes[2].color, undefined); assert.equal(b.nodes[1].test, 'klappt');
  assert.deepEqual([b.nodes[3].on, b.nodes[3].time, b.nodes[3].days, b.nodes[3].last], [false, '08:00', [1], null]); assert.deepEqual([b.nodes[4].w, b.nodes[4].h], [160, 6000]); assert.equal(b.nodes[5].ref, ''); assert.deepEqual(b.strokes, [{id: '11111111', color: 'rot', w: 3, points: [0, 0, 1, 1]}]);
  assert.throws(() => cleanBoard({nodes, edges: [line('a', 'b'), line('b', 'a')]}, null), /Kreis/); assert.equal(openBoards({rev: 4, nodes: [1], edges: [], saved: []}).boards[0].rev, 4);
});
test('Bedingung: nur der passende Zweig läuft, dahinter geht es wieder zusammen', async t => {
  const seen = [], {hub, p} = await setup(t, says([['Prüfe Farbe', 'Die Farbe ist ROT.']], seen));
  await hub.saveBoard({rev: 0, nodes: [ai('a', 'Prüfe Farbe'), node('b', 'when', {test: 'text', text: 'rot'}), ai('c', 'Weg Ja'), ai('d', 'Weg Nein'), ai('e', 'Danach'), ai('f', 'Nur nach Nein'), node('0', 'folder', {ref: p.id})], edges: [line('0', 'a'), line('a', 'b'), line('b', 'c', 'ja'), line('b', 'd', 'nein'), line('c', 'e'), line('d', 'e'), line('d', 'f')]});
  const {ids} = await hub.runBoard(null), by = x => hub.state.tasks.find(k => k.id === hub.board().nodes.find(n => n.id[0] === x).task); await settle(hub, by('e').id, 'fertig'); assert.equal(ids.length, 5);
  assert.deepEqual(['c', 'd', 'e', 'f'].map(x => by(x).status), ['fertig', 'ausgelassen', 'fertig', 'ausgelassen']); assert.ok(!seen.some(x => x.includes('Weg Nein')));
});
test('Bedingung: scheitert die Arbeit, übernimmt der Nein-Zweig mit dem Fehler', async t => {
  const seen = [], {hub, p} = await setup(t, says([['Baue kaputt', (id, o) => o.prompt.includes('Aufräumen') ? good(id, o) : {ok: false, error: 'Bumm'}]], seen));
  await hub.saveBoard({rev: 0, nodes: [ai('a', 'Baue kaputt', {kind: 'build'}), node('b', 'when', {test: 'klappt'}), ai('c', 'Feiern'), ai('d', 'Aufräumen', {kind: 'build'}), node('0', 'folder', {ref: p.id})], edges: [line('0', 'a'), line('a', 'b'), line('b', 'c'), line('b', 'd', 'nein')]});
  const {ids} = await hub.runBoard(null), [a, c, d] = ids.map(x => hub.task(x)); await settle(hub, d.id, 'freigabe'); assert.equal(a.status, 'fehler'); assert.equal(c.status, 'ausgelassen'); assert.equal(d.after, null); assert.match(seen.find(x => x.includes('Aufräumen')), /FEHLGESCHLAGEN: .*Bumm/);
});
test('Bedingung: eine KI entscheidet genau einmal für beide Zweige', async t => {
  let asked = 0; const {hub, p} = await setup(t, says([['Entscheide eine Frage', () => { asked++; return {ok: true, text: 'Es gibt noch Lücken.\nNEIN'}; }]]));
  await hub.saveBoard({rev: 0, nodes: [ai('a', 'Prüfe'), node('b', 'when', {test: 'frage', text: 'Ist alles gut?'}), ai('c', 'Gut'), ai('d', 'Schlecht'), node('0', 'folder', {ref: p.id})], edges: [line('0', 'a'), line('a', 'b'), line('b', 'c'), line('b', 'd', 'nein')]});
  const {ids} = await hub.runBoard(null); await settle(hub, ids[2], 'fertig'); assert.equal(hub.task(ids[1]).status, 'ausgelassen'); assert.equal(asked, 1);
});
test('Mehrere Tafeln: eigener Stand, Projekt der Tafel gilt ohne Ordner-Karte', async t => {
  const {hub, p} = await setup(t, good); await assert.rejects(hub.removeBoard(hub.board().id), /letzte Tafel/); const {id} = await hub.addBoard({name: '', project: p.id}); assert.equal(hub.board(id).name, p.name);
  await hub.saveBoard({id, rev: 0, nodes: [ai('a', 'Los')], edges: []}); assert.equal(hub.board().nodes.length, 0); const {ids} = await hub.runBoard(null, id); await settle(hub, ids[0], 'fertig'); assert.equal(hub.task(ids[0]).project, p.id);
  assert.deepEqual(hub.readBoard(id).list.map(b => b.name), ['Tafel 1', p.name]); await hub.removeBoard(id); assert.throws(() => hub.board(id), /nicht mehr/);
});
test('Auslöser: Uhrzeit, neuer Commit und Freigabe, ohne Nachholen und ohne Schleife', async t => {
  const {hub, p, root} = await setup(t, good); let now = new Date(2026, 5, 1, 9, 0); hub.now = () => now; const {id} = await hub.addBoard({name: 'Uhr', project: p.id});
  const put = async clock => { const old = hub.board(id).nodes.find(n => n.type === 'ai')?.task; await hub.saveBoard({id, rev: hub.board(id).rev, nodes: [node('a', 'clock', {on: true, days: [0, 1, 2, 3, 4, 5, 6], ...clock}), ai('b', 'Morgenrunde')], edges: [line('a', 'b')]}); return old; }, count = () => hub.state.tasks.length;
  await put({event: 'zeit', time: '08:00'}); await hub.clocks(); assert.equal(count(), 0, 'Heute war es schon zu spät'); now = new Date(2026, 5, 2, 8, 1); await hub.clocks(); await hub.clocks(); assert.equal(count(), 1); await settle(hub, hub.state.tasks[0].id, 'fertig'); assert.ok(hub.state.tasks[0].schedule);
  await put({event: 'commit'}); now = new Date(2026, 5, 2, 9, 0); await hub.clocks(); assert.equal(count(), 1, 'Der erste Blick merkt sich nur den Stand'); writeFileSync(path.join(root, 'b.js'), '1'); sh(root, 'add', '-A'); sh(root, 'commit', '-qm', 'neu'); now = new Date(2026, 5, 2, 9, 2); await hub.clocks(); assert.equal(count(), 2); await settle(hub, hub.state.tasks[1].id, 'fertig');
  await put({event: 'freigabe'}); const own = await hub.addTask({text: 'Etwas', project: p.id, extra: {board: id, noSplit: true}}); await settle(hub, own.id, 'freigabe'); await hub.approve(own.id, own.commit); assert.equal(count(), 3, 'Eigene Aufträge zählen nicht');
  const other = await hub.addTask({text: 'Etwas anderes', project: p.id}); await settle(hub, other.id, 'freigabe'); await hub.approve(other.id, other.commit); await until(() => count() === 5, 'Start nach Freigabe'); await settle(hub, hub.state.tasks.at(-1).id, 'fertig');
});
test('Aus einem Satz wird eine Tafel, geordnet und ohne Start', async t => {
  const {hub, p} = await setup(t, says([['Zeichne daraus einen Ablauf', '```json\n{"cards":[{"id":"u","type":"clock","event":"zeit","time":"07:30","days":[1],"on":true},{"id":1,"type":"ai","engine":"codex","kind":"research","text":"Suche Fehler"},{"id":"w","type":"when","test":"text","text":"Fehler"},{"id":2,"type":"ai","engine":"claude-max","kind":"build","text":"Behebe"},{"id":"x","type":"boese"}],"lines":[["u",1],[1,"w"],["w",2,"ja"]]}\n```']]));
  const d = await hub.draftBoard({text: 'Jeden Montag Fehler suchen und beheben', project: p.id}); assert.deepEqual(d.nodes.map(n => [n.type, n.x]), [['clock', 0], ['ai', 390], ['when', 780], ['ai', 1170]]); assert.equal(d.nodes[0].on, false, 'Einschalten tut der Besitzer'); assert.equal(d.edges[2].side, 'ja'); assert.equal(hub.state.tasks.length, 0);
  assert.equal(readDraft('Gern!', () => 'a'), null);
});
