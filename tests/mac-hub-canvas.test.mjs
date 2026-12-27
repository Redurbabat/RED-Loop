import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {edge, good, node, settle, setup, until} from './mac-hub-helfer.mjs';
import {mailFile, readMail, readRequest} from '../hub/lib/canvas.mjs';
import {boardSvg, mergeBoards, wrapText} from '../hub/ui/boardplus.js';

const put = (hub, nodes, edges, id) => { const b = hub.board(id); return hub.saveBoard({id: b.id, rev: b.rev, nodes, edges, strokes: []}); };
test('Tafel in Tafel: Ergebnisse laufen hinein und wieder heraus, kein Kreis', async t => {
  const seen = [], {hub, p} = await setup(t, async (id, o) => { seen.push(o.prompt); return {ok: true, text: `Antwort ${seen.length}`}; }), home = hub.board().id, {id: other} = await hub.addBoard({name: 'Prüfung'});
  await put(hub, [node('a', 'ai', {kind: 'research', text: 'Innen eins'}), node('b', 'ai', {kind: 'research', text: 'Innen zwei'})], [edge('a', 'b')], other);
  await put(hub, [node('f', 'folder', {ref: p.id}), node('a', 'ai', {kind: 'research', text: 'Vorher'}), node('c', 'ai', {kind: 'tafel', ref: other}), node('d', 'ai', {kind: 'research', text: 'Nachher'})], [edge('f', 'a'), edge('a', 'c'), edge('c', 'd')], home);
  const probe = await hub.probeBoard(home); assert.deepEqual(probe.problems, []); assert.equal(probe.steps.length, 4); const {ids} = await hub.runBoard(null, home); assert.equal(ids.length, 4); for (const id of ids) await settle(hub, id, 'fertig');
  assert.match(seen[1], /Innen eins/); assert.match(seen[1], /Antwort 1/); assert.match(seen[3], /Nachher/); assert.match(seen[3], /Antwort 3/); const card = hub.board(home).nodes.find(n => n.kind === 'tafel'); assert.equal(Object.keys(card.inner).length, 2); assert.ok(hub.replay(home).list.some(x => x.node === card.id));
  await hub.runBoard(node('d', 'ai').id, home); assert.equal(hub.state.tasks.length, 5); await put(hub, [node('e', 'ai', {kind: 'tafel', ref: home})], [], other); await assert.rejects(hub.runBoard(null, home), /selbst enthalten/); assert.match((await hub.probeBoard(home)).problems.join(), /selbst enthalten/);
});

test('Warte auf mein Ja: Ja geht weiter, Nein lässt den Rest aus oder nimmt den Nein-Weg', async t => {
  const {hub, p} = await setup(t, async (id, o) => ({ok: true, text: /Danach/.test(o.prompt) ? `Danach ${/nimm blau/.test(o.prompt)}` : 'Vorschlag'}));
  await put(hub, [node('f', 'folder', {ref: p.id}), node('a', 'ai', {kind: 'research', text: 'Vorher'}), node('b', 'ai', {kind: 'ja', text: 'Weiter?'}), node('c', 'ai', {kind: 'research', text: 'Danach'})], [edge('f', 'a'), edge('a', 'b'), edge('b', 'c')]);
  let {ids} = await hub.runBoard(null); const ask = await settle(hub, ids[1], 'frage'); assert.equal(ask.shown, 'Vorschlag'); await hub.answer(ids[1], 'Ja, nimm blau'); assert.match((await settle(hub, ids[2], 'fertig')).out.research, /true/);
  ({ids} = await hub.runBoard(null)); await settle(hub, ids[1], 'frage'); await hub.answer(ids[1], 'Nein'); await settle(hub, ids[1], 'ausgelassen'); await settle(hub, ids[2], 'ausgelassen');
  await put(hub, [node('f', 'folder', {ref: p.id}), node('b', 'ai', {kind: 'ja', text: 'Weiter?'}), node('e', 'when'), node('c', 'ai', {kind: 'research', text: 'Danach'})], [edge('f', 'b'), edge('b', 'e'), {...edge('e', 'c'), side: 'nein'}]); ({ids} = await hub.runBoard(null)); await settle(hub, ids[0], 'frage'); await hub.answer(ids[0], 'nein'); await settle(hub, ids[1], 'fertig');
});

test('Web-Anfrage und E-Mail-Entwurf: setzen das Ergebnis davor sicher ein, gesperrtes Internet bleibt zu', async t => {
  const got = []; const s = http.createServer(async (q, r) => { let b = ''; for await (const c of q) b += c; got.push([q.method, q.url, b, q.headers['content-type']]); if (q.url === '/weg') { r.writeHead(500); return r.end('kaputt'); } r.setHeader('content-type', 'text/html'); r.end('<script>x</script><p>Hallo &amp; Welt</p>'); }); await new Promise(y => s.listen(0, '127.0.0.1', y)); t.after(() => { s.closeAllConnections(); s.close(); }); const base = `http://127.0.0.1:${s.address().port}`;
  const {hub, p} = await setup(t, async () => ({ok: true, text: 'Zeile "eins"\n& zwei'})); await put(hub, [node('f', 'folder', {ref: p.id}), node('a', 'ai', {kind: 'research', text: 'x'}), node('b', 'ai', {kind: 'web', text: `POST ${base}/a?q=$EINGABE\nX-Test: 1\n\n{"t": "$EINGABE"}`}), node('c', 'ai', {kind: 'mail', text: 'An: a@b.ch, c@d.ch\nBetreff: Neu für dich\n\nHallo\n\n$EINGABE'})], [edge('f', 'a'), edge('a', 'b'), edge('a', 'c')]);
  const {ids} = await hub.runBoard(null), web = await settle(hub, ids[1], 'fertig', 'fehler'); assert.equal(web.error, null); assert.equal(web.out.research, 'Hallo & Welt'); assert.deepEqual(JSON.parse(got[0][2]), {t: 'Zeile "eins"\n& zwei'}); assert.equal(got[0][1], '/a?q=Zeile%20%22eins%22%0A%26%20zwei'); assert.equal(got[0][3], 'application/json');
  const mail = await settle(hub, ids[2], 'fertig'); assert.deepEqual(mail.mail.to, ['a@b.ch', 'c@d.ch']); const file = readFileSync(path.join(hub.store.home, 'ergebnisse', mail.id, 'entwurf.eml'), 'utf8'); assert.match(file, /^To: a@b\.ch, c@d\.ch\r\nSubject: =\?utf-8\?B\?/); assert.match(Buffer.from(file.split('\r\n\r\n')[1], 'base64').toString(), /Hallo\r\n\r\nZeile "eins"/);
  const bad = await hub.addTask({text: `${base}/weg`, project: p.id, kind: 'web'}); assert.match((await settle(hub, bad.id, 'fehler')).error, /meldet 500: kaputt/); await hub.updateProject(p.id, {rights: {web: false}}); const shut = await hub.addTask({text: base, project: p.id, kind: 'web'}); assert.match((await settle(hub, shut.id, 'fehler')).error, /gesperrt/); assert.equal(got.length, 2);
  assert.throws(() => readRequest('ftp://x'), /erste Zeile/); assert.throws(() => readRequest('GET https://x.ch\nkaputt'), /verstehe ich nicht/); assert.throws(() => readMail('An: a@b\nBetreff: x\n\ny'), /Adresse/); assert.ok(!mailFile({to: ['a@b.ch'], subject: 'x\r\nBcc: boese@x.ch', body: 'y'}).includes('\r\nBcc'));
});

test('PDF auf dem Whiteboard: geht zur KI mit, aber nicht als Bild und nicht zu Ollama', async t => {
  const seen = [], {hub, p} = await setup(t, async (id, o) => { seen.push(o); return {ok: true, text: 'Gelesen'}; }), {name} = await hub.addUpload(Buffer.from('%PDF-1.4 x')), cards = engine => [node('f', 'folder', {ref: p.id}), node('d', 'file', {ref: name, name: 'Plan.pdf'}), node('a', 'ai', {kind: 'research', text: 'Lies', engine})], links = [edge('f', 'a'), edge('d', 'a')];
  await put(hub, cards('claude-max'), links); const {ids} = await hub.runBoard(null); await settle(hub, ids[0], 'fertig'); assert.match(seen[0].prompt, /BILDER UND DOKUMENTE[^]*vorlage-1\.pdf/); assert.ok(hub.boardImages().includes(name)); await put(hub, cards('ollama'), links); const later = await hub.runBoard(null); await settle(hub, later.ids[0], 'fertig'); assert.match(seen.at(-1).prompt, /Du kannst dieses PDF nicht lesen, sag das/);
});

test('Verlauf: merkt sich Stände, holt sie zurück und wächst nicht bei jedem Tastendruck', async t => {
  const {hub} = await setup(t, good), id = hub.board().id, cards = Array.from({length: 8}, (_, i) => node('01234567'[i], 'note', {text: `Notiz ${i}`})); let now = Date.now(); hub.now = () => new Date(now);
  await put(hub, cards, []); await put(hub, cards.slice(0, 7), []); await put(hub, cards.slice(0, 6), []); assert.equal((await hub.boardVersions(id)).length, 1); now += 1000; await put(hub, cards.slice(0, 1), []); const list = await hub.boardVersions(id); assert.deepEqual(list.map(x => x.cards), [6, 8]); assert.equal((await hub.boardVersion(id, list[1].at)).nodes.length, 8);
  await assert.rejects(hub.boardVersion('ffffffff', 1), /gibt es nicht/);
});

test('Zwei Geräte ändern gleichzeitig: beides bleibt, gelöscht bleibt gelöscht', () => {
  const n = (id, more) => ({id, type: 'note', x: 0, y: 0, text: id, ...more}), base = {nodes: [n('a'), n('b'), n('c')], edges: [{from: 'a', to: 'b'}, {from: 'b', to: 'c'}], strokes: []};
  const mine = {nodes: [n('a', {text: 'ich'}), n('b'), n('d')], edges: [{from: 'a', to: 'b'}, {from: 'a', to: 'd'}], strokes: [{id: 's', points: [1, 2]}]}, theirs = {nodes: [n('a', {x: 50}), n('b', {text: 'du'}), n('c'), n('e')], edges: [{from: 'a', to: 'b'}, {from: 'b', to: 'c'}, {from: 'b', to: 'e'}], strokes: []}, m = mergeBoards(base, mine, theirs);
  assert.deepEqual(m.nodes.map(x => x.id).sort(), ['a', 'b', 'd', 'e']); assert.deepEqual(m.nodes.find(x => x.id === 'a'), n('a', {x: 50, text: 'ich'})); assert.equal(m.nodes.find(x => x.id === 'b').text, 'du'); assert.deepEqual(m.edges.map(e => e.from + e.to).sort(), ['ab', 'ad', 'be']); assert.equal(m.strokes.length, 1); assert.deepEqual(mergeBoards(base, base, theirs), theirs);
  assert.deepEqual(wrapText('eins zwei drei\nvier', 9, 2), ['eins zwei', 'drei…']); assert.ok(!boardSvg({name: '<b>', cards: [{x: 0, y: 0, w: 200, h: 100, title: '<img onerror=1>', text: 'x'}], links: [], strokes: []}, {dark: true}).svg.includes('<img'));
});
