import {after, describe, test} from 'node:test';
import assert from 'node:assert/strict';
import {isWin} from '../hub/lib/windows.mjs';
import http from 'node:http';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {codexApps, listTools, openApp} from '../hub/lib/apps.mjs';
import {findChrome} from '../hub/lib/chrome.mjs';
import {examine, suggest} from '../hub/lib/bench.mjs';
import {ink, readImages, readStore} from '../hub/lib/studio.mjs';
import {good, setup, settle} from './mac-hub-helfer.mjs';

const MAC = fileURLToPath(new URL('../hub/mac-apps.mjs', import.meta.url)), noChrome = findChrome() ? false : 'Kein Chrome auf diesem Rechner';
const size = file => { const b = readFileSync(file); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
const SITE = {'index.html': `<!doctype html><meta name="viewport" content="width=device-width"><title>x</title><style>button{min-height:44px;min-width:44px}.zu{position:relative}.zu i{position:absolute;inset:0;background:#ccc}</style><nav><a href="zwei.html">Zwei</a><a href="index.html">Heim</a><a href="https://example.com/">Fremd</a></nav>
<button id="a">Zählen</button><b id="n">0</b><button>Nichts</button><div class="zu"><button>Verdeckt</button><i></i></div><button onclick="document.body.dataset.weg=1">Alles löschen</button><button id="k">Kaputt</button><button id="m">Menü</button><div id="menu" hidden><button>Im Menü tot</button></div>
<script>a.onclick=()=>n.textContent++;k.onclick=()=>{fehlt()};m.onclick=()=>{menu.hidden=!menu.hidden}</script>`, 'zwei.html': '<!doctype html><meta name="viewport" content="width=device-width"><p>Hallo</p><img src="weg.png" alt="x"><div style="width:900px;height:9px;background:red"></div>', '.geheim': 'x'};

// Endet die Datei nicht von selbst, soll man sehen, was sie noch festhält.
after(() => { setTimeout(() => console.log('NOCH OFFEN', process.getActiveResourcesInfo().join(' '), process._getActiveHandles().map(x => x.spawnfile ? x.spawnargs.slice(0, 4).join(' ').slice(0, 200) : x.constructor.name).join(' | ')), 12_000).unref(); });
// Die Tests sind unabhängig voneinander und warten meist auf Chrome, darum laufen sie gleichzeitig.
describe('Studio', {concurrency: 4}, () => {
test('App durchklicken: findet tote, verdeckte und kaputte Knöpfe, lässt gefährliche aus', {skip: noChrome, timeout: 120_000}, async t => {
  const prompts = [], {hub, store, p} = await setup(t, async (id, o) => { prompts.push(o); return {ok: true, text: 'Liste von RED UI'}; }, {files: SITE});
  hub.otherBrowsers = () => []; const a = await hub.addTask({text: '', project: p.id, kind: 'walk'}); for (let i = 0; i < 6000 && !['fertig', 'fehler'].includes(a.status); i++) await new Promise(r => setTimeout(r, 10)); assert.equal(a.status, 'fertig', a.error);
  const r = a.out.walk; assert.match(r, /«Nichts» tut nichts/); assert.match(r, /«Verdeckt» ist verdeckt/); assert.match(r, /fehlt is not defined/); assert.match(r, /«Im Menü tot» tut nichts.*Menü/); assert.match(r, /weg\.png/); assert.match(r, /zu breit/); assert.match(r, /Alles löschen/); assert.match(r, /2 Seiten geöffnet/);
  assert.ok(!/«(Zählen|Menü|Zwei|Kaputt)» tut nichts/.test(r), r); assert.equal(a.out.research, 'Liste von RED UI'); assert.equal(prompts[0].images.length, 4); assert.match(prompts[0].prompt, /tut nichts/); assert.equal(a.photos.length, 4); assert.ok(a.photos.every(f => existsSync(f.file))); assert.ok(a.photo.startsWith(store.home));
});
test('Startbefehl: eigener Server, nur dieser Rechner, wird danach beendet', {skip: noChrome, timeout: 60_000}, async t => {
  const {hub, p} = await setup(t, async () => ({ok: true, text: 'x'}), {files: {'s.mjs': `import h from 'node:http';h.createServer((q,r)=>{r.setHeader('content-type','text/html');r.end('<p>Port '+process.env.PORT)}).listen(process.env.PORT,'127.0.0.1')`}});
  await hub.updateProject(p.id, {serve: 'node s.mjs', serveUrl: 'http://127.0.0.1:$PORT/'}); const site = await hub.openSite({worktree: p.path, id: 'x'}, hub.project(p.id), new AbortController().signal); assert.match(await (await fetch(site.url)).text(), /Port \d+/); await site.stop(); await assert.rejects(fetch(site.url));
  await hub.updateProject(p.id, {serveUrl: 'https://example.com/'}); await assert.rejects(hub.openSite({worktree: p.path}, hub.project(p.id), new AbortController().signal), /auf diesem Rechner/);
});
test('Bilder: SVG wird geprüft und als PNG in richtiger Grösse gespeichert', {skip: noChrome, timeout: 180_000}, async t => {
  const block = s => `Idee\n\`\`\`svg\n${s}\n\`\`\`\n`, ok = '<svg width="64" height="32" viewBox="0 0 64 32"><defs><linearGradient id="g"><stop stop-color="red"/></linearGradient></defs><rect width="64" height="32" fill="url(#g)"/></svg>';
  for (const bad of ['<svg width="9" height="9"><script>1</script></svg>', '<svg width="99" height="99" onload="x()"></svg>', '<svg width="99" height="99"><use href="https://x.y/z"/></svg>', '<svg width="99" height="99"><style>@import "x"</style></svg>', '<svg width="9000" height="99"></svg>']) assert.ok(readImages(block(bad))[0].error, bad);
  const {hub, store, p} = await setup(t, async () => ({ok: true, text: block(ok) + block('<svg width="9" height="9"><script>1</script></svg>')})); const a = await hub.addTask({text: 'Icon', project: p.id, kind: 'image'}); await settle(hub, a.id, 'fertig', 'fehler');
  assert.equal(a.error, null); assert.deepEqual(a.files.map(f => f.name), ['bild-1.png', 'bild-1.svg']); assert.deepEqual(size(path.join(store.home, 'ergebnisse', a.id, 'bild-1.png')), [64, 32]); assert.match(a.notes[0], /weggelassen/); assert.ok(!a.out.research.includes('<svg'));
});
const lang = n => ({name: 'Test', subtitle: 'Kurz', promo: 'Werbung', description: 'Lang', keywords: 'a,b', news: 'Neu', titles: Array(n).fill('Alles <b>im</b> Blick')});
test('App Store: Längen werden gezählt, Bilder haben die Grösse von Apple', {skip: noChrome, timeout: 180_000}, async t => {
  assert.match(readStore(JSON.stringify({de: {...lang(0), name: 'x'.repeat(31)}, en: lang(0)}), 0).error, /de\.name hat 31/); assert.equal(ink('#ffffff'), '#141418'); assert.equal(ink('#a9233b'), '#ffffff');
  let n = 0; const {hub, store, p} = await setup(t, async () => ({ok: true, text: n++ ? JSON.stringify({color: '#a9233b', de: lang(2), en: lang(2)}) : 'kein JSON'}), {files: SITE}); const a = await hub.addTask({text: '', project: p.id, kind: 'store'}); for (let i = 0; i < 8000 && !['fertig', 'fehler'].includes(a.status); i++) await new Promise(r => setTimeout(r, 10));
  assert.equal(a.error, null); assert.deepEqual(a.files.map(f => f.name), ['de-1.png', 'de-2.png', 'en-1.png', 'en-2.png', 'texte.txt']); assert.deepEqual(size(path.join(store.home, 'ergebnisse', a.id, 'de-1.png')), [1290, 2796]); assert.equal(n, 2);
});
test('TestFlight: nur freigegebener Stand, genau dieser Commit', async t => {
  const {hub, p} = await setup(t, good); const a = await hub.addTask({text: 'Knopf', project: p.id}); await settle(hub, a.id, 'freigabe'); await assert.rejects(hub.release(a.id), /freigegeben/); const commit = a.commit; await hub.approve(a.id, commit); await assert.rejects(hub.release(a.id), /Xcode-Schema/);
  const out = path.join(mkdtempSync(path.join(tmpdir(), 'red-tf-')), 'x'); await hub.updateProject(p.id, {release: `git rev-parse HEAD > '${out}'`}); const {id} = await hub.release(a.id); await settle(hub, id, 'fertig'); assert.ok(readFileSync(out, 'utf8').startsWith(commit));
  await hub.updateProject(p.id, {release: 'echo kaputt; exit 3'}); const b = await hub.release(a.id); assert.match((await settle(hub, b.id, 'fehler')).error, /kaputt/);
});
test('Apps für Codex: Schlüssel stehen nie in der Befehlszeile', () => {
  const x = codexApps([{key: 'web-1', app: {name: 'Web', type: 'url', url: 'https://x.y/mcp', token: 'geheim1'}, tools: ['lesen']}, {key: 'cmd-2', app: {name: 'Cmd', type: 'command', command: 'npx -y "ein paket"', env: {KEY: 'geheim2'}}, tools: ['a']}, {key: 'cmd-3', app: {name: 'Streit', type: 'command', command: 'x', env: {KEY: 'anders'}}, tools: ['a']}]);
  assert.ok(!x.args.join(' ').includes('geheim')); assert.deepEqual(x.env, {RED_LOOP_APP_0: 'geheim1', KEY: 'geheim2'}); assert.deepEqual(x.skipped, ['Streit']); assert.ok(x.args.some(a => /^mcp_servers\.cmd-2\.args=\[.*"-y","ein paket"\]$/.test(a))); assert.ok(x.args.includes('mcp_servers.web-1.enabled_tools=["lesen"]'));
});
test('Kalender und Notizen vom Mac: Angaben gehen nie als Programm hinein', {skip: process.platform === 'win32' && 'gibt es nur auf dem Mac'}, async t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'red-osa-')), fake = path.join(dir, 'osa'); writeFileSync(fake, `#!${process.execPath}\nconst a=process.argv.slice(2);new Function(a[3]);console.log(JSON.stringify({args:JSON.parse(a[4]),code:a[3].includes('Zahnarzt')}))\n`); chmodSync(fake, 0o755);
  const app = {type: 'command', command: `"${process.execPath}" "${MAC}" kalender`, env: {RED_LOOP_OSASCRIPT: fake}}; assert.deepEqual((await listTools(app)).map(x => [x.name, x.reads]), [['kalender', true], ['termine', true], ['termin_eintragen', false]]);
  const line = await openApp(app); t.after(() => line.end()); const call = (name, args) => line.ask('tools/call', {name, arguments: args}); const r = await call('termin_eintragen', {titel: 'Zahnarzt"; x', von: '2026-03-01T10:00', bis: '2026-03-01T11:00'}); assert.deepEqual(JSON.parse(r.content[0].text), {args: {titel: 'Zahnarzt"; x', von: '2026-03-01T10:00', bis: '2026-03-01T11:00'}, code: false});
  for (const bad of [{titel: 'x', von: 'morgen', bis: '2026-01-01'}, {titel: 'x', von: '2026-01-02', bis: '2026-01-01'}, {titel: 'x'}, {titel: 'x', von: '2026-01-01', bis: '2026-01-02', boese: 'x'}]) assert.equal((await call('termin_eintragen', bad)).isError, true);
  for (const set of ['erinnerungen', 'notizen']) { const other = await openApp({...app, command: app.command.replace('kalender', set)}); for (const x of other.tools.filter(x => x.annotations.readOnlyHint)) { const q = Object.fromEntries((x.inputSchema.required ?? []).map(k => [k, 'x'])); assert.ok(!(await other.ask('tools/call', {name: x.name, arguments: q})).isError, x.name); } await other.end(); }
});
test('Ollama benutzt nur erlaubte Werkzeuge', async t => {
  const seen = [], server = http.createServer(async (q, r) => { let b = ''; for await (const c of q) b += c; if (q.url === '/api/tags') return r.end('{"models":[{"name":"m"}]}'); const m = JSON.parse(b); seen.push(m); r.end(JSON.stringify({message: m.messages.length === 1 ? {role: 'assistant', content: '', tool_calls: [{function: {name: m.tools[0].function.name, arguments: {}}}, {function: {name: 'kal__termin_eintragen', arguments: {titel: 'x'}}}]} : {role: 'assistant', content: `Antwort: ${m.messages.at(-2).content.slice(0, 60)}`}})); }); await new Promise(r => server.listen(0, '127.0.0.1', r)); t.after(() => server.close());
  const code = `const {runEngine}=await import(${JSON.stringify(new URL('../hub/lib/engines.mjs', import.meta.url).href)});console.log(JSON.stringify(await runEngine('ollama',{config:{},prompt:'Was steht an?',mcp:{list:[{key:'kal',tools:['kalender'],app:{name:'Kalender',type:'command',command:${JSON.stringify(`"${process.execPath}" "${MAC}" kalender`)},env:{RED_LOOP_OSASCRIPT:'/bin/echo'}}}]}})))`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', code], {env: {...process.env, RED_LOOP_OLLAMA: `http://127.0.0.1:${server.address().port}`}}); let out = '', bad = ''; child.stdout.on('data', d => out += d); child.stderr.on('data', d => bad += d); await new Promise(r => child.on('close', r));
  const a = JSON.parse(out || JSON.stringify({bad})); assert.equal(a.ok, true, out + bad); assert.match(a.text, process.platform === 'win32' ? /nur auf einem Mac/ : /JavaScript/); assert.deepEqual(seen[0].tools.map(x => x.function.name), ['kal__kalender']); assert.equal(seen[1].messages.at(-1).content, 'Dieses Werkzeug gibt es nicht');
});
test('Bestes Modell: Code läuft wirklich, eingesperrt, und das beste gewinnt', async t => {
  assert.equal(await examine('```js\nfunction f(){return 2}\n```', 'if(f()!==2)throw 1'), true); assert.equal(await examine('```js\nfunction f(){return 3}\n```', 'if(f()!==2)throw 1'), false);
  assert.equal(await examine("```js\nprocess.binding;const f=process.getBuiltinModule('fs').readFileSync('/etc/hostname')\n```", ''), false, 'kein Zugriff auf Dateien'); assert.equal(await examine('```js\nwhile(1);\n```', ''), false, 'Endlosschleife wird beendet'); assert.equal(suggest(16 * 2 ** 30).model, 'qwen2.5-coder:7b'); assert.equal(suggest(64 * 2 ** 30).model, 'qwen3-coder:30b');
  const right = {runde: 'function runde(b){if(typeof b!=="number"||!Number.isFinite(b))throw new TypeError("x");return Math.round(b*20)/20}', seite: 'function seite(l,n,g){return l.slice((n-1)*g,n*g)}', gruppen: 'function gruppen(l,f){const m=new Map();for(const x of l){const k=f in x?x[f]:"ohne";m.has(k)?m.get(k).push(x):m.set(k,[x])}return m}'};
  const {hub} = await setup(t, async (id, {config, prompt}) => { const k = Object.keys(right).find(k => prompt.includes(`${k}(`)); return {ok: true, text: `\`\`\`js\n${config.ollamaModel === 'gut' || k === 'seite' ? right[k] : 'let x'}\n\`\`\``}; }); hub.engines.ollama.models = ['schwach', 'gut', 'nomic-embed-text']; hub.startBench(); assert.throws(() => hub.startBench(), /läuft schon/); await hub.benchDone;
  const v = hub.benchView(); assert.equal(v.best, 'gut'); assert.deepEqual(v.results.map(r => [r.model, r.right]), [['schwach', 1], ['gut', 3]]); await assert.rejects(hub.pickModel('fremd'), /nicht geladen/); await hub.pickModel('gut'); assert.equal(hub.config.ollamaModel, 'gut');
});
test('Sandbox-Selbsttest schaltet nur ein, wenn alles dicht ist', {skip: isWin && 'unter Windows prüft der echte Selbsttest'}, async t => {
  const {hub} = await setup(t, good); let leak = true; const exec = async (_, args) => ({reason: null, code: /PROBE_SECRET/.test(args[4]) ? leak ? 0 : 1 : /PROBE_OUT|nc -z/.test(args[4]) ? 1 : 0});
  await assert.rejects(hub.testSandbox(exec, false), /nur auf Mac und Windows/); const a = await hub.testSandbox(exec, true); assert.equal(a.ok, false); assert.equal(a.on, false); leak = false; const b = await hub.testSandbox(exec, true); assert.equal(b.ok, true); assert.equal(hub.config.sandbox, true); assert.equal(b.list.length, 5);
});
});
