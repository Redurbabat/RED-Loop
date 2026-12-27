import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync, rmSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {judgePackage, near} from '../hub/lib/packages.mjs';
import {good, setup, settle} from './mac-hub-helfer.mjs';

const json = (body, status = 200) => ({ok: status < 400, status, json: async () => body}), DAY = 86_400_000, old = new Date(Date.now() - 900 * DAY).toISOString();
const registry = async url => { const u = String(url); if (u.includes('downloads')) return json({downloads: u.includes('selten') ? 3 : 90_000}); if (/erfunden/.test(u)) return json({}, 404); if (/kaputt/.test(u)) throw new Error('weg'); return json({time: {created: /frisch/.test(u) ? new Date(Date.now() - 4 * DAY).toISOString() : old}, 'dist-tags': {latest: '1.0.0'}, versions: {'1.0.0': {scripts: /skript/.test(u) ? {postinstall: 'node x'} : {}}}}); };
const writes = files => async (id, o) => { if (/Programmierer/.test(o.prompt) && o.write) { for (const [f, text] of Object.entries(files)) text === null ? rmSync(path.join(o.cwd, f), {force: true}) : (mkdirSync(path.dirname(path.join(o.cwd, f)), {recursive: true}), writeFileSync(path.join(o.cwd, f), text)); return {ok: true, text: 'Gemacht'}; } return good(id, o); };

test('Pakete: erfunden, frisch, selten, Doppelgänger, Skript und fremde Quelle fallen auf', async () => {
  const why = async (name, wanted = '^1.0.0', kind = 'npm') => (await judgePackage({kind, name, wanted}, {get: registry})).join(' ');
  assert.equal(await why('gutes-paket'), ''); assert.match(await why('erfunden'), /gibt es nicht/); assert.match(await why('frisch'), /erst seit 4 Tagen/); assert.match(await why('selten'), /kaum benutzt/); assert.match(await why('skript'), /eigene Befehle/); assert.match(await why('kaputt'), /nicht prüfen/);
  assert.match(await why('lodahs'), /«lodash»/); assert.match(await why('x', 'github:a/b'), /nicht aus dem öffentlichen/); assert.match(await why('../boese'), /ungültigen Namen/); assert.match(await why('postinstall', 'node boese.js', 'script'), /von selbst/);
  assert.ok(near('reqests', 'requests')); assert.ok(!near('react', 'react')); assert.ok(!near('vue', 'vite'));
});
test('Neue Pakete warten auf ein Ja. Nein lässt sie entfernen', async t => {
  let fixed = ''; const {hub, p} = await setup(t, async (id, o) => { if (/erlaubt das nicht/.test(o.prompt)) { fixed = o.prompt; writeFileSync(path.join(o.cwd, 'package.json'), '{"name":"x"}'); return {ok: true, text: 'Weg'}; } return writes({'package.json': JSON.stringify({dependencies: {'gutes-paket': '^1', erfunden: '^1'}, scripts: {postinstall: 'node x'}})})(id, o); }); hub.fetchPackages = registry; await hub.updateProject(p.id, {test: 'true'});
  const {id} = await hub.addTask({text: 'Paket', project: p.id}), a = await settle(hub, id, 'frage'); assert.equal(a.asks, 'pakete'); assert.equal(a.questions.length, 2); assert.ok(a.notes.includes('Neues Paket: gutes-paket')); assert.equal(a.tested, null);
  await hub.answer(id, 'nein'); await settle(hub, id, 'freigabe'); assert.match(fixed, /«erfunden»/);
  const b = await hub.addTask({text: 'Paket zwei', project: p.id}); await settle(hub, b.id, 'frage'); await hub.answer(b.id, 'ja'); const c = await settle(hub, b.id, 'freigabe'); assert.equal(c.tested, true); assert.match(c.notes.join(), /Von dir erlaubt: erfunden/);
});
test('Viele gelöschte Dateien halten die Freigabe an', async t => {
  const {hub, p} = await setup(t, writes(Object.fromEntries(['a', 'b', 'c', 'd'].map(n => [`alt/${n}.txt`, null])))); mkdirSync(path.join(p.path, 'alt')); for (const n of 'abcd') writeFileSync(path.join(p.path, 'alt', `${n}.txt`), n); execFileSync('git', ['add', '-A'], {cwd: p.path}); execFileSync('git', ['commit', '-qm', 'alt'], {cwd: p.path});
  const {id} = await hub.addTask({text: 'Weg damit', project: p.id}), a = await settle(hub, id, 'freigabe'); assert.equal(a.deleted.n, 4); await assert.rejects(hub.approve(id, a.commit), /löscht 4 von/); await hub.approve(id, a.commit, {force: true}); assert.equal(hub.task(id).status, 'fertig');
});
test('Rechte pro Projekt gelten auf dem Server', async t => {
  const seen = []; const {hub, p} = await setup(t, async (id, o) => { seen.push(o.web); return good(id, o); }); await hub.updateProject(p.id, {rights: {change: false, web: false, unsinn: true}}); assert.deepEqual(Object.keys(hub.project(p.id).rights), ['change', 'run', 'web', 'apps', 'push', 'cloud']);
  await assert.rejects(hub.addTask({text: 'x', project: p.id}), /nichts ändern/); const r = await hub.addTask({text: 'Frage', project: p.id, kind: 'research'}); await settle(hub, r.id, 'fertig'); assert.deepEqual(seen, [false]);
  await hub.updateProject(p.id, {rights: {change: true, run: false}}); await assert.rejects(hub.addTask({text: '', project: p.id, kind: 'check'}), /keine Befehle/); const b = await hub.addTask({text: 'Bauen', project: p.id}), done = await settle(hub, b.id, 'freigabe'); assert.equal(done.tested, null); assert.match(done.notes.join(), /keine Befehle laufen/); await assert.rejects(hub.shell('echo 1', done), /keine Befehle/);
});
test('Not-Stopp hält alles an und lässt sich fortsetzen', async t => {
  let slow = true; const {hub, p} = await setup(t, async (id, o) => { if (slow && /Programmierer/.test(o.prompt)) await new Promise(r => { if (o.signal.aborted) return r(); o.signal.addEventListener('abort', r); }); return o.signal.aborted ? {stopped: true} : good(id, o); }); const {id} = await hub.addTask({text: 'Lang', project: p.id});
  for (let i = 0; i < 200 && hub.running.get(id)?.role !== 'developer'; i++) await new Promise(r => setTimeout(r, 25)); assert.deepEqual(await hub.stopAll(), {stopped: 1}); assert.equal(hub.task(id).status, 'gestoppt'); assert.equal(hub.state.paused, true);
  slow = false; await hub.resume(id); assert.equal(hub.running.size, 0); await hub.pauseAll(false); await settle(hub, id, 'freigabe');
});
