import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {app, clear, good, settle, setup, sh, tempDir, until} from './mac-hub-helfer.mjs';
import {openStore} from '../hub/lib/store.mjs';
import {createServer, manyKey} from '../hub/server.mjs';
import {someTests} from '../hub/lib/care.mjs';
import {readExtras} from '../hub/lib/order.mjs';

const GB = 2 ** 30, space = free => async () => ({bavail: free * GB, bsize: 1, blocks: 500 * GB});
async function serve(t, hub) {
  const server = createServer({hub, telegram: {ready: () => false, restart() {}}, port: 0}); await new Promise(r => server.listen(0, '127.0.0.1', r)); t.after(() => server.close()); const base = `http://127.0.0.1:${server.address().port}`;
  const login = await fetch(`${base}/api/login`, {method: 'POST', headers: {origin: base}, body: JSON.stringify({token: hub.config.token})}), cookie = login.headers.get('set-cookie').split(';')[0];
  return {base, cookie, call: async (method, url, body) => { const r = await fetch(`${base}/api/${url}`, {method, headers: {cookie, origin: base}, body: body && JSON.stringify(body)}); return {status: r.status, data: await r.json()}; }};
}

test('Reihenfolge: wie gezogen, auch gegen «Dringend», und nur bei wartenden', async t => {
  const seen = [], {hub, p} = await setup(t, async (id, o) => { const w = o.prompt.match(/AUFTRAG:\n(\w+)/)?.[1]; if (w && seen.at(-1) !== w) seen.push(w); return good(id, o); }); await hub.pauseAll(true);
  const [a, b, c, d] = await Promise.all(['eins', 'zwei', 'drei', 'vier'].map((text, i) => hub.addTask({text, project: p.id, high: i === 3})));
  await hub.reorder([c.id, a.id, d.id, b.id]); assert.equal(d.high, false); await assert.rejects(hub.reorder([a.id, a.id]), /Ungültig/);
  await hub.pauseAll(false); for (const x of [a, b, c, d]) await settle(hub, x.id, 'freigabe'); assert.deepEqual([...new Set(seen)], ['drei', 'eins', 'vier', 'zwei']); await assert.rejects(hub.reorder([a.id, b.id]), /Inzwischen/);
});

test('Nach einem anderen: baut auf dessen Stand auf, wartet nie im Kreis', async t => {
  const {hub, p} = await setup(t, good); await hub.pauseAll(true);
  const a = await hub.order({text: 'Grund', project: p.id, kind: 'build', labels: ['Shop', 'Shop', ' '], checklist: ['Knopf ist rot', ''], due: '2030-01-02'}), b = await hub.order({text: 'Darauf', project: p.id, kind: 'build', after: a.id});
  assert.deepEqual([a.labels, a.checklist, a.due], [['Shop'], [{text: 'Knopf ist rot', done: false}], '2030-01-02']); assert.equal(b.after, a.id);
  await assert.rejects(hub.arrange(a.id, {after: b.id}), /aufeinander/); await assert.rejects(hub.arrange(a.id, {due: 'morgen'}), /Termin/);
  await hub.arrange(b.id, {after: null}); assert.equal(b.after, null); await hub.arrange(b.id, {after: a.id}); await hub.pauseAll(false);
  await settle(hub, b.id, 'freigabe'); assert.ok(b.base.startsWith(a.commit)); await assert.rejects(hub.arrange(b.id, {after: null}), /begonnen/);
  const r = await hub.order({text: 'Frage', project: p.id, kind: 'research'}); await settle(hub, r.id, 'fertig'); const c = await hub.order({text: 'Danach', project: p.id, kind: 'build', after: r.id}); assert.deepEqual([c.after, c.inputs], [null, [r.id]]); await settle(hub, c.id, 'freigabe');
});

test('Checkliste geht mit und zwei Projekte arbeiten nacheinander', async t => {
  const prompts = [], {hub, p, dir} = await setup(t, async (id, o) => { prompts.push(o.prompt); return good(id, o); }), q = await hub.addProject({path: app(dir, 'server')});
  const first = await hub.order({text: 'Feld Alter', project: p.id, second: q.id, kind: 'build', checklist: ['Alter ab 13']}), second = hub.state.tasks.find(t => t.project === q.id); await settle(hub, second.id, 'freigabe');
  assert.equal(first.status, 'freigabe'); assert.equal(second.waitsFor, first.id); assert.ok(prompts.some(x => x.includes('CHECKLISTE') && x.includes('Alter ab 13')));
  assert.ok(prompts.some(x => x.includes('ERGEBNISSE DAVOR') && x.includes('ÄNDERUNGEN') && x.includes('«server»'))); await assert.rejects(hub.order({text: 'x', project: p.id, second: p.id, kind: 'build'}), /verschiedene/);
});

test('Mehrere freigeben: nur Getestetes, der Rest bleibt mit Grund', async t => {
  const {hub, p} = await setup(t, good, {files: {'a.js': 'export const a = 1;\n', 'ok.sh': 'exit 0\n'}}); await hub.updateProject(p.id, {test: 'sh ok.sh'}); const a = await hub.addTask({text: 'A', project: p.id}); await settle(hub, a.id, 'freigabe'); await hub.updateProject(p.id, {test: ''}); const b = await hub.addTask({text: 'B', project: p.id}); await settle(hub, b.id, 'freigabe');
  const {call} = await serve(t, hub), r = await call('POST', 'tasks/approve', {items: [a, b].map(({id, commit}) => ({id, commit}))}); assert.deepEqual(r.data.done, [a.id]); assert.match(r.data.open[0].why, /Nicht getestet/); assert.equal(a.status, 'fertig'); assert.equal(b.status, 'freigabe');
  assert.notEqual(manyKey([{id: 'a', commit: '1'}]), manyKey([{id: 'a', commit: '2'}])); assert.ok(manyKey([a, b]).length <= 80);
});

test('Suche, Archiv, Vorlagen und Termine', async t => {
  let now = new Date(2030, 0, 1, 10); const sent = [], {hub, p, store} = await setup(t, async () => ({ok: true, text: 'Die Anmeldung steht in login.js und prüft das Passwort.'})); hub.now = () => now; hub.notify = async x => { if (x.startsWith('Termin')) sent.push(x); };
  const a = await hub.addTask({text: 'Wo ist das Login?', project: p.id, kind: 'research'}); await settle(hub, a.id, 'fertig'); const hits = hub.findTasks('passwort LOGIN'); assert.equal(hits.length, 1); assert.match(hits[0].text, /Passwort/); assert.equal(hub.findTasks('gibtsnicht').length, 0);
  await hub.archive([a.id]); assert.equal(hub.snapshot().tasks.length, 0); assert.equal(hub.snapshot().archived, 1); assert.equal(hub.archiveList().list[0].id, a.id); assert.equal(hub.findTasks('login')[0].archived, true); await hub.archive([a.id], false); assert.equal(hub.snapshot().tasks.length, 1);
  await hub.pauseAll(true); const b = await hub.order({text: 'Steuer', project: p.id, kind: 'research', due: '2030-01-02'}); await assert.rejects(hub.archive([b.id]), /abgeschlossen/); await hub.daily(); await hub.daily(); assert.equal(sent.length, 1); assert.match(sent[0], /Termin morgen: Steuer/);
  now = new Date(2030, 0, 2, 9, 5); await hub.daily(); now = new Date(2030, 0, 3, 9, 5); await hub.daily(); assert.deepEqual(sent.map(x => x.split(':')[0]), ['Termin morgen', 'Termin heute', 'Termin verpasst']);
  a.updated = now.getTime() - 31 * 86_400_000; await hub.daily(); assert.ok(a.archived);
  const v = await hub.saveOwn({name: 'Prüfen', text: 'Prüfe alles', kind: 'research', checklist: [{text: 'x', done: true}]}); await hub.saveOwn({name: 'prüfen', text: 'Neu', kind: 'research'}); assert.equal(hub.snapshot().templates.length, 1); assert.equal(hub.snapshot().templates[0].text, 'Neu'); await assert.rejects(hub.saveOwn({name: 'x', text: 'y', kind: 'nix'}), /Art/); await hub.removeOwn(v.id); assert.equal(hub.ownTemplates().length, 0);
  assert.deepEqual(readExtras({labels: 5, checklist: 'x'}), {labels: [], checklist: []}); await store.saveState();
});

test('Betroffene Tests zuerst: rot spart den grossen Lauf, grün ersetzt ihn nicht', async t => {
  const context = process.env.NODE_TEST_CONTEXT; delete process.env.NODE_TEST_CONTEXT; t.after(() => { if (context) process.env.NODE_TEST_CONTEXT = context; }); // sonst überspringt ein node --test im Projekt seine Dateien
  assert.equal(someTests('node --test'), 'node --test {dateien}'); assert.equal(someTests('npx vitest run'), 'npx vitest run {dateien}'); assert.equal(someTests('python -m pytest -q'), 'python -m pytest {dateien}'); for (const x of ['make test', 'node --test && rm x', 'cargo test']) assert.equal(someTests(x), null);
  const t1 = (mod, want) => `import test from 'node:test';import assert from 'node:assert/strict';import {x} from '../${mod}.mjs';test('t',()=>assert.equal(x,${want}));\n`; let turn = 0; const runs = [];
  const {hub, p} = await setup(t, async (id, o) => { if (o.write) writeFileSync(path.join(o.cwd, 'preis.mjs'), `export const x = ${turn++ ? 2 : 9};\n`); return good(id, {...o, write: false}); }, {files: {'preis.mjs': 'export const x = 1;\n', 'andere.mjs': 'export const x = 1;\n', 'tests/preis.test.mjs': t1('preis', 2), 'tests/andere.test.mjs': t1('andere', 1)}});
  await hub.updateProject(p.id, {test: 'node --test'}); const shell = hub.shell.bind(hub); hub.shell = (c, ...rest) => { runs.push(c); return shell(c, ...rest); }; const a = await hub.addTask({text: 'Preis', project: p.id}); await settle(hub, a.id, 'freigabe');
  assert.deepEqual(runs, ['node --test tests/preis.test.mjs', 'node --test tests/preis.test.mjs', 'node --test']); assert.equal(a.tested, true);
});

test('Pakete: einmal laden, danach kopieren, andere Sperrdatei lädt neu', async t => {
  const {hub, p, root, store} = await setup(t, good, {files: {'package.json': '{"name":"x"}', 'package-lock.json': '{"v":1}', '.gitignore': 'node_modules\n'}}); let loads = 0; await hub.updateProject(p.id, {setup: 'npm ci'}); hub.readDisk = space(100);
  hub.shell = async (c, task) => { loads++; mkdirSync(path.join(task.worktree, 'node_modules/a'), {recursive: true}); writeFileSync(path.join(task.worktree, 'node_modules/a/i.js'), 'eins'); return {code: 0, out: ''}; };
  const one = await hub.addTask({text: 'A', project: p.id}); await settle(hub, one.id, 'freigabe'); const two = await hub.addTask({text: 'B', project: p.id}); await settle(hub, two.id, 'freigabe'); assert.equal(loads, 1); const copy = path.join(two.worktree, 'node_modules/a/i.js'); assert.equal(readFileSync(copy, 'utf8'), 'eins');
  writeFileSync(copy, 'böse'); const three = await hub.addTask({text: 'C', project: p.id}); await settle(hub, three.id, 'freigabe'); assert.equal(readFileSync(path.join(three.worktree, 'node_modules/a/i.js'), 'utf8'), 'eins');
  writeFileSync(path.join(root, 'package-lock.json'), '{"v":2}'); sh(root, 'commit', '-qam', 'neu'); const four = await hub.addTask({text: 'D', project: p.id}); await settle(hub, four.id, 'freigabe'); assert.equal(loads, 2); assert.equal(readdirSync(path.join(store.home, 'pakete', p.id)).length, 1);
  writeFileSync(path.join(root, 'package.json'), '{"name":"x","scripts":{"postinstall":"node bau.js"}}'); sh(root, 'commit', '-qam', 'skript'); for (const text of ['E', 'F']) await settle(hub, (await hub.addTask({text, project: p.id})).id, 'freigabe'); assert.equal(loads, 4);
});

test('Speicher: warnt einmal, hält bei vollem Rechner an und räumt nur Verwaistes weg', async t => {
  const sent = [], {hub, p, store} = await setup(t, good); hub.notify = async x => { sent.push(x); }; const low = async n => { hub.readDisk = space(n); hub.disk = null; await hub.watchDisk(); };
  await low(4); await low(4); assert.equal(sent.length, 1); await low(.5); assert.equal(sent.length, 2); const a = await hub.addTask({text: 'A', project: p.id}); assert.equal(a.status, 'wartet'); assert.match(hub.waitReason(a), /Speicherplatz/); await low(50); hub.tick(); await settle(hub, a.id, 'freigabe');
  const orphan = path.join(store.home, 'worktrees', '0123456789'), shots = path.join(store.home, 'shots', 'abcdef0123'); for (const f of [orphan, shots]) { mkdirSync(f, {recursive: true}); writeFileSync(path.join(f, 'x'), 'x'.repeat(5000)); }
  const v = await hub.clutterView(); assert.equal(v.size, 10_000); const r = await hub.tidy(); assert.equal(r.n, 2); assert.ok(!existsSync(orphan) && !existsSync(shots) && existsSync(path.join(a.worktree, 'a.js')));
});

test('Kaputte Dateien: letzter guter Stand kommt zurück, das Original bleibt', async t => {
  const dir = tempDir('red-heil-'); t.after(() => clear(dir)); const store = await openStore(dir); store.state.projects.push({id: 'aaaaaaaa', name: 'x', path: dir}); store.state.tasks.push({id: 'b'.repeat(10), title: 'gut', text: 'gut', kind: 'build', steps: [], status: 'fertig', out: {}}, {id: 'kaputt'}); await store.saveState(); await store.backup('2030-01-01');
  writeFileSync(path.join(dir, 'state.json'), '{"tasks": [{"id"'); writeFileSync(path.join(dir, 'stats.json'), ''); const again = await openStore(dir);
  assert.equal(again.config.token, store.config.token); assert.equal(again.state.paused, true); assert.deepEqual(again.state.tasks.map(x => x.title), ['gut']); assert.equal(again.healed.length, 3); assert.ok(readdirSync(dir).some(f => f.startsWith('state.json.kaputt'))); assert.ok(readdirSync(dir).some(f => f.startsWith('aussortiert')));
  const empty = tempDir('red-heil-'); t.after(() => clear(empty)); await openStore(empty); writeFileSync(path.join(empty, 'state.json'), '{'); await assert.rejects(openStore(empty), /nicht lesbar/); assert.equal(readFileSync(path.join(empty, 'state.json'), 'utf8'), '{');
});

test('Fehlerbericht nennt keine Namen, Pfade oder Schlüssel. Langsamer Start fällt auf', async t => {
  const {hub, p, root} = await setup(t, good, {config: {remoteHost: 'mein.tailnet.ts.net'}}); await hub.updateProject(p.id, {name: 'Geheimprojekt'}); await hub.pauseAll(true); const a = await hub.addTask({text: 'Kündigung schreiben', project: p.id});
  hub.log('error', `Geheimprojekt: ${root}/a.js, jemand@beispiel.ch, https://mein.tailnet.ts.net/x?y, Kündigung schreiben, ghp_abcdefghij0123456789ABCDEFGHIJ, 192.168.1.20, C:\\Users\\jemand\\x.txt`, a);
  const text = await hub.problemReport('1.0'); for (const bad of ['Geheimprojekt', root, 'beispiel.ch', 'tailnet', 'Kündigung', 'ghp_', '192.168', 'jemand']) assert.ok(!text.includes(bad), `${bad}\n${text}`); assert.match(text, /Stand: 1\.0/);
  for (const ms of [500, 510, 490]) hub.noteStart(ms, 'alt'); hub.noteStart(1500, 'neu'); assert.equal(hub.startSpeed().slower, true); assert.ok(hub.logs.some(l => /langsamer/.test(l.text)));
});

test('1000 Aufträge: Speichern, Suche und Dashboard bleiben flüssig', {timeout: 60_000}, async t => {
  const {hub, p, store} = await setup(t, good); await hub.pauseAll(true); const text = 'Der Bericht mit vielen Wörtern. '.repeat(200);
  for (let i = 0; i < 1000; i++) hub.state.tasks.push({id: i.toString(16).padStart(10, '0'), title: `Auftrag ${i}`, text: `Auftrag ${i}\n${text}`, project: p.id, kind: 'build', night: false, high: false, status: i < 900 ? 'fertig' : 'wartet', after: i > 900 ? (i - 1).toString(16).padStart(10, '0') : null, step: 0, steps: ['setup', 'develop'], skills: [], inputs: [], images: [], out: {develop: text}, skipped: [], notes: [], feedback: [], created: i, updated: i});
  const took = async (what, most, fn) => { const at = performance.now(); await fn(); const ms = performance.now() - at; assert.ok(ms < most, `${what}: ${Math.round(ms)} ms`); };
  await took('Stand', 400, () => hub.snapshot()); await took('Suche', 1000, () => assert.equal(hub.findTasks('auftrag 777').length, 1)); await took('Speichern, 100 Mal gemeldet', 4000, () => Promise.all(Array.from({length: 100}, () => store.saveState())));
  const {base, cookie} = await serve(t, hub), stop = new AbortController(), stream = await fetch(`${base}/api/events`, {headers: {cookie}, signal: stop.signal}); let got = ''; (async () => { for await (const c of stream.body.pipeThrough(new TextDecoderStream())) got += c; })().catch(() => {});
  await until(() => got.includes('event: state') && got.endsWith('\n\n'), 'erster Stand'); got = ''; await hub.archive(['0000000001']); await hub.arrange('0000000384', {labels: ['Neu']}); await until(() => got.includes('"Neu"') && got.endsWith('\n\n'), 'Änderung'); assert.ok(got.length < 20_000, `Zu viel gesendet: ${got.length}`); assert.match(got, /"gone":\["0000000001"\]/); stop.abort();
  const page = await fetch(`${base}/app.js`, {headers: {'accept-encoding': 'gzip'}}); assert.equal(page.headers.get('content-encoding'), 'gzip'); await page.text(); assert.equal((await fetch(`${base}/app.js`, {headers: {'if-none-match': page.headers.get('etag'), 'cache-control': 'no-cache'}})).status, 304);
});
