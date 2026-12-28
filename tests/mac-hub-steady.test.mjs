import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {findChrome, openChrome} from '../hub/lib/chrome.mjs';
import {run} from '../hub/lib/exec.mjs';
import {plist, startFiles} from '../hub/lib/mac.mjs';
import {daysLeft} from '../hub/lib/steady.mjs';
import {isWin, startScript} from '../hub/lib/windows.mjs';
import {good, settle, setup, sh, until} from './mac-hub-helfer.mjs';

const GB = 2 ** 30, DAY = 86_400_000;
test('Hängende KI: Stille bricht ab, jedes Lebenszeichen zählt, der Schritt beginnt einmal neu', async t => {
  const loud = await run(process.execPath, ['-e', 'let n = 0; const t = setInterval(() => { console.log(n); if (++n === 8) clearInterval(t); }, 300)'], {idle: 1500, timeout: 30_000}); assert.equal(loud.code, 0); assert.equal(loud.reason, null);
  const quiet = await run(process.execPath, ['-e', 'console.log("los"); setTimeout(() => {}, 60000)'], {idle: 1500, timeout: 50_000}); assert.equal(quiet.reason, 'idle'); assert.match(quiet.out, /los/);
  let n = 0; const {hub, p} = await setup(t, async (id, o) => o.write && !n++ ? {ok: false, stuck: true, error: 'Seit 25 Minuten kam nichts mehr'} : good(id, o)), a = await settle(hub, (await hub.addTask({text: 'Eins', project: p.id})).id, 'freigabe'); assert.equal(a.error, null); assert.ok(hub.logs.some(l => /hängt.*beginnt neu/.test(l.text)));
  const {hub: two, p: q} = await setup(t, async (id, o) => o.write ? {ok: false, stuck: true, error: 'Seit 25 Minuten kam nichts mehr'} : good(id, o)), b = await settle(two, (await two.addTask({text: 'Zwei', project: q.id})).id, 'fehler'); assert.match(b.error, /kam nichts mehr/);
});
test('Chrome stürzt ab: alles scheitert sofort statt nach Minuten', {skip: findChrome() ? false : 'kein Chrome'}, async t => {
  const b = await openChrome(); t.after(() => b.close()); const page = await b.page(), waits = page.run('new Promise(() => {})'), began = Date.now(); page.ask('Browser.crash').catch(() => {});
  await assert.rejects(waits, /abgestürzt|beendet|closed/i); await assert.rejects(page.run('1'), /abgestürzt/); assert.ok(Date.now() - began < 15_000);
});
test('Sicherung proben: spielt wirklich zurück, lässt den echten Stand und keine Reste', async t => {
  const {hub, p, store} = await setup(t, good); await settle(hub, (await hub.addTask({text: 'Eins', project: p.id})).id, 'freigabe'); await assert.rejects(hub.proveBackup(), /noch keine/);
  store.config.telegram.botToken = '123:GEHEIM'; await store.backup('2026-12-01'); const before = readFileSync(path.join(store.home, 'config.json'), 'utf8'), r = await hub.proveBackup(); assert.equal(r.ok, true, r.why); assert.equal(r.tasks, 1); assert.equal(r.projects, 1);
  assert.equal(readFileSync(path.join(store.home, 'config.json'), 'utf8'), before); assert.ok(!hub.state.paused); assert.ok(!readdirSync(store.home).some(n => n.startsWith('probe-')));
  const file = path.join(store.home, 'backups', '2026-12-01', 'state.json'), state = JSON.parse(readFileSync(file, 'utf8')); state.tasks[0].steps = 'kaputt'; writeFileSync(file, JSON.stringify(state)); const bad = await hub.proveBackup(); assert.equal(bad.ok, false); assert.ok(bad.why); assert.equal(hub.state.backupProbe.ok, false); assert.equal(hub.state.tasks.length, 1);
});
test('Speicher: warnt, bevor es eng wird, und nur einmal pro Woche', async t => {
  const at = Date.UTC(2026, 11, 20, 12), list = (from, step, n = 8) => Array.from({length: n}, (_, i) => ({at: at - (n - 1 - i) * DAY, free: (from - i * step) * GB}));
  assert.equal(daysLeft(list(40, 4), at), 2); assert.equal(daysLeft(list(40, 0), at), null); assert.equal(daysLeft(list(40, -3), at), null); assert.equal(daysLeft(list(40, 4, 3), at), null); assert.equal(daysLeft([], at), null);
  const {hub, store} = await setup(t, good), told = []; hub.notify = async x => { told.push(x); }; let now = at + DAY; hub.now = () => new Date(now); store.stats.disk = list(40, 4); hub.readDisk = async () => ({bavail: 9, bsize: GB, blocks: 100}); await hub.diskForecast(); assert.match(told[0], /in etwa 2 Tagen knapp/); await hub.diskForecast(); now += DAY; hub.disk = null; hub.readDisk = async () => ({bavail: 7, bsize: GB, blocks: 100}); await hub.diskForecast(); assert.equal(told.length, 1); assert.equal(store.stats.disk.length, 10);
});
test('Automatischer Start: liest die Orte aus dem Skript und schlägt das Einschalten nur bei offener Arbeit vor', async t => {
  const node = process.execPath, server = isWin ? "C:\\Leute\\O'Neil\\server.mjs" : '/Leute/A&B/server.mjs', text = isWin ? startScript({node, server, home: 'C:\\x', port: 1}) : plist({node: '/usr/bin/node', server, home: '/x', port: 1, env: {}}); assert.deepEqual(startFiles(text), isWin ? [node, server] : ['/usr/bin/node', server]); assert.deepEqual(startFiles('anderes'), []);
  const {hub, p} = await setup(t, good); hub.autostart = false; assert.equal(hub.nextSteps().length, 0); await hub.pauseAll(true); await hub.addTask({text: 'Eins', project: p.id}); assert.equal(hub.nextSteps().at(-1).kind, 'autostart'); hub.autostart = true; assert.equal(hub.nextSteps().length, 0);
});
test('Update zurück: dreimal kein ruhiger Lauf, dann gilt wieder der alte Stand', async t => {
  const {hub, root} = await setup(t, good); let again = 0; hub.restart = () => { again++; }; hub.updateRoot = root; const from = sh(root, 'rev-parse', 'HEAD'); assert.equal(await hub.updateBoot(), null);
  writeFileSync(path.join(root, 'a.js'), 'neu'); sh(root, 'commit', '-qam', 'Neu'); const to = sh(root, 'rev-parse', 'HEAD'), mark = starts => writeFileSync(hub.updateFile(), JSON.stringify({from, to, starts}));
  mark(0); assert.equal(await hub.updateBoot({steady: 30}), 'probe'); await until(() => !existsSync(hub.updateFile())); assert.equal(sh(root, 'rev-parse', 'HEAD'), to);
  mark(0); for (let i = 0; i < 3; i++) assert.equal(await hub.updateBoot(), 'probe'); assert.equal(await hub.updateBoot(), 'zurueck'); assert.equal(sh(root, 'rev-parse', 'HEAD'), from); await until(() => again === 1); assert.equal(hub.config.updateSkip, to); assert.ok(!existsSync(hub.updateFile()));
  writeFileSync(hub.updateFile(), JSON.stringify({from: '--hard', to, starts: 9})); assert.equal(await hub.updateBoot(), null); assert.equal(sh(root, 'rev-parse', 'HEAD'), from);
});
