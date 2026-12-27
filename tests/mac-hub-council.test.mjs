import test from 'node:test';
import assert from 'node:assert/strict';
import {settle, setup} from './mac-hub-helfer.mjs';

const speak = seen => async (id, o) => { seen.push({id, prompt: o.prompt}); return {ok: true, text: /Schiedsrichter/.test(o.prompt) ? 'Wir nehmen A' : /antwortest du den anderen/.test(o.prompt) ? `Antwort ${id}` : `Meinung ${id}`}; };

test('Agenten beraten sich: eigene zuerst, zwei Runden, jeder liest die anderen, dann ein Entscheid', async t => {
  const seen = [], {hub, p} = await setup(t, speak(seen)); await hub.saveRole({label: 'Datenschutz', prompt: 'Achte auf persönliche Daten.', engine: 'codex', kinds: ['build'], sign: '🛡️'});
  const a = await hub.addTask({text: 'A oder B?', project: p.id, kind: 'council'}); await settle(hub, a.id, 'fertig');
  assert.deepEqual(a.out.council.map(v => v.label), ['Datenschutz', 'Sicht der Nutzer', 'Technik']); assert.equal(seen.length, 7); assert.ok(a.out.council.every(v => v.say && v.reply)); assert.equal(a.out.research, 'Wir nehmen A');
  assert.equal(seen[0].id, 'codex'); assert.match(seen[0].prompt, /Achte auf persönliche Daten/); assert.doesNotMatch(seen[0].prompt, /DIE ANDEREN/); assert.match(seen[3].prompt, /DIE ANDEREN[^]*Sicht der Nutzer:\nMeinung/); assert.match(seen[6].prompt, /Mehrere Agenten haben beraten[^]*Datenschutz[^]*GEGENREDE:\n[^]*Antwort/);
  await hub.helped(a.id, true); assert.equal(a.good, true);
});
test('Beratung macht nach einem Limit bei der nächsten Stimme weiter', async t => {
  let n = 0; const {hub, p} = await setup(t, async (id, o) => ++n === 2 ? {ok: false, limit: {resetsAt: Date.now() + 3_600_000}, error: 'Limit'} : {ok: true, text: `Text ${n}`});
  const a = await hub.addTask({text: 'A oder B?', project: p.id, kind: 'council'}); await settle(hub, a.id, 'limit'); assert.equal(a.out.council.filter(v => v.say).length, 1); const first = a.out.council[0].say;
  for (const e of Object.values(hub.engines)) e.blockedUntil = null; await hub.resume(a.id); await settle(hub, a.id, 'fertig'); assert.equal(a.out.council[0].say, first); assert.equal(n, 8);
});
test('Privates Projekt: keine KI im Internet liest mit, egal über welchen Weg', async t => {
  const seen = [], {hub, p, root} = await setup(t, speak(seen), {files: {'a.js': 'export const a = 1;\n', 'rabatt.js': 'export const rabatt = 7;\n'}}); await hub.updateProject(p.id, {rights: {cloud: false}}); assert.equal(hub.project(p.id).rights.change, true, 'andere Rechte bleiben');
  await assert.rejects(hub.addTask({text: 'Bau etwas', project: p.id}), /privat/); await assert.rejects(hub.addTask({text: 'Gross', project: p.id, kind: 'goal'}), /privat/);
  for (const kind of ['research', 'debate', 'council']) { const a = await hub.addTask({text: 'Wie hoch ist der Rabatt?', project: p.id, kind}); await settle(hub, a.id, 'fertig'); }
  assert.ok(seen.length >= 11); assert.deepEqual([...new Set(seen.map(x => x.id))], ['ollama']); assert.match(seen[0].prompt, /DATEI rabatt\.js:\nexport const rabatt = 7/);
  seen.length = 0; await hub.runEngine('codex', {config: hub.config, cwd: root, prompt: 'x'}); assert.equal(seen[0].id, 'ollama'); assert.match((await hub.runEngine('codex', {config: hub.config, cwd: root, prompt: 'x', write: true})).error, /privat/);
  hub.engines.ollama.ready = hub.engines.lmstudio.ready = false; assert.match((await hub.runEngine('claude-max', {config: hub.config, cwd: root, prompt: 'x'})).error, /privat/); assert.equal(seen.length, 1);
  await hub.updateProject(p.id, {rights: {cloud: true}}); await hub.runEngine('codex', {config: hub.config, cwd: root, prompt: 'x'}); assert.equal(seen[1].id, 'codex');
});
test('Privat steckt an: Wer ein privates Ergebnis bekommt, bleibt auch auf dem Rechner', async t => {
  const seen = [], {hub, p} = await setup(t, speak(seen)); await hub.updateProject(p.id, {rights: {cloud: false}}); const a = await hub.addTask({text: 'Was steht hier?', project: p.id, kind: 'research'}); await settle(hub, a.id, 'fertig');
  assert.equal(hub.privy({project: 'anderes', inputs: [a.id]}), true); assert.equal(hub.privy({project: 'anderes', after: a.id}), true); assert.equal(hub.privy({}), false);
});
