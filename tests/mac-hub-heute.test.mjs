import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {good, settle, setup, until} from './mac-hub-helfer.mjs';

test('Dem Agenten antworten: später, sofort, beim Ändern und als neuer Auftrag', async t => {
  const seen = []; let hold = true; const {hub, p} = await setup(t, async (id, o) => { seen.push({write: o.write, prompt: o.prompt}); if (o.write && hold) await new Promise((yes, no) => { o.signal.addEventListener('abort', () => no(new Error('ab'))); const x = setInterval(() => { if (!hold) { clearInterval(x); yes(); } }, 10); }); return good(id, o); });
  const a = await hub.addTask({text: 'Eins', project: p.id}); await until(() => seen.some(x => x.write)); assert.equal((await hub.tell(a.id, 'Nimm Blau')).how, 'spaeter'); assert.equal(hub.running.size, 1);
  assert.equal((await hub.tell(a.id, 'Doch Grün', true)).how, 'sofort'); await until(() => seen.filter(x => x.write).length === 2); hold = false; await settle(hub, a.id, 'freigabe'); const again = seen.filter(x => x.write)[1].prompt; assert.match(again, /HINWEISE DES BESITZERS[^]*Nimm Blau\n- Doch Grün/); assert.match(seen.at(-1).prompt, /Doch Grün/); assert.ok(!seen.find(x => x.write).prompt.includes('Nimm Blau'));
  const {runs} = await hub.talk(a.id); assert.deepEqual(runs.filter(r => r.me).map(r => r.items[0].text), ['Nimm Blau', 'Doch Grün']); assert.ok(runs.some(r => r.error === 'ab' || r.error === 'Gestoppt')); assert.ok(!(await hub.talks()).runs.some(r => r.label === 'Du'));
  assert.equal((await hub.tell(a.id, 'Grösser')).how, 'aendern'); await settle(hub, a.id, 'freigabe'); assert.deepEqual(hub.task(a.id).feedback, ['Grösser']); hub.task(a.id).status = 'fertig'; const next = await hub.tell(a.id, 'Und jetzt der Rand'); assert.equal(next.how, 'neu'); assert.match(hub.task(next.task).text, /Und jetzt der Rand[^]*«Eins»/); await settle(hub, next.task, 'freigabe'); await assert.rejects(hub.tell(a.id, '  '), /schreib/); assert.ok(!('said' in hub.snapshot().tasks[0]));
});
test('Bilder von jeder Seite: vorher und nachher, auf Computer, Tablet und Handy, höchstens fünf', async t => {
  const files = {'server.mjs': "import http from 'node:http';http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end('<title>x</title><a href=/>Start</a><a href=/zwei>2</a><a href=/drei>3</a><a href=/logout>Abmelden</a><a href=https://example.com/>x</a><a href=#oben>o</a>' + q.url); }).listen(process.env.PORT);\n"};
  const {hub, p} = await setup(t, good, {files}); if (!hub.hasChrome()) return t.skip('braucht Chrome'); await hub.updateProject(p.id, {serve: 'node server.mjs'}); const a = await hub.addTask({text: 'Eins', project: p.id}); await settle(hub, a.id, 'freigabe'); const x = hub.task(a.id), want = ['Start', 'zwei', 'drei'].flatMap(s => ['Computer', 'Tablet', 'Handy'].map(d => `${s}, ${d}`));
  assert.deepEqual(x.photos.map(s => s.name), want, x.notes.join()); assert.deepEqual(x.before.map(s => s.name), want); assert.ok(x.photos.every(s => existsSync(s.file) && readFileSync(s.file)[0] === 0x89)); assert.equal(x.diffs.length, 9);
  await hub.updateProject(p.id, {pages: 'aus'}); const b = await hub.addTask({text: 'Zwei', project: p.id}); await settle(hub, b.id, 'freigabe'); assert.ok(hub.task(b.id).skipped.includes('shot'));
  await hub.updateProject(p.id, {pages: '', serve: 'node gibtsnicht.mjs'}); const c = await hub.addTask({text: 'Drei', project: p.id}); await settle(hub, c.id, 'freigabe'); assert.match(hub.task(c.id).notes.join(), /Keine Bilder der Seiten/);
});
test('Heute: fertig, wartet und Fehler, gestern für sich', async t => {
  const {hub, p} = await setup(t, good), a = await hub.addTask({text: 'Eins', project: p.id}); await settle(hub, a.id, 'freigabe'); const d = hub.day(0); assert.equal(d.waits.length, 1); assert.equal(d.done.length, 0); assert.ok(d.work.length > 0); assert.match(d.waits[0].what, /Bericht/); assert.equal(hub.day(1).waits.length, 0); assert.equal(hub.day('quatsch').waits.length, 1); assert.equal(hub.shiftResult(), null);
});
test('Gespräche: suchen, merken und eine Zeichnung mitgeben', async t => {
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'), {hub, p} = await setup(t, async (id, o) => { o.onEvent?.({t: 'say', text: 'Der Zebrastreifen im Menü ist schief.'}); return good(id, o); }), a = await hub.addTask({text: 'Eins', project: p.id}); await settle(hub, a.id, 'freigabe');
  assert.deepEqual(hub.findTasks('zebrastreifen'), []); const [hit] = await hub.findTalks('zebrastreifen menü'); assert.equal(hit.id, a.id); assert.match(hit.text, /Der Zebrastreifen/); assert.deepEqual(await hub.findTalks('zebrastreifen', [a.id]), []); assert.deepEqual(await hub.findTalks('gibtsnicht'), []);
  const {runs} = await hub.talk(a.id); await hub.star(a.id, runs[0].id, true); assert.deepEqual((await hub.talk(a.id)).stars, [runs[0].id]); await hub.star(a.id, runs[0].id, false); assert.deepEqual((await hub.talk(a.id)).stars, []); await assert.rejects(hub.star(a.id, '../x', true), /Stelle/);
  const {name} = await hub.addUpload(PNG); await hub.tell(a.id, 'Hier zu eng', false, [name]); assert.deepEqual(hub.task(a.id).images, [name]); assert.match(hub.task(a.id).feedback[0], /Hier zu eng\n\(Die Stelle ist auf dem Bild «vorlage-1»/); await settle(hub, a.id, 'freigabe'); await assert.rejects(hub.tell(a.id, 'x', false, ['../../x.png']), /Unbekannter Anhang/); await assert.rejects(hub.tell(a.id, 'x', false, [name, name]), /Ein Bild/);
});
