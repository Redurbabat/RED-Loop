import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import {execFileSync} from 'node:child_process';
import {createHash, generateKeyPairSync, randomBytes, sign} from 'node:crypto';
import {appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {openStore} from '../hub/lib/store.mjs';
import {createServer} from '../hub/server.mjs';
import {findSecrets} from '../hub/lib/secrets.mjs';
import {best, guess, report, skillMarks} from '../hub/lib/learn.mjs';
import {allowed, cleanHosts, openGate} from '../hub/lib/gate.mjs';
import {Passkeys} from '../hub/lib/passkey.mjs';
import {Audit} from '../hub/lib/audit.mjs';
import {profile} from '../hub/lib/sandbox.mjs';
import {parseQuestions} from '../hub/lib/smart.mjs';
import {good, setup, settle, sh} from './mac-hub-helfer.mjs';

const origin = (dir, root) => { const bare = path.join(dir, 'origin.git'); execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare]); sh(root, 'remote', 'add', 'origin', bare); sh(root, 'push', '-q', '-u', 'origin', 'main'); return bare; };
const quiet = {questions: false, autoSplit: false};

test('Schlüsselsuche: findet echte Schlüssel in neuen Zeilen und lässt Beispiele in Ruhe', () => {
  const diff = (file, ...rows) => `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n@@ -1,1 +5,${rows.length} @@\n${rows.join('\n')}\n`, token = `ghp_${'aB3dE5fG7h'.repeat(4)}`;
  assert.deepEqual(findSecrets(diff('a.js', ' alt', `+const t = '${token}'`)), [{file: 'a.js', line: 6, kind: 'GitHub-Schlüssel'}]);
  assert.equal(findSecrets(diff('a.js', `-const t = '${token}'`)).length, 0, 'entfernte Zeilen zählen nicht'); assert.equal(findSecrets(diff('b.ts', "+const password = 'q7Zp2LmX9vRt4'"))[0].kind, 'Passwort oder Schlüssel');
  for (const ok of ["+const password = 'dein-passwort-hier'", '+const apiKey = process.env.API_KEY', "+const password = 'aaaaaaaaaaaaaaaa'", "+url = 'http://user:example123@localhost/db'", "+++ b/x '"]) assert.deepEqual(findSecrets(diff('b.ts', ok)), [], ok);
  assert.equal(findSecrets(diff('app/.env.production', '+A=1'))[0].kind, 'Datei mit Schlüsseln'); assert.deepEqual(findSecrets(diff('.env.example', '+A=1')), []); assert.equal(findSecrets('diff --git a/k.p12 b/k.p12\nBinary files /dev/null and b/k.p12 differ\n').length, 1); assert.doesNotMatch(JSON.stringify(findSecrets(diff('a.js', `+'${token}'`))), /ghp_/);
});
test('Freigabe hält bei einem Schlüssel an, auch wenn er nur in einem Zwischenschritt stand', async t => {
  let run = 0; const {dir, root, hub, p} = await setup(t, async (id, o) => { if (o.write) writeFileSync(path.join(o.cwd, 'a.js'), run++ ? 'export const a = 3;\n' : `export const a = 'ghp_${'aB3dE5fG7h'.repeat(4)}';\n`); return {ok: true, text: /BEFUND/.test(o.prompt) ? run === 1 ? 'BEFUND: FEHLER' : 'BEFUND: OK' : 'gut'}; }, {config: quiet}); const bare = origin(dir, root);
  const a = await hub.addTask({text: 'x', project: p.id}); await settle(hub, a.id, 'freigabe'); assert.equal(readFileSync(path.join(a.worktree, 'a.js'), 'utf8'), 'export const a = 3;\n'); assert.equal(a.secrets.length, 1);
  await assert.rejects(hub.approve(a.id, a.commit), e => e.status === 409 && e.secrets[0].file === 'a.js'); assert.equal(a.status, 'freigabe'); assert.doesNotMatch(sh(bare, 'branch'), /red-loop/);
  await hub.approve(a.id, a.commit, {force: true}); assert.match(sh(bare, 'branch'), /red-loop/); const {whole, list} = await hub.audit.read(); assert.ok(whole); assert.match(list[0].what, /trotz Warnung/); assert.match(list[1].what, /angehalten/);
});
test('Rückgängig: Branch weg, solange nichts übernommen ist, sonst ein neuer Auftrag', async t => {
  const {dir, root, hub, p} = await setup(t, good, {config: quiet}), bare = origin(dir, root); await hub.updateProject(p.id, {test: 'true'});
  const a = await hub.addTask({text: 'eins', project: p.id}); await settle(hub, a.id, 'freigabe'); await hub.approve(a.id, a.commit); await assert.rejects(hub.undo('ffffffffff'), /nicht gefunden/); a.link = 'x';
  assert.deepEqual(await hub.undo(a.id), {done: true}); assert.doesNotMatch(sh(bare, 'branch'), /red-loop/); assert.ok(a.undone); assert.match(sh(root, 'branch'), /red-loop/, 'lokal bleibt er'); await assert.rejects(hub.undo(a.id), /schon/);
  const b = await hub.addTask({text: 'zwei', project: p.id}); await settle(hub, b.id, 'freigabe'); await hub.approve(b.id, b.commit); sh(root, 'merge', '-q', '--no-ff', '-m', 'Übernommen', b.branch); writeFileSync(path.join(root, 'neu.txt'), 'bleibt'); sh(root, 'add', '-A'); sh(root, 'commit', '-qm', 'Später'); sh(root, 'push', '-q', 'origin', 'main');
  const {id} = await hub.undo(b.id), c = await settle(hub, id, 'freigabe'); assert.equal(readFileSync(path.join(c.worktree, 'a.js'), 'utf8'), 'export const a = 1;\n'); assert.equal(readFileSync(path.join(c.worktree, 'neu.txt'), 'utf8'), 'bleibt'); assert.equal(c.tested, true); assert.equal(hub.grades()[0].no, 2);
});
test('Rückgängig: wurde dieselbe Stelle geändert, übernimmt eine KI', async t => {
  let seen = ''; const {root, hub, p} = await setup(t, async (id, o) => { if (/Nimm diese früheren/.test(o.prompt) && o.write) { seen = o.prompt; writeFileSync(path.join(o.cwd, 'a.js'), 'export const a = 1; // neu\n'); return {ok: true, text: 'zurück'}; } return good(id, o); }, {config: quiet});
  const a = await hub.addTask({text: 'eins', project: p.id}); await settle(hub, a.id, 'freigabe'); await hub.approve(a.id, a.commit); sh(root, 'merge', '-q', a.branch); writeFileSync(path.join(root, 'a.js'), 'export const a = 7;\n'); sh(root, 'commit', '-qam', 'Später'); a.link = null;
  const {id} = await hub.undo(a.id); const c = await settle(hub, id, 'freigabe'); assert.match(seen, /export const a = /); assert.equal(c.fixes, 0); assert.match(c.notes.join(), /von Hand/);
});

test('Rückfragen: der Planer fragt, die Antwort geht mit, nachts wird nicht gefragt', async t => {
  assert.deepEqual(parseQuestions('FRAGEN:\n1. Welche Farbe?\n- Wo?\n'), ['Welche Farbe?', 'Wo?']); assert.equal(parseQuestions('1. Datei ändern'), null);
  const prompts = [], {hub, p} = await setup(t, async (id, o) => { prompts.push(o.prompt); if (/Du bist der Planer/.test(o.prompt) && /"FRAGEN:"/.test(o.prompt)) return {ok: true, text: 'FRAGEN:\n1. Welche Farbe?'}; return good(id, o); }); const said = []; hub.notify = async x => said.push(x);
  const a = await hub.addTask({text: 'Mach es schön', project: p.id}); await settle(hub, a.id, 'frage'); assert.deepEqual(a.questions, ['Welche Farbe?']); assert.match(said[0], /Frage an dich/); await assert.rejects(hub.approve(a.id, 'x'), /wartet nicht/);
  await hub.answer(a.id, 'Rot'); await settle(hub, a.id, 'freigabe'); assert.ok(prompts.at(-1).includes('Rot')); assert.equal(prompts.filter(x => /"FRAGEN:"/.test(x)).length, 1, 'nur einmal fragen');
  hub.config.night.enabled = false; const b = await hub.addTask({text: 'x', project: p.id, night: true}); await settle(hub, b.id, 'freigabe');
});
test('Grosse Aufträge: werden geteilt, auf Wunsch doch in einem Stück gebaut', async t => {
  const {hub, p} = await setup(t, async (id, o) => /"ZU GROSS"/.test(o.prompt) ? {ok: true, text: 'ZU GROSS'} : /teile dieses grosse Ziel/.test(o.prompt) ? {ok: true, text: '[{"text":"Teil eins"},{"text":"Teil zwei"}]'} : good(id, o));
  const a = await hub.addTask({text: 'Baue alles', project: p.id}); await settle(hub, a.id, 'freigabe'); assert.equal(a.kind, 'goal'); assert.equal(a.proposal.length, 2); await hub.whole(a.id); await settle(hub, a.id, 'freigabe'); assert.equal(a.kind, 'build'); assert.ok(a.commit);
  const b = await hub.addTask({text: 'Baue alles', project: p.id}); await settle(hub, b.id, 'freigabe'); await hub.acceptGoal(b.id, b.proposal); const parts = hub.state.tasks.slice(-2); for (const x of parts) await settle(hub, x.id, 'freigabe'); assert.ok(parts.every(x => x.kind === 'build'), 'Teile werden nicht nochmals geteilt');
});
test('Beratung: zwei verschiedene KIs und ein Entscheid, fehlt eine, springt eine andere ein', async t => {
  const seen = [], {hub, p} = await setup(t, async (id, o) => { seen.push(id); return {ok: true, text: /Schiedsrichter/.test(o.prompt) ? `Wir nehmen A ${/GEGENREDE:\nMeinung/.test(o.prompt)}` : `Meinung ${id}`}; });
  const a = await hub.addTask({text: 'A oder B?', project: p.id, kind: 'debate'}); await settle(hub, a.id, 'fertig'); assert.deepEqual(seen, ['claude-pro', 'codex', 'claude-max']); assert.equal(a.out.research, 'Wir nehmen A true');
  hub.engines.codex.ready = hub.engines.gemini.ready = false; seen.length = 0; const b = await hub.addTask({text: 'A oder B?', project: p.id, kind: 'debate'}); await settle(hub, b.id, 'fertig'); assert.deepEqual(seen, ['claude-pro', 'ollama', 'claude-max']); await hub.helped(b.id, true); assert.equal(hub.grades()[0].yes, 1);
});
test('Projekt-Wissen und Rückmeldungen gehen beim nächsten Auftrag mit', async t => {
  const prompts = [], {hub, p} = await setup(t, async (id, o) => { prompts.push(o.prompt); return /Übersicht für andere KIs/.test(o.prompt) ? {ok: true, text: 'Start mit a.js'} : good(id, o); }, {config: quiet});
  const k = await hub.addTask({project: p.id, kind: 'learn'}); await settle(hub, k.id, 'fertig'); assert.equal(p.knowledge, 'Start mit a.js');
  const a = await hub.addTask({text: 'x', project: p.id}); await settle(hub, a.id, 'freigabe'); assert.ok(prompts.some(x => x.includes('Start mit a.js'))); await hub.discard(a.id, {why: 'Nie blaue Knöpfe'}); assert.match(p.lessons[0].text, /blaue/);
  prompts.length = 0; const b = await hub.addTask({text: 'y', project: p.id}); await settle(hub, b.id, 'freigabe'); assert.ok(prompts.find(x => /Du bist der Programmierer/.test(x)).includes('Nie blaue Knöpfe')); await hub.dropLesson(p.id, p.lessons[0].id, true); assert.match(p.rules, /blaue/); assert.equal(p.lessons.length, 0);
});

test('Zeugnis, Wahl und Schätzung: erst mit genug Noten, Ausreisser zählen nicht', () => {
  const m = (task, engine, result, extra) => ({task: String(task), engine, result, kind: 'build', project: 'p', ms: 60_000, ok: true, ...extra}), codex = [1, 2, 3, 4].map(i => m(i, 'codex', 'ja')), claude = [5, 6, 7].map(i => m(i, 'claude-max', 'nein'));
  assert.equal(best(codex, 'build', ['claude-max', 'codex']), null); assert.equal(best([...codex, ...claude], 'build', ['claude-max', 'codex']), 'codex'); assert.equal(best([...codex, ...claude], 'design', ['claude-max', 'codex']), null);
  const r = report([...codex, ...claude, m(1, 'codex', 'nein')]); assert.equal(r[0].label, 'Codex'); assert.equal(r[0].n, 4, 'eine Note pro Auftrag'); assert.equal(r[0].no, 1);
  assert.equal(guess(codex.slice(2), {kind: 'build', project: 'p', engine: 'codex'}).ms, undefined); const g = guess([...codex.map(x => ({...x, share: .04})), m(9, 'codex', 'ja', {ms: 9e9, share: .9})], {kind: 'build', project: 'p', engine: 'codex'}); assert.equal(g.ms, 60_000); assert.equal(g.share, .04);
  const s = skillMarks([1, 2, 3].map(i => m(i, 'codex', 'nein', {skills: ['schlecht']}))); assert.ok(s.schlecht.factor < .5);
});
test('Programmierer auf Automatisch: nimmt die KI mit dem besseren Zeugnis und bleibt dabei', async t => {
  const used = [], {hub, p, store} = await setup(t, async (id, o) => { if (o.write) used.push(id); return good(id, o); }, {config: quiet}); hub.config.roles.developer = 'auto';
  for (let i = 0; i < 3; i++) store.stats.marks.push({task: `c${i}`, kind: 'build', engine: 'codex', result: 'ja'}, {task: `m${i}`, kind: 'build', engine: 'claude-max', result: 'nein'});
  const a = await hub.addTask({text: 'x', project: p.id}); await settle(hub, a.id, 'freigabe'); assert.deepEqual(used, ['codex']); hub.engines['claude-max'].usage = {type: 'five_hour', utilization: .95, resetsAt: Date.now() + 1e6}; hub.config.roles.developer = 'claude-max'; const e = hub.estimate({kind: 'build', project: p.id}); assert.equal(e.tight, true); assert.equal(e.engine, 'Claude Max 5x');
});
test('Skill aus einem guten Auftrag: Entwurf lesen, speichern, benutzen, löschen', async t => {
  const {hub, p} = await setup(t, async (id, o) => /SKILL\.md/.test(o.prompt) ? {ok: true, text: '```\n---\nname: rote-knoepfe\ndescription: Knöpfe und Farben in Formularen bauen\n---\n\n# Knöpfe\n\nImmer rot.\n```'} : good(id, o), {config: quiet});
  const a = await hub.addTask({text: 'x', project: p.id}); await settle(hub, a.id, 'freigabe'); await assert.rejects(hub.draftSkill(a.id), /freigegebenen/); await hub.approve(a.id, a.commit); const {text} = await hub.draftSkill(a.id); assert.match(text, /^---\nname: rote-knoepfe/); assert.doesNotMatch(text, /```/);
  assert.equal((await hub.skillList()).length, 0, 'erst nach dem Lesen'); await assert.rejects(hub.saveSkill('---\nname: ../boese\ndescription: x\n---\nx'), /Name/); await hub.saveSkill(text); assert.equal((await hub.skillList())[0].name, 'rote-knoepfe'); await assert.rejects(hub.removeSkill('..'), /eigene/); await hub.removeSkill('rote-knoepfe'); assert.equal((await hub.skillList()).length, 0);
});

test('Türsteher: nur eingetragene Seiten, keine IP-Adressen, keine anderen Ports', async t => {
  assert.throws(() => cleanHosts(['http://x']), /gültige/); assert.deepEqual(cleanHosts([' A.ch ', 'a.ch', '']), ['a.ch']); assert.ok(allowed('x.a.ch', ['*.a.ch'])); assert.ok(!allowed('boesea.ch', ['*.a.ch'])); assert.ok(!allowed('a.ch.evil.com', ['a.ch']));
  const echo = net.createServer(s => s.pipe(s)); await new Promise(r => echo.listen(0, '127.0.0.1', r)); t.after(() => echo.close());
  const gate = await openGate({hosts: () => ['gut.ch'], dial: () => net.connect(echo.address().port, '127.0.0.1')}); t.after(() => gate.close()); const {port} = new URL(gate.url);
  const ask = target => new Promise(done => { const s = net.connect(port, '127.0.0.1', () => s.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`)); s.once('data', d => { const ok = /200/.test(d); if (!ok) { s.destroy(); return done(false); } s.once('data', x => { s.destroy(); done(String(x)); }); s.write('hallo'); }); });
  assert.equal(await ask('gut.ch:443'), 'hallo'); for (const bad of ['boese.ch:443', 'gut.ch:22', '127.0.0.1:443']) assert.equal(await ask(bad), false, bad);
  const status = await new Promise(done => http.get({host: '127.0.0.1', port, path: 'http://boese.ch/'}, r => { r.resume(); done(r.statusCode); })); assert.equal(status, 403);
  assert.match(profile({worktree: '/w', hubHome: '/h', closed: true}), /deny network\*[\s\S]*localhost/); assert.doesNotMatch(profile({worktree: '/w', hubHome: '/h'}), /network/);
});
test('Schlüsselbund: Schlüssel stehen nicht mehr in der Datei und kommen beim Start zurück', async t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'red-ring-')); t.after(() => rmSync(dir, {recursive: true, force: true})); let kept = null; const ring = {read: async () => kept, write: async k => { kept = k; }}, file = path.join(dir, 'config.json');
  const s = await openStore(dir, {ring}); s.config.telegram.botToken = '123:geheim'; s.config.apps.push({id: 'a1', name: 'x', token: 'appgeheim', env: {K: 'envgeheim'}}); const {token} = s.config; await s.saveConfig(); assert.match(readFileSync(file, 'utf8'), /geheim/);
  await s.useKeychain(true); const text = readFileSync(file, 'utf8'); for (const x of ['123:geheim', 'appgeheim', 'envgeheim', token]) assert.ok(!text.includes(x), x); await s.backup('2026-01-02'); assert.ok(!readFileSync(path.join(dir, 'backups/2026-01-02/config.json'), 'utf8').includes('geheim'));
  const again = await openStore(dir, {ring}); assert.equal(again.config.token, token); assert.equal(again.config.telegram.botToken, '123:geheim'); assert.deepEqual(again.config.apps[0].env, {K: 'envgeheim'}); assert.equal((await again.readBackup('2026-01-02')).config.apps[0].token, 'appgeheim');
  await assert.rejects(openStore(dir, {ring: {read: async () => null}}), /Schlüsselbund|Windows/); assert.ok(readFileSync(file, 'utf8').includes('vault'), 'die Datei bleibt unberührt'); await assert.rejects(openStore(dir, {ring: {read: async () => randomBytes(32)}}), /passt nicht/);
  await again.useKeychain(false); assert.match(readFileSync(file, 'utf8'), /appgeheim/); const broken = {read: async () => null, write: async () => {}}, other = mkdtempSync(path.join(tmpdir(), 'red-ring-')); t.after(() => rmSync(other, {recursive: true, force: true})); const o = await openStore(other, {ring: broken}); await assert.rejects(o.useKeychain(true), /bleibt alles/); assert.match(readFileSync(path.join(other, 'config.json'), 'utf8'), new RegExp(o.config.token));
});
test('Protokoll: eine nachträglich geänderte Zeile fällt auf', async t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'red-log-')); t.after(() => rmSync(dir, {recursive: true, force: true})); const a = new Audit(dir); await Promise.all([a.add({by: 'Mac', what: 'eins'}), a.add({by: 'iPhone', what: 'zwei'})]); const b = new Audit(dir); await b.add({by: 'Mac', what: 'drei'}); const r = await b.read(); assert.equal(r.whole, true); assert.deepEqual(r.list.map(x => x.what), ['drei', 'zwei', 'eins']);
  writeFileSync(a.file, readFileSync(a.file, 'utf8').replace('zwei', 'fünf')); assert.equal((await b.read()).whole, false); appendFileSync(a.file, 'kaputt\n'); assert.equal((await b.read()).count, 4);
});

/** Ein nachgebautes Gerät: unterschreibt genau wie Touch ID. */
function deviceKey(host) {
  const {publicKey, privateKey} = generateKeyPairSync('ec', {namedCurve: 'prime256v1'}), id = randomBytes(32), sha = x => createHash('sha256').update(x).digest(); let count = 0;
  const client = (type, challenge, from) => Buffer.from(JSON.stringify({type, challenge, origin: from, crossOrigin: false})), head = flags => { const c = Buffer.alloc(4); c.writeUInt32BE(++count); return Buffer.concat([sha(host), Buffer.from([flags]), c]); }, b = x => x.toString('base64url');
  return {id: b(id), add: (challenge, from) => { const size = Buffer.alloc(2); size.writeUInt16BE(id.length); return {name: 'Mac', clientData: b(client('webauthn.create', challenge, from)), authData: b(Buffer.concat([head(0x45), Buffer.alloc(16), size, id, Buffer.alloc(70)])), publicKey: b(publicKey.export({type: 'spki', format: 'der'}))}; },
    sign: (challenge, from, flags = 5) => { const c = client('webauthn.get', challenge, from), a = head(flags); return {id: b(id), clientData: b(c), authData: b(a), signature: b(sign('sha256', Buffer.concat([a, sha(c)]), privateKey))}; }};
}
test('Face ID: gilt für genau diese Freigabe, einmal, nur von dieser Seite und nur mit erkannter Person', () => {
  const at = {host: 'localhost', origin: 'http://localhost:1'}, d = deviceKey('localhost'), p = new Passkeys([]); p.add(d.add(p.challenge('neu', 'localhost'), at.origin), at); const c = purpose => p.challenge(purpose, 'localhost');
  p.check(d.sign(c('frei:a:1'), at.origin), 'frei:a:1', at); const once = d.sign(c('frei:a:1'), at.origin); p.check(once, 'frei:a:1', at); assert.throws(() => p.check(once, 'frei:a:1', at), /abgelaufen/);
  assert.throws(() => p.check(d.sign(c('frei:a:1'), at.origin), 'frei:b:1', at), /abgelaufen/); assert.throws(() => p.check(d.sign(c('x'), 'http://boese.ch'), 'x', at), /fremden/); assert.throws(() => p.check(d.sign(c('x'), at.origin, 1), 'x', at), /erkannt/);
  const other = deviceKey('localhost'); assert.throws(() => p.check({...other.sign(c('x'), at.origin), id: d.id}, 'x', at), /Unterschrift/); assert.throws(() => p.check(other.sign(c('x'), at.origin), 'x', at), /nicht eingerichtet/);
});
test('Server: mit Face ID geht ohne Bestätigung keine Freigabe, und das Protokoll nennt das Gerät', async t => {
  const {hub, p} = await setup(t, good, {config: quiet}), server = createServer({hub, telegram: {ready: () => false, restart() {}}, port: 0}); await new Promise(r => server.listen(0, '127.0.0.1', r)); t.after(() => { server.closeAllConnections(); server.close(); });
  const base = `http://localhost:${server.address().port}`;
  // fetch darf Host nicht setzen, darum ein eigener Aufruf mit localhost.
  const ask = (method, route, body, cookie = '') => new Promise((done, no) => { const text = body ? JSON.stringify(body) : '', r = http.request({host: '127.0.0.1', port: server.address().port, method, path: route, headers: {host: `localhost:${server.address().port}`, origin: base, cookie, 'user-agent': 'iPhone', 'content-length': Buffer.byteLength(text)}}, x => { let s = ''; x.on('data', c => s += c); x.on('end', () => done({status: x.statusCode, data: JSON.parse(s || '{}'), cookie: x.headers['set-cookie']?.[0].split(';')[0]})); }); r.on('error', no); r.end(text); });
  const {cookie} = await ask('POST', '/api/login', {token: hub.config.token}), d = deviceKey('localhost');
  const a = await hub.addTask({text: 'x', project: p.id}); await settle(hub, a.id, 'freigabe'); const first = (await ask('POST', '/api/passkeys/challenge', {purpose: 'neu'}, cookie)).data; assert.equal((await ask('POST', '/api/passkeys', d.add(first.challenge, base), cookie)).status, 200);
  assert.equal((await ask('POST', `/api/tasks/${a.id}/approve`, {commit: a.commit}, cookie)).status, 403); const again = (await ask('POST', '/api/passkeys/challenge', {purpose: 'neu'}, cookie)).data; assert.equal((await ask('POST', '/api/passkeys', deviceKey('localhost').add(again.challenge, base), cookie)).status, 403, 'zweites Gerät nur mit Zugangsschlüssel');
  const {challenge} = (await ask('POST', '/api/passkeys/challenge', {purpose: `frei:${a.id}:${a.commit}`}, cookie)).data; const ok = await ask('POST', `/api/tasks/${a.id}/approve`, {commit: a.commit, proof: d.sign(challenge, base)}, cookie); assert.deepEqual([ok.status, ok.data], [200, {}]); assert.equal(a.status, 'fertig');
  const {data} = await ask('GET', '/api/protocol', null, cookie); assert.match(data.list.find(x => x.what === 'Freigegeben').by, /iPhone, bestätigt mit Mac/); assert.equal((await ask('POST', '/api/tasks', {text: 'x', project: p.id, kind: 'undo'}, cookie)).status, 400);
});
