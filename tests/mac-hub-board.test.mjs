import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {execFileSync} from 'node:child_process';
import {chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {openStore} from '../hub/lib/store.mjs';
import {Hub} from '../hub/lib/hub.mjs';
import {createServer} from '../hub/server.mjs';
import {findSkills, pickSkills, readHead} from '../hub/lib/skills.mjs';
import {appAccess, cleanApp, listTools, splitCommand} from '../hub/lib/apps.mjs';
import {cleanBoard, order} from '../hub/lib/board.mjs';
import {parseJobs, readCode, safePath} from '../hub/lib/drafts.mjs';
import {parseCrash} from '../hub/lib/crash.mjs';
import {profile} from '../hub/lib/sandbox.mjs';
import {homeUrl} from '../hub/lib/home.mjs';
import {claudeArgs} from '../hub/lib/engines.mjs';

const sh = (cwd, ...args) => execFileSync('git', args, {cwd, encoding: 'utf8', stdio: 'pipe'}).trim();
function app(dir, name, files = {'a.js': 'export const a = 1;\n'}) {
  const root = path.join(dir, name); execFileSync('git', ['init', '-q', '-b', 'main', root]);
  for (const [k, v] of [['user.name', 'Test'], ['user.email', 'test@example.invalid'], ['commit.gpgsign', 'false']]) sh(root, 'config', k, v);
  for (const [f, text] of Object.entries(files)) { mkdirSync(path.dirname(path.join(root, f)), {recursive: true}); writeFileSync(path.join(root, f), text); } sh(root, 'add', '-A'); sh(root, 'commit', '-qm', 'Start'); return root;
}
const skill = (root, name, does, body = 'Regel eins') => { mkdirSync(path.join(root, name), {recursive: true}); writeFileSync(path.join(root, name, 'SKILL.md'), `---\nname: ${name}\ndescription: ${does}\n---\n\n${body}\n`); };
async function setup(t, engine, {files, config = {}, skills = []} = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'red-board-')); t.after(() => rmSync(dir, {recursive: true, force: true, maxRetries: 5}));
  const roots = path.join(dir, 'skills'); mkdirSync(roots); for (const s of skills) skill(roots, ...s);
  const root = app(dir, 'app', files), store = await openStore(path.join(dir, 'home')); Object.assign(store.config, config);
  const hub = new Hub(store, {engine, skillRoots: [['Test', roots]], probeEngine: async () => ({ready: true, note: 'Bereit'})}); await hub.refreshEngines();
  return {dir, root, store, hub, p: await hub.addProject({path: root})};
}
const until = async (check, what = 'Bedingung') => { for (let i = 0; i < 1000; i++) { if (check()) return; await new Promise(r => setTimeout(r, 10)); } throw new Error(`${what} nicht erreicht`); };
const settle = async (hub, id, ...states) => { await until(() => states.includes(hub.task(id).status) && !hub.running.has(id), String(states)).catch(e => { throw new Error(`${e.message} (ist ${hub.task(id).status}: ${hub.task(id).error})`); }); return hub.task(id); };
let n = 100; const good = async (id, {write, cwd, prompt}) => { if (write) writeFileSync(path.join(cwd, 'a.js'), `export const a = ${n++};\n`); return {ok: true, text: /BEFUND/.test(prompt) ? 'BEFUND: OK' : `Bericht ${id}`}; };
const node = (id, type, extra) => ({id: id.repeat(8), type, x: 0, y: 0, ...extra}), edge = (a, b) => ({from: a.repeat(8), to: b.repeat(8)});

test('Skills: Kopf lesen, finden und passend wählen, fremde Projekte bleiben draussen', async t => {
  assert.deepEqual(readHead('---\nname: "x"\ndescription: >\n  eins\n  zwei\nother: 1\n---\nInhalt'), {name: 'x', does: 'eins zwei', body: 'Inhalt'}); assert.equal(readHead('ohne Kopf'), null);
  const {dir, root} = await setup(t, good, {skills: [['red-ui', 'Design und Oberfläche prüfen'], ['video-schnitt', 'Video schneiden, Film und Untertitel erstellen'], ['steuer', 'Belege und Rechnungen buchen']]}); skill(path.join(root, '.claude/skills'), 'app-regeln', 'Datenbank und Speichern in dieser App');
  const all = await findSkills({roots: [['T', path.join(dir, 'skills')]], projects: [{id: 'p1', name: 'app', path: root}]}); assert.equal(all.length, 4);
  const names = o => pickSkills(all, o).map(s => s.name); assert.deepEqual(names({text: 'Erstelle ein Video mit Untertiteln', kind: 'build'}), ['video-schnitt']); assert.ok(names({text: 'Knopf schöner', kind: 'design'}).includes('red-ui'));
  assert.deepEqual(names({text: 'Datenbank speichern verbessern', project: {id: 'p2', name: 'zwei'}}), []); assert.deepEqual(names({text: 'Datenbank speichern verbessern', project: {id: 'p1', name: 'app'}}), ['app-regeln']); assert.deepEqual(names({text: 'Hallo'}), []);
});
test('Gewählte Skills kommen mit Beilagen zur KI, aber nie in einen Commit', async t => {
  const prompts = [], {dir, hub, p} = await setup(t, async (id, o) => { prompts.push(o.prompt); if (o.write) assert.ok(existsSync(path.join(o.cwd, '.red-loop-anhang/skills/video-schnitt/hilfe.txt'))); return good(id, o); }, {skills: [['video-schnitt', 'Video schneiden und Untertitel', 'Immer 60 Bilder']]});
  writeFileSync(path.join(dir, 'skills/video-schnitt/hilfe.txt'), 'x'); writeFileSync(path.join(dir, 'geheim'), 'x'); symlinkSync(path.join(dir, 'geheim'), path.join(dir, 'skills/video-schnitt/link'));
  const a = await hub.addTask({text: 'Video mit Untertitel', project: p.id}); await settle(hub, a.id, 'freigabe'); assert.match(prompts[0], /Immer 60 Bilder/); assert.ok(!existsSync(path.join(a.worktree, '.red-loop-anhang/skills/video-schnitt/link')), 'Verweise nach aussen werden nicht kopiert'); assert.doesNotMatch(sh(a.worktree, 'ls-files'), /anhang/);
});

test('Whiteboard: nur bekannte Felder, richtige Richtung, kein Kreis', () => {
  const b = cleanBoard({nodes: [node('a', 'ai', {text: 'x', task: 'erfunden', boese: 1}), node('b', 'folder', {ref: 'p'}), node('c', 'ai')], edges: [edge('a', 'b'), edge('a', 'c'), edge('a', 'a'), edge('a', 'd')]}, null);
  assert.equal(b.nodes[0].task, null); assert.equal(b.nodes[0].boese, undefined); assert.deepEqual(b.edges, [edge('b', 'a'), edge('a', 'c')]); assert.deepEqual(order(b).map(x => x.id[0]), ['a', 'c']);
  assert.throws(() => cleanBoard({nodes: b.nodes, edges: [...b.edges, edge('c', 'a')]}), /Kreis/); assert.throws(() => cleanBoard({nodes: [node('a', 'boese')], edges: []}), /Unbekannte/);
});
test('Whiteboard: Reihenfolge, Ergebnisse, Notizen und Ordner fliessen zur nächsten KI', async t => {
  const seen = []; const {hub, p, store} = await setup(t, async (id, o) => { seen.push([id, o.prompt]); return good(id, o); });
  const nodes = [node('a', 'ai', {text: 'Suche Ideen', kind: 'research', engine: 'claude-pro'}), node('b', 'ai', {text: 'Baue es', engine: 'codex'}), node('c', 'ai', {text: 'Kontrolliere', kind: 'research', engine: 'claude-max'}), node('d', 'folder', {ref: p.id}), node('e', 'note', {text: 'Farbe ist Rot'})];
  await hub.saveBoard({rev: 0, nodes, edges: [edge('a', 'b'), edge('b', 'c'), edge('d', 'a'), edge('e', 'b')]}); await assert.rejects(hub.saveBoard({rev: 0, nodes: [], edges: []}), /woanders/);
  const {ids} = await hub.runBoard(null); await settle(hub, ids[2], 'fertig'); const [a, b, c] = ids.map(i => hub.task(i));
  assert.equal(b.engines.developer, 'codex'); assert.equal(b.engines.reviewer, 'claude-max', 'Die andere KI prüft'); assert.equal(c.after, b.id); assert.ok(c.base.startsWith(b.commit)); assert.equal(a.status, 'fertig');
  const build = seen.find(([, x]) => x.includes('Baue es') && x.includes('Programmierer'))[1]; assert.match(build, /Bericht claude-pro/); assert.match(build, /Farbe ist Rot/); assert.match(seen.at(-1)[1], /Bericht codex/); assert.equal(store.board.nodes[0].task, a.id);
  await hub.runBoard('c'.repeat(8)); assert.equal(hub.state.tasks.length, 4, 'Nur ab dieser Karte');
});
test('Whiteboard: sagt genau, was fehlt', async t => {
  const {hub, p} = await setup(t, good), run = async (nodes, edges = []) => { await hub.saveBoard({rev: hub.store.board.rev, nodes, edges}); return hub.runBoard(null); }, f = node('f', 'folder', {ref: p.id});
  await assert.rejects(run([]), /zuerst eine KI/); await assert.rejects(run([node('a', 'ai')]), /fehlt der Auftrag/); await assert.rejects(run([node('a', 'ai', {text: 'x'})]), /mit einem Ordner/);
  hub.engines.codex = {ready: false, note: 'Nicht installiert'}; await assert.rejects(run([node('a', 'ai', {text: 'x', engine: 'codex'}), f], [edge('f', 'a')]), /Codex ist nicht bereit \(Nicht installiert\)/); assert.equal(hub.state.tasks.length, 0);
});

const jobs = JSON.stringify([{file: 'neu.js', task: 'Funktion b', read: ['a.js']}, {file: 'a.js', task: 'a auf 2'}, {file: '../weg.js', task: 'nein'}, {file: '.github/workflows/x.yml', task: 'nein'}]);
test('Lokale KI schreibt Entwürfe, der Chef kontrolliert, nur Richtiges wird übernommen', async t => {
  let checks = 0, codes = 0; const {hub, p, root} = await setup(t, async (id, o) => {
    if (/Chef einer kleinen/.test(o.prompt)) { assert.equal(id, 'codex', 'Codex hat mehr frei'); return {ok: true, text: `Gern:\n${jobs}`}; }
    if (/AUFGABE für neu/.test(o.prompt)) { assert.equal(id, 'ollama'); codes++; assert.match(o.prompt, /export const a = /); return {ok: true, text: codes === 1 ? '```js\nfalsch\n```' : '```js\nexport const b = 2;\n```'}; }
    if (/AUFGABE für a/.test(o.prompt)) return {ok: true, text: '<<<<<<< SUCHEN\nexport const a = 1;\n=======\nexport const a = 2;\n>>>>>>> ERSETZEN'};
    if (/Du bist der Chef\. Eine/.test(o.prompt)) { const task = hub.state.tasks[0]; if (!checks++) { assert.equal(readFileSync(path.join(task.worktree, 'a.js'), 'utf8'), 'export const a = 1;\n', 'Vor der Kontrolle ist das Projekt unberührt'); return {ok: true, text: '[{"nr":1,"ok":false,"problem":"b fehlt"},{"nr":2,"ok":true}]'}; } return {ok: true, text: '[{"nr":1,"ok":true}]'}; }
    throw new Error(`Unerwartet: ${id} ${o.prompt.slice(0, 80)}`);
  });
  await hub.updateProject(p.id, {test: 'grep -q "b = 2" neu.js && grep -q "a = 2" a.js'}); hub.engines['claude-max'].usage = {utilization: .9, resetsAt: Date.now() + 1e6};
  const a = await hub.addTask({text: 'x', project: p.id, kind: 'local'}); await settle(hub, a.id, 'freigabe');
  assert.deepEqual(a.jobs.map(j => [j.file, j.state, j.rounds]), [['neu.js', 'drin', 1], ['a.js', 'drin', 0]]); assert.equal(checks, 2); assert.equal(a.tested, true); assert.equal(readFileSync(path.join(root, 'a.js'), 'utf8'), 'export const a = 1;\n', 'Dein Ordner bleibt unberührt');
});
test('Schafft es die lokale KI nicht, macht der Programmierer den Teil fertig', async t => {
  const {hub, p} = await setup(t, async (id, o) => { if (/Chef einer/.test(o.prompt)) return {ok: true, text: '[{"file":"neu.js","task":"b"}]'}; if (id === 'ollama') return {ok: true, text: 'Ich kann das nicht'}; assert.ok(o.write); writeFileSync(path.join(o.cwd, 'neu.js'), 'b\n'); return {ok: true, text: 'fertig'}; });
  const a = await hub.addTask({text: 'x', project: p.id, kind: 'local'}); await settle(hub, a.id, 'freigabe'); assert.ok(a.steps.includes('takeover')); assert.equal(a.jobs[0].state, 'drin');
});
test('Entwürfe: Pfade und Ersetzungen sind streng', () => {
  for (const bad of ['../x', '/etc/passwd', '.git/config', 'a/.env', 'x/../../y', 'k.pem', '', null]) assert.equal(safePath(bad), null, String(bad)); assert.equal(safePath('./src/a.js'), 'src/a.js');
  assert.match(readCode('<<<<<<< SUCHEN\nz\n=======\ny\n>>>>>>> ERSETZEN', 'x\n').error, /nicht genau so/); assert.match(readCode('<<<<<<< SUCHEN\nx\n=======\ny\n>>>>>>> ERSETZEN', 'x\nx\n').error, /mehrmals/); assert.equal(readCode('<<<<<<< SUCHEN\nx\n=======\n$& $1\n>>>>>>> ERSETZEN', 'x\n').text, '$& $1\n'); assert.equal(parseJobs('nichts'), null); assert.deepEqual(parseJobs('Alles gut []'), []);
});
test('Übernehmen folgt keinen Verweisen aus dem Projekt', async t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'red-draft-')), root = path.join(dir, 'p'), out = path.join(dir, 'aussen'); t.after(() => rmSync(dir, {recursive: true, force: true})); mkdirSync(root); mkdirSync(out);
  symlinkSync(out, path.join(root, 'ordner')); symlinkSync(path.join(out, 'neu.js'), path.join(root, 'leer.js')); const {Drafts} = await import('../hub/lib/drafts.mjs'), d = new Drafts(path.join(dir, 'e'), root);
  for (const f of ['ordner/x/a.js', 'leer.js']) { await d.write(f, 'x'); await assert.rejects(d.take(f), /Verweis/); } assert.ok(!existsSync(path.join(out, 'x')) && !existsSync(path.join(out, 'neu.js'))); await d.write('b/c.js', 'x'); await d.take('b/c.js'); assert.ok(existsSync(path.join(root, 'b/c.js')));
});
test('Rundgang: nur belegte und bestätigte Hinweise zählen, danach ist Ruhe bis zur nächsten Änderung', async t => {
  let asks = 0; const {hub, p, root} = await setup(t, async (id, o) => { asks++; assert.equal(id, 'ollama'); if (/Ein anderer Prüfer/.test(o.prompt)) return {ok: true, text: /erfunden/.test(o.prompt) ? 'NEIN' : 'JA, stimmt'}; return {ok: true, text: /echte Fehler/.test(o.prompt) ? '[{"titel":"Falsch","stelle":"export const geheim = 1234567890;","warum":"w"},{"titel":"Gibt es nicht","stelle":"steht nirgends","warum":"w"}]' : '[]'}; }, {files: {'a.js': `// ${'x'.repeat(100)}\nexport const geheim = 1234567890;\n`}});
  while (await hub.finder.step([p])); const {finds} = hub.store.local; assert.deepEqual(finds.map(f => [f.title, f.line]), [['Falsch', 2]]); const before = asks; assert.equal(await hub.finder.step([p]), null); assert.equal(asks, before);
  writeFileSync(path.join(root, 'a.js'), `// ${'y'.repeat(100)}\n`); sh(root, 'commit', '-qam', 'neu'); assert.ok(await hub.finder.step([p])); await hub.pauseAll(true); const {id} = await hub.useFind(finds[0].id); assert.equal(hub.task(id).kind, 'local'); await assert.rejects(hub.useFind(finds[0].id), /schon einen/);
});

const SERVER = `const rl=require('readline').createInterface({input:process.stdin});rl.on('line',l=>{const m=JSON.parse(l);if(m.id===undefined)return;const r=m.method==='initialize'?{protocolVersion:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'t',version:'1'}}:m.params.cursor?{tools:[{name:'schreibe',inputSchema:{}},{name:'bö se',inputSchema:{}}]}:{tools:[{name:'lies',description:process.env.WORT,annotations:{readOnlyHint:true},inputSchema:{}}],nextCursor:'2'};console.log(JSON.stringify({jsonrpc:'2.0',id:m.id,result:r}))})`;
test('Apps: Werkzeuge auflisten, neu ist nur Lesen erlaubt, Schlüssel bleiben geheim', async t => {
  const {hub, dir, store} = await setup(t, good), file = path.join(dir, 'server.js'); writeFileSync(file, SERVER);
  const {id} = await hub.saveApp(null, {name: 'Tüst', type: 'command', command: `node "${file}"`, env: 'WORT=geheimes-wort'}), a = store.config.apps[0]; assert.deepEqual(a.tools, ['lies']); assert.deepEqual(a.list.map(x => x.name), ['lies', 'schreibe']);
  assert.doesNotMatch(JSON.stringify([hub.publicApps().map(({list, ...x}) => x), hub.snapshot()]), /geheimes-wort/); await hub.allowTools(id, ['lies', 'schreibe', 'erfunden']); assert.deepEqual(a.tools, ['lies', 'schreibe']);
  const access = appAccess([a]); assert.equal(access.tools.length, 2); assert.deepEqual(appAccess([a], true).tools.length, 1); assert.match(access.tools[0], /^mcp__tust-\w{4}__lies$/); const args = claudeArgs({web: true, mcp: {file: 'x.json', tools: access.tools}}); assert.ok(args.includes('--strict-mcp-config')); assert.ok(args.join(' ').includes(`--allowedTools WebSearch,${access.tools[0]}`));
  await hub.saveApp(id, {name: 'Neu', type: 'command', command: `node "${file}"`}); assert.equal(store.config.apps[0].env.WORT, 'geheimes-wort'); await hub.saveApp(id, {name: 'Neu', type: 'command', command: 'gibt-es-nicht'}); assert.deepEqual(store.config.apps[0].env, {}, 'Ein anderer Befehl erbt keine Schlüssel'); assert.equal(hub.apps[id].ok, false);
  assert.deepEqual(splitCommand(`a "b c" --x='d e'`), {command: 'a', args: ['b c', '--x=d e']}); assert.throws(() => cleanApp({name: 'x', url: 'http://example.com/mcp'}), /https/); assert.ok(cleanApp({name: 'x', url: 'http://192.168.1.2/mcp'}));
});

async function serve(t, hub) {
  const telegram = {ready: () => false, restart() {}}, server = createServer({hub, telegram, port: 0}); await new Promise(r => server.listen(0, '127.0.0.1', r)); t.after(() => server.close()); const base = `http://127.0.0.1:${server.address().port}`;
  const login = await fetch(`${base}/api/login`, {method: 'POST', headers: {origin: base}, body: JSON.stringify({token: hub.config.token})}), cookie = login.headers.get('set-cookie').split(';')[0];
  return {base, call: async (method, url, body) => { const r = await fetch(`${base}/api/${url}`, {method, headers: {origin: base, cookie}, body: body && JSON.stringify(body)}); return {status: r.status, data: await r.json()}; }, cookie};
}
test('RED Loop als MCP-Server: eigener Schlüssel, Schreiben extra, Freigeben nie', async t => {
  const {hub, p} = await setup(t, good), {base, call, cookie} = await serve(t, hub); await hub.pauseAll(true);
  const ask = (token, extra = {}) => fetch(`${base}/mcp`, {method: 'POST', headers: {authorization: `Bearer ${token}`, ...extra}, body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'}); assert.equal((await ask('')).status, 401); assert.equal((await ask('undefined', {cookie})).status, 401);
  const {data} = await call('PUT', 'mcp', {enabled: true}); assert.equal((await ask(data.token, {origin: base})).status, 401, 'Browser bleiben draussen'); const own = {type: 'url', url: `${base}/mcp`, token: data.token};
  const read = await listTools(own); assert.ok(read.every(x => x.reads)); assert.ok(!read.some(x => /freig|loesch|starte/.test(x.name))); await call('PUT', 'mcp', {write: true}); assert.ok((await listTools(own)).some(x => x.name === 'starte_auftrag' && !x.reads)); await assert.rejects(listTools({...own, token: 'falsch'}), /abgelehnt/);
  const use = async (name, args) => (await (await fetch(`${base}/mcp`, {method: 'POST', headers: {authorization: `Bearer ${data.token}`}, body: JSON.stringify({jsonrpc: '2.0', id: 1, method: 'tools/call', params: {name, arguments: args}})})).json()).result;
  assert.match((await use('starte_auftrag', {projekt: p.id, text: 'Hallo'})).content[0].text, /"status": "Wartet"/); assert.ok((await use('lies_datei', {projekt: p.id, pfad: '../home/config.json'})).isError); assert.ok((await use('lies_datei', {projekt: p.id, pfad: '.git/config'})).isError); assert.equal(hub.state.tasks.length, 1);
});
test('GitHub: Anmeldung mit Code, Repos holen und nur einmal einfügen', async t => {
  const {hub, dir} = await setup(t, good), far = app(dir, 'fern'), bin = path.join(dir, 'bin'), old = process.env.PATH; mkdirSync(bin);
  writeFileSync(path.join(bin, 'gh'), `#!/bin/sh\ncase "$*" in\n"api user --jq .login") [ -f ${dir}/ok ] && echo redur || exit 1;;\n*"auth login"*) echo "! First copy your one-time code: AB12-CD34"; sleep 0.4; touch ${dir}/ok;;\n*setup-git*) ;;\n*user/repos*) echo '[{"name":"redur/fern","private":true,"pushed":"2026-01-01T00:00:00Z","does":null}]';;\n*) exit 1;;\nesac\n`); chmodSync(path.join(bin, 'gh'), 0o755);
  process.env.PATH = `${bin}:${old}`; t.after(() => { process.env.PATH = old; }); writeFileSync(path.join(dir, 'gitconfig'), `[url "${far}"]\n\tinsteadOf = https://github.com/redur/fern.git\n`); hub.config.reposDir = path.join(dir, 'repos');
  const oldEnv = process.env.GIT_CONFIG_GLOBAL; process.env.GIT_CONFIG_GLOBAL = path.join(dir, 'gitconfig'); t.after(() => { if (oldEnv === undefined) delete process.env.GIT_CONFIG_GLOBAL; else process.env.GIT_CONFIG_GLOBAL = oldEnv; });
  const {GitHub} = await import('../hub/lib/github.mjs?neu'), gh = new GitHub(hub.config); assert.equal((await gh.status()).user, null); assert.equal((await gh.signIn()).code, 'AB12-CD34'); await until(() => !gh.login); assert.equal((await gh.status()).user, 'redur'); assert.equal((await gh.repos())[0].name, 'redur/fern');
  const folder = await gh.fetch('redur/fern'); assert.ok(existsSync(path.join(folder, 'a.js'))); assert.match(readFileSync(path.join(folder, '.git/config'), 'utf8'), /auth git-credential/); await assert.rejects(gh.fetch('../../etc'), /Unbekannt/);
});
test('Red Home: verbinden mit Code, nur Status, Adresse streng', async t => {
  let open = false; const fake = http.createServer((q, s) => { const out = (code, x) => { s.writeHead(code, {'content-type': 'application/json'}); s.end(JSON.stringify(x)); }; q.resume(); if (q.url === '/konto/code') return out(200, {code: 'ABCD-2345'}); if (q.url === '/konto/code-holen') return open ? out(200, {token: 'sit_abc'}) : out(202, {wartet: true}); if (q.headers.authorization !== 'Bearer sit_abc') return out(401, {}); out(200, {cpu: {percent: 12.4}, memory: {usedBytes: 1, totalBytes: 4}, storage: {totalBytes: 100, availableBytes: 25}, uptimeSeconds: 60, services: {sync: 'ready'}}); });
  await new Promise(r => fake.listen(0, '127.0.0.1', r)); t.after(() => fake.close()); const {hub} = await setup(t, good), {call} = await serve(t, hub), url = `http://127.0.0.1:${fake.address().port}`;
  assert.equal((await call('POST', 'home', {url})).data.code, 'ABCD-2345'); assert.equal((await call('POST', 'home/claim', {})).data.waiting, true); open = true; assert.equal((await call('POST', 'home/claim', {})).data.waiting, false);
  const {data} = await call('GET', 'home'); assert.deepEqual([data.status.cpu, data.status.ram, data.status.disk], [12, 25, 75]); assert.doesNotMatch(JSON.stringify([data, hub.snapshot()]), /sit_abc/); assert.throws(() => homeUrl('http://example.com')); assert.throws(() => homeUrl('quatsch'));
});

test('Video: der Befehl des Projekts stellt die Datei her, Abspielen geht mit Sprung', async t => {
  const {hub, p} = await setup(t, good), {call, base, cookie} = await serve(t, hub); await hub.updateProject(p.id, {make: 'printf 0123456789 > "$RED_LOOP_OUT/film.mp4"; echo x > "$RED_LOOP_OUT/log.txt"'});
  const a = await hub.addTask({text: 'Film', project: p.id, kind: 'video'}); await settle(hub, a.id, 'freigabe'); assert.deepEqual(a.files, [{name: 'film.mp4', size: 10}]); const r = await fetch(`${base}/api/tasks/${a.id}/file?n=0`, {headers: {cookie, range: 'bytes=2-4'}}); assert.equal(r.status, 206); assert.equal(await r.text(), '234'); assert.equal((await fetch(`${base}/api/tasks/${a.id}/file?n=0`)).status, 401); assert.equal((await call('GET', `tasks/${a.id}/file?n=9`)).status, 404);
});
test('Pakete aktualisieren: committet, testet und meldet, wenn alles aktuell ist', async t => {
  const {hub, p} = await setup(t, good); await hub.updateProject(p.id, {update: 'echo neu > lock.txt', test: 'grep -q neu lock.txt'}); const a = await hub.addTask({project: p.id, kind: 'update'}); await settle(hub, a.id, 'freigabe'); assert.equal(a.tested, true);
  await hub.updateProject(p.id, {update: 'true'}); const b = await hub.addTask({project: p.id, kind: 'update'}); await settle(hub, b.id, 'fertig'); assert.match(b.out.research, /aktuell/);
});
test('Absturzbericht: Grund und Ablauf, ohne Geräte-Kennung', () => {
  const ips = `${JSON.stringify({app_name: 'RedFit', app_version: '1.2', bundleID: 'ch.x', os_version: 'iPhone OS 26', timestamp: '2026-12-25 10:00:00.00 +0100', incident_id: 'KENNUNG'})}\n${JSON.stringify({crashReporterKey: 'KENNUNG', exception: {type: 'EXC_BREAKPOINT', signal: 'SIGTRAP'}, faultingThread: 0, usedImages: [{name: 'RedFit'}], threads: [{frames: [{imageIndex: 0, symbol: 'Plan.load()', sourceFile: 'Plan.swift', sourceLine: 12}]}]})}`, c = parseCrash(ips);
  assert.equal(c.app, 'RedFit'); assert.match(c.reason, /EXC_BREAKPOINT, SIGTRAP/); assert.deepEqual(c.frames[0], {image: 'RedFit', symbol: 'Plan.load()', file: 'Plan.swift', line: 12}); assert.ok(c.at); assert.doesNotMatch(JSON.stringify(c), /KENNUNG/); assert.equal(parseCrash('Hallo'), null);
  assert.equal(parseCrash('Process:  RedFit [12]\nException Type:  EXC_CRASH\n\nThread 0 Crashed:\n0   RedFit   0x000001 main + 4\n\nrest').frames[0].symbol, 'main + 4');
});
test('Sandbox: Schlüssel gesperrt, Arbeitsordner zuletzt wieder erlaubt', () => {
  const p = profile({worktree: '/h/.red-loop/worktrees/a"b', home: '/h', hubHome: '/h/.red-loop'}); assert.ok(p.indexOf('/h/.ssh') < p.lastIndexOf('worktrees/a\\"b')); assert.ok(p.indexOf('(deny file-write*)') < p.indexOf('(allow file-write*')); assert.match(p, /Keychains/);
});
