import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import {ROLES} from '../hub/lib/roles.mjs';
import {good, setup} from './mac-hub-helfer.mjs';

test('Papierkorb: alles Kleine kommt genau so zurück, wie es war', async t => {
  const {hub, p} = await setup(t, good), drop = async (kind, id, fn) => (await hub.binned(kind, id, fn)).papierkorb;
  const s = await hub.addSchedule({text: 'Sicherheit prüfen', project: p.id, kind: 'research', days: [1], time: '08:00'}), plan = structuredClone(hub.schedules.find(x => x.id === (s?.id ?? hub.schedules[0].id))), a = await drop('schedule', plan.id, () => hub.removeSchedule(plan.id)); assert.equal(hub.schedules.length, 0); assert.equal(a.name, 'Sicherheit prüfen'); await hub.binBack(a.id); assert.deepEqual(hub.schedules, [plan]); await assert.rejects(hub.binBack(a.id), /nicht mehr im Papierkorb/);
  const role = await hub.saveRole({label: 'Datenschutz', prompt: 'Achte auf Namen und Adressen', engine: 'claude-max', kinds: ['build'], sign: '🛡️'}), b = await drop('role', role.id, () => hub.dropRole(role.id)); assert.equal(ROLES[role.id].gone, true); await hub.binBack(b.id); assert.ok(!ROLES[role.id].gone); assert.equal(hub.config.roles[role.id], 'claude-max'); assert.equal(hub.config.ownRoles.length, 1); assert.equal(ROLES[role.id].sign, '🛡️');
  const board = await hub.addBoard({name: 'Ideen'}); hub.board(board.id).nodes.push({id: 'k1', type: 'clock', on: true, event: 'zeit', time: '08:00', x: 0, y: 0}); const c = await drop('board', board.id, () => hub.removeBoard(board.id)); assert.throws(() => hub.board(board.id), /nicht mehr/); await hub.binBack(c.id); assert.equal(hub.board(board.id).name, 'Ideen'); assert.equal(hub.board(board.id).nodes[0].on, false, 'Auslöser startet nicht von selbst');
  const d = await drop('project', p.id, () => hub.removeProject(p.id)); assert.equal(hub.state.projects.length, 0); assert.equal(hub.schedules.length, 0); await hub.binBack(d.id); assert.equal(hub.state.projects[0].id, p.id); assert.equal(hub.schedules.length, 1);
  hub.state.chat = [{role: 'user', text: 'alt'}]; const e = await drop('chat', null, () => hub.clearChat()); hub.state.chat.push({role: 'user', text: 'neu'}); await hub.binBack(e.id); assert.deepEqual(hub.state.chat.map(x => x.text), ['alt', 'neu']);
});
test('Papierkorb: Scheitern löscht nichts, Altes verschwindet, Datei nur für den Besitzer', async t => {
  const {hub, p} = await setup(t, good); await assert.rejects(hub.binned('board', hub.board().id, () => hub.removeBoard(hub.board().id)), /letzte Tafel/); assert.equal(existsSync(hub.binFile()), false);
  assert.equal((await hub.binned('chat', null, async () => ({ok: 1}))).papierkorb, undefined);
  const r = await hub.addReminder({text: 'Müll', at: hub.now().getTime() + 60_000}), x = (await hub.binned('reminder', r.id, () => hub.dropReminder(r.id))).papierkorb; if (process.platform !== 'win32') assert.equal(statSync(hub.binFile()).mode & 0o777, 0o600);
  const list = JSON.parse(readFileSync(hub.binFile(), 'utf8')); list[0].data.at = 1; writeFileSync(hub.binFile(), JSON.stringify(list)); await assert.rejects(hub.binBack(x.id), /schon vorbei/); assert.equal((await hub.binList()).length, 1, 'bleibt liegen, wenn es nicht geht');
  list[0].at = Date.now() - 31 * 86_400_000; writeFileSync(hub.binFile(), JSON.stringify(list)); assert.deepEqual(await hub.binList(), []); writeFileSync(hub.binFile(), 'kaputt'); assert.deepEqual(await hub.binList(), []);
  await hub.addReminder({text: 'A', at: Date.now() + 1e7}); await hub.addReminder({text: 'B', at: Date.now() + 1e7}); await Promise.all(hub.reminderList().map(q => hub.binned('reminder', q.id, () => hub.dropReminder(q.id)))); assert.equal((await hub.binList()).length, 2, 'gleichzeitig geht nichts verloren'); assert.ok(!JSON.stringify(hub.snapshot()).includes('papierkorb')); assert.ok(p.id);
});
