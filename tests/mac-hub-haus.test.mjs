import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {good, program, setup} from './mac-hub-helfer.mjs';
import {hideSecrets, readLook} from '../hub/lib/homebase.mjs';
import {houseUrl} from '../hub/lib/house.mjs';
import {sealConfig, openConfig} from '../hub/lib/vault.mjs';
import {isWin} from '../hub/lib/windows.mjs';

const row = (Names, State, Status, Image = 'caddy:2') => JSON.stringify({Names, State, Status, Image});
const OUT = (state = 'running', status = 'Up 3 hours') => `#platz\n/dev/sda1 1000000 950000 50000 95% /\n/dev/sda1 1000000 950000 50000 95% /srv\n#docker\n${row('redion', state, status, 'redion-home:abc')}\n${row('caddy', 'running', 'Up 2 days')}\n#belegt\n{"Type":"Images","Size":"3GB","Reclaimable":"1GB (30%)"}\n#dienste\n● backup.service loaded failed failed x\n#system\n0.42 0.3 0.2 1/200 99\nUbuntu 24.04\nneustart`;

test('Server: Antwort lesen und Schlüssel aus Protokollen nehmen', () => {
  const s = readLook(OUT('exited', 'Exited (1) 5 minutes ago')); assert.equal(s.disks.length, 1); assert.equal(s.disks[0].used, 95); assert.deepEqual(s.services.map(x => [x.name, x.ok]), [['redion', false], ['caddy', true]]); assert.deepEqual(s.failed, ['backup.service']); assert.equal(s.reboot, true); assert.equal(s.os, 'Ubuntu 24.04'); assert.equal(readLook('#platz\n#docker\n#ohne\n').docker, 'fehlt');
  const t = hideSecrets('password=geheim123 Authorization: Bearer abcdefghijk postgres://u:pw1234@db/x token: "sit_abcdefgh123" a.b@c.ch ok'); for (const x of ['geheim123', 'abcdefghijk', 'pw1234', 'sit_abcdefgh123', 'a.b@c.ch']) assert.ok(!t.includes(x), x); assert.match(t, /ok$/);
  assert.equal(houseUrl('http://homeassistant.local:8123/x'), 'http://homeassistant.local:8123'); assert.equal(houseUrl('http://192.168.1.4:8123'), 'http://192.168.1.4:8123'); for (const bad of ['http://beispiel.ch', 'ftp://x', 'http://8.8.8.8', 'http://a:b@localhost']) assert.throws(() => houseUrl(bad), bad);
  const key = Buffer.alloc(32, 7), c = {token: 'a', telegram: {}, mcp: {}, homeServer: {}, push: {}, house: {url: 'x', token: 'haus-geheim'}}, sealed = sealConfig(c, key); assert.ok(!JSON.stringify(sealed).includes('haus-geheim')); assert.equal(openConfig(sealed, key).house.token, 'haus-geheim');
});

test('Server über SSH: ansehen, neu starten, Protokoll, Update, Ausfall melden', {skip: isWin && 'Das nachgestellte ssh ist ein Shell-Skript'}, async t => {
  const prompts = [], {hub, dir} = await setup(t, async (id, o) => { prompts.push(o.prompt); return {ok: true, text: 'Alles in Ordnung'}; }), bin = path.join(dir, 'bin'), look = path.join(dir, 'look.txt'), calls = path.join(dir, 'calls.txt'); writeFileSync(look, OUT()); writeFileSync(calls, '');
  program(bin, 'ssh', `for last; do :; done; printf '%s\\n----\\n' "$last" >> '${calls}'\ncase "$last" in\n*"echo '#platz'"*) cat '${look}';;\n*"docker logs"*) echo 'Fehler password=supergeheim99';;\n*"RepoDigests"*) printf '%s\\n' '#bild caddy:2' '["caddy@sha256:alt"]' '"sha256:neu"' '#bild redion-home:abc' '[]' 'unbekannt';;\n*"Config.Labels"*) echo '{"com.docker.compose.project":"home","com.docker.compose.service":"caddy","com.docker.compose.project.working_dir":"/srv/it'"'"'s","com.docker.compose.project.config_files":"/srv/compose.yaml"}';;\nesac`);
  const old = process.env.PATH; process.env.PATH = `${bin}${path.delimiter}${old}`; t.after(() => { process.env.PATH = old; }); hub.serverWait = 1;
  for (const bad of ['-oProxyCommand=x', 'a b', 'x;rm', 'a@b@c', '$(id)']) await assert.rejects(hub.serverSet({host: bad}), /name@server/);
  await hub.serverSet({host: 'red@heim'}); const v = await hub.serverView(); assert.equal(v.seen.services.length, 2);
  await assert.rejects(hub.serverRestart('x; rm -rf /'), /gibt es nicht/); assert.equal((await hub.serverRestart('caddy')).ok, true); assert.match(readFileSync(calls, 'utf8'), /docker restart 'caddy'/);
  assert.match((await hub.serverLogs('caddy')).text, /\[Schlüssel\]/); await hub.serverExplain('caddy'); assert.ok(!prompts.at(-1).includes('supergeheim99'));
  assert.deepEqual((await hub.serverUpdates()).list.map(x => [x.image, x.state]).sort(), [['caddy:2', 'neu'], ['redion-home:abc', 'eigen']]);
  assert.equal((await hub.serverUpdate('caddy')).ok, true); assert.match(readFileSync(calls, 'utf8'), /cd '\/srv\/it'\\''s' && docker compose -p 'home' -f '\/srv\/compose.yaml' pull 'caddy'/);
  const told = []; hub.notify = async x => { told.push(x); }; let now = Date.now(); hub.now = () => new Date(now); const pass = async () => { now += 301_000; await hub.serverWatch(); };
  writeFileSync(look, OUT('exited', 'Exited (1) 5 minutes ago')); await pass(); assert.equal(told.length, 0, 'beim ersten Mal noch nicht'); await pass(); assert.ok(told.some(x => /redion läuft nicht/.test(x))); assert.ok(told.some(x => /95 % von \/ voll/.test(x))); const n = told.length; await pass(); assert.equal(told.length, n, 'nur einmal');
  writeFileSync(look, OUT()); await pass(); assert.match(told.at(-1), /Wieder in Ordnung: Der Dienst redion/);
});

test('Home Assistant: Lampe folgt dem Stand, ausgeschaltet bleibt sie aus, Strom pro Tag', async t => {
  const set = []; let lamp = 'on'; const server = createServer(async (q, r) => { let b = ''; for await (const c of q) b += c; const send = (c, d) => { r.writeHead(c, {'content-type': 'application/json'}); r.end(JSON.stringify(d)); }; if (q.headers.authorization !== 'Bearer haus') return send(401, {}); if (q.url === '/api/') return send(200, {}); const all = [{entity_id: 'light.a', state: lamp, attributes: {friendly_name: 'Lampe'}}, {entity_id: 'sensor.w', state: '120', attributes: {unit_of_measurement: 'W'}}, {entity_id: 'sensor.t', state: '20', attributes: {unit_of_measurement: '°C'}}]; if (q.url === '/api/states') return send(200, all); if (q.method === 'POST') { set.push([q.url, JSON.parse(b)]); return send(200, []); } return send(200, all.find(x => q.url.endsWith(x.entity_id))); });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); t.after(() => server.close()); const {hub, p} = await setup(t, good), url = `http://127.0.0.1:${server.address().port}`;
  await assert.rejects(hub.houseSet({url, token: 'falsch'}), /nimmt den Schlüssel nicht/); assert.equal(hub.config.house, null); await hub.houseSet({url, token: 'haus'}); await assert.rejects(hub.houseSet({lamp: 'switch.x'}), /Unbekannt/);
  const v = await hub.houseView(); assert.deepEqual([v.lamps.length, v.meters.length], [1, 1]); assert.ok(!JSON.stringify(v).includes('"haus"')); await hub.houseSet({lamp: 'light.a', meter: 'sensor.w', price: '0,27'}); assert.equal(hub.config.house.price, .27);
  await hub.houseTick(); assert.deepEqual(set.at(-1)[1].rgb_color, [0, 190, 80]); await hub.houseTick(); assert.equal(set.length, 1); hub.state.tasks.push({id: 'a'.repeat(10), project: p.id, status: 'freigabe', updated: Date.now(), notes: [], feedback: []}); lamp = 'off'; await hub.houseTick(); assert.equal(set.length, 1, 'ausgeschaltet bleibt aus'); await hub.houseLamp(true); assert.deepEqual(set.at(-1)[1].rgb_color, [255, 90, 0]);
  const blinks = () => set.filter(x => x[1].flash).length; assert.equal(blinks(), 0, 'gleicher Stand blinkt nicht'); lamp = 'on'; hub.houseColor = 'ruhe'; await hub.houseTick(); assert.equal(blinks(), 1); assert.deepEqual(set.at(-1)[1], {entity_id: 'light.a', flash: 'long'}); await hub.houseTick(); assert.equal(blinks(), 1); await hub.houseSet({blink: false}); hub.houseColor = 'ruhe'; await hub.houseTick(); assert.equal(blinks(), 1); assert.equal((await hub.houseView()).blink, false);
  hub.houseAt = {at: Date.now() - 360_000, watts: 120}; await hub.houseMeter(); const [day] = Object.values(hub.state.power); assert.ok(Math.abs(day.kwh - .012) < .0005, String(day.kwh)); hub.state.tasks.pop();
});

test('Sicherung zur Probe zurückholen, ohne die echten Daten zu berühren', async t => {
  const files = new Map(), pieces = new Map(), server = createServer(async (q, r) => { let b = ''; for await (const c of q) b += c; b = b ? JSON.parse(b) : {}; const send = d => { r.writeHead(200, {'content-type': 'application/json'}); r.end(JSON.stringify(d)); }; if (q.url === '/konto/ich') return send({bereiche: [{id: 'b'}]}); if (q.url === '/datei/melden') { files.set(b.datei.id, {...b.datei, geaendert: new Date().toISOString()}); return send({}); } if (q.url === '/datei/stueck') { pieces.set(`${b.dateiId}:${b.nr}`, b.base64); return send({}); } if (q.url === '/datei/stand') return send({dateien: [...files.values()], mehr: false}); if (q.url === '/datei/runter') return send({base64: pieces.get(`${b.dateiId}:${b.nr}`)}); r.writeHead(404); r.end('{}'); });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); t.after(() => server.close()); const {hub, store} = await setup(t, good, {config: {homeServer: {url: `http://127.0.0.1:${server.address().port}`, token: 'sit_x'}, backupKey: 'ab'.repeat(32)}});
  await assert.rejects(hub.homeProbe(), /noch keine Sicherung/); await hub.homeSave(); const before = JSON.stringify(store.config), r = await hub.homeProbe(); assert.equal(r.ok, true, r.text); assert.match(r.text, /1 Projekt und 0 Aufträge/); assert.equal(JSON.stringify(store.config), before);
  for (const [k, v] of pieces) pieces.set(k, Buffer.from(v, 'base64').fill(1, 20, 30).toString('base64')); const told = []; hub.notify = async x => { told.push(x); }; assert.equal((await hub.homeProbe()).ok, false); assert.equal(told.length, 1);
});
