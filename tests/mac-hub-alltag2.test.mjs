import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {apart, meant, readMeant, weight} from '../hub/lib/alltag.mjs';
import {setup, settle, sh} from './mac-hub-helfer.mjs';

const words = (text, names) => Object.fromEntries(meant(text, names).words);
test('Tippfehler: korrigiert, was klar ist, und lässt Namen, Code und Unklares stehen', () => {
  assert.equal(apart('cahts', 'chats'), 1); assert.equal(apart('abc', 'abc'), 0); assert.equal(apart('kurz', 'ganzanders'), 3);
  assert.deepEqual(words('direk schreibn und die cahts wählen'), {direk: 'direkt', schreibn: 'schreiben', cahts: 'chats'}); assert.equal(meant('Bitte die Einstelungen aendern, Einstelungen!').text, 'Bitte die Einstellungen ändern, Einstellungen!');
  assert.deepEqual(words('Redoin lädt langsam, siehe src/buton.js und `knopff` in v2.1', ['Redoin']), {}); assert.deepEqual(words('Der Warenkorb soll die Mehrwertsteuer für Österreich berechnen und Sterne zeigen'), {}); assert.deepEqual(words('Füge eine Kommentarfunktion mit Sternebewertung hinzu'), {});
  assert.deepEqual(readMeant('1. Tun\n\nGEMEINT: Der Knopf soll grösser werden.'), {meant: 'Der Knopf soll grösser werden.', text: '1. Tun'}); assert.equal(readMeant('Nur ein Plan'), null);
});
test('Der Planer sagt, was er verstanden hat, und es steht beim Auftrag', async t => {
  const {hub, p} = await setup(t, async (id, o) => { if (o.write) writeFileSync(path.join(o.cwd, 'neu.txt'), 'x'); return {ok: true, text: /Du bist der Planer/.test(o.prompt) ? '1. Tun\nGEMEINT: Der Knopf soll grösser werden.' : 'BEFUND: OK'}; });
  const x = await hub.addTask({text: 'knopf gröser', project: p.id, kind: 'build'}); await settle(hub, x.id, 'freigabe'); assert.equal(hub.task(x.id).meant, 'Der Knopf soll grösser werden.'); assert.doesNotMatch(hub.task(x.id).out.plan, /GEMEINT/);
});
test('Rückblick: nur, was seither passiert ist', async t => {
  const {hub, p} = await setup(t, async () => ({ok: true, text: 'x'})); hub.state.paused = true; const add = async (text, status, updated) => { const x = await hub.addTask({text, project: p.id, kind: 'build'}); Object.assign(hub.task(x.id), {status, updated}); return x.id; };
  await add('alt', 'fertig', 1000); const a = await add('neu', 'fertig', 9000), b = await add('ja bitte', 'freigabe', 9000), c = await add('kaputt', 'fehler', 9000); const d = hub.since(5000); assert.deepEqual([d.done, d.waits, d.bad].map(l => l.map(x => x.id)), [[a], [b], [c]]); assert.deepEqual(d.runs, []);
});
test('Wichtigkeit: Termin, Dringendes und Vorgänger zuerst, nie vor dem, worauf man wartet', async t => {
  const {hub, p} = await setup(t, async () => ({ok: true, text: 'x'})); hub.state.paused = true; const lang = 'Eine neue Seite mit vielen Dingen. '.repeat(8), add = (text, more = {}) => hub.order({text, project: p.id, kind: 'build', ...more});
  const a = await add(lang), b = await add(`${lang} Es stürzt ab`), c = await add(lang, {after: a.id, due: '2020-01-01'}), d = await add(lang, {high: true}); const list = hub.ranked(); assert.deepEqual(list.map(x => x.id), [a.id, c.id, d.id, b.id]); assert.deepEqual(list[0].why, ['blockiert']); assert.deepEqual(list[1].why, ['faellig']); assert.ok(list[3].why.includes('fehler'));
  await hub.reorder(list.map(x => x.id)); assert.deepEqual(hub.state.tasks.filter(x => x.status === 'wartet').sort((x, y) => hub.sortKey(x) - hub.sortKey(y)).map(x => x.id), list.map(x => x.id)); assert.equal(weight({text: 'x', id: 1}, [], '2026-01-01').n, 5);
});
test('Suche über alles: Aufträge, Dateinamen, Inhalt, Entscheide und Erinnerungen, aber nichts aus .gitignore', async t => {
  const {hub, p, root} = await setup(t, async () => ({ok: true, text: 'x'}), {files: {'zitrone.js': 'x\n', 'b.js': 'const farbe = "Zitrone gelb";\n', '.gitignore': 'geheim.txt\n'}}); writeFileSync(path.join(root, 'geheim.txt'), 'zitrone'); hub.state.paused = true;
  await hub.addTask({text: 'Eine Zitrone zeichnen', project: p.id, kind: 'build'}); hub.keepReasons([{what: 'Zitrone statt Limette', why: 'frischer'}], {kind: 'zusammen', id: 'x', title: 'y', project: p.id}); await hub.addReminder({text: 'Zitrone kaufen', at: Date.now() + 1e6});
  const hits = await hub.findAll('zitrone'); assert.deepEqual(hits.map(x => x.kind), ['auftrag', 'grund', 'datei', 'datei', 'erinnerung']); assert.deepEqual(hits.filter(x => x.kind === 'datei').map(x => x.title), ['zitrone.js', 'b.js:1']); assert.ok(!JSON.stringify(hits).includes('geheim')); assert.deepEqual(await hub.findAll('z'), []); assert.equal((await hub.findAll('--help $(x)')).length, 0);
});
test('Ausprobieren: läuft aus der Kopie, endet mit der Freigabe und lässt keine Spuren in der Änderung', async t => {
  const {hub, p} = await setup(t, async (id, o) => { if (o.write) writeFileSync(path.join(o.cwd, 'index.html'), '<h1>Neu</h1>'); return {ok: true, text: 'BEFUND: OK'}; }, {files: {'index.html': '<h1>Alt</h1>'}}); hub.hasChrome = () => false; const x = await hub.addTask({text: 'Titel', project: p.id, kind: 'build'}); await assert.rejects(hub.tryOut(x.id), /sobald der Auftrag/);
  await settle(hub, x.id, 'freigabe'); const {url} = await hub.tryOut(x.id); assert.match(await (await fetch(url)).text(), /Neu/); assert.equal((await hub.tryOut(x.id)).url, url); const tree = hub.task(x.id).worktree; writeFileSync(path.join(tree, 'muell.tmp'), 'x');
  await hub.tryEnd(x.id); await assert.rejects(fetch(url)); assert.equal(existsSync(path.join(tree, 'muell.tmp')), false); assert.equal(sh(tree, 'status', '--porcelain'), '');
  const again = await hub.tryOut(x.id); await hub.approve(x.id, hub.task(x.id).commit); await assert.rejects(fetch(again.url)); assert.equal(hub.tries.size, 0);
  await hub.updateProject(p.id, {rights: {run: false}}); const y = await hub.addTask({text: 'Noch einer', project: p.id, kind: 'build'}); await settle(hub, y.id, 'freigabe', 'fehler'); await assert.rejects(hub.tryOut(y.id));
});
