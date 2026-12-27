import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import http from 'node:http';
import {readFileSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {createServer} from '../hub/server.mjs';
import {cards, magic} from '../hub/lib/partner.mjs';
import {ollamaAt, probe, runEngine} from '../hub/lib/engines.mjs';
import {writePng} from '../hub/lib/pixels.mjs';
import {good, settle, setup, sh, until} from './mac-hub-helfer.mjs';

const PNG = writePng({width: 2, height: 2, data: Buffer.alloc(16, 200)});
const serve = async (t, hub) => { const s = createServer({hub, telegram: {ready: () => false, restart() {}}, port: 0}); await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => { s.closeAllConnections(); s.close(); }); return hub.ownUrl = `http://127.0.0.1:${s.address().port}`; };
/** Zwei Rechner mit Kopien desselben Projekts. */
async function pair(t, engineA = good, engineB = good) {
  const a = await setup(t, engineA), b = await setup(t, engineB); execFileSync('git', ['-c', 'core.autocrlf=false', 'clone', '-q', a.root, path.join(b.dir, 'kopie')]); for (const [k, v] of [['user.name', 'T'], ['user.email', 't@example.invalid'], ['core.autocrlf', 'false']]) sh(path.join(b.dir, 'kopie'), 'config', k, v);
  await b.hub.removeProject(b.p.id); b.p = await b.hub.addProject({path: path.join(b.dir, 'kopie')}); a.url = await serve(t, a.hub); b.url = await serve(t, b.hub); return {a, b};
}
const join = async ({a, b}) => { const {code} = b.hub.partnerCode(); await a.hub.partnerJoin({url: b.url, code}); };

test('Verbinden: nur mit frischem Code, danach kennen sich beide, Schlüssel bleiben verborgen', async t => {
  const {a, b} = await pair(t); await assert.rejects(a.hub.partnerJoin({url: b.url, code: 'AAAA-AAAA'}), /Kein offener Code/); const {code} = b.hub.partnerCode(); for (let i = 0; i < 5; i++) await assert.rejects(a.hub.partnerJoin({url: b.url, code: 'AAAA-AAAA'}), /stimmt nicht/); await assert.rejects(a.hub.partnerJoin({url: b.url, code}), /Kein offener Code/);
  await join({a, b}); assert.equal(a.hub.partnerView().online, true); assert.equal(b.hub.config.partner.url, a.url); await b.hub.watchPartner(true); assert.equal(b.hub.partnerView().online, true); const text = JSON.stringify(a.hub.snapshot()); assert.ok(!text.includes(a.hub.config.partner.key) && !text.includes(a.hub.config.partner.accept));
  assert.equal((await fetch(`${b.url}/partner/stand`)).status, 401); assert.equal((await fetch(`${b.url}/partner/stand`, {headers: {authorization: `Bearer ${a.hub.config.partner.key}`, origin: 'https://boese.example'}})).status, 401);
  await b.hub.partnerDrop(); await a.hub.watchPartner(true); assert.match(a.hub.partnerView().error, /neu verbinden/); await assert.rejects(a.hub.partnerJoin({url: 'http://example.com', code: 'x'}), /https/);
});
test('Aufwecken: Kennung merken, richtiges Paket, erst nach dem ersten Verbinden', async t => {
  const nets = {lo: [{family: 'IPv4', internal: true, mac: '00:00:00:00:00:00', address: '127.0.0.1', netmask: '255.0.0.0'}], lan: [{family: 'IPv4', internal: false, mac: 'AA:BB:CC:00:11:22', address: '192.168.1.40', netmask: '255.255.255.0'}, {family: 'IPv6', internal: false, mac: 'aa:bb:cc:00:11:22', address: 'fe80::1', netmask: 'ffff::'}], tun: [{family: 'IPv4', internal: false, mac: '00:00:00:00:00:00', address: '100.64.0.1', netmask: '255.255.255.255'}]};
  assert.deepEqual(cards(nets), [{mac: 'aa:bb:cc:00:11:22', all: '192.168.1.255'}]); const m = magic('aa:bb:cc:00:11:22'); assert.equal(m.length, 102); assert.equal(m.subarray(0, 12).toString('hex'), 'ffffffffffffaabbcc001122');
  const {a, b} = await pair(t); await assert.rejects(a.hub.partnerWake(), /Kein zweiter/); const stand = b.hub.partnerStand.bind(b.hub); b.hub.partnerStand = async () => ({...await stand(), macs: ['aa:bb:cc:00:11:22', 'quatsch']}); await join({a, b}); assert.deepEqual(a.hub.config.partner.macs, ['aa:bb:cc:00:11:22']); assert.equal(a.hub.partnerView().wake, true); assert.ok(!('macs' in a.hub.partnerView().stand));
  const sent = []; a.hub.sendWake = async (p, to) => { sent.push([p.length, to[0]]); }; await a.hub.partnerWake(); assert.deepEqual(sent, [[1, '255.255.255.255']]); a.hub.config.partner.macs = []; await assert.rejects(a.hub.partnerWake(), /einmal verbunden/);
});
test('Auftrag schicken: der genaue Stand reist mit, auch wenn er nur hier liegt', async t => {
  const {a, b} = await pair(t); await join({a, b}); writeFileSync(path.join(a.root, 'neu.txt'), 'nur auf A\n'); sh(a.root, 'add', '-A'); sh(a.root, 'commit', '-qm', 'Neu');
  const {id} = await a.hub.partnerSend({project: a.p.id, text: 'Bauen', kind: 'build'}), x = await settle(b.hub, id, 'freigabe'); assert.equal(readFileSync(path.join(x.worktree, 'neu.txt'), 'utf8'), 'nur auf A\n'); assert.equal(sh(b.p.path, 'for-each-ref', 'refs/red-loop'), ''); assert.equal(sh(a.root, 'for-each-ref', 'refs/red-loop'), ''); assert.equal(sh(b.p.path, 'status', '--porcelain'), '');
  await a.hub.watchPartner(true); assert.equal(a.hub.partnerView().stand.tasks[0].label, 'Wartet auf Freigabe'); await assert.rejects(a.hub.partnerSend({project: a.p.id, text: 'x', images: ['a']}), /Bildern/); await assert.rejects(a.hub.partnerCall('auftrag', {root: 'x', commit: 'y'}), /noch nicht/); await assert.rejects(b.hub.partnerTask({root: await a.hub.partnerStand().then(s => s.projects[0].root), kind: 'script', text: 'ls', commit: 'a'.repeat(40)}), /Unbekannte Art/);
});
test('«Wer frei ist» schickt nur, wenn hier voll und drüben frei ist', async t => {
  const {a, b} = await pair(t); await join({a, b}); assert.equal(await a.hub.partnerBetter(a.p.id), false); await a.hub.pauseAll(true); assert.equal(await a.hub.partnerBetter(a.p.id), true); await b.hub.pauseAll(true); await a.hub.watchPartner(true); assert.equal(await a.hub.partnerBetter(a.p.id), false);
});
test('Abgleich: Neueres gewinnt, Befehle und Rechte bleiben für sich', async t => {
  const {a, b} = await pair(t); await a.hub.updateProject(a.p.id, {rules: 'Regel von A', test: 'echo a'}); await b.hub.updateProject(b.p.id, {rules: 'Regel von B', test: 'echo b', rights: {run: false}}); a.hub.config.maxFixes = 1; await join({a, b}); const B = () => b.hub.project(b.p.id), A = () => a.hub.project(a.p.id);
  assert.equal(B().rules, 'Regel von A'); assert.equal(b.hub.config.maxFixes, 1); assert.equal(B().test, 'echo b'); assert.equal(B().rights.run, false); assert.equal(A().test, 'echo a');
  await b.hub.updateProject(b.p.id, {rules: 'Neu von B'}); await a.hub.watchPartner(true); assert.equal(A().rules, 'Neu von B'); await new Promise(r => setTimeout(r, 5)); await a.hub.updateProject(a.p.id, {rules: 'Wieder A'}); await a.hub.watchPartner(true); assert.equal(B().rules, 'Wieder A'); await b.hub.watchPartner(true); assert.equal(A().rules, 'Wieder A');
  const r = await a.hub.saveRole({label: 'Datenschutz', prompt: 'Achte auf persönliche Daten.', engine: 'claude-max', kinds: ['build']}); await a.hub.watchPartner(true); assert.equal(b.hub.config.ownRoles[0].id, r.id); await a.hub.partnerSet({sync: false}); await a.hub.updateProject(a.p.id, {rules: 'Bleibt hier'}); await a.hub.watchPartner(true); assert.equal(B().rules, 'Wieder A');
  await b.hub.syncApply({rollen: {at: Date.now() + 1000, value: {developer: 'ollama', reviewer: 'gibtsnicht'}}, ablauf: {at: Date.now() + 1000, value: {maxFixes: 999, night: 'x'}}}); assert.notEqual(b.hub.config.roles.developer, 'ollama'); assert.equal(b.hub.config.maxFixes, 1);
});
test('iPhone-Bilder kommen vom Mac zurück', {skip: process.platform === 'darwin' && 'ein Mac baut selbst'}, async t => {
  const {a, b} = await pair(t); await join({a, b}); const stand = b.hub.partnerStand.bind(b.hub); b.hub.partnerStand = async () => ({...await stand(), platform: 'darwin'}); await a.hub.watchPartner(true); a.hub.partnerWait = 20; await a.hub.updateProject(a.p.id, {iosScheme: 'App', iosDevices: 'iPhone 16'}); const real = b.hub.shoot; b.hub.shoot = async (task, project, signal, when) => { assert.equal(project.iosScheme, 'App'); assert.equal(when, 'nachher'); const file = path.join(b.dir, 'bild.png'); writeFileSync(file, PNG); return [{name: 'iPhone 16', file}]; };
  const task = await a.hub.addTask({project: a.p.id, kind: 'design', text: 'Schöner'}), x = await settle(a.hub, task.id, 'freigabe'); assert.equal(x.photos[0].name, 'iPhone 16', x.notes.join()); assert.deepEqual(readFileSync(x.photos[0].file), PNG); assert.equal(x.before.length, 1); b.hub.shoot = real; assert.equal(b.hub.state.tasks.filter(y => y.kind === 'phone').length, 2);
});
test('Ollama vom anderen Rechner, aber nie im Kreis', async t => {
  const asked = [], fake = http.createServer(async (q, r) => { let text = ''; for await (const c of q) text += c; asked.push(q.url); r.setHeader('content-type', 'application/json'); r.end(q.url === '/api/tags' ? '{"models":[{"name":"qwen"}]}' : '{"response":"Hallo "}\n{"response":"von B","done":true}\n'); }); await new Promise(r => fake.listen(0, '127.0.0.1', r)); t.after(() => fake.close()); const old = process.env.RED_LOOP_OLLAMA; process.env.RED_LOOP_OLLAMA = `http://127.0.0.1:${fake.address().port}`; t.after(() => { old === undefined ? delete process.env.RED_LOOP_OLLAMA : process.env.RED_LOOP_OLLAMA = old; });
  const {a, b} = await pair(t); await join({a, b}); await a.hub.partnerSet({ollama: true}); assert.match(ollamaAt(a.hub.config).url, /partner\/ollama$/); const p = await probe('ollama', a.hub.config); assert.equal(p.ready, true); assert.match(p.note, /qwen auf /); assert.equal((await runEngine('ollama', {config: a.hub.config, prompt: 'Hi'})).text, 'Hallo von B'); assert.deepEqual(new Set(asked), new Set(['/api/tags', '/api/generate']));
  await b.hub.partnerSet({ollama: true}); assert.equal((await probe('ollama', a.hub.config)).ready, false); const r = await fetch(`${b.url}/partner/ollama/api/pull`, {method: 'POST', headers: {authorization: `Bearer ${a.hub.config.partner.key}`}, body: '{}'}); assert.equal(r.status, 404); void until;
});
