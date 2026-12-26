import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {byWords, CodeSearch, pieces, words} from '../hub/lib/search.mjs';
import {guess} from '../hub/lib/learn.mjs';
import {ROLES} from '../hub/lib/roles.mjs';
import {good, setup, settle, tempDir} from './mac-hub-helfer.mjs';

const git = (dir, ...a) => execFileSync('git', a, {cwd: dir, encoding: 'utf8'}), put = (dir, files, message) => { for (const [f, text] of Object.entries(files)) { mkdirSync(path.dirname(path.join(dir, f)), {recursive: true}); writeFileSync(path.join(dir, f), text); } git(dir, 'add', '-A'); git(dir, 'commit', '-qm', message); };

test('Suche: deutsche Frage findet englischen Code, mit Modell auch nach Bedeutung', async t => {
  assert.deepEqual(words('handleLogin(user)'), ['handle', 'login', 'user']); assert.equal(pieces(Array(100).fill('x').join('\n')).length, 3); assert.equal(pieces('kurz').length, 1);
  const list = [{file: 'src/auth.js', text: 'export function login(user) { return check(user.password) }'}, {file: 'src/farbe.js', text: 'export const color = "red"'}]; assert.equal(byWords(list, 'Wo ist das Anmelden?')[0].p.file, 'src/auth.js');
  const {p} = await setup(t, good); put(p.path, {'src/auth.js': 'export function login(user) {\n  return user.password === "x";\n}\n', 'src/geld.js': 'export const preis = brutto => brutto / 1.081;\n', 'node_modules/x/y.js': 'login'}, 'mehr');
  let asked = 0; const s = new CodeSearch({home: tempDir('red-suche-'), embed: async list => { asked++; return list.map(x => /preis|Steuer/.test(x) ? [1, 0, 0] : [0, 1, 0]); }});
  const a = await s.find(p, 'Anmeldung login'); assert.equal(a.hits[0].file, 'src/auth.js'); assert.equal(a.hits[0].line, 1); assert.equal(a.deep, false); assert.ok(!a.hits.some(h => /node_modules/.test(h.file)));
  await s.learn(p); const b = await s.find(p, 'Steuer'); assert.equal(b.deep, true); assert.equal(b.hits[0].file, 'src/geld.js'); const before = asked; await s.learn(p); assert.equal(asked, before);
});
test('Schuldiger Commit wird durch Halbieren gefunden', async t => {
  const {hub, p} = await setup(t, good); await hub.updateProject(p.id, {test: 'grep -q gut wert.txt'}); for (let i = 0; i < 20; i++) put(p.path, {'wert.txt': i < 13 ? 'gut' : 'kaputt', 'n.txt': String(i)}, `Schritt ${i}`);
  const {id} = await hub.addTask({project: p.id, kind: 'bisect'}), a = await settle(hub, id, 'fertig'); assert.match(a.out.research, /\*\*Schritt 13\*\*/); assert.ok(Number(a.out.research.match(/Geprüft: (\d+)/)[1]) <= 9); assert.equal(git(p.path, 'status', '--porcelain'), '');
  put(p.path, {'wert.txt': 'gut'}, 'repariert'); const b = await hub.addTask({project: p.id, kind: 'bisect'}); assert.match((await settle(hub, b.id, 'fertig')).out.research, /gerade grün/);
});
test('Fehlende Tests: nur Testdateien, und eingebaute Fehler werden bemerkt', async t => {
  let round = 0; const {hub, p} = await setup(t, async (id, o) => {
    if (/Lücken/.test(o.prompt) && !o.write) return {ok: true, text: 'Teste mehr() in rechnen.mjs'}; if (!o.write) return good(id, o); round++;
    mkdirSync(path.join(o.cwd, 'test'), {recursive: true}); writeFileSync(path.join(o.cwd, 'test', 'rechnen.test.mjs'), "import {mehr} from '../rechnen.mjs';\nimport test from 'node:test';\nimport assert from 'node:assert/strict';\ntest('mehr', () => assert.equal(mehr(2, 3), 5));\n"); writeFileSync(path.join(o.cwd, 'rechnen.mjs'), round === 1 ? 'export const mehr = () => 5;\n' : 'export const mehr = (a, b) => a + b;\n'); return {ok: true, text: 'Tests'};
  }); put(p.path, {'rechnen.mjs': 'export const mehr = (a, b) => a + b;\n'}, 'rechnen'); await hub.updateProject(p.id, {test: 'env -u NODE_TEST_CONTEXT node --test test/*.mjs'});
  const {id} = await hub.addTask({project: p.id, kind: 'cover'}), a = await settle(hub, id, 'freigabe'); assert.equal(round, 2); assert.equal(a.tested, true); assert.match(a.notes.join(), /1 von 1 absichtlich/); assert.match(a.out.stat, /1 file/);
});
test('Stil lernen und mitgeben', async t => {
  const seen = []; const {hub, p} = await setup(t, async (id, o) => { seen.push(o.prompt); return /deinen Stil|seinen Stil/.test(o.prompt) ? {ok: true, text: '- Namen auf Deutsch'} : good(id, o); });
  await hub.addTask({project: p.id, kind: 'style'}).then(({id}) => settle(hub, id, 'fehler')); for (let i = 0; i < 4; i++) put(p.path, {[`s${i}.js`]: `export const wert${i} = eingabe => {\n${'  // rechnet den Wert aus\n'.repeat(5)}  return eingabe * ${i};\n};\n`}, `Wert ${i}`);
  const {id} = await hub.addTask({project: p.id, kind: 'style'}); await settle(hub, id, 'fertig'); assert.match(seen.at(-1), /wert3/); assert.equal(hub.project(p.id).style.text, '- Namen auf Deutsch');
  const b = await hub.addTask({text: 'Bauen', project: p.id}); await settle(hub, b.id, 'freigabe'); assert.ok(seen.some(x => /STIL DES BESITZERS/.test(x) && /Programmierer/.test(x))); await hub.updateProject(p.id, {style: ''}); assert.equal(hub.project(p.id).style, null);
});
test('Eigene Rolle prüft mit, verlangt eine Korrektur und lässt sich löschen', async t => {
  let first = true; const {hub, p} = await setup(t, async (id, o) => { if (/«Datenschutz»/.test(o.prompt)) { const bad = first; first = false; return {ok: true, text: bad ? 'E-Mail im Log\nBEFUND: FEHLER' : 'BEFUND: OK'}; } return good(id, o); });
  await assert.rejects(hub.saveRole({label: 'x', prompt: 'kurz', engine: 'codex', kinds: ['build']}), /beschreiben/); await assert.rejects(hub.saveRole({label: 'x', prompt: 'lang genug hier', engine: 'constructor', kinds: ['build']}), /KI wählen/);
  const r = await hub.saveRole({label: 'Datenschutz', prompt: 'Achte auf persönliche Daten im Log.', engine: 'claude-max', kinds: ['build']}), {id} = await hub.addTask({text: 'Bauen', project: p.id}), a = await settle(hub, id, 'freigabe'); assert.ok(a.steps.includes(r.id) && a.steps.includes('fix')); assert.match(a.out[r.id], /BEFUND: FEHLER/);
  const d = await hub.addTask({text: 'Schön', project: p.id, kind: 'design'}); assert.ok(!d.steps.includes(r.id)); await settle(hub, d.id, 'freigabe'); await hub.dropRole(r.id); assert.equal(ROLES[r.id].gone, true); assert.ok(!(await hub.addTask({text: 'Neu', project: p.id})).steps.includes(r.id));
});
test('Grosser Umbau: zwei Teile pro Nacht', async t => {
  const {hub, p} = await setup(t, async (id, o) => /teile dieses grosse Ziel/.test(o.prompt) ? {ok: true, text: JSON.stringify([1, 2, 3].map(n => ({text: `Teil ${n}`, kind: 'build'})))} : good(id, o)); const {id} = await hub.addTask({text: 'Umbau', project: p.id, kind: 'goal'}), a = await settle(hub, id, 'freigabe'); hub.now = () => new Date(2026, 5, 30, 12); await hub.pauseAll(true); await hub.acceptGoal(id, a.proposal, {pace: 2}); const parts = hub.state.tasks.slice(-3);
  assert.deepEqual(parts.map(x => x.day), ['2026-06-30', '2026-06-30', '2026-07-01']); assert.ok(parts.every(x => x.night)); hub.state.paused = false; assert.match(hub.waitReason(parts[2]), /Ab 1\. Juli/); assert.doesNotMatch(hub.waitReason(parts[0]) ?? '', /Ab/); hub.state.paused = true;
});
test('Schätzung aus einzelnen Schritten, solange es zu wenige gleiche Aufträge gibt', () => {
  const done = ['plan', 'develop', 'test'].flatMap(step => [1, 2, 3].map(n => ({step, ms: n * 1000, result: 'ok'}))); assert.deepEqual(guess([], {kind: 'build', project: 'a', engine: 'x', steps: ['plan', 'develop', 'test'], done}), {n: 0, ms: 6000, rough: true}); assert.deepEqual(guess([], {kind: 'build', project: 'a', engine: 'x', steps: ['plan', 'x', 'y'], done}), {n: 0});
});
