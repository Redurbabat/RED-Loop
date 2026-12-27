import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, mkdirSync, writeFileSync} from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import {atlasCommand, codexApps, codexClosed, splitCommand} from '../hub/lib/apps.mjs';
import {online} from '../hub/lib/care.mjs';
import {unlock} from '../hub/lib/git.mjs';
import {Hub} from '../hub/lib/hub.mjs';
import {openStore} from '../hub/lib/store.mjs';
import {app, clear, good, settle, setup, sh, tempDir, until} from './mac-hub-helfer.mjs';

const MIN = 60_000, start = new Date('2026-12-27T22:00:00').getTime(), ROUTE = 'workspace routing discovery failed'; // so meldet sich Codex ohne Netz
/** Dauerlauf mit eigener Uhr. `world` sagt, ob das Internet da ist. */
async function night(t, engine) {
  const world = {now: start, up: true}, {hub, p, dir, store, root} = await setup(t, (id, o) => engine(world, id, o)); hub.now = () => new Date(world.now); hub.probeNet = async () => world.up; hub.codexHome = path.join(dir, 'codex');
  const said = []; hub.notify = async text => { said.push(text); }; await hub.startShift({project: p.id, until: start + 8 * 60 * MIN}); return {world, hub, p, dir, store, root, said};
}

test('Nacht ohne Internet: der Dauerlauf wartet, meldet es einmal und macht danach beim selben Auftrag weiter', async t => {
  const {world, hub, said} = await night(t, async (w, id, o) => w.up ? good(id, o) : {ok: false, error: ROUTE}); const first = hub.state.shift.task; await settle(hub, first, 'freigabe'); world.up = false; await hub.shiftStep(); const {task} = hub.state.shift; assert.notEqual(task, first);
  for (let i = 0; i < 12; i++) { await settle(hub, task, 'limit'); assert.equal(hub.task(task).error, 'Kein Internet'); await hub.shiftStep(); world.now += 5 * MIN + 1; hub.tick(); }
  await settle(hub, task, 'limit'); assert.equal(hub.state.shift.ended, null, 'der Lauf lebt noch'); assert.equal(hub.state.shift.fails, 0); assert.equal(said.filter(x => /Kein Internet/.test(x)).length, 1);
  world.up = true; world.now += 5 * MIN + 1; hub.tick(); await settle(hub, task, 'freigabe'); assert.equal(hub.task(task).offline, undefined); await hub.stopShift();
});
test('Kurzer Aussetzer: bis zu drei neue Versuche, auch wenn das Netz schon wieder da ist, dann ein ehrlicher Fehler', async t => {
  let n = 0; const {hub, p} = await setup(t, async () => { n++; return {ok: false, error: 'stream disconnected before completion'}; }); let now = start; hub.now = () => new Date(now); const {id} = await hub.addTask({text: 'x', project: p.id});
  for (let i = 0; i < 3; i++) { await settle(hub, id, 'limit'); now += 5 * MIN + 1; hub.tick(); } await settle(hub, id, 'fehler'); assert.equal(n, 4);
});
test('Echte Fehler einer KI bleiben Fehler, und nach zwölf Stunden ohne Netz ist Schluss', async t => {
  const {hub, p} = await setup(t, async () => ({ok: false, error: 'kaputt'})); await settle(hub, (await hub.addTask({text: 'x', project: p.id})).id, 'fehler');
  let now = start; hub.now = () => new Date(now); hub.probeNet = async () => false; const {id} = await hub.addTask({text: 'y', project: p.id}); await settle(hub, id, 'limit'); now += 13 * 60 * MIN; hub.tick(); await settle(hub, id, 'fehler');
});
test('Ob das Internet da ist, prüft RED Loop selbst', async t => {
  const s = net.createServer(c => c.destroy()); await new Promise(r => s.listen(0, '127.0.0.1', r)); const {port} = s.address(); assert.equal(await online(['127.0.0.1'], port), true); await new Promise(r => s.close(r)); assert.equal(await online(['127.0.0.1'], port, 1500), false); assert.ok(t);
});
test('Speicher läuft mitten im Auftrag voll: der Schritt wartet und läuft weiter, sobald Platz da ist', async t => {
  let free = 50, hit = 0; const {hub, p} = await setup(t, async (id, o) => { if (o.write && !hit++) { free = 0; throw new Error('ENOSPC: no space left on device, write'); } return good(id, o); }); hub.readDisk = async () => ({bavail: free, bsize: 2 ** 30, blocks: 100});
  const {id} = await hub.addTask({text: 'x', project: p.id}); await until(() => hit && !hub.running.size, 'Abbruch'); assert.equal(hub.task(id).status, 'wartet'); hub.tick(); assert.equal(hub.running.size, 0); assert.match(hub.waitReason(hub.task(id)), /Speicherplatz/);
  free = 50; hub.disk = null; await hub.space(); hub.tick(); await settle(hub, id, 'freigabe'); assert.equal(hit, 2);
});
test('Absturz mitten in der Nacht: nach dem Neustart geht derselbe Auftrag weiter, auch mit liegen gebliebener Git-Sperre', async t => {
  let stuck; const {hub, dir, world, store} = await night(t, async (w, id, o) => { if (o.write && !stuck) { stuck = o.cwd; return new Promise(() => {}); } return good(id, o); }); await until(() => stuck, 'mitten im Schreiben'); const {task, id} = hub.state.shift; await store.saveState();
  writeFileSync(path.join(sh(stuck, 'rev-parse', '--absolute-git-dir'), 'index.lock'), '');
  const again = new Hub(await openStore(path.join(dir, 'home')), {engine: good, now: () => new Date(world.now), probeEngine: async () => ({ready: true, note: 'Bereit'})}); again.codexHome = hub.codexHome; await again.refreshEngines(); assert.equal(again.state.shift.id, id); assert.equal(again.task(task).status, 'wartet');
  again.tick(); await settle(again, task, 'freigabe'); await again.shiftStep(); assert.notEqual(again.state.shift.task, task); await settle(again, again.state.shift.task, 'freigabe'); assert.ok(again.task(again.state.shift.task).base.startsWith(again.task(task).commit)); await again.stopShift();
});
test('Die Git-Sperre im Projekt selbst fasst RED Loop nie an', async t => {
  const dir = tempDir('sperre-'); t.after(() => clear(dir)); const root = app(dir, 'p'), lock = path.join(root, '.git', 'index.lock'); writeFileSync(lock, ''); await unlock(root); assert.ok(existsSync(lock));
});
test('RED Atlas: Startbefehl kommt aus Claude Code, auch mit Leerzeichen im Pfad; fehlt es, gibt es keinen Vorschlag', async t => {
  const dir = tempDir('atlas-'); t.after(() => clear(dir)); assert.equal(await atlasCommand(dir), null); writeFileSync(path.join(dir, '.claude.json'), '{kaputt'); assert.equal(await atlasCommand(dir), null); mkdirSync(path.join(dir, 'x'));
  const command = 'C:\\Users\\a b\\RED Atlas Studio.exe'; writeFileSync(path.join(dir, '.claude.json'), JSON.stringify({mcpServers: {'red-atlas-studio': {command, args: ['--mcp']}}})); assert.deepEqual(splitCommand(await atlasCommand(dir)), {command, args: ['--mcp']});
  assert.ok(codexApps([{key: 'a', app: {name: 'A', type: 'command', command: 'x'}, tools: ['t']}]).args.includes('mcp_servers.a.tool_timeout_sec=1200'), 'Rechnen dauert Minuten');
});
test('Codex: eigene Verbindungen des Besitzers sind in jedem Lauf aus, nur die Apps von RED Loop gelten', async t => {
  const dir = tempDir('codex-'), off = args => args.filter(x => x !== '-c'), always = ['features.apps=false', 'features.plugins=false']; t.after(() => clear(dir)); assert.deepEqual(off(await codexClosed([], dir)), always);
  writeFileSync(path.join(dir, 'config.toml'), ["model = 'x'", '[mcp_servers.studio]', "command = 'C:\\a b\\Studio.exe'", 'args = ["--mcp"]', '', '[mcp_servers.studio.env]', 'A = "b"', '[mcp_servers.netz]', 'url = "https://x.y/mcp"', '[mcp_servers.andere]', 'command = "npx"', '[desktop]', "command = 'x'"].join('\n'));
  assert.deepEqual(off(await codexClosed([], dir)), [...always, ...['studio', 'netz', 'andere'].map(n => `mcp_servers.${n}.enabled=false`)]); assert.ok(!(await codexClosed(['netz'], dir)).includes('mcp_servers.netz.enabled=false'), 'die eigene App bleibt an');
});
