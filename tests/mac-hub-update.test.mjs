import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync, spawn, spawnSync} from 'node:child_process';
import {closeSync, cpSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {createServer} from '../hub/server.mjs';
import {supervised} from '../hub/lib/update.mjs';
import {trayCommand, trayEnv} from '../hub/lib/tray.mjs';
import {isWin} from '../hub/lib/windows.mjs';
import {good, setup, sh, tempDir, until} from './mac-hub-helfer.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
/** «GitHub» ist hier ein Ordner, die Installation eine Kopie davon. Neues Git räumt nach einem Commit im Hintergrund auf. Dabei verschwinden Dateien, die das Kopieren gerade liest, darum ist das hier aus. */
function install(t) {
  const dir = tempDir('update'), origin = path.join(dir, 'origin'), copy = path.join(dir, 'copy'); mkdirSync(origin); cpSync(path.join(ROOT, 'hub'), path.join(origin, 'hub'), {recursive: true}); sh(origin, 'init', '-q', '-b', 'main'); for (const [k, v] of [['user.name', 'T'], ['user.email', 't@example.invalid'], ['core.autocrlf', 'false'], ['maintenance.auto', 'false'], ['gc.auto', '0']]) sh(origin, 'config', k, v);
  const commit = (file, text, title) => { writeFileSync(path.join(origin, file), text); sh(origin, 'add', '-A'); sh(origin, 'commit', '-qm', title); }; commit('stand.txt', '1', 'Erster Stand'); execFileSync('git', ['-c', 'core.autocrlf=false', 'clone', '-q', origin, copy]); return {dir, origin, copy, commit};
}
test('Update: prüft zuerst, schaltet um und startet neu', async t => {
  const {hub} = await setup(t, good), {copy, commit} = install(t); hub.updateRoot = copy; let again = 0; hub.restart = () => { again++; }; assert.equal((await hub.updateCheck()).ready, false); await assert.rejects(hub.updateNow(), /nichts Neues/);
  commit('stand.txt', '2', 'Schönerer Knopf'); const v = await hub.updateCheck(); assert.deepEqual(v.news, ['Schönerer Knopf']); assert.equal(v.ready, true); await hub.updateNow(); assert.equal(readFileSync(path.join(copy, 'stand.txt'), 'utf8'), '2'); await until(() => again === 1); assert.equal(sh(copy, 'worktree', 'list').split('\n').length, 1);
  commit('hub/server.mjs', 'throw new Error("kaputt")', 'Kaputt'); await hub.updateCheck(); await assert.rejects(hub.updateNow(), /startet nicht/); assert.ok(readFileSync(path.join(copy, 'hub/server.mjs'), 'utf8').length > 1000); assert.equal(hub.updateView().busy, false);
  writeFileSync(path.join(copy, 'stand.txt'), 'von mir'); assert.match((await hub.updateCheck()).stuck, /geändert/); await assert.rejects(hub.updateNow(), /geändert/); assert.equal(readFileSync(path.join(copy, 'stand.txt'), 'utf8'), 'von mir'); assert.equal(supervised({RED_LOOP_QUIET: '1'}), true); assert.equal(supervised({RED_LOOP_QUIET: '1', RED_LOOP_AGAIN: '1'}), false);
});
test('Update: ein Klick genügt, ein laufender Auftrag wird zuerst fertig', async t => {
  let free; const wait = new Promise(r => { free = r; }), {hub, p} = await setup(t, async (id, o) => { if (o.write) await wait; return good(id, o); }), {copy, commit} = install(t); hub.updateRoot = copy; let again = 0; hub.restart = () => { again++; };
  commit('stand.txt', '2', 'Nur Webseite'); await hub.updateWatch(); assert.equal(hub.updateHint().ready, false); commit('hub/neu.txt', 'x', 'Neu'); await hub.updateWatch(); assert.equal(hub.updateHint().ready, true);
  const a = await hub.addTask({text: 'Eins', project: p.id}); await until(() => hub.running.size === 1); assert.equal(hub.updateSoon().wanted, true); const b = await hub.addTask({text: 'Zwei', project: p.id}); free(); await until(() => again === 1, 30_000); assert.equal(hub.task(a.id).status, 'freigabe'); assert.equal(hub.updateError, null); assert.ok(existsSync(path.join(copy, 'hub/neu.txt'))); await hub.updated; hub.tick(); assert.equal(hub.task(b.id).status, 'wartet'); assert.equal(hub.running.size, 0); assert.equal(hub.updateHint().busy, true);
  commit('hub/server.mjs', 'throw new Error("kaputt")', 'Kaputt'); await hub.updateWatch(); hub.updateSoon(); await hub.updated; assert.match(hub.updateHint().error, /startet nicht/); assert.equal(hub.updateHint().busy, false);
});
test('Update: eine alte Installation auf einem Arbeitszweig folgt dem Hauptzweig', async t => {
  const {hub} = await setup(t, good), {origin, copy, commit} = install(t); hub.updateRoot = copy; hub.restart = () => {}; sh(origin, 'branch', 'arbeit'); sh(copy, 'fetch', '-q'); sh(copy, 'checkout', '-q', 'arbeit'); commit('hub/neu.txt', 'x', 'Neu'); assert.equal((await hub.updateCheck()).ready, true); await hub.updateNow(); assert.ok(existsSync(path.join(copy, 'hub/neu.txt')));
});
test('Neustart: der neue Prozess wartet, bis der alte weg ist', async t => {
  const dir = tempDir('neustart'), port = 20_000 + Math.floor(Math.random() * 20_000), env = {...process.env, RED_LOOP_HOME: path.join(dir, 'home'), RED_LOOP_PORT: String(port), RED_LOOP_QUIET: '1', RED_LOOP_AGAIN: '1', NODE_TEST_CONTEXT: undefined}; const log = openSync(path.join(dir, 'log.txt'), 'a'); t.after(() => closeSync(log)); const a = spawn(process.execPath, [path.join(ROOT, 'hub/server.mjs')], {env, stdio: ['ignore', log, log]}); const said = () => readFileSync(path.join(dir, 'log.txt'), 'utf8'), up = async () => { try { return (await fetch(`http://127.0.0.1:${port}/api/boot`, {signal: AbortSignal.timeout(2000)})).status === 401; } catch { return false; } }; t.after(() => a.kill()); await until(up, 15_000);
  const b = spawn(process.execPath, [path.join(ROOT, 'hub/server.mjs')], {env, stdio: ['ignore', log, log]}); t.after(() => b.kill()); await new Promise(r => setTimeout(r, 1200)); assert.equal(b.exitCode, null, said()); assert.equal(a.exitCode, null, said()); const gone = new Promise(r => a.once('exit', r)); a.kill('SIGKILL'); await gone; await until(up, 15_000).catch(() => assert.fail(`Der neue Prozess antwortet nicht. ${said()}`)); assert.equal(b.exitCode, null, said());
});
test('Zwei Starts im gleichen Augenblick: keiner stürzt ab, beide haben denselben Zugangsschlüssel', async t => {
  for (let i = 0; i < 6; i++) { const home = path.join(tempDir('doppelt'), 'home'), code = `import {openStore} from ${JSON.stringify(pathToFileURL(path.join(ROOT, 'hub/lib/store.mjs')).href)}; const s = await openStore(${JSON.stringify(home)}); console.log(s.config.token);`;
    const all = await Promise.all([1, 2, 3].map(() => new Promise(r => { const c = spawn(process.execPath, ['--input-type=module', '-e', code], {env: {...process.env, NODE_TEST_CONTEXT: undefined}}); let out = ''; for (const x of [c.stdout, c.stderr]) x.on('data', d => { out += d; }); c.once('close', n => r({n, out: out.trim()})); }))); assert.ok(all.every(x => x.n === 0), all.map(x => x.out).join('\n')); assert.equal(new Set(all.map(x => x.out)).size, 1); assert.equal(JSON.parse(readFileSync(path.join(home, 'config.json'), 'utf8')).token, all[0].out); assert.deepEqual(readdirSync(home).filter(f => f.endsWith('.tmp')), []); }
});
test('Symbol neben der Uhr: eigener Schlüssel, nur Stand, Pause, Stopp und Beenden', async t => {
  const {hub} = await setup(t, good); hub.tray = {key: 'k'.repeat(64)}; let quit = 0; hub.quit = () => { quit++; }; const s = createServer({hub, telegram: {ready: () => false, restart() {}}, port: 0}); await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => { s.closeAllConnections(); s.close(); }); const base = `http://127.0.0.1:${s.address().port}`, ask = (what, method = 'POST', key = hub.tray.key) => fetch(`${base}/kurz/${what}`, {method, headers: {authorization: `Bearer ${key}`, 'content-type': 'application/json'}, ...(method === 'POST' ? {body: '{"an":true,"text":"x"}'} : {})});
  assert.equal((await ask('status', 'GET')).status, 200); assert.equal((await ask('pause')).status, 200); assert.equal(hub.state.paused, true); assert.equal((await ask('auftrag')).status, 404); assert.equal((await ask('status', 'GET', 'falsch')).status, 401); hub.config.shortcutKey = 'z'.repeat(64); assert.equal((await ask('beenden', 'POST', hub.config.shortcutKey)).status, 404); assert.equal((await ask('beenden')).status, 200); await until(() => quit === 1);
  if (trayCommand()) { const [file, args] = trayCommand(), child = spawn(file, args, {windowsHide: true, env: {...trayEnv(base, hub.tray.key), RED_LOOP_TRAY_TEST: '1'}}); let out = ''; child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; }); const code = await new Promise(r => child.once('exit', r)); assert.equal(code, 0, out); assert.match(out, /SYMBOL .*(Pause|pausiert)/i); if (process.platform === 'darwin') { assert.match(out, /KLICK false/); assert.equal(hub.state.paused, false); } }
});
test('Installer für Windows holt RED Loop und fasst fremde Ordner nicht an', {skip: !isWin && 'nur unter Windows'}, t => {
  const {dir, origin} = install(t), run = folder => spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(ROOT, 'hub/installer/windows.ps1'), '-Folder', folder, '-Source', origin, '-NoStart', '-NoLinks'], {encoding: 'utf8', timeout: 60_000}); const a = run(path.join(dir, 'neu')); assert.equal(a.status, 0, a.stdout + a.stderr); assert.ok(existsSync(path.join(dir, 'neu/hub/server.mjs'))); assert.equal(run(path.join(dir, 'neu')).status, 0); mkdirSync(path.join(dir, 'voll')); writeFileSync(path.join(dir, 'voll/x.txt'), 'x'); const b = run(path.join(dir, 'voll')); assert.equal(b.status, 1); assert.match(b.stdout, /nicht leer/);
});
// Hier geht es um die kleine App ohne Xcode. Die grosse baut, öffnet und fotografiert der Lauf «hub on Mac» mit demselben Installer.
test('Installer für den Mac holt RED Loop und baut eine App', {skip: spawnSync('zsh', ['--version']).status !== 0 && 'braucht zsh'}, t => {
  const {dir, origin} = install(t), run = folder => spawnSync('zsh', [path.join(ROOT, 'RED-Loop-Installieren.command')], {encoding: 'utf8', input: '', env: {...process.env, RED_LOOP_SOURCE: origin, RED_LOOP_FOLDER: folder, RED_LOOP_APPS: path.join(dir, 'Apps'), RED_LOOP_NO_START: '1', RED_LOOP_SIMPLE: '1'}}); const a = run(path.join(dir, 'ne u')); assert.equal(a.status, 0, a.stdout + a.stderr); assert.match(readFileSync(path.join(dir, 'Apps/RED Loop.app/Contents/MacOS/red-loop'), 'utf8'), /cd '.*ne u'/); mkdirSync(path.join(dir, 'voll')); writeFileSync(path.join(dir, 'voll/x.txt'), 'x'); assert.equal(run(path.join(dir, 'voll')).status, 1);
});
