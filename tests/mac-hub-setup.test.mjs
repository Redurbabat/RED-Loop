import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {comparePng, readPng, writePng} from '../hub/lib/pixels.mjs';
import {best} from '../hub/lib/learn.mjs';
import {checkSetup} from '../hub/lib/mac.mjs';
import {good, setup, settle} from './mac-hub-helfer.mjs';

const plain = (width, height, paint = () => [255, 255, 255, 255]) => { const data = Buffer.alloc(width * height * 4); for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(paint(x, y), (y * width + x) * 4); return writePng({width, height, data}); };
test('Bildvergleich: Anteil, Stellen, Grösse und Rauschen', () => {
  const a = plain(200, 100), box = (x, y) => x >= 20 && x < 40 && y >= 20 && y < 30, b = plain(200, 100, (x, y) => box(x, y) || box(x - 120, y - 50) ? [200, 0, 0, 255] : [255, 255, 255, 255]);
  const r = comparePng(a, b); assert.equal(r.share, 400 / 20_000); assert.equal(r.places.length, 2); assert.equal(r.sized, false); assert.deepEqual([readPng(r.picture).width, readPng(r.picture).height], [200, 100]);
  assert.equal(comparePng(a, a).share, 0); assert.equal(comparePng(a, plain(200, 100, () => [250, 250, 250, 255])).share, 0); assert.equal(comparePng(a, plain(200, 120)).sized, true); assert.equal(comparePng(a, Buffer.from('kein Bild')), null);
  const icon = readPng(readFileSync(new URL('../hub/ui/icon.png', import.meta.url))); assert.ok(icon?.width > 100);
});
test('Vorher und nachher: Der Auftrag kennt den Unterschied', async t => {
  let prompt = ''; const {hub, dir, p} = await setup(t, async (id, o) => { if (/RED UI/.test(o.prompt)) prompt = o.prompt; return good(id, o); }), {writeFileSync} = await import('node:fs');
  writeFileSync(path.join(dir, 'alt.png'), plain(100, 100)); writeFileSync(path.join(dir, 'neu.png'), plain(100, 100, x => x < 10 ? [0, 0, 0, 255] : [255, 255, 255, 255]));
  await hub.updateProject(p.id, {shot: `if grep -q "a = 1;" a.js; then cp '${dir}/alt.png' "$RED_LOOP_SHOT"; else cp '${dir}/neu.png' "$RED_LOOP_SHOT"; fi`}); const {id} = await hub.addTask({text: 'Knopf', project: p.id, kind: 'design'}), a = await settle(hub, id, 'freigabe');
  assert.equal(a.diffs.length, 1); assert.equal(a.diffs[0].share, .1); assert.ok(readPng(readFileSync(a.diffs[0].file))); assert.match(prompt, /10\.0 % anders an 1 Stellen/); assert.ok(!('diffs' in hub.snapshot().tasks[0]));
});
test('Installieren: nur feste Befehle, einer nach dem anderen, Fehler bleiben sichtbar', async t => {
  const {hub} = await setup(t, good), calls = []; assert.throws(() => hub.startInstall('rm -rf /'), /nicht installieren/); assert.throws(() => hub.startInstall('constructor'), /nicht installieren/);
  let free; hub.startInstall('claude', async (c, a, o) => { calls.push([c, ...a]); o.onLine('\x1b[32madded 3 packages\x1b[0m'); await new Promise(r => { free = r; }); return {code: 0, out: '', reason: null}; });
  assert.equal(hub.setupView().line, 'added 3 packages'); assert.throws(() => hub.startInstall('codex'), /gerade installiert/); free(); await hub.installed; assert.deepEqual(calls, [['npm', 'install', '-g', '@anthropic-ai/claude-code']]); assert.deepEqual([hub.setupView().running, hub.setupView().error], [false, null]);
  hub.startInstall('codex', async () => ({code: 243, out: 'npm error EACCES: permission denied', reason: null})); await hub.installed; assert.match(hub.setupView().error, /sudo npm install -g @openai\/codex/);
  await assert.rejects(hub.openLogin('toString'), /Unbekannt/); await assert.rejects(hub.nameGit('', 'a@b'), /Namen/); await assert.rejects(hub.nameGit('a', 'kein'), /gültige/);
  hub.engines.codex = {...hub.engines.codex, ready: false, note: 'Nicht installiert'}; hub.refreshEngines = async () => {}; const list = await checkSetup({hub, telegram: {ready: () => false}, projects: []}); assert.equal(list.find(x => x.label === 'Codex').install, 'codex');
});
test('KI-Wahl: Das Projekt zählt mehr als der Rest', () => {
  let n = 0; const m = (engine, result, project) => ({task: String(n++), engine, kind: 'build', result, project}), all = [...Array(8)].map(() => m('codex', 'ja', 'x')).concat([...Array(8)].map(() => m('claude-max', 'nein', 'x')), [...Array(3)].map(() => m('claude-max', 'ja', 'y')), [...Array(3)].map(() => m('codex', 'nein', 'y')));
  assert.equal(best(all, 'build', ['claude-max', 'codex']), 'codex'); assert.equal(best(all, 'build', ['claude-max', 'codex'], 'y'), 'claude-max'); assert.equal(best(all, 'build', ['claude-max', 'codex'], 'z'), 'codex');
});
