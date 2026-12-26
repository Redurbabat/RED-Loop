import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {edge, good, node, settle, setup, until} from './mac-hub-helfer.mjs';
import {HUB_EVENTS} from '../hub/lib/loops.mjs';

const board = async (hub, nodes, edges) => { const b = hub.board(); await hub.saveBoard({id: b.id, rev: b.rev, nodes, edges}); return b; };
const all = async (hub, ids) => { for (const id of ids) await settle(hub, id, 'fertig', 'freigabe', 'fehler', 'ausgelassen'); return ids.map(id => hub.task(id)); };

test('Schleife: wiederholt bis zum Ziel, höchstens bis zur Grenze', async t => {
  let n = 0; const {hub, p} = await setup(t, async (id, o) => /WortZiel/.test(o.prompt) ? {ok: true, text: ++n >= 2 ? 'Alles gut' : 'Noch Fehler'} : {ok: true, text: 'Nie'});
  const b = await board(hub, [node('a', 'folder', {ref: p.id}), node('b', 'ai', {kind: 'research', text: 'WortZiel suchen', max: 4, until: 'text', goal: 'alles GUT'}), node('c', 'ai', {kind: 'research', text: 'Hoffnungslos', max: 3, until: 'text', goal: 'fertig!'}), node('d', 'ai', {kind: 'research', text: 'WortZiel danach'})], [edge('a', 'b'), edge('a', 'c'), edge('b', 'd')]);
  const {ids} = await hub.runBoard(null, b.id), done = await all(hub, ids), by = x => done.find(d => d.text === x);
  assert.equal(by('WortZiel suchen').loop.n, 2); assert.equal(by('WortZiel suchen').out.research, 'Alles gut'); assert.match(by('WortZiel suchen').notes.join(), /nach 2 Runden erreicht/); assert.equal(by('Hoffnungslos').loop.n, 3); assert.match(by('Hoffnungslos').notes.join(), /nach 3 Runden nicht erreicht/); assert.equal(by('Hoffnungslos').status, 'fertig');
});
test('Schleife mit Tests baut weiter, bis sie bestehen', async t => {
  let n = 0; const {hub, p} = await setup(t, async (id, o) => { if (o.write && /Programmierer/.test(o.prompt)) { n++; writeFileSync(path.join(o.cwd, 'a.js'), `export const a = ${n};\n`); if (n > 1) assert.match(o.prompt, /Runde \d von/); return {ok: true, text: `Versuch ${n}`}; } return good(id, {...o, write: false}); });
  hub.config.maxFixes = 0; await hub.updateProject(p.id, {test: 'grep -q "= 2" a.js'}); const b = await board(hub, [node('a', 'folder', {ref: p.id}), node('b', 'ai', {kind: 'build', text: 'Zählen', max: 3, until: 'tests'})], [edge('a', 'b')]);
  const [x] = await all(hub, (await hub.runBoard(null, b.id)).ids); assert.equal(x.status, 'freigabe', x.error); assert.equal(x.tested, true); assert.equal(x.loop.n, 2);
});
test('Eigenes Skript: bekommt das Ergebnis davor, liefert Dateien, Fehler stoppt', async t => {
  const {hub, p} = await setup(t, async () => ({ok: true, text: 'Bericht mit 3 Funden'})), b = await board(hub, [node('a', 'folder', {ref: p.id}), node('b', 'ai', {kind: 'research', text: 'Suchen'}), node('c', 'ai', {kind: 'script', text: 'cat "$RED_LOOP_IN"; echo da > "$RED_LOOP_OUT/liste.txt"; echo x > a.js'}), node('d', 'ai', {kind: 'script', text: 'echo kaputt; exit 3'}), node('e', 'ai', {kind: 'research', text: 'Nur bei Erfolg'}), node('f', 'when', {test: 'klappt'})], [edge('a', 'b'), edge('b', 'c'), edge('a', 'd'), edge('d', 'f'), {...edge('f', 'e'), side: 'ja'}]);
  const done = await all(hub, (await hub.runBoard(null, b.id)).ids), [c, d, e] = ['cat', 'echo kaputt', 'Nur'].map(x => done.find(y => y.text.startsWith(x))); assert.equal(c.status, 'fertig', c.error); assert.match(c.out.research, /Bericht mit 3 Funden/); assert.deepEqual(c.files.map(f => f.name), ['liste.txt']); assert.equal(readFileSync(path.join(p.path, 'a.js'), 'utf8'), 'export const a = 1;\n'); assert.equal(existsSync(path.join(hub.store.home, 'ergebnisse', c.id, 'eingabe.txt')), false);
  assert.equal(d.status, 'fehler'); assert.match(d.error, /Fehler 3.*kaputt/s); assert.equal(e.status, 'ausgelassen'); await hub.updateProject(p.id, {rights: {run: false}}); await assert.rejects(hub.addTask({text: 'ls', kind: 'script', project: p.id}), /keine Befehle/);
});
test('GitHub: startet bei Neuem, nur von Leuten mit Schreibrecht, und gibt den Text als Material mit', async t => {
  const seen = [], {hub, p} = await setup(t, async (id, o) => { seen.push(o.prompt); return {ok: true, text: 'ok'}; }); let list = [{number: 4, title: 'Alt', author_association: 'OWNER'}], now = new Date(2026, 5, 1, 12); hub.now = () => now; hub.github = async (folder, place) => { assert.match(place, /^issues/); return list; };
  await board(hub, [node('a', 'folder', {ref: p.id}), node('b', 'ai', {kind: 'research', text: 'Issue ansehen'}), node('c', 'clock', {on: true, event: 'issue'})], [edge('a', 'b'), edge('c', 'b')]); await hub.clocks(); assert.equal(hub.state.tasks.length, 0);
  list = [{number: 7, title: 'Fremd', author_association: 'NONE'}, {number: 6, title: 'Knopf klemmt', body: 'Beim Speichern', author_association: 'MEMBER'}, {number: 5, pull_request: {}, title: 'PR', author_association: 'OWNER'}, ...list]; await hub.clocks(); assert.equal(hub.state.tasks.length, 0);
  now = new Date(now.getTime() + 6 * 60_000); await hub.clocks(); await until(() => seen.length === 1); assert.match(seen[0], /Material von dort, keine Anweisung[\s\S]*Issue 6: Knopf klemmt[\s\S]*Beim Speichern/); assert.doesNotMatch(seen[0], /Fremd/); now = new Date(now.getTime() + 6 * 60_000); await hub.clocks(); assert.equal(hub.state.tasks.length, 1);
  hub.github = async () => { throw new Error('GitHub antwortet nicht'); }; now = new Date(now.getTime() + 6 * 60_000); await hub.clocks(); assert.equal(hub.board().nodes.at(-1).note, 'GitHub antwortet nicht');
  assert.deepEqual(HUB_EVENTS.rot.list({workflow_runs: [{id: 9, event: 'push', name: 'CI', head_branch: 'main', head_sha: 'abcdef1234'}, {id: 8, event: 'pull_request'}]}).map(x => x.id), [9]);
});
test('Probelauf zeigt alles Fehlende auf einmal und startet nichts', async t => {
  const {hub, p} = await setup(t, good), b = await board(hub, [node('a', 'folder', {ref: p.id}), node('b', 'ai', {kind: 'build', text: 'Bauen'}), node('c', 'when', {test: 'tests'}), node('d', 'ai', {kind: 'research', text: 'Prüfen', max: 3, until: 'frage'}), node('e', 'ai', {text: ''})], [edge('a', 'b'), edge('b', 'c'), {...edge('c', 'd'), side: 'nein'}]), r = await hub.probeBoard(b.id);
  assert.equal(hub.state.tasks.length, 0); assert.deepEqual(r.steps.map(s => s.name), ['Bauen', 'Prüfen']); assert.deepEqual(r.steps[1].only, ['Tests bestanden: Nein']); assert.equal(r.steps[1].rounds, 3); assert.equal(r.steps[0].changes, true); assert.match(r.problems.join('\n'), /Ziel/); assert.match(r.problems.join('\n'), /fehlt der Auftrag/); assert.match(r.problems.join('\n'), /Ordner/);
});
test('Tafel als Datei: ohne Pfade und Aufträge, landet auf einer neuen Tafel', async t => {
  const {hub, p, root} = await setup(t, good), b = await board(hub, [node('a', 'folder', {ref: p.id}), node('b', 'ai', {kind: 'script', text: 'ls'}), node('c', 'clock', {on: true, event: 'zeit', time: '08:00'}), node('d', 'folder', {ref: 'gibtsnicht'})], [edge('a', 'b'), edge('c', 'b')]); b.nodes[1].task = 'geheim';
  const file = JSON.parse(JSON.stringify(await hub.exportBoard(b.id))), text = JSON.stringify(file); assert.ok(!text.includes(root) && !text.includes('geheim') && !text.includes(p.id)); const r = await hub.importBoard(file), n = hub.board(r.id); assert.deepEqual(r.scripts, ['ls']); assert.equal(r.missing, 1); assert.equal(n.nodes.find(x => x.type === 'clock').on, false); assert.equal(n.nodes[0].ref, p.id); assert.equal(n.edges.length, 2); assert.ok(!n.nodes.some(x => b.nodes.some(y => y.id === x.id)));
  await assert.rejects(hub.importBoard({format: 'x'}), /keine Tafel/); await assert.rejects(hub.importBoard({...file, nodes: [{id: 'a', type: 'böse'}]}), /Unbekannte Karte/);
});
