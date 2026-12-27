import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {createHash} from 'node:crypto';
import {createServer} from '../hub/server.mjs';
import {qr} from '../hub/ui/qr.js';
import {good, setup, until} from './mac-hub-helfer.mjs';

const HOST = 'rote-kleine-katze.trycloudflare.com', LINES = [`2026-12-27T10:00:00Z INF |  https://${HOST}  |`, '2026-12-27T10:00:01Z INF Registered tunnel connection connIndex=0'];
/** Tut so wie cloudflared: meldet Zeilen und läuft, bis es gestoppt wird. */
const fake = (lines, seen = [], end = null) => (command, args, o) => new Promise(yes => { seen.push({command, args, env: o.env}); const stop = () => yes({code: 1, out: '', reason: 'stopped'}); if (o.signal.aborted) return stop(); o.signal.addEventListener('abort', stop); for (const l of lines) o.onLine(l); if (end) setTimeout(() => yes(end), 20); });
async function serve(t) {
  const {hub, p} = await setup(t, good), s = createServer({hub, telegram: {ready: () => false, restart() {}}, port: 0}); await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => { s.closeAllConnections(); s.close(); }); const {port} = s.address();
  const call = (host, method, where, {body, cookie, origin} = {}) => new Promise((yes, no) => { const r = http.request({port, host: '127.0.0.1', method, path: where, headers: {host, ...(method === 'GET' ? {} : {origin: origin ?? `https://${host}`, 'content-type': 'application/json'}), ...(cookie ? {cookie} : {})}}, a => { let text = ''; a.on('data', c => { text += c; }).on('end', () => yes({status: a.statusCode, cookie: a.headers['set-cookie']?.[0] ?? '', json: (() => { try { return JSON.parse(text); } catch { return null; } })()})); }); r.on('error', no); r.end(body ? JSON.stringify(body) : undefined); });
  return {hub, p, port, call, here: `127.0.0.1:${port}`};
}

test('Von unterwegs: nur mit einem frischen Code, nie mit dem Schlüssel, und danach ist alles zu', async t => {
  const {hub, port, call, here} = await serve(t), seen = [], told = []; hub.notify = async text => { told.push(text); };
  assert.equal((await call(HOST, 'GET', '/')).status, 421); const me = (await call(here, 'POST', '/api/login', {body: {token: hub.config.token}, origin: `http://${here}`})).cookie.split(';')[0]; assert.ok((await call(here, 'POST', '/api/away/code', {body: {}, cookie: me, origin: `http://${here}`})).status >= 400);
  const v = await hub.awayOpen({hours: 1, port}, fake(LINES, seen)); assert.equal(v.url, `https://${HOST}`); assert.ok(v.until > Date.now() + 59 * 60_000); assert.equal(seen[0].args.at(-1), `http://127.0.0.1:${port}`); assert.equal(seen[0].env.TUNNEL_TOKEN, undefined); await assert.rejects(hub.awayOpen({hours: 1, port}, fake(LINES)), /schon offen/);
  assert.equal((await call(HOST, 'GET', '/')).status, 200); assert.equal((await call('andere-kleine-katze.trycloudflare.com', 'GET', '/')).status, 421); assert.equal((await call(HOST, 'GET', '/api/boot')).status, 401); for (const x of ['/mcp', '/kurz/status', '/partner/stand']) assert.equal((await call(HOST, 'GET', x)).status, 404);
  assert.equal((await call(HOST, 'POST', '/api/login', {body: {token: hub.config.token}})).status, 401, 'der Schlüssel zählt von aussen nicht'); assert.equal((await call(HOST, 'POST', '/api/login', {body: {pair: 'ab'}})).status, 401); assert.equal((await call(HOST, 'POST', '/api/login', {body: {}})).status, 401);
  const old = hub.awayCode().link.split('=')[1], code = hub.awayCode().link.split('=')[1]; assert.equal((await call(HOST, 'POST', '/api/login', {body: {pair: old}})).status, 401); assert.equal((await call(HOST, 'POST', '/api/login', {body: {pair: code}, origin: 'https://boese.example'})).status, 403);
  const far = await call(HOST, 'POST', '/api/login', {body: {pair: code}}), cookie = far.cookie.split(';')[0]; assert.equal(far.status, 200); assert.match(far.cookie, /HttpOnly; SameSite=Strict.*; Secure/); assert.equal((await call(HOST, 'POST', '/api/login', {body: {pair: code}})).status, 401, 'der Code gilt einmal'); assert.match(told.join(), /Neues Gerät/);
  assert.equal((await call(HOST, 'GET', '/api/boot', {cookie})).status, 200); for (const x of ['open', 'code', 'own']) assert.equal((await call(HOST, 'POST', `/api/away/${x}`, {body: {}, cookie})).status, 403);
  const one = (await call(HOST, 'GET', '/api/stand', {cookie})).json; assert.ok(one.state.engines); hub.log('info', 'Neu'); const two = (await call(HOST, 'GET', `/api/stand?seit=${one.now}&marke=${one.mark}`, {cookie})).json; assert.equal(two.state, undefined); await new Promise(r => setTimeout(r, 5)); assert.ok((await call(HOST, 'GET', `/api/stand?seit=${one.now}&marke=${one.mark}`, {cookie})).json.logs.some(l => l.text === 'Neu'));
  await hub.pauseAll(true); assert.equal((await call(HOST, 'GET', `/api/stand?marke=${one.mark}`, {cookie})).json.state.paused, true);
  assert.equal((await call(HOST, 'POST', '/api/away/close', {body: {}, cookie})).status, 200); await until(() => hub.awayView().state === 'zu'); await hub.away.done; assert.equal((await call(HOST, 'GET', '/')).status, 421); assert.ok(!hub.config.devices.some(d => d.far)); assert.equal(hub.config.devices.length, 1); assert.throws(() => hub.awayCode(), /nicht offen/);
});
test('Von unterwegs: ein Code verfällt, Fehler stehen da, die feste Adresse bleibt', async t => {
  const {hub} = await setup(t, good); await hub.awayOpen({hours: 4, port: 1}, fake(LINES)); const code = hub.awayCode().link.split('=')[1]; assert.equal(hub.awayPair(code, Date.now() + 11 * 60_000), false); assert.equal(hub.awayPair(code), true); assert.equal(hub.awayPair(code), false); await hub.awayClose(); assert.equal(hub.awayView().error, null);
  await assert.rejects(hub.awayOpen({hours: 4, port: 1}, fake(['2026-12-27T10:00:00Z ERR failed to request quick Tunnel: no route'], [], {code: 1, out: ''})), /no route/); assert.equal(hub.awayHost(), null); await assert.rejects(hub.awayOpen({hours: 4, port: 1}, async () => ({code: -1, reason: 'start', out: ''})), /nicht installiert/); await assert.rejects(hub.awayOpen({hours: 99, port: 1}, fake(LINES)), /Wie lange/);
  await hub.awayOpen({hours: 4, port: 1}, fake(LINES, [], {code: 1, out: ''})); await until(() => hub.awayView().state === 'zu'); await hub.away.done; assert.match(hub.awayView().error, /abgebrochen/);
  const save = hub.store.saveConfig; await hub.awayOpen({hours: 4, port: 1}, fake(LINES)); hub.config.devices.push({id: 'y', far: true, seen: Date.now()}); hub.store.saveConfig = async () => { throw new Error('Platte voll'); }; assert.equal((await hub.awayClose()).state, 'zu', 'schliesst auch, wenn das Speichern klemmt'); hub.store.saveConfig = save; assert.ok(hub.logs.some(l => /Platte voll/.test(l.text)));
  await assert.rejects(hub.awayOwn({host: 'https://x y', token: 'a'}), /Namen/); await assert.rejects(hub.awayOwn({host: 'loop.beispiel.ch', token: 'kurz'}), /stimmt nicht/); const key = 'eyJ'.padEnd(80, 'a'); await hub.awayOwn({host: 'https://loop.beispiel.ch/', token: `cloudflared service install ${key}`}); assert.deepEqual(hub.awayView().own, {host: 'loop.beispiel.ch', auto: false}); assert.ok(!JSON.stringify(hub.snapshot()).includes(key));
  const seen = []; await hub.awayOpen({port: 1}, fake([LINES[1]], seen)); assert.equal(hub.awayHost(), 'loop.beispiel.ch'); assert.equal(seen[0].env.TUNNEL_TOKEN, key); assert.ok(!seen[0].args.join().includes(key)); hub.config.devices.push({id: 'x', far: true, seen: Date.now()}); await hub.awayClose(); assert.equal(hub.config.devices.length, 1, 'die Adresse bleibt, das Gerät auch');
});
test('QR-Code: gleich wie ein zweites, unabhängiges Programm', () => {
  // Die Prüfsummen kommen aus qrcode-terminal, das npm mitbringt. Verglichen wurden alle acht Muster in den Versionen 1 bis 10.
  const m = qr('https://a-b.trycloudflare.com/#koppeln='.repeat(3).slice(0, 100), 3), sum = createHash('sha256').update(m.map(r => r.join('')).join('\n')).digest('hex').slice(0, 16); assert.equal(m.length, 41); assert.equal(sum, 'a6fd578f67f19828'); assert.equal(qr('x').length, 21); assert.throws(() => qr('x'.repeat(300)), /Zu lang/);
});
