import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify} from 'node:crypto';
import {createServer} from '../hub/server.mjs';
import {Push, seal, ticket} from '../hub/lib/push.mjs';
import {readDiff} from '../hub/lib/handy.mjs';
import {findProject} from '../hub/lib/shortcut.mjs';
import {homeMore} from '../hub/lib/home.mjs';
import {readLink} from '../hub/ui/phone.js';
import {good, setup, settle} from './mac-hub-helfer.mjs';

const raw = t => Buffer.from(t, 'base64url');
/** Das Gegenstück im Gerät, unabhängig geschrieben. */
function unseal(data, pair, auth) {
  const salt = data.subarray(0, 16), n = data[20], from = data.subarray(21, 21 + n), body = data.subarray(21 + n), hk = (s, k, i, l) => Buffer.from(hkdfSync('sha256', k, s, i, l));
  const key = hk(auth, pair.computeSecret(from), Buffer.concat([Buffer.from('WebPush: info\0'), pair.getPublicKey(), from]), 32), d = createDecipheriv('aes-128-gcm', hk(salt, key, 'Content-Encoding: aes128gcm\0', 16), hk(salt, key, 'Content-Encoding: nonce\0', 12)); d.setAuthTag(body.subarray(-16));
  const text = Buffer.concat([d.update(body.subarray(0, -16)), d.final()]); assert.equal(text.at(-1), 2); return text.subarray(0, -1).toString();
}
test('Verschlüsselung stimmt mit dem Beispiel aus RFC 8291 überein', () => {
  const out = seal('When I grow up, I want to be a watermelon', {p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg'}, {salt: raw('DGv6ra1nlYgDCS1FRnbzlw'), secret: raw('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw')});
  assert.equal(out.toString('base64url'), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});
const device = () => { const pair = createECDH('prime256v1'), auth = randomBytes(16); pair.generateKeys(); return {pair, auth, sub: {endpoint: `https://web.push.apple.com/${randomBytes(8).toString('hex')}`, keys: {p256dh: pair.getPublicKey().toString('base64url'), auth: auth.toString('base64url')}}}; };
test('Mitteilungen: an alle Geräte, lesbar nur dort, tote Geräte fliegen raus, fremde Adressen nicht', async t => {
  const {hub, store, p} = await setup(t, good), a = device(), b = device(), sent = []; const push = new Push(store, {fetcher: async (url, o) => { sent.push([url, o]); return {ok: url === a.sub.endpoint, status: url === a.sub.endpoint ? 201 : 410}; }});
  await push.key(); await push.add(a.sub, 'iPhone'); await push.add(b.sub, 'iPad'); await push.add(a.sub, 'iPhone'); assert.equal(push.list().length, 2);
  for (const endpoint of ['http://web.push.apple.com/x', 'https://127.0.0.1/x', 'https://evil.example/web.push.apple.com', 'https://web.push.apple.com.evil.example/x', 'https://web.push.apple.com:8443/x']) await assert.rejects(push.add({...a.sub, endpoint}, 'x'), /bekannte Adresse/);
  hub.notify = (text, o) => push.send(text, o); const task = await hub.addTask({text: 'Kalender bauen', project: p.id}); await settle(hub, task.id, 'freigabe'); for (let i = 0; i < 50 && push.list().length > 1; i++) await new Promise(r => setTimeout(r, 10));
  const [url, o] = sent.find(x => x[0] === a.sub.endpoint), got = JSON.parse(unseal(o.body, a.pair, a.auth)); assert.equal(got.title, 'Freigabe nötig: Kalender bauen'); assert.equal(got.url, `/#auftrag=${task.id}`); assert.ok(!o.body.includes('Kalender'));
  assert.deepEqual(push.list().map(d => d.name), ['iPhone']);
  const [, jwt, key] = ticket(url, store.config.push).match(/^vapid t=(.+), k=(.+)$/), [head, body, sig] = jwt.split('.'), point = raw(key), pub = createPublicKey({format: 'jwk', key: {kty: 'EC', crv: 'P-256', x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url')}});
  assert.ok(verify('sha256', Buffer.from(`${head}.${body}`), {key: pub, dsaEncoding: 'ieee-p1363'}, raw(sig))); assert.equal(JSON.parse(raw(body)).aud, 'https://web.push.apple.com'); await store.saveConfig();
});
test('Kurzbefehle: eigener Schlüssel, Auftrag und Stand, keine Freigabe', async t => {
  const {hub, store, p} = await setup(t, good), server = createServer({hub, telegram: {ready: () => false, restart() {}}, port: 0}); await new Promise(r => server.listen(0, '127.0.0.1', r)); t.after(() => server.close()); const port = server.address().port;
  const ask = (method, path, body, headers = {}) => new Promise((done, bad) => { const r = http.request({port, method, path, headers: {'content-type': 'application/json', ...headers}}, a => { let x = ''; a.on('data', c => x += c); a.on('end', () => done({status: a.statusCode, data: JSON.parse(x)})); }); r.on('error', bad); r.end(body && JSON.stringify(body)); });
  assert.equal((await ask('GET', '/kurz/status', null, {authorization: 'Bearer '})).status, 401, 'Ohne Schlüssel ist alles zu'); store.config.shortcutKey = 'k'.repeat(48); const key = {authorization: `Bearer ${store.config.shortcutKey}`};
  assert.equal((await ask('GET', '/kurz/status', null, {authorization: 'Bearer falsch'})).status, 401); assert.equal((await ask('GET', '/kurz/status', null, {...key, origin: 'https://evil.example'})).status, 401);
  assert.match((await ask('GET', '/kurz/status', null, key)).data.text, /Gerade läuft nichts\. Alles in Ordnung/);
  const made = await ask('POST', '/kurz/auftrag', {text: 'Baue einen Knopf'}, key); assert.equal(made.status, 200); await settle(hub, made.data.id, 'freigabe'); assert.equal(hub.task(made.data.id).project, p.id);
  const now = (await ask('GET', '/kurz/status', null, key)).data; assert.equal(now.warten, 1); assert.match(now.text, /1 Auftrag wartet auf dich/);
  assert.equal((await ask('POST', '/kurz/auftrag', {text: ' '}, key)).status, 400); assert.equal((await ask('POST', '/kurz/auftrag', {text: 'x', art: 'undo'}, key)).status, 400); assert.equal((await ask('POST', `/kurz/tasks/${made.data.id}/approve`, {}, key)).status, 404); assert.equal((await ask('GET', '/api/boot', null, key)).status, 401);
  await ask('POST', '/kurz/pause', {an: true}, key); assert.equal(hub.state.paused, true); await ask('POST', '/kurz/pause', {an: false}, key); assert.equal(hub.state.paused, false);
});
test('Projekt nach Gehör und Links von aussen', () => {
  const list = [{name: 'RED-Bit'}, {name: 'Redion'}, {name: 'RED Atlas'}]; assert.equal(findProject(list, 'red bit', '').name, 'RED-Bit'); assert.equal(findProject(list, '', 'Bau in Redion einen Kalender').name, 'Redion'); assert.throws(() => findProject(list, 'red', ''), /eindeutiges/); assert.throws(() => findProject(list, '', 'Bau was'), /Für welches Projekt/);
  assert.deepEqual(readLink('#auftrag=0123456789'), {task: '0123456789'}); assert.deepEqual(readLink('#neu?projekt=Redion&text=Hallo%20Welt'), {text: 'Hallo Welt', project: 'Redion', kind: ''}); assert.equal(readLink('#neuland'), null); assert.equal(readLink('#auftrag=../x'), null);
});
test('Red Home: Apps und Geräte ohne Inhalte, alte Server ohne diese Seiten', async t => {
  let old = false; const s = http.createServer((q, r) => { if (old) { r.statusCode = 404; return r.end('{}'); } r.end(JSON.stringify(q.url === '/home/apps' ? {apps: [{app: 'red-fit', name: 'RED FIT', connected: true, sessions: 2, storage: {objects: 3, encodedBytes: 9}, geheim: 'x'}]} : {geraete: [{kennung: 'abcdef', geraet: 'iPhone', aktuell: true}]})); }); await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => s.close());
  const home = {url: `http://127.0.0.1:${s.address().port}`, token: 't'}, more = await homeMore(home); assert.equal(more.apps[0].name, 'RED FIT'); assert.equal(more.devices[0].own, true); assert.ok(!/geheim|abcdef/.test(JSON.stringify(more))); old = true; assert.deepEqual(await homeMore(home), {apps: [], devices: []});
});
test('Handy-App: Einzelheiten lesen, freigeben nur mit Erlaubnis', async t => {
  const {hub, store} = await setup(t, good), server = createServer({hub, telegram: {ready: () => false, restart() {}}, port: 0}); await new Promise(r => server.listen(0, '127.0.0.1', r)); t.after(() => server.close()); store.config.shortcutKey = 'k'.repeat(48);
  const ask = async (method, route, body) => { const r = await fetch(`http://127.0.0.1:${server.address().port}/kurz/${route}`, {method, headers: {authorization: `Bearer ${store.config.shortcutKey}`, 'content-type': 'application/json'}, ...(body ? {body: JSON.stringify(body)} : {})}); return {status: r.status, data: await r.json()}; };
  const {data: {id}} = await ask('POST', 'auftrag', {text: 'Baue einen Knopf'}); await settle(hub, id, 'freigabe'); let d = (await ask('GET', `auftrag?id=${id}`)).data; assert.equal(d.freigeben, false); assert.ok(d.dateien.length && d.dateien[0].zeilen.some(z => z.art === '+')); assert.equal((await ask('POST', 'freigeben', {id, stand: d.stand})).status, 403); assert.equal(hub.task(id).status, 'freigabe'); assert.equal((await ask('GET', 'auftrag?id=ffffffff')).status, 400);
  hub.localKey = 'm'.repeat(64); { const mine = (method, route, body) => fetch(`http://127.0.0.1:${server.address().port}/kurz/${route}`, {method, headers: {authorization: `Bearer ${hub.localKey}`, 'content-type': 'application/json'}, ...(body ? {body: JSON.stringify(body)} : {})}).then(r => r.status); assert.equal(await mine('GET', 'status'), 200); assert.equal(await mine('GET', `auftrag?id=${id}`), 404); assert.equal(await mine('POST', 'freigeben', {id, stand: d.stand}), 404); }
  store.config.shortcutApprove = true; d = (await ask('GET', `auftrag?id=${id}`)).data; assert.equal(d.freigeben, true); assert.equal((await ask('POST', 'freigeben', {id, stand: 'falsch'})).status, 400); hub.task(id).tested = false; assert.match((await ask('POST', 'freigeben', {id, stand: d.stand})).data.error, /Tests sind rot/); hub.task(id).tested = true; assert.equal((await ask('POST', 'freigeben', {id, stand: d.stand})).data.text, 'Freigegeben.'); assert.equal(hub.task(id).status, 'fertig');
});
test('Diff fürs Handy: neu, gelöscht, umbenannt, gekürzt', () => {
  const d = readDiff(`diff --git a/a b.js b/a b.js\nnew file mode 100644\n--- /dev/null\n+++ b/a b.js\n@@ -0,0 +1,3 @@\n+eins\n+--- kein Kopf\n+drei\ndiff --git a/weg.js b/weg.js\ndeleted file mode 100644\n--- a/weg.js\n+++ /dev/null\n@@ -1 +0,0 @@ fn()\n-x\ndiff --git a/b.png b/b.png\nBinary files differ\n`, {lines: 2}).dateien; assert.deepEqual(d.map(x => [x.name, x.was, x.plus, x.minus, x.gekuerzt]), [['a b.js', 'neu', 3, 0, true], ['weg.js', 'gelöscht', 0, 1, false], ['b.png', 'geändert', 0, 0, false]]); assert.deepEqual(d[1].zeilen[0], {art: '@', text: 'Ab Zeile 0  fn()'});
});
