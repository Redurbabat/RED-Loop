import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs';
import http from 'node:http';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {openStore} from '../hub/lib/store.mjs';
import {Hub, inNight, verdictOk} from '../hub/lib/hub.mjs';
import {claudeArgs, codexArgs, createParser, engineEnv} from '../hub/lib/engines.mjs';
import {browse, readImage} from '../hub/lib/files.mjs';
import {createTelegram} from '../hub/lib/telegram.mjs';
import {createServer} from '../hub/server.mjs';
import {clear, link, tempDir} from './mac-hub-helfer.mjs';

const sh = (cwd, ...args) => execFileSync('git', args, {cwd, encoding: 'utf8', stdio: 'pipe'}).trim();
async function setup(t, engine, {remote = true, project = {}, now} = {}) {
  const dir = tempDir('red-hub-'), root = path.join(dir, 'app'), origin = path.join(dir, 'origin.git');
  t.after(() => clear(dir));
  execFileSync('git', ['init', '-q', '-b', 'main', root]);
  for (const [k, v] of [['user.name', 'Test'], ['user.email', 'test@example.invalid'], ['commit.gpgsign', 'false'], ['core.autocrlf', 'false']]) sh(root, 'config', k, v);
  writeFileSync(path.join(root, 'a.txt'), 'alt\n'); sh(root, 'add', '-A'); sh(root, 'commit', '-qm', 'Start');
  if (remote) { execFileSync('git', ['init', '-q', '--bare', origin]); sh(root, 'remote', 'add', 'origin', origin); sh(root, 'push', '-q', 'origin', 'main'); }
  const store = await openStore(path.join(dir, 'home')), messages = [];
  const hub = new Hub(store, {engine, now, probeEngine: async () => ({ready: true, note: 'Bereit'})});
  hub.notify = async (text, options) => { messages.push({text, options}); };
  const p = await hub.addProject({path: root, ...project});
  return {dir, root, origin, store, hub, messages, p};
}
const settle = async (hub, id, ...states) => { for (let i = 0; i < (process.platform === 'linux' ? 2000 : 6000); i++) { if (states.includes(hub.task(id).status) && !hub.current) return hub.task(id); await new Promise(r => setTimeout(r, 10)); } throw new Error(`hängt in ${hub.task(id).status}: ${hub.task(id).error}`); };
const good = (content = 'neu\n') => async (id, {write, cwd, prompt}) => { if (write) writeFileSync(path.join(cwd, 'a.txt'), content); return {ok: true, text: /BEFUND/.test(prompt) ? 'Passt.\nBEFUND: OK' : 'Erledigt'}; };

test('Auftrag läuft bis zur Freigabe und pusht nur den geprüften Commit auf einen eigenen Branch', async t => {
  const {hub, p, root, origin, messages} = await setup(t, good(), {project: {test: 'grep -q neu a.txt'}});
  const {id} = await hub.addTask({text: 'Ändere a.txt', project: p.id});
  const task = await settle(hub, id, 'freigabe');
  assert.equal(task.tested, true); assert.equal(readFileSync(path.join(root, 'a.txt'), 'utf8'), 'alt\n');
  assert.equal(sh(origin, 'branch', '--list', 'red-loop/*'), '', 'Vor der Freigabe darf nichts gepusht sein');
  assert.match(messages.at(-1).options.buttons[0].callback_data, new RegExp(`^ok:${id}:${task.commit}$`));
  await assert.rejects(hub.approve(id, 'abc123'), /Stand hat sich geändert/);
  const main = sh(origin, 'rev-parse', 'main'), folder = task.worktree;
  await hub.approve(id, task.commit);
  assert.equal(hub.task(id).status, 'fertig'); assert.equal(sh(origin, 'show', `${task.branch}:a.txt`), 'neu'); assert.equal(sh(origin, 'rev-parse', 'main'), main); assert.ok(!existsSync(folder));
  await assert.rejects(hub.approve(id, task.commit), /wartet nicht/);
});

test('Rote Tests werden behoben und erneut getestet', async t => {
  let fixes = 0;
  const {hub, p} = await setup(t, async (id, o) => { if (o.prompt.includes('BEFUNDE:')) { fixes++; assert.match(o.prompt, /endet mit Code/); return good('richtig\n')(id, o); } return good('falsch\n')(id, o); }, {project: {test: 'touch muell; grep -q richtig a.txt'}});
  const {id} = await hub.addTask({text: 'x', project: p.id}); const task = await settle(hub, id, 'freigabe');
  assert.equal(fixes, 1); assert.equal(task.tested, true); assert.deepEqual(task.history.filter(x => x.step === 'test').map(x => x.result), ['rot', 'ok']); assert.ok(task.history.every(x => x.ms >= 0));
  const {stats} = hub.store; assert.deepEqual(stats.steps.filter(x => x.step === 'test').map(x => x.result), ['rot', 'ok']); assert.deepEqual(stats.ends.map(x => [x.task, x.ok]), [[id, true]]);
  await hub.discard(id); assert.equal(stats.ends.length, 1, 'Auswertung überlebt das Löschen'); await hub.record('ends', {task: id, ok: false, project: p.id}); assert.deepEqual((await openStore(hub.store.home)).stats.ends.map(x => x.ok), [false], 'nur das letzte Ergebnis zählt'); assert.doesNotMatch(task.out.stat, /muell/);
});

test('Dauerhaft rote Tests enden als Fehler, nie als Freigabe', async t => {
  let n = 0; const {hub, p} = await setup(t, (id, o) => good(`${n++}\n`)(id, o), {project: {test: 'false'}});
  const {id} = await hub.addTask({text: 'x', project: p.id}); const task = await settle(hub, id, 'fehler', 'freigabe');
  assert.equal(task.status, 'fehler'); assert.equal(task.fixes, 3); assert.match(task.error, /immer noch rot/);
});

test('Findet die KI bei roten Tests nichts zu ändern, wird nicht weiter Kontingent verbraucht', async t => {
  let fixes = 0; const {hub, p} = await setup(t, (id, o) => { if (o.prompt.includes('BEFUNDE:')) fixes++; return good()(id, o); }, {project: {test: 'gibt-es-nicht'}});
  const {id} = await hub.addTask({text: 'x', project: p.id}); assert.match((await settle(hub, id, 'fehler')).error, /Testbefehl «gibt-es-nicht»/); assert.equal(fixes, 1);
  await hub.updateProject(p.id, {test: 'true'}); await hub.resume(id); assert.equal((await settle(hub, id, 'freigabe')).tested, true); assert.equal(fixes, 1);
});

test('Ohne Änderung gibt es keine Freigabe, und Nochmals beginnt wieder beim Programmieren', async t => {
  let lazy = true; const {hub, p} = await setup(t, async (id, o) => lazy ? {ok: true, text: 'BEFUND: OK'} : good()(id, o));
  const {id} = await hub.addTask({text: 'x', project: p.id}); assert.match((await settle(hub, id, 'fehler')).error, /keine Dateien geändert/);
  lazy = false; await hub.resume(id); assert.equal((await settle(hub, id, 'freigabe')).tested, null);
});

test('Limit speichert den Stand und macht nach dem Zurücksetzen beim selben Schritt weiter', async t => {
  let time = new Date(2026, 0, 5, 12), limited = true, plans = 0;
  const {hub, p} = await setup(t, async (id, o) => { if (o.prompt.includes('Planer.')) plans++; if (o.write && limited) return {ok: false, limit: {resetsAt: time.getTime() + 1000}, error: 'usage limit'}; return good()(id, o); }, {now: () => time});
  const {id} = await hub.addTask({text: 'x', project: p.id}); await settle(hub, id, 'limit');
  hub.tick(); assert.equal(hub.task(id).status, 'limit');
  limited = false; time = new Date(time.getTime() + 2000); hub.tick(); await settle(hub, id, 'freigabe'); assert.equal(plans, 1);
});

test('Stopp bricht ab, Pause hält nach dem Schritt, Änderungswunsch läuft in eine neue Runde', async t => {
  let block = true;
  const {hub, p} = await setup(t, (id, o) => block ? new Promise(done => o.signal.addEventListener('abort', () => done({ok: false, stopped: true}))) : good(`${o.prompt.includes('Bitte blau') ? 'blau' : 'neu'}\n`)(id, o));
  const {id} = await hub.addTask({text: 'x', project: p.id});
  while (!hub.current?.role) await new Promise(r => setTimeout(r, 5));
  await hub.stop(id); assert.equal(hub.task(id).status, 'gestoppt');
  block = false; await hub.resume(id); await hub.pauseAll(true); await settle(hub, id, 'pausiert');
  await hub.pauseAll(false); const first = (await settle(hub, id, 'freigabe')).commit;
  await hub.change(id, 'Bitte blau'); const second = await settle(hub, id, 'freigabe');
  assert.notEqual(second.commit, first); assert.equal(readFileSync(path.join(second.worktree, 'a.txt'), 'utf8'), 'blau\n');
  await assert.rejects(hub.approve(id, first), /Stand hat sich geändert/);
  await hub.discard(id); assert.equal(hub.state.tasks.length, 0);
});

test('Neustart setzt einen unterbrochenen Auftrag wieder in die Warteschlange', async t => {
  const {hub, p, dir, store} = await setup(t, good()); hub.state.paused = true;
  const {id} = await hub.addTask({text: 'x', project: p.id}); hub.task(id).status = 'laeuft'; await store.saveState();
  assert.equal(new Hub(await openStore(path.join(dir, 'home'))).task(id).status, 'wartet');
  if (process.platform !== 'win32') assert.equal(statSync(path.join(dir, 'home/config.json')).mode & 0o777, 0o600);
});

test('Nachtfenster über Mitternacht, Nachtaufträge warten und melden am Morgen', async t => {
  const night = {start: '22:00', end: '06:00'}, at = (h, m = 0) => new Date(2026, 0, 5, h, m);
  for (const [h, yes] of [[21, false], [22, true], [3, true], [6, false]]) assert.equal(inNight(night, at(h)), yes);
  let time = at(12); const {hub, p, messages} = await setup(t, good(), {now: () => time});
  const {id} = await hub.addTask({text: 'Nachts', project: p.id, night: true});
  assert.equal(hub.current, null); assert.equal(hub.snapshot().tasks[0].wait, 'Startet um 22:00');
  time = at(23); hub.tick(); await settle(hub, id, 'freigabe'); time = at(7); hub.tick();
  assert.match(messages.at(-1).text, /Morgenbericht/);
});

test('Prüfurteil braucht ein klares OK in der letzten Zeile', () => {
  assert.ok(verdictOk('gut\n**BEFUND: OK**')); for (const x of ['BEFUND: FEHLER', 'BEFUND: OK\naber', '', 'BEFUND: OK?? nein']) assert.ok(!verdictOk(x), x);
});

test('KI bekommt weder Bash noch API-Schlüssel', () => {
  assert.doesNotMatch(claudeArgs({write: true}).join(' '), /Bash|bypass|dangerously/); assert.match(claudeArgs({write: false}).at(-1), /^Read,Glob,Grep$/); assert.ok(codexArgs({write: false}).includes('read-only'));
  const env = engineEnv('claude-pro', {claudeProDir: '/x'}, {ANTHROPIC_API_KEY: 'a', OPENAI_API_KEY: 'b', PATH: 'p'}); assert.deepEqual(env, {PATH: 'p', CLAUDE_CONFIG_DIR: '/x'});
});

test('Ereigniszeilen von Claude und Codex werden gelesen, Unbekanntes ignoriert', () => {
  const c = createParser('claude'); for (const e of ['kein json', 'null', {type: 'neu'}, {type: 'rate_limit_event', rate_limit_info: {status: 'rejected', resetsAt: 100}}, {type: 'result', is_error: true, result: 'limit'}]) c.line(typeof e === 'string' ? e : JSON.stringify(e));
  assert.equal(c.result.done, false); assert.equal(c.result.usage.resetsAt, 100_000);
  const x = createParser('codex'); for (const e of [{type: 'item.completed', item: {type: 'agent_message', text: 'Hallo'}}, {type: 'turn.completed'}]) x.line(JSON.stringify(e));
  assert.equal(x.result.text, 'Hallo'); assert.ok(x.result.done);
});

test('Chat antwortet nur lesend, nennt die KI und weicht aus, wenn Ollama fehlt', async t => {
  const seen = []; const {hub, p, root} = await setup(t, async (id, o) => { seen.push({id, ...o}); return {ok: true, text: 'Zwei Aufträge.'}; });
  for (const e of Object.values(hub.engines)) e.ready = true; hub.engines.ollama.ready = hub.engines.lmstudio.ready = false;
  await hub.chat('Was läuft?', p.id); assert.equal(seen[0].id, 'claude-max'); assert.ok(!seen[0].write); assert.equal(seen[0].cwd, root);
  assert.deepEqual(hub.snapshot().chat.map(m => m.who), ['user', 'ai']); assert.equal(hub.snapshot().chat[1].engine, 'Claude Max 5x');
  for (const e of Object.values(hub.engines)) e.ready = false; await hub.chat('Und jetzt?'); assert.equal(hub.snapshot().chat.at(-1).who, 'error'); assert.equal(hub.snapshot().thinking, false);
  await assert.rejects(hub.chat(' '), /Frage/); await hub.clearChat(); assert.equal(hub.snapshot().chat.length, 0);
});

test('Dateimanager bleibt im Projekt und zeigt keine Geheimnisse', async t => {
  const {root} = await setup(t, good()); writeFileSync(path.join(root, '.env'), 'geheim'); mkdirSync(path.join(root, '..', 'aussen')); writeFileSync(path.join(root, '..', 'aussen', 'passwd'), 'x'); link(t, path.join(root, '..', 'aussen'), path.join(root, 'raus')); const file = link(t, path.join(root, '.env'), path.join(root, 'harmlos'));
  assert.deepEqual((await browse(root)).entries.map(e => e.name), ['a.txt']); assert.equal((await browse(root, 'a.txt')).text, 'alt\n');
  for (const bad of ['../', '.env', '.git/config', 'raus/passwd', ...(file ? ['harmlos'] : [])]) { await assert.rejects(browse(root, bad), /gesperrt/, bad); await assert.rejects(readImage(root, bad), /gesperrt/, bad); }
  await assert.rejects(readImage(root, 'a.txt'), /Bild/);
});

test('Server verlangt Anmeldung, richtigen Host und eigene Herkunft', async t => {
  const {hub, store} = await setup(t, good()); store.config.telegram = {botToken: '1:geheimgeheim', chatId: '5'};
  const telegram = {ready: () => true, restart() {}, send: async () => true}, server = createServer({hub, telegram}); await new Promise(r => server.listen(0, '127.0.0.1', r)); t.after(() => server.close());
  const {port} = server.address(), own = `http://127.0.0.1:${port}`;
  const call = (method, url, headers = {}, body) => new Promise((done, no) => { const q = http.request({port, host: '127.0.0.1', method, path: url, headers}, r => { let text = ''; r.on('data', c => { text += c; }).on('end', () => done({status: r.statusCode, headers: r.headers, text})); }); q.on('error', no); q.end(body && JSON.stringify(body)); });
  assert.equal((await call('GET', '/api/boot')).status, 401); assert.equal((await call('GET', '/', {host: 'boese.example'})).status, 421);
  assert.equal((await call('POST', '/api/login', {origin: own}, {token: 'falsch'})).status, 401); assert.equal((await call('POST', '/api/login', {origin: 'https://boese.example'}, {token: store.config.token})).status, 403);
  const login = await call('POST', '/api/login', {origin: own}, {token: store.config.token}), cookie = login.headers['set-cookie'][0].split(';')[0];
  assert.match(login.headers['set-cookie'][0], /HttpOnly; SameSite=Strict/);
  const ok = await call('GET', '/api/boot', {cookie}); assert.equal(ok.status, 200); assert.ok(!ok.text.includes('geheimgeheim') && !ok.text.includes(store.config.token));
  assert.equal((await call('POST', '/api/pause', {cookie}, {paused: true})).status, 403, 'Ohne Herkunft wird nichts verändert');
  assert.equal((await call('POST', '/api/pause', {cookie, origin: own}, {paused: true})).status, 200); assert.equal(hub.state.paused, true);
  assert.equal((await call('PUT', '/api/settings', {cookie, origin: own}, {roles: {developer: 'ollama'}})).status, 400);
  assert.equal((await call('PUT', '/api/settings', {cookie, origin: own}, {night: {start: '99:00', end: '06:00'}})).status, 400);
});

test('Telegram gehorcht nur dem eingetragenen Chat', async t => {
  const calls = [], server = http.createServer((q, r) => { let b = ''; q.on('data', c => { b += c; }).on('end', () => { calls.push({url: q.url, body: b}); r.end('{"ok":true,"result":[]}'); }); }); await new Promise(r => server.listen(0, r)); t.after(() => server.close());
  const approved = [], commands = [], tg = createTelegram({config: {telegram: {botToken: '1:a', chatId: '5'}}, api: `http://127.0.0.1:${server.address().port}`, log() {}, onApprove: async (...a) => { approved.push(a); }, onCommand: async c => { commands.push(c); return 'ok'; }});
  const press = chat => ({callback_query: {id: 'q', data: 'ok:abc:123def', message: {chat: {id: chat}}}});
  await tg.handle(press(6)); await tg.handle({message: {chat: {id: 6}, text: '/pause'}}); assert.equal(approved.length + commands.length + calls.length, 0);
  await tg.handle(press(5)); await tg.handle({message: {chat: {id: 5}, text: '/pause'}}); assert.deepEqual(approved, [['abc', '123def']]); assert.deepEqual(commands, ['/pause']); assert.equal(calls.length, 2);
});
