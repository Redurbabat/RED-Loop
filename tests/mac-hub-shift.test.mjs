import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {codexUsage, readOrder} from '../hub/lib/shift.mjs';
import {good, settle, setup, sh, until} from './mac-hub-helfer.mjs';

const FILE = '# Auftrag\n\n### Bogen 0 – Daten\nA\n\n### Bogen 1 – Geräte\nB\n\n### Bogen 2 – Teile\nC\n\n```\n### Bogen 9 – nur Beispiel\n```\n\n## Reihenfolge\nBogen 0 und 1 zuerst, dann anhalten.\n';
const H = 3_600_000, at = time => new Date(`2026-12-27T${time}:00`).getTime();
/** Uhr zum Stellen, dazu merkt sich `calls`, wer welchen Schritt gemacht hat. */
async function start(t, {engine = good, more = {}, usage = {}} = {}) {
  const calls = [], {hub, p, root, dir} = await setup(t, async (id, o) => { calls.push({id, prompt: o.prompt, write: o.write}); return engine(id, o); }); let time = at('04:00');
  hub.now = () => new Date(time); hub.codexHome = path.join(dir, 'codex'); for (const [id, u] of Object.entries(usage)) hub.engines[id].usage = u;
  const go = extra => hub.startShift({project: p.id, file: 'Auftrag.md', text: FILE, stop: 1, until: at('14:00'), max: at('05:30'), ...more, ...extra});
  const step = async () => { const id = hub.state.shift.task; await settle(hub, id, 'freigabe', 'fehler', 'limit'); const task = hub.task(id); await hub.shiftStep(); return task; };
  return {hub, p, root, calls, go, step, set: x => { time = at(x); }};
}

test('Dauerlauf: liest Abschnitte und den ersten Stopp-Punkt, Beispiele in Codeblöcken zählen nicht', () => {
  assert.deepEqual(readOrder(FILE), {stages: ['Bogen 0 – Daten', 'Bogen 1 – Geräte', 'Bogen 2 – Teile'], stop: 1}); assert.deepEqual(readOrder('nur Text'), {stages: [], stop: null}); assert.deepEqual(readOrder(undefined), {stages: [], stop: null});
});
test('Dauerlauf: Abschnitte der Reihe nach, dann Stopp-Punkt, dann eigene Verbesserungen, jeder auf dem Stand davor', async t => {
  const {hub, calls, go, step} = await start(t); await go(); const all = []; for (let i = 0; i < 4; i++) all.push(await step());
  assert.deepEqual(all.map(x => x.title), ['Bogen 0 – Daten', 'Bogen 1 – Geräte', 'Stopp-Punkt vorbereiten', 'Verbesserung 1: Design']); assert.ok(all.every(x => x.status === 'freigabe')); assert.ok(all[1].base.startsWith(all[0].commit)); assert.ok(all[3].base.startsWith(all[2].commit));
  const dev = calls.filter(c => c.write); assert.match(dev[0].prompt, /AUFTRAGSDATEI «Auftrag\.md»/); assert.doesNotMatch(dev[3].prompt, /AUFTRAGSDATEI/); assert.match(dev[3].prompt, /warten auf den Besitzer, fang sie nicht an: Bogen 2 – Teile/);
  assert.ok(!hub.state.tasks.some(x => /Bogen 2/.test(x.title)), 'nach dem Stopp-Punkt geht die Datei nicht weiter'); assert.equal(hub.snapshot().shift.text, undefined); await hub.stopShift();
});
test('Dauerlauf: Codex schreibt, Claude Pro kontrolliert, ab der gewählten Zeit Claude Max', async t => {
  const {hub, calls, go, step, set} = await start(t); await go(); await step(); assert.ok(calls.filter(c => c.write).every(c => c.id === 'codex')); assert.ok(calls.some(c => c.id === 'claude-pro')); assert.ok(!calls.some(c => c.id === 'claude-max'));
  await settle(hub, hub.state.shift.task, 'freigabe'); calls.length = 0; set('05:31'); await hub.shiftStep(); await settle(hub, hub.state.shift.task, 'freigabe'); assert.ok(calls.some(c => c.id === 'claude-max')); assert.ok(!calls.some(c => c.id === 'claude-pro')); await hub.stopShift();
});
test('Dauerlauf: unter 10 % übernimmt der andere Anbieter, nie das zweite Claude-Konto', async t => {
  const full = {utilization: .93, resetsAt: at('09:00'), type: 'five_hour', at: at('04:00')}; const {hub, calls, go, set} = await start(t, {usage: {'claude-pro': full}}); await go(); await settle(hub, hub.state.shift.task, 'freigabe');
  assert.deepEqual([...new Set(calls.map(c => c.id))], ['codex']); hub.engines.codex.usage = full; await hub.shiftStep(); const {task} = hub.state.shift; await settle(hub, task, 'limit'); assert.equal(hub.task(task).resumeAt, at('05:30'), 'beide knapp: weiter, wenn Max laut Uhr an der Reihe ist');
  calls.length = 0; set('05:31'); hub.tick(); await settle(hub, task, 'freigabe'); assert.deepEqual([...new Set(calls.map(c => c.id))], ['claude-max']); await hub.stopShift();
});
test('Dauerlauf: ein echtes Limit mitten drin wechselt den Anbieter', async t => {
  let hit = 0; const {hub, go} = await start(t, {engine: async (id, o) => id === 'codex' ? (hit++, {ok: false, limit: {resetsAt: at('08:00')}, error: 'usage limit'}) : good(id, o)});
  await go(); const {task} = hub.state.shift; await settle(hub, task, 'freigabe'); assert.equal(hit, 1); assert.equal(hub.task(task).builder, 'claude-pro'); await hub.stopShift();
});
test('Dauerlauf: endet zur Endzeit, hält Wartendes an und schreibt einen Bericht', async t => {
  const {hub, go, step, set} = await start(t); let told = ''; hub.notify = async text => { told = text; }; await go(); await step(); await settle(hub, hub.state.shift.task, 'freigabe'); const count = hub.state.tasks.length;
  set('14:00'); await hub.shiftStep(); await hub.shiftStep(); assert.equal(hub.state.shift.why, 'Endzeit erreicht'); assert.equal(hub.state.tasks.length, count); assert.match(told, /Bogen 0 – Daten/); assert.match(hub.state.reports.at(-1).text, /wartet auf deine Freigabe/);
});
test('Dauerlauf: scheitert ein Abschnitt zweimal, ruht die Datei; nach drei Fehlern ist Schluss', async t => {
  const {hub, go} = await start(t, {engine: async () => ({ok: false, error: 'kaputt'})}); await go(); for (let i = 0; i < 3; i++) { const {task} = hub.state.shift; await settle(hub, task, 'fehler'); await hub.shiftStep(); }
  assert.deepEqual(hub.state.tasks.map(x => x.title), ['Bogen 0 – Daten', 'Bogen 0 – Daten', 'Verbesserung 1: Design']); assert.match(hub.state.shift.why, /Drei Aufträge/); assert.ok(hub.state.shift.notes.some(n => /zweimal gescheitert/.test(n)));
});
test('Dauerlauf: Start beim gewählten Branch, lokale Änderungen bleiben und werden genannt', async t => {
  const {hub, go, root} = await start(t); sh(root, 'checkout', '-qb', 'claude/neu'); writeFileSync(path.join(root, 'b.js'), 'export {};\n'); sh(root, 'add', '-A'); sh(root, 'commit', '-qm', 'Neu'); const tip = sh(root, 'rev-parse', 'HEAD'); sh(root, 'checkout', '-q', 'main'); writeFileSync(path.join(root, 'a.js'), 'halb fertig\n');
  await assert.rejects(go({branch: 'gibt/es-nicht'}), /weder hier noch auf GitHub/); await assert.rejects(go({branch: '--upload-pack=x'}), /geht nicht/); await assert.rejects(go({until: at('04:05')}), /Ende/);
  const view = await go({branch: 'claude/neu'}); await settle(hub, view.task, 'freigabe'); assert.equal(hub.task(view.task).base, tip); assert.ok(view.notes.some(n => /1 geänderte Datei liegt/.test(n))); assert.equal(sh(root, 'status', '--porcelain'), 'M a.js'); await assert.rejects(go(), /schon ein Dauerlauf/); await hub.stopShift();
});
test('Dauerlauf: liest das Kontingent von Codex aus seinem Verlauf und bleibt ohne ihn ruhig', async t => {
  const {hub} = await start(t); assert.equal(await codexUsage(hub.codexHome), null); const day = path.join(hub.codexHome, 'sessions', '2026', '12', '27'); mkdirSync(day, {recursive: true});
  writeFileSync(path.join(day, 'rollout-x.jsonl'), `{"type":"event_msg","payload":{"type":"token_count","rate_limits":{"primary":{"used_percent":94,"window_minutes":300,"resets_at":1798360000},"secondary":{"used_percent":12,"window_minutes":10080,"resets_at":1798900000}}}}\nkaputte Zeile "rate_limits"\n`);
  const u = await codexUsage(hub.codexHome); assert.equal(u.utilization, .94); assert.equal(u.type, 'five_hour'); assert.equal(u.resetsAt, 1798360000000);
});
test('Dauerlauf: verteilt das Limit, macht Pause und geht weiter, wenn die Zeit aufgeholt hat', async t => {
  const u = use => ({utilization: use, resetsAt: at('09:00'), type: 'five_hour', at: at('04:00')}), {hub, go, step, set} = await start(t, {usage: {codex: u(.1), 'claude-pro': u(.1)}}); await go({spread: true}); hub.shiftAhead('codex'); hub.shiftAhead('claude-pro'); const first = hub.state.shift.task; await settle(hub, first, 'freigabe');
  hub.engines.codex.usage = u(.58); assert.ok(hub.shiftAhead('codex') > at('06:00')); assert.equal(hub.shiftEngine({}, 'developer'), 'claude-pro'); hub.engines['claude-pro'].usage = u(.58); await hub.shiftStep(); assert.equal(hub.state.shift.task, null); assert.ok(hub.shiftView().rest > at('06:00') && hub.shiftView().rest < at('07:00')); assert.equal(hub.shiftView().pace, undefined);
  set('05:20'); await hub.shiftStep(); assert.equal(hub.state.shift.task, null); hub.state.shift.max = null; set('07:00'); await hub.shiftStep(); assert.equal(hub.shiftView().rest, null); assert.notEqual(hub.state.shift.task, null); await step(); const r = hub.shiftResult(); assert.ok(r.tasks.length >= 1); assert.match(r.tasks[0].what, /Bericht/); await hub.stopShift();
});
test('Dauerlauf: gewählte Themen, zwei Projekte abwechselnd, Vorschau und kein zweites Mal dieselbe Idee', async t => {
  const {hub, p, calls, go, step, root} = await start(t), two = path.join(path.dirname(root), 'zwei'); mkdirSync(two); for (const a of [['init', '-q', '-b', 'main'], ['config', 'user.email', 'a@b.c'], ['config', 'user.name', 'a']]) sh(two, ...a); writeFileSync(path.join(two, 'x.js'), '1\n'); sh(two, 'add', '-A'); sh(two, 'commit', '-qm', 'x'); const q = await hub.addProject({path: two, name: 'Zwei'});
  await assert.rejects(go({text: '', topics: ['Quatsch']}), /Thema/); await go({text: '', topics: ['Tempo', 'Fehler'], others: [q.id]}); assert.deepEqual(hub.shiftView().next5.map(x => [x.text, x.project]), [['Fehler', q.id], ['Tempo', p.id], ['Tempo', q.id], ['Fehler', p.id], ['Fehler', q.id]]); assert.equal(hub.shiftView().bases, undefined);
  const done = []; for (let i = 0; i < 3; i++) done.push(await step()); assert.deepEqual(done.map(x => [x.title.split(': ')[1], x.project]), [['Fehler', p.id], ['Fehler', q.id], ['Tempo', p.id]]); assert.ok(done[2].base.startsWith(done[0].commit)); assert.equal(done[1].after, null);
  await hub.likeShift(done[0].id, 'gut'); await hub.likeShift(done[2].id, 'schlecht'); await assert.rejects(hub.likeShift(done[0].id, 'toll'), /Gut/); await settle(hub, hub.state.shift.task, 'freigabe'); await hub.stopShift(); calls.length = 0; await go({text: ''}); await settle(hub, hub.state.shift.task, 'freigabe');
  const {prompt} = calls.find(c => c.write); assert.match(prompt, /nicht wiederholen:\n- Verbesserung 1: Fehler/); assert.match(prompt, /mehr davon:\n- Fehler/); assert.match(prompt, /nichts in dieser Art:\n- Tempo/); await hub.stopShift();
});
test('Dauerlauf: der Plan startet am gewählten Tag einmal und holt nichts Vorbeies nach', async t => {
  const {hub, p, set} = await start(t), day = new Date(at('04:00')).getDay(), plan = {days: [day], time: '05:00', end: '13:00', maxTime: '06:30', project: p.id, topics: ['Tempo']}; await assert.rejects(hub.planShift({...plan, days: []}), /Tag/); await assert.rejects(hub.planShift({...plan, end: '25:00'}), /Uhrzeit/); await hub.planShift(plan); await hub.shiftClock(); assert.equal(hub.state.shift ?? null, null);
  set('05:01'); await hub.shiftClock(); const s = hub.state.shift; assert.equal(s.until, at('13:00')); assert.equal(s.max, at('06:30')); assert.deepEqual(s.topics, ['Tempo']); await settle(hub, s.task, 'freigabe'); await hub.stopShift(); set('05:30'); await hub.shiftClock(); assert.ok(hub.state.shift.ended, 'nur einmal am Tag');
  hub.state.shiftPlan.last = null; set('14:00'); await hub.shiftClock(); assert.equal(hub.state.shift.id, s.id, 'das Ende ist schon vorbei'); await hub.planShift(null); assert.equal(hub.snapshot().shiftPlan, null);
});
