import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {run} from '../hub/lib/exec.mjs';
import {readCode, safePath} from '../hub/lib/drafts.mjs';
import {AWAKE, TOAST, accountRing, behindShim, findProgram, isWin, killTree, launch, oddName, powershell, shellFile, startScript, winAutostart} from '../hub/lib/windows.mjs';

const only = {skip: isWin ? false : 'nur unter Windows', timeout: 120_000}, ROOT = fileURLToPath(new URL('..', import.meta.url));
const box = t => { const dir = mkdtempSync(path.join(tmpdir(), 'red win & ü-')); t.after(() => rmSync(dir, {recursive: true, force: true, maxRetries: 10, retryDelay: 200})); return dir; };
const until = async (check, what) => { for (let i = 0; i < 300; i++) { if (await check()) return; await new Promise(r => setTimeout(r, 100)); } throw new Error(`${what} nicht erreicht`); };
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };

test('Programme suchen: nur im PATH, nie im Arbeitsordner', () => {
  const env = {Path: 'C:\\A;.;"C:\\B b"', USERPROFILE: 'C:\\U', APPDATA: 'C:\\U\\R', SystemRoot: 'C:\\Windows'}, has = (...list) => f => list.includes(f);
  assert.equal(findProgram('git', env, has('git.exe', '.\\git.exe', 'C:\\B b\\git.exe')), 'C:\\B b\\git.exe'); assert.equal(findProgram('git', env, has('git.exe', '.\\git.exe')), null); assert.equal(findProgram('.\\git', env, () => true), null);
  assert.equal(findProgram('claude', env, has('C:\\U\\.local\\bin\\claude.exe')), 'C:\\U\\.local\\bin\\claude.exe'); assert.equal(findProgram('codex', env, has('C:\\U\\R\\npm\\codex.cmd')), 'C:\\U\\R\\npm\\codex.cmd');
  assert.equal(launch('fehlt', [], env, {win: true, exists: () => false}), null); assert.deepEqual(launch('x', ['a'], env, {win: false}), {command: 'x', args: ['a'], options: {detached: true}});
  assert.deepEqual(launch('git', ['status'], env, {win: true, exists: has('C:\\A\\git.exe')}).args, ['-c', 'core.longpaths=true', 'status']);
});
test('Hinter npm-Dateien wird das echte Programm gestartet', () => {
  const js = 'C:\\n\\node_modules\\@openai\\codex\\bin\\codex.js', text = '@ECHO off\r\nendLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js" %*\r\n';
  assert.deepEqual(behindShim('C:\\n\\codex.cmd', {read: () => text, exists: f => f === js}), {command: process.execPath, args: [js]});
  assert.deepEqual(behindShim('C:\\n\\claude.cmd', {read: () => 'CALL :find_dp0\r\n"%~dp0\\node_modules\\c\\claude.exe" %*', exists: f => f.endsWith('claude.exe')}), {command: 'C:\\n\\node_modules\\c\\claude.exe', args: []});
  assert.equal(behindShim('C:\\n\\x.cmd', {read: () => 'echo hallo', exists: () => false}), null);
});
test('Gefährliche Windows-Namen und Zeilenenden', () => {
  for (const x of ['a.pem::$DATA', 'GIT~1', '.git.', '.git ']) assert.ok(oddName(x, true), x); for (const x of ['a.js', '..', 'ü b.ts', '.github']) assert.ok(!oddName(x, true), x); assert.equal(safePath('a\\b.js'), 'a/b.js');
  assert.equal(readCode('<<<<<<< SUCHEN\nb\nc\n=======\nd\n>>>>>>> ERSETZEN', 'a\r\nb\r\nc\r\n').text, 'a\r\nd\r\n');
  const s = startScript({node: "C:\\it's\\node.exe", server: 'C:\\s.mjs', home: 'C:\\h', port: 7}); assert.ok(s.startsWith('\ufeff') && s.includes("'C:\\it''s\\node.exe'"));
});

test('Windows: Befehle laufen in der Shell von Git', only, async t => {
  const dir = box(t); assert.ok(shellFile()); const r = await run(shellFile(), ['-c', 'echo "$WORT ü" && echo x > "$ZIEL/a.txt" && npm --version'], {cwd: dir, env: {...process.env, WORT: 'hallo', ZIEL: dir}});
  assert.equal(r.code, 0, r.out); assert.match(r.out, /hallo ü/); assert.ok(existsSync(path.join(dir, 'a.txt'))); assert.equal((await run('gibt-es-nicht', [])).reason, 'start');
  writeFileSync(path.join(dir, 'whoami.cmd'), '@echo falsch'); assert.doesNotMatch((await run('whoami', [], {cwd: dir})).out, /falsch/);
});
test('Windows: Sonderzeichen kommen heil durch cmd-Dateien', only, async t => {
  const dir = box(t), args = ['a b', '"zitat"', '100%PATH%', 'x&calc', 'a^b|c>d<e', '(k)!', 'ende\\', '']; writeFileSync(path.join(dir, 'zeig.mjs'), 'console.log(JSON.stringify(process.argv.slice(2)))'); writeFileSync(path.join(dir, 'zeig.cmd'), `@set "ZIEL=%~dp0zeig.mjs"\r\n@node "%ZIEL%" %*\r\n`);
  const env = {...process.env, PATH: `${dir};${process.env.PATH}`}; const start = launch('zeig', args, env); assert.ok(start.options.windowsVerbatimArguments); const r = await run('zeig', args, {env}); assert.deepEqual(JSON.parse(r.out), args);
});
test('Windows: Stopp beendet auch Unterprogramme', only, async t => {
  const dir = box(t), stop = new AbortController(), file = path.join(dir, 'pid'); writeFileSync(path.join(dir, 'kind.mjs'), `import {writeFileSync} from 'node:fs';writeFileSync(${JSON.stringify(file)},String(process.pid));setInterval(()=>{},1000)`);
  const going = run(shellFile(), ['-c', 'node kind.mjs; echo danach'], {cwd: dir, signal: stop.signal}); await until(() => existsSync(file) && readFileSync(file, 'utf8'), 'Start'); const pid = Number(readFileSync(file, 'utf8')); assert.ok(alive(pid)); stop.abort(); assert.equal((await going).reason, 'stopped'); await until(() => !alive(pid), 'Ende');
});
test('Windows: Schlüssel mit dem Konto schützen', only, async t => {
  const dir = box(t), ring = accountRing(dir, run), key = Buffer.alloc(32, 7); assert.equal(await ring.read(), null); await ring.write(key); assert.ok((await ring.read()).equals(key)); assert.ok(!readFileSync(path.join(dir, 'schluessel.dpapi'), 'utf8').includes(key.toString('base64')));
});
test('Windows: wach halten und Mitteilung', only, async () => {
  const [command, args] = powershell(AWAKE), child = spawn(command, args, {env: {...process.env, RED_LOOP_PID: String(process.pid)}, stdio: ['ignore', 'pipe', 'pipe']}); let out = ''; child.stdout.on('data', x => out += x); child.stderr.on('data', x => out += x); await until(() => out, 'Antwort'); assert.match(out, /^wach/); child.kill();
  const r = await run(...powershell(TOAST), {env: {...process.env, RED_LOOP_TITLE: 'Test "1"', RED_LOOP_TEXT: 'ü $x'}, timeout: 60_000}); console.log('Mitteilung:', r.code, r.out.slice(0, 400));
});
test('Windows: Doppelklick-Datei und automatischer Start', {...only, skip: isWin && process.env.GITHUB_ACTIONS ? false : 'nur auf dem Windows-Rechner von GitHub'}, async t => {
  const dir = box(t), port = 7931, up = p => fetch(`http://127.0.0.1:${p}/api/boot`).then(r => r.status === 401, () => false);
  const one = spawn(process.env.ComSpec, ['/d', '/s', '/c', `""${path.join(ROOT, 'RED-Loop-Windows.cmd')}""`], {windowsVerbatimArguments: true, stdio: 'ignore', env: {...process.env, RED_LOOP_HOME: path.join(dir, 'eins'), RED_LOOP_PORT: String(port)}}); t.after(() => killTree(one, 'SIGKILL', true)); await until(() => up(port), 'Start per Doppelklick');
  const home = path.join(dir, 'zwei ü'); mkdirSync(home); assert.equal(await winAutostart.on(run), false); await winAutostart.set(true, {home, port: port + 1, server: path.join(ROOT, 'hub', 'server.mjs')}, run); t.after(() => winAutostart.set(false, {home}, run)); assert.equal(await winAutostart.on(run), true);
  const saved = await run(...powershell(`[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes((Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run').'RED Loop'))`)), line = Buffer.from(saved.out.trim(), 'base64').toString(); assert.ok(line.length <= 260, String(line.length)); const two = spawn(line, {shell: true}); let said = ''; two.stdout.on('data', d => said += d); two.stderr.on('data', d => said += d); t.after(() => killTree(two, 'SIGKILL', true)); await until(() => up(port + 1), 'automatischer Start').catch(e => { const f = path.join(home, 'server.log'); throw new Error(`${e.message}\n${line}\n${said}\n${existsSync(f) ? readFileSync(f, 'utf16le') : 'kein Protokoll'}\n${readFileSync(path.join(home, 'start.ps1'), 'utf8')}`); });
  await winAutostart.set(false, {home}, run); assert.equal(await winAutostart.on(run), false); killTree(two, 'SIGKILL', true); killTree(one, 'SIGKILL', true);
});

test('Sandbox: läuft auch neben einem offenen Git Bash, samt Git-Haken, und kann ihre Programme nicht ändern', only, async t => {
  const {winBox} = await import('../hub/lib/winbox.mjs'), {shellFile} = await import('../hub/lib/windows.mjs'), dir = box(t), home = path.join(dir, 'home'), hubHome = path.join(home, '.red-loop'), cwd = path.join(hubHome, 'worktrees', 'p', 'x'), next = path.join(hubHome, 'worktrees', 'p', 'y'); mkdirSync(cwd, {recursive: true}); mkdirSync(next); writeFileSync(path.join(next, 'z'), 'fremd');
  const other = spawn(shellFile(), ['-c', 'echo da; read x'], {stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true}); await new Promise(r => other.stdout.once('data', r)); t.after(() => killTree(other, 'SIGKILL', true));
  const go = async command => { const b = await winBox({command, cwd, hubHome, home, env: process.env}); return run(b.file, b.args, {cwd, env: b.env, timeout: 90_000}); };
  const a = await go(`git init -q r && cd r && printf '#!/bin/sh\necho haken\n' > .git/hooks/pre-commit && git -c user.name=a -c user.email=a@b commit --allow-empty -qm x && bash -c 'echo innen'; exit 7`); assert.equal(a.code, 7, a.out); assert.match(a.out, /haken/); assert.match(a.out, /innen/);
  const late = path.join(next, '..', 'spaet'); mkdirSync(late); writeFileSync(path.join(late, 'z'), 'fremd'); assert.equal((await go('node -e "require(\'fs\').realpathSync(process.cwd())"')).code, 0);
  const n = await go('cat ../y/z; cat ../spaet/z; echo x > ../y/neu; echo x > ../neu; exit 0'); assert.doesNotMatch(n.out, /fremd/); assert.equal(existsSync(path.join(next, 'neu')) || existsSync(path.join(next, '..', 'neu')), false);
  const all = await Promise.all(Array.from({length: 4}, () => go('echo hallo | grep hallo'))); assert.deepEqual(all.map(r => r.code), [0, 0, 0, 0], all.map(r => r.out).join());
  const b = await go('echo x > /usr/bin/grep.exe || echo x > /usr/bin/neu.txt'); assert.notEqual(b.code, 0, b.out); assert.equal((await go('echo hallo | grep hallo')).code, 0);
});
test('Sandbox: schreibt nur im Arbeitsordner und liest keine Schlüssel', only, async t => {
  const {winBox} = await import('../hub/lib/winbox.mjs'), dir = box(t), home = path.join(dir, 'home'), hubHome = path.join(home, '.red-loop'), cwd = path.join(hubHome, 'worktrees', 'a b'), outside = path.join(dir, 'draussen.txt'), secret = path.join(hubHome, 'config.json'), ssh = path.join(home, '.ssh');
  mkdirSync(cwd, {recursive: true}); mkdirSync(ssh); writeFileSync(secret, 'geheim'); writeFileSync(path.join(ssh, 'id'), 'geheim');
  const go = async command => { const b = await winBox({command, cwd, hubHome, home, env: {...process.env, AUSSEN: outside, GEHEIM: secret, SSH: path.join(ssh, 'id'), WERT: 'ü & "x"'}}); return run(b.file, b.args, {cwd, env: b.env, timeout: 90_000}); };
  const a = await go('echo "$WERT" > da.txt && mkdir -p unter/ordner && echo x > unter/ordner/y && cat da.txt && node -e "console.log(6*7)"; exit 7'); assert.equal(a.code, 7, a.out); assert.match(a.out, /42/); assert.match(readFileSync(path.join(cwd, 'da.txt'), 'utf8'), /ü & "x"/);
  assert.notEqual((await go('echo x > "$AUSSEN"')).code, 0); assert.equal(existsSync(outside), false); for (const v of ['GEHEIM', 'SSH']) { const r = await go(`cat "$${v}"`); assert.notEqual(r.code, 0); assert.doesNotMatch(r.out, /geheim/); } assert.equal(readFileSync(secret, 'utf8'), 'geheim');
  assert.notEqual((await go('node -e "require(\'fs\').readFileSync(process.env.GEHEIM)"')).code, 0);
});
