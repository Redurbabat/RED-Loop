import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {access, readFile} from 'node:fs/promises';
import {good, settle, setup} from './mac-hub-helfer.mjs';
import {Notes, plain, toBlocks} from '../hub/lib/notes.mjs';

/** Spielt den Abgleich von Redion nach, mit denselben Regeln für Versionen wie server/kern.ts. */
async function redion(t) {
  const rows = new Map(), seen = []; let clock = Date.now() - 1e6;
  const put = (id, data, more = {}) => rows.set(id, {id, tabelle: 'blocks', version: 1, geaendert: new Date(clock += 1000).toISOString(), geloescht: false, verschluesselt: false, daten: JSON.stringify({id, alive: true, content: [], ...data}), ...more});
  const server = createServer(async (q, r) => {
    let body = ''; for await (const c of q) body += c; const b = body ? JSON.parse(body) : {}, send = (code, d) => { r.writeHead(code, {'content-type': 'application/json'}); r.end(JSON.stringify(d)); }; seen.push(q.url);
    if (q.headers.authorization !== 'Bearer sit_abc') return send(401, {}); if (q.url === '/konto/ich') return send(200, {bereiche: [{id: 'b1'}]}); if (b.bereich !== 'b1') return send(404, {});
    if (q.url === '/sync/runter') { const all = [...rows.values()].filter(s => s.geaendert > (b.seit || '')).sort((x, y) => x.geaendert < y.geaendert ? -1 : 1).slice(0, b.grenze); return send(200, {saetze: all, marke: all.at(-1)?.geaendert ?? b.seit, mehr: all.length >= b.grenze}); }
    if (q.url === '/sync/hoch') { const no = []; for (const s of b.saetze) { const old = rows.get(s.id); if (old && (s.version < old.version || (s.version === old.version && s.geaendert < old.geaendert))) no.push({id: s.id, grund: 'veraltet'}); else rows.set(s.id, s); } return send(200, {angenommen: b.saetze.length - no.length, abgelehnt: no}); }
    send(404, {});
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); t.after(() => server.close());
  return {url: `http://127.0.0.1:${server.address().port}`, rows, put, seen, read: id => rows.get(id) && JSON.parse(rows.get(id).daten)};
}
const base = d => { d.put('s1', {type: 'page', text: 'Einkaufs-App &amp; Ideen', content: ['a', 'b', 'c', 'u']}); d.put('a', {type: 'h1', text: 'Ziel', parentId: 's1'}); d.put('b', {type: 'todo', text: '<b>Suche</b> einbauen', parentId: 's1', checked: false}); d.put('c', {type: 'todo', text: 'Schon erledigt', parentId: 's1', checked: true}); d.put('u', {type: 'page', text: 'Unterseite', parentId: 's1'});
  d.rows.set('t1', {id: 't1', tabelle: 'collections', version: 1, geaendert: new Date().toISOString(), daten: JSON.stringify({id: 't1', name: 'Preise', schema: {title: {name: 'Ware', type: 'title'}, p: {name: 'Preis | CHF', type: 'number'}}})}); d.put('z1', {type: 'page', parentTable: 'collection', parentId: 't1', text: 'Milch', props: {p: 1.8}}); d.put('g', {}, {verschluesselt: true, daten: 'geheim'}); };

test('Text: HTML, Tabellen, Suche und Blöcke', () => {
  assert.equal(plain('<b>A</b>&lt;x&gt;<br>B'), 'A<x>\nB');
  assert.deepEqual(toBlocks('# T\n- [x] ja\n- eins\n1. zwei\n**fett** <i>\n```\ncode\n```').map(b => [b.type, b.text]), [['h1', 'T'], ['todo', 'ja'], ['bullet', 'eins'], ['number', 'zwei'], ['text', 'fett &lt;i&gt;'], ['code', 'code']]);
  assert.equal(new Notes({}).text('x'), '');
});

test('Notizen: nur mit Erlaubnis, lesen, suchen, Aufgabe wird Auftrag und abgehakt, Ergebnis zurück', async t => {
  const d = await redion(t); base(d); const prompts = []; const {hub, p, store} = await setup(t, async (id, o) => { prompts.push(o.prompt); if (/höchstens sechs Ideen/.test(o.prompt)) return {ok: true, text: 'Hier: [{"titel":"Suche","auftrag":"Baue die Suche ein"}]'}; return good(id, o); }, {config: {homeServer: {url: d.url, token: 'sit_abc'}}});
  assert.throws(() => hub.notesPull(), /erlaube/); await hub.notesTick(); assert.equal(d.seen.length, 0, 'ohne Erlaubnis keine Anfrage');
  await hub.notesSet({read: true}); const v = await hub.notesView('suche'); assert.deepEqual(v.pages.map(x => x.title), ['Einkaufs-App & Ideen', 'Unterseite']); assert.equal(v.tables[0].title, 'Preise'); assert.equal(v.locked, 1); assert.equal(v.found[0].id, 's1');
  const book = await hub.notesPull(); assert.equal(book.text('s1'), '# Ziel\n- [ ] Suche einbauen\n- [x] Schon erledigt\n- Unterseite: Unterseite'); assert.match(book.table('t1'), /\| Ware \| Preis \\\| CHF \|\n\|---\|---\|\n\| Milch \| 1\.8 \|/);
  await assert.rejects(hub.notesPush([{id: 'a', text: 'x'}]), /darf noch nicht/);
  assert.deepEqual(await hub.notesIdeas(['s1'], p.id), [{title: 'Suche', text: 'Baue die Suche ein'}]);
  await hub.chat('Was steht zur Suche in den Notizen?', p.id); assert.match(prompts.at(-1), /AUS DEN NOTIZEN[^]*Suche einbauen/);
  await hub.updateProject(p.id, {notePages: ['s1']}); await hub.notesSet({write: true, list: {page: 's1', project: p.id}});
  assert.equal(await hub.notesTodos(), 1); assert.equal(await hub.notesTodos(), 0, 'jede Aufgabe nur einmal'); const task = hub.state.tasks.at(-1); assert.equal(task.source, 'redion:b'); assert.match(task.text, /^Suche einbauen/);
  await settle(hub, task.id, 'freigabe'); assert.ok(prompts.some(x => /NOTIZEN DES BESITZERS AUS REDION[^]*Schon erledigt/.test(x))); assert.equal(d.read('b').checked, false, 'erst nach der Freigabe');
  await hub.stop(task.id).catch(() => {}); Object.assign(task, {status: 'fertig', updated: Date.now()}); task.out.research = '# Bericht\n- Suche ist da'; await hub.notesAfter(task);
  assert.equal(d.read('b').checked, true); assert.equal(d.read('b').text, '<b>Suche</b> einbauen', 'der Text bleibt'); const home = [...d.rows.keys()].map(d.read0 ?? (id => { try { return d.read(id); } catch { return null; } })).find(x => x?.type === 'page' && x.text === 'RED Loop'); assert.ok(home); const child = home.content.map(d.read).find(x => x.type === 'page'); assert.equal(child.text, task.title); assert.ok(child.content.map(d.read).some(x => x.text === 'Suche ist da'));
  // Eigenes vom Besitzer bleibt stehen, und ohne Änderung wird nichts geschickt.
  d.put('mein', {type: 'text', text: 'Von mir', parentId: home.id}); const row = d.rows.get(home.id), now = d.read(home.id); d.rows.set(home.id, {...row, version: row.version + 1, geaendert: new Date(Date.now() + 5).toISOString(), daten: JSON.stringify({...now, content: [...now.content, 'mein']})});
  await new Promise(r => setTimeout(r, 10)); await hub.notesHome(); assert.ok(d.read(home.id).content.includes('mein')); const before = d.seen.filter(u => u === '/sync/hoch').length; await hub.notesHome(); assert.equal(d.seen.filter(u => u === '/sync/hoch').length, before);
  await hub.notesMorning('Morgenbericht\n\nFertig:\n- Suche'); assert.ok([...d.rows.values()].some(s => /Morgenbericht \d/.test(s.daten)));
  assert.equal((await readFile(hub.notesFile(), 'utf8')).includes('geheim'), false); await hub.notesSet({read: false, write: false}); await assert.rejects(access(hub.notesFile())); assert.equal(store.config.notes.read, false);
});
