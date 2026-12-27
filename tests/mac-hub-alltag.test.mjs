import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, mkdirSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {weigh} from '../hub/ui/everyday.js';
import {good, settle, setup} from './mac-hub-helfer.mjs';

const at = (h, m = 0, day = 10) => new Date(2030, 0, day, h, m);
test('Ruhezeit: Meldungen warten, Wichtiges nicht, danach kommen sie gesammelt', async t => {
  const {hub} = await setup(t, good), sent = []; let now = at(23); hub.now = () => new Date(now); hub.notify = (text, o) => hub.quietly(text, o, async x => { sent.push(x); }); hub.config.quiet = {enabled: true, start: '22:00', end: '07:00'};
  for (const [h, want] of [[21, false], [22, true], [3, true], [7, false]]) { now = at(h); assert.equal(hub.quietNow(), want, `${h} Uhr`); } hub.config.quiet = {enabled: true, start: '12:00', end: '13:00'}; now = at(12, 30); assert.equal(hub.quietNow(), true); now = at(23); assert.equal(hub.quietNow(), false); hub.config.quiet = {enabled: true, start: '22:00', end: '07:00'};
  await hub.notify('Eins\nmehr'); await hub.notify('Zwei'); await hub.notify('Neues Gerät', {loud: true}); assert.deepEqual(sent, ['Neues Gerät']); await hub.releaseHeld(); assert.equal(sent.length, 1);
  now = at(7, 1, 11); await hub.releaseHeld(); assert.match(sent[1], /2 Meldungen\n- Eins\n- Zwei$/); await hub.releaseHeld(); assert.equal(sent.length, 2); hub.config.quiet.enabled = false; now = at(23, 0, 11); await hub.notify('Drei'); assert.equal(sent[2], 'Drei');
});
test('Erinnerungen: einmal, täglich, verpasst und auch in der Ruhezeit', async t => {
  const {hub} = await setup(t, good), sent = []; let now = at(8); hub.now = () => new Date(now); hub.notify = (text, o) => hub.quietly(text, o, async x => { sent.push(x); }); hub.config.quiet = {enabled: true, start: '00:00', end: '23:59'};
  await assert.rejects(hub.addReminder({text: 'x', at: at(7).getTime()}), /Zukunft/); await assert.rejects(hub.addReminder({text: ' ', at: at(9).getTime()}), /Woran/); await assert.rejects(hub.addReminder({text: 'x', at: at(9).getTime(), every: 'constructor'}), /Wiederholung/);
  await hub.addReminder({text: 'Einmal', at: at(9).getTime()}); const daily = await hub.addReminder({text: 'Täglich', at: at(9, 30).getTime(), every: 'tag'}); await hub.remindClock(); assert.equal(sent.length, 0); now = at(10, 0, 13); await hub.remindClock(); assert.deepEqual(sent, ['Erinnerung: Einmal', 'Erinnerung: Täglich']); await hub.remindClock(); assert.equal(sent.length, 2);
  assert.deepEqual(hub.day(0).reminders.map(r => [r.text, r.at]), [['Täglich', at(9, 30, 14).getTime()]]); await hub.dropReminder(daily.id); assert.deepEqual(hub.reminderList(), []); await assert.rejects(hub.dropReminder(daily.id), /nicht mehr/);
});
test('Alte Bilder: nur wenn eingeschaltet, nur abgeschlossene Aufträge', async t => {
  const {hub, p} = await setup(t, good), make = async (text, status) => { const a = await hub.addTask({text, project: p.id}); await settle(hub, a.id, 'freigabe'); const x = hub.task(a.id), dir = path.join(hub.store.home, 'shots', x.id), file = path.join(dir, 'nachher.png'); mkdirSync(dir, {recursive: true}); writeFileSync(file, 'x'); Object.assign(x, {status, photo: file, photos: [{name: 'Start', file}], updated: Date.now() - 40 * 86_400_000}); return [x, file]; };
  const [done, a] = await make('Eins', 'fertig'), [, b] = await make('Zwei', 'freigabe'); assert.equal(await hub.dropOldShots(), 0); assert.ok(existsSync(a)); hub.config.shotDays = 90; assert.equal(await hub.dropOldShots(), 0); hub.config.shotDays = 30; assert.equal(await hub.dropOldShots(), 1); assert.ok(!existsSync(a) && existsSync(b)); assert.equal(done.photo, null); assert.ok(done.out);
});
test('Selbsttest: prüft die Sicherung wirklich und meldet jeden Fehler nur einmal', async t => {
  const {hub} = await setup(t, good), sent = []; hub.notify = async x => { sent.push(x); }; hub.space = async () => ({free: 50 * 2 ** 30}); await hub.store.backup('2030-01-02');
  const [r, again] = await Promise.all([hub.selfTest(), hub.selfTest()]); assert.equal(r, again); assert.deepEqual(r.list.filter(x => !x.ok), []); assert.match(r.list.find(x => x.label === 'Sicherung').note, /2\.1\.2030/); assert.equal(sent.length, 0);
  writeFileSync(path.join(hub.store.home, 'backups', '2030-01-02', 'state.json'), '{kaputt'); await hub.selfTest(); await hub.selfTest(); assert.equal(sent.length, 1); assert.match(sent[0], /Sicherung/); let now = at(5); hub.now = () => new Date(now); hub.state.selfTest.day = '2030-01-10'; const before = hub.state.selfTest.at; await hub.everydayClock(); assert.equal(hub.state.selfTest.at, before); now = at(5, 0, 11); await hub.everydayClock(); assert.equal(hub.state.selfTest.day, '2030-01-11');
});
test('Auftrag einschätzen: gross, ungenau, klein, sonst nichts', () => {
  for (const [text, want] of [['', null], ['Mach es besser', 'ungenau'], ['Menü', 'ungenau'], ['Mach die Startseite bitte viel schöner', 'ungenau'], ['Ändere den Titel auf der Startseite zu Willkommen', 'klein'], ['Baue eine Suche, die Notizen nach Titel und Inhalt findet und Treffer hervorhebt, auch bei Umlauten und mehreren Wörtern hintereinander in beliebiger Reihenfolge', null], ['Bau die ganze App neu', 'gross'], ['Bitte:\n- a\n- b\n- c\n- d\n- e', 'gross'], ['x '.repeat(1000), 'gross']]) assert.equal(weigh(text, 'build'), want, text.slice(0, 40)); assert.equal(weigh('Mach es besser', 'research'), null);
});
