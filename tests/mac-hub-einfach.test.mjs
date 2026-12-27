import {test} from 'node:test';
import assert from 'node:assert/strict';
import {plainError} from '../hub/lib/plain.mjs';
import {good, settle, setup} from './mac-hub-helfer.mjs';

test('Fehler in einfachen Worten: bekannte erklärt, unbekannte nicht geraten', () => {
  for (const [text, want] of [['Tests nach 3 Korrekturen immer noch rot', /Prüfung im Projekt/], ['Codex ist nicht installiert', /Programm.*fehlt/], ['ENOSPC: no space left on device', /voll/], ['Ollama: fetch failed', /Verbindung/], ['Die KI hat keine Dateien geändert', /nichts geändert/], ['CONFLICT (content): Merge conflict in a.js', /dieselbe Stelle/], ["EPERM: operation not permitted, rename 'a'", /Zugriff/]]) { const p = plainError(text); assert.match(p.what, want, text); assert.ok(p.help); }
  for (const x of [null, '', 'Irgendwas ganz Neues']) assert.equal(plainError(x), null);
});
test('Heute: Vorschläge, Zeitleiste und Wochenvergleich', async t => {
  const {hub, p} = await setup(t, good), a = await hub.addTask({text: 'Eins', project: p.id}); await settle(hub, a.id, 'freigabe'); let d = hub.day(0);
  assert.equal(d.next[0].task, a.id); assert.equal(d.line.length, 1); assert.equal(d.line[0].project, p.id); assert.ok(d.line[0].bars.every(b => b.id === a.id && b.to > b.from)); assert.equal(d.weeks.last, null, 'ohne Vorwoche kein Vergleich'); assert.deepEqual(hub.day(1).next, []); assert.equal(hub.day(1).weeks, null);
  const x = hub.task(a.id), noon = d.from + 12 * 3_600_000; x.history = [{at: noon, ms: 60_000}, {at: noon + 90_000, ms: 60_000}, {at: noon + 3_600_000, ms: 60_000}, {at: d.from - 30_000, ms: 60_000}].map(h => ({...h, step: 'develop', result: 'ok'})); d = hub.day(0);
  assert.deepEqual(d.line[0].bars.map(b => [b.from - d.from, b.to - d.from]), [[0, 30_000], [noon - d.from, noon - d.from + 150_000], [noon - d.from + 3_600_000, noon - d.from + 3_660_000]]);
  hub.store.stats.ends.push({task: 'alt', ok: false, project: p.id, at: Date.now() - 9 * 86_400_000, ms: 5}); assert.equal(hub.day(0).weeks.last.bad, 1); assert.equal(hub.day(0).weeks.now.done, 1);
  x.status = 'frage'; assert.equal(hub.day(0).next[0].kind, 'antworten'); Object.assign(x, {status: 'fehler', error: 'ENOSPC'}); d = hub.day(0); assert.match(d.next[0].why, /Speicherplatz/); assert.match(d.bad[0].plain.what, /voll/);
});
test('Zweite Meinung kommt von einem anderen Anbieter, gilt für diesen Stand und fragt nur einmal', async t => {
  const asked = []; const {hub, p} = await setup(t, async (id, o) => { if (/Eine andere KI hat diese Änderung/.test(o.prompt)) { asked.push({id, write: o.write}); return {ok: true, text: 'FREIGEBEN\nSieht gut aus.'}; } if (/Fasse dieses Gespräch/.test(o.prompt)) return {ok: true, text: '- Ziel erreicht'}; o.onEvent?.({t: 'say', text: 'Ich baue das Menü.'}); return good(id, o); }), a = await hub.addTask({text: 'Eins', project: p.id}); await settle(hub, a.id, 'freigabe'); const x = hub.task(a.id);
  const [r, again] = await Promise.all([hub.secondLook(a.id), hub.secondLook(a.id)]); assert.match(r.text, /FREIGEBEN/); assert.equal(again, r); await hub.secondLook(a.id); assert.equal(asked.length, 1); assert.ok(!asked[0].write); assert.notEqual(asked[0].id.split('-')[0], x.builder.split('-')[0]); assert.ok(!('second' in hub.snapshot().tasks[0]));
  x.second.commit = 'alt'; await hub.secondLook(a.id); assert.equal(asked.length, 2); x.second = null; for (const e of Object.keys(hub.engines)) if (e.split('-')[0] !== x.builder.split('-')[0]) hub.engines[e].ready = false; await assert.rejects(hub.secondLook(a.id), /anderen Anbieter/);
  const b = await hub.shortTalk(a.id); assert.match(b.text, /Ziel/); assert.equal((await hub.talk(a.id)).brief.n, b.n); assert.equal(await hub.shortTalk(a.id), b);
});
test('Zeichen und Farbe eines Projekts', async t => {
  const {hub, p} = await setup(t, good); await hub.updateProject(p.id, {sign: '🏠', tint: '4'}); assert.deepEqual([hub.project(p.id).sign, hub.project(p.id).tint], ['🏠', '4']); await assert.rejects(hub.updateProject(p.id, {tint: 'red'}), /Farbe/); await assert.rejects(hub.updateProject(p.id, {sign: 'abc'}), /höchstens zwei/); await hub.updateProject(p.id, {sign: '', tint: ''}); assert.equal(hub.project(p.id).tint, '');
});
