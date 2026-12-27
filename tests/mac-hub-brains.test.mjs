import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdirSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {good, settle, setup, sh, until} from './mac-hub-helfer.mjs';
import {bySize, claudeArgs, codexArgs, createParser, geminiArgs, probe, runEngine} from '../hub/lib/engines.mjs';
import {readSure} from '../hub/lib/brains.mjs';
import {macHot, macPower, readWin} from '../hub/lib/machine.mjs';

test('Gemini: Antwort nach dem letzten Werkzeug zählt, Schreiben nur auf Dateien, Modell geht mit', () => {
  const p = createParser('gemini'); for (const e of [{type: 'init'}, {type: 'message', role: 'user', content: 'x'}, {type: 'message', role: 'assistant', content: 'Ich lese', delta: true}, {type: 'tool_use', tool_name: 'read_file', parameters: {file_path: 'a'}}, {type: 'message', role: 'assistant', content: 'BEFUND:', delta: true}, {type: 'message', role: 'assistant', content: ' OK', delta: true}, {type: 'result', status: 'success'}]) p.line(JSON.stringify(e)); assert.equal(p.result.text, 'BEFUND: OK'); assert.ok(p.result.done);
  assert.ok(!geminiArgs({write: true}).includes('yolo')); assert.deepEqual(geminiArgs({write: false}).slice(-2), ['--approval-mode', 'default']); assert.ok(claudeArgs({model: 'sonnet'}).join(' ').includes('--model sonnet --tools')); assert.ok(codexArgs({model: 'x'}).includes('x'));
});

test('LM Studio: liest den Strom, zeigt Modelle, bleibt auf diesem Rechner', async t => {
  const server = http.createServer((q, r) => { if (q.url === '/v1/models') return r.end(JSON.stringify({data: [{id: 'text-embedding-x'}, {id: 'qwen'}]})); r.write('data: {"choices":[{"delta":{"content":"<think>hm</think>Hal"}}]}\n\nda'); setTimeout(() => r.end('ta: {"choices":[{"delta":{"content":"lo"}}]}\n\ndata: [DONE]\n\n'), 20); }); await new Promise(y => server.listen(0, '127.0.0.1', y)); t.after(() => server.close()); const config = {lmUrl: `http://127.0.0.1:${server.address().port}`};
  assert.deepEqual((await probe('lmstudio', config)).models, ['qwen']); assert.deepEqual(await runEngine('lmstudio', {config, prompt: 'x'}), {ok: true, text: 'Hallo'}); assert.equal((await runEngine('lmstudio', {config, prompt: 'x', write: true})).ok, false);
});

test('Rechner: Strom, Spiel und Wärme halten nur die lokale KI an', async t => {
  assert.equal(macPower("Now drawing from 'Battery Power'"), 'akku'); assert.equal(macHot('CPU_Speed_Limit \t= 60'), true); assert.equal(macHot('Note: No thermal warning level has been recorded'), false); assert.deepEqual(readWin('{"battery":1,"heat":3700,"screen":3}'), {power: 'akku', game: true, hot: true}); assert.deepEqual(readWin('kaputt'), {power: null, game: false, hot: false});
  assert.deepEqual(bySize([{name: 'nomic-embed', size: 1}, {name: 'riese', size: 90e9}, {name: 'klein', size: 2e9}, {name: 'mittel', size: 8e9}], 16 * 2 ** 30), ['mittel', 'klein', 'riese', 'nomic-embed']);
  const {hub, p} = await setup(t, good); hub.readMachine = async () => ({power: 'akku'}); await hub.watchMachine(); await hub.addTask({text: 'x', project: p.id, kind: 'local'}); assert.match(hub.snapshot().tasks[0].wait, /Strom/); const r = await hub.addTask({text: 'y', project: p.id, kind: 'research'}); await settle(hub, r.id, 'fertig'); hub.config.local.plugged = false; assert.equal(hub.localPause(), null);
});

test('Selbsteinschätzung, heikle Dateien mit zweiter Prüfung, eigenes Modell', async t => {
  assert.deepEqual(readSure('Fertig.\n**SICHER: mittel, weil Tests fehlen**'), {level: 'mittel', why: 'weil Tests fehlen', text: 'Fertig.'}); assert.equal(readSure('Fertig'), null); const seen = [];
  const {hub, p} = await setup(t, async (id, o) => { seen.push([id, o.model, /Du prüfst als Zweiter/.test(o.prompt)]); if (o.write) { mkdirSync(path.join(o.cwd, 'src/auth'), {recursive: true}); writeFileSync(path.join(o.cwd, 'src/auth/login.js'), `${Math.random()}`); return {ok: true, text: 'Gemacht\nSICHER: niedrig, nicht getestet'}; } return {ok: true, text: /BEFUND/.test(o.prompt) ? 'BEFUND: OK' : 'Plan'}; });
  await hub.setModel('planner', 'sonnet'); await assert.rejects(hub.setModel('planner', '--evil'), /Namen/); const a = await hub.addTask({text: 'Anmeldung', project: p.id}); const task = await settle(hub, a.id, 'freigabe'); assert.deepEqual(task.sure, {level: 'niedrig', why: 'nicht getestet'}); assert.deepEqual(task.touchy, ['src/auth/login.js']); const second = seen.find(s => s[2]); assert.ok(second); assert.notEqual(second[0].slice(0, 6), seen.find(s => s[0].startsWith('claude'))[0].slice(0, 6)); assert.ok(seen.some(s => s[1] === 'sonnet')); assert.equal(task.steps.filter(s => s === 'second').length, 1);
  const e = await hub.explain(a.id); assert.ok(e.text); const n = seen.length; await hub.explain(a.id); assert.equal(seen.length, n);
});

test('Stunden pro Projekt, drei Lösungen und zwei Anweisungen', async t => {
  const {hub, p, store} = await setup(t, good); await hub.updateProject(p.id, {weekHours: '1'}); await assert.rejects(hub.updateProject(p.id, {weekHours: '900'}), /168/); store.stats.steps.push({at: Date.now(), engine: 'Ollama', ms: 9e6, project: p.id}); assert.equal(hub.hoursWait({project: p.id, kind: 'build'}), null); store.stats.steps.push({at: Date.now(), engine: 'Codex', ms: 4e6, project: p.id}); assert.match(hub.hoursWait({project: p.id, kind: 'build'}), /1 KI-Stunden/); assert.equal(hub.hoursWait({project: p.id, kind: 'build', high: true}), null); await hub.updateProject(p.id, {weekHours: ''});
  await hub.pauseAll(true); await hub.addTask({text: 'Drei', project: p.id, compare: 3}); assert.deepEqual(hub.state.tasks.map(x => x.variant), ['Claude Max 5x', 'Codex', 'Gemini']); hub.engines.gemini.ready = false; await hub.addTask({text: 'Drei', project: p.id, compare: 3}); assert.match(hub.state.tasks.at(-1).text, /bewusst anders/);
  const {ids} = await hub.comparePrompts({a: 'Kurz', b: 'Lang', project: p.id}); assert.deepEqual(ids.map(i => hub.task(i).variant), ['Anweisung A', 'Anweisung B']); assert.equal(hub.state.paused, true); await assert.rejects(hub.comparePrompts({a: 'x', b: 'x ', project: p.id}), /gleich/);
});

test('Dokumente: nur bekannte Arten, kein Weg hinaus, passende Absätze für lokale KIs', async t => {
  let prompt; const {hub} = await setup(t, async (id, o) => { prompt = o; return {ok: true, text: 'Am 3. Mai (Vertrag.txt)'}; }); await assert.rejects(hub.chat('Wann?', 'dokumente'), /Dokument/); await assert.rejects(hub.addDoc('x.exe', Buffer.from('a')), /Möglich/); await assert.rejects(hub.addDoc('x.pdf', Buffer.from('nein')), /Endung/);
  assert.equal((await hub.addDoc('../../Vertrag.txt', Buffer.from(`Anfang\n\n${'Füllung '.repeat(9000)}\n\nDie Kündigung ist am 3. Mai fällig.`))).name, 'Vertrag.txt'); await hub.chat('Wann ist die Kündigung?', 'dokumente'); await until(() => !hub.thinking); assert.match(prompt.prompt, /am 3\. Mai/); assert.ok(prompt.prompt.length < 60_000); await hub.removeDoc('Vertrag.txt'); await assert.rejects(hub.removeDoc('../config.json'), /nicht mehr/);
});
