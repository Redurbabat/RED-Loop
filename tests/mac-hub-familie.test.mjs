import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {LOOK, contrast, lookCss, newFilms, pale, readLook} from '../hub/lib/familie.mjs';
import {app, clear, good, setup, settle, tempDir, until} from './mac-hub-helfer.mjs';

test('Gemeinsames Design: Farben werden geprüft, Blasses fällt auf, nur eingeschaltete Apps bekommen es', async t => {
  assert.equal(Math.round(contrast('#000000', '#ffffff')), 21); assert.deepEqual(pale(LOOK), []); const faint = structuredClone(LOOK); faint.hell.leise = '#cccccc'; assert.deepEqual(pale(faint).map(x => x.what), ['Leiser Text auf Hintergrund', 'Leiser Text auf Karten']);
  for (const bad of [{...LOOK, schrift: 'x;} body{'}, {...LOOK, ecken: 99}, {...LOOK, abstand: '4px'}, {...LOOK, hell: {...LOOK.hell, farbe: 'red'}}, {}]) assert.throws(() => readLook(bad)); assert.match(lookCss(readLook(LOOK)), /--accent: #b81f40;[^]*prefers-color-scheme: dark/);
  const seen = [], {hub, p} = await setup(t, async (id, o) => { seen.push(o.prompt); return good(id, o); }); await assert.rejects(async () => hub.lookTask(p.id), /zuerst ein/);
  const a = await hub.addTask({text: 'Knopf grösser', project: p.id, kind: 'design'}); await settle(hub, a.id, 'freigabe'); assert.ok(seen.every(s => !s.includes('GEMEINSAMES DESIGN')));
  seen.length = 0; await hub.updateProject(p.id, {look: 'an'}); await hub.saveLook({...LOOK, regeln: 'Nur ein roter Knopf'}); const b = await hub.lookTask(p.id); await settle(hub, b.id, 'freigabe'); assert.ok(seen.some(s => /GEMEINSAMES DESIGN[^]*--accent: #b81f40[^]*Nur ein roter Knopf/.test(s))); assert.equal((await hub.family()).apps[0].look, true);
});

test('Meine Apps: starten aus dem eigenen Ordner, nur einmal, und sauber beenden', async t => {
  const {hub, p, root} = await setup(t, good, {files: {'index.html': '<!doctype html><title>Eigene App</title><h1>Hallo</h1>'}}); t.after(() => hub.appStopAll());
  let a = (await hub.family()).apps[0]; assert.equal(a.web, true); assert.equal(a.run, null); assert.ok(a.at > 0); const {url} = await hub.appStart(p.id); assert.match(await (await fetch(url)).text(), /Eigene App/); assert.equal((await hub.appStart(p.id)).url, url); assert.equal((await hub.family()).apps[0].run, url);
  await hub.appStop(p.id); await assert.rejects(fetch(url)); assert.equal((await hub.family()).apps[0].run, null);
  writeFileSync(path.join(root, 'start.mjs'), "import http from 'node:http';http.createServer((q,r)=>r.end('Befehl')).listen(process.env.PORT,'localhost')"); await hub.updateProject(p.id, {serve: 'node start.mjs'}); const x = await hub.appStart(p.id); assert.equal(await (await fetch(x.url)).text(), 'Befehl'); await hub.appStop(p.id); await assert.rejects(fetch(x.url));
  await hub.updateProject(p.id, {serve: 'node -e "process.exit(3)"'}); await assert.rejects(hub.appStart(p.id), /beendet/); assert.equal(hub.homes.size, 0);
  await hub.updateProject(p.id, {rights: {run: false}}); await assert.rejects(hub.appStart(p.id), /nichts ausführen/); a = (await hub.family()).apps[0]; assert.equal(a.may, false);
});

test('Jede Woche: zuerst alle Tests, dann ein Bericht mit den drei wichtigsten Aufgaben', async t => {
  let time = new Date(2026, 0, 4, 17, 59); const {hub, p, dir} = await setup(t, good, {files: {'a.js': 'export const a = 1;\n', 'index.html': '<h1>x</h1>'}, config: {weekly: {enabled: true, day: 0, time: '18:00'}, monthly: false}}); hub.now = () => time;
  await hub.updateProject(p.id, {test: 'node -e "process.exit(1)"'}); const q = await hub.addProject({path: app(dir, 'zweite')}); await hub.updateProject(q.id, {test: ''}); const told = []; hub.notify = async text => { if (/^Wochenbericht/.test(text)) told.push(text); };
  await hub.clockwork(); assert.equal(told.length, 0); time = new Date(2026, 0, 4, 18, 1); await hub.clockwork(); assert.equal(hub.state.weekRun.ids.length, 1); assert.equal(told.length, 0, 'wartet auf die Tests'); hub.tick(); await until(() => hub.state.tasks.find(x => x.kind === 'check')?.status === 'fehler' && !hub.running.size, 'Test rot');
  await hub.clockwork(); assert.equal(told.length, 1); assert.match(told[0], /2 wichtigsten Aufgaben:\n1\. app: Rote Tests reparieren\. [^]*2\. zweite: Testbefehl eintragen/); assert.equal(hub.state.weekRun, null); await hub.clockwork(); assert.equal(told.length, 1);
  const now = time.getTime(); hub.state.live = {[q.id]: {url: 'https://x.example', down: now, list: [], at: now}}; hub.shieldSeen = {at: 1, projects: {[q.id]: {holes: [{name: 'x', level: 4}], secrets: []}}}; assert.deepEqual((await hub.weekTop()).map(x => [x.kind, x.project]), [['live', q.id], ['tests', p.id], ['projekt', q.id]]);
  hub.state.paused = true; const {id} = await hub.repairTests(p.id); assert.equal((await hub.repairTests(p.id)).id, id); assert.ok(!(await hub.weekTop()).some(x => x.kind === 'tests')); await assert.rejects(hub.repairTests(q.id), /keine Tests rot/);
  // Bleibt ein Test hängen oder ist alles pausiert, kommt der Bericht nach drei Stunden trotzdem.
  hub.state.weekRun = {at: now, ids: [id]}; await hub.weekEnd(); assert.equal(told.length, 1); time = new Date(now + 3 * 3_600_000 + 1); await hub.weekEnd(); assert.equal(told.length, 2);
});

test('Video über Nacht: nur mit erlaubten Werkzeugen, und fertig ist es erst, wenn es im Studio liegt', async t => {
  const names = ['uebersicht', 'auftrag_nehmen', 'arbeit_melden', 'szene_rechnen', 'studio_einstellen', 'video_schneiden', 'etwas_loeschen'], list = names.map(name => ({name, label: name, does: '', reads: name === 'uebersicht'})); let view = {offene_auftraege: [{id: 'v1'}], alle_videos: [{id: 'v1', titel: 'Regenschirm', status: 'auftrag'}, {id: 'v0', titel: 'Alt', status: 'freigabe'}]}, build = false; const seen = [];
  const {hub, p} = await setup(t, async (id, o) => { seen.push(o); if (build) view = {offene_auftraege: [], alle_videos: [{id: 'v1', titel: 'Regenschirm', status: 'freigabe'}, {id: 'v0', titel: 'Alt', status: 'freigabe'}]}; return {ok: true, text: 'Alles gerechnet.'}; });
  const run = async () => { const x = await hub.addTask({project: p.id, kind: 'atlas'}); return settle(hub, x.id, 'fertig', 'fehler'); }; assert.match((await run()).error, /Verbinde zuerst/); assert.equal((await hub.family()).atlas, null); await assert.rejects(hub.atlasAllow(), /Verbinde/);
  hub.config.apps.push({id: 'aaaa1111', name: 'RED Atlas Studio', type: 'command', command: 'gibt-es-nicht', list, reads: ['uebersicht'], tools: ['uebersicht']}); hub.openAtlas = async () => ({ask: async (m, {name}) => { assert.equal(name, 'uebersicht'); return {content: [{type: 'text', text: JSON.stringify(view)}]}; }, end: async () => {}});
  assert.match((await run()).error, /Erlaube zuerst/); assert.ok((await hub.family()).atlas.missing.includes('szene_rechnen')); await hub.atlasAllow(); assert.deepEqual(hub.config.apps[0].tools, names.slice(0, 6)); assert.deepEqual((await hub.family()).atlas.missing, []);
  const bad = await run(); assert.match(bad.error, /kein neues fertiges Video/); assert.match(bad.out.research, /Alles gerechnet/); assert.match(seen.at(-1).prompt, /Freigeben und posten darfst du nie/); assert.equal(seen.at(-1).write, false); assert.ok(seen.at(-1).mcp.tools.some(x => x.endsWith('__szene_rechnen')) && !seen.at(-1).mcp.tools.some(x => /loeschen/.test(x)));
  build = true; const ok = await run(); assert.equal(ok.status, 'fertig'); assert.match(ok.out.research, /^Fertig im Studio: «Regenschirm»\./); assert.deepEqual(newFilms(view, view), []);
});
