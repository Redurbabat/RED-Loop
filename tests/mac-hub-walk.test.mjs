import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {writeFileSync} from 'node:fs';
import path from 'node:path';
import {compareBrowsers, findFirefox, openFirefox, openSafari} from '../hub/lib/browsers.mjs';
import {findChrome, openChrome} from '../hub/lib/chrome.mjs';
import {report, slower, walk} from '../hub/lib/walk.mjs';
import {film} from '../hub/lib/film.mjs';
import {writePng} from '../hub/lib/pixels.mjs';
import {clear, good, program, setup, tempDir} from './mac-hub-helfer.mjs';
import {isWin} from '../hub/lib/windows.mjs';

const PAGE = `<!doctype html><title>Probe</title><meta name="viewport" content="width=device-width, maximum-scale=1"><style>body{font:16px sans-serif;background:#fff}button,input{min-height:44px;min-width:44px}.blass{color:#aaa}button.blind:focus{outline:none}</style>
<h1>Notizen</h1><p class="blass">Kaum zu lesen</p><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="40" height="40"><div onclick="1">Nur Maus</div>
<form id="a"><label>Titel <input name="titel" required></label><button>Speichern</button></form><p id="aus"></p>
<form id="b"><input name="ohne"><button>Tut nichts</button></form><form id="c"><label>Name <input name="n"></label><button>Hinaus</button></form><label>Weg <input id="weg"></label>
<button class="blind" onclick="document.title='x'+Math.random()">Blind</button>
<script>a.onsubmit=e=>{e.preventDefault();aus.innerHTML=a.titel.value};b.onsubmit=e=>e.preventDefault();c.onsubmit=e=>{e.preventDefault();fetch('http://127.0.0.1:PORT/fremd',{method:'POST',mode:'no-cors',body:'x'}).catch(()=>{aus.textContent='offline'})};weg.oninput=()=>{weg.value=''}</script>`;
const serve = async (t, answer) => { const s = http.createServer(answer); await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => { s.closeAllConnections(); s.close(); }); return s.address().port; };

test('App prüfen: Felder, Absenden, Bedienhilfe, Ladezeit und Video', {skip: !findChrome() && 'kein Chrome'}, async t => {
  let outside = 0; const foreign = await serve(t, (q, r) => { if (q.method === 'POST') outside++; r.end('ok'); }), port = await serve(t, (q, r) => { r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(PAGE.replace('PORT', foreign)); }), browser = await openChrome({}); t.after(() => browser.close());
  const r = await walk(browser, `http://127.0.0.1:${port}/`, {record: true}), all = r.found.map(f => f.what).join('\n');
  assert.match(all, /als HTML eingebaut/); assert.match(all, /«Weg» nimmt keinen Text an/); assert.match(all, /«Tut nichts» tut nach dem Ausfüllen nichts/); assert.match(all, /zu wenig Kontrast.*Kaum zu lesen/); assert.match(all, /keine Beschriftung/); assert.match(all, /keine Beschreibung/); assert.match(all, /nur mit der Maus/); assert.match(all, /Sprache/); assert.match(all, /Vergrössern/); assert.match(all, /Tastatur.*Blind/); assert.doesNotMatch(all, /«Speichern» tut|Kontrast.*Notizen/);
  assert.equal(outside, 0); assert.ok(r.kept >= 1); assert.equal(r.typed, 4); assert.ok(r.speed.ms > 0 && r.speed.files >= 1); assert.match(report({...r, before: [{ms: 5}]}), /4 Felder ausgefüllt[\s\S]*Ladezeit[\s\S]*zurückgehalten/); assert.ok(r.frames.length >= 5);
  const v = await film(browser, r.frames.slice(0, 5).map(f => ({...f, ms: 250}))); assert.equal(v.ext, 'webm'); assert.equal(v.data.readUInt32BE(0), 0x1a45dfa3); assert.ok(v.data.length > 5000);
});
test('Langsamer zählt erst ab einem Drittel und 0,3 Sekunden', () => { const old = [400, 420, 2000, 410, 430].map(ms => ({ms})); assert.equal(slower({ms: 600}, old), null); assert.deepEqual(slower({ms: 900}, old), {usual: 420, now: 900}); assert.equal(slower({ms: 900}, []), null); });
test('Klickauftrag: Video und Ladezeit bleiben beim Projekt', {skip: !findChrome() && 'kein Chrome'}, async t => {
  const {hub, p} = await setup(t, good, {files: {'index.html': '<!doctype html><html lang="de"><title>A</title><h1>Hallo</h1><button onclick="this.textContent=Math.random()">Neu</button>'}}); hub.otherBrowsers = () => [async () => ({name: 'Firefox', close: async () => {}, see: async () => ({found: ['Die Seite ist leer'], errors: ['TypeError: nurhier'], photo: writePng ? Buffer.from([0x89, 0x50]) : null})}), async () => { throw new Error('Schalte es ein'); }];
  hub.project(p.id).speed = [{ms: 1}]; const a = await hub.addTask({project: p.id, kind: 'walk'}); for (let i = 0; i < 6000 && !['fertig', 'fehler'].includes(a.status); i++) await new Promise(r => setTimeout(r, 10)); assert.equal(a.status, 'fertig', a.error);
  assert.equal(a.files[0].name, 'durchklicken.webm'); assert.equal(hub.project(p.id).speed.length, 2); assert.match(a.out.walk, /Nur in Firefox: Die Seite ist leer/); assert.match(a.out.walk, /Nur in Firefox: Fehler im Code: TypeError: nurhier/); assert.match(a.notes.join(), /Schalte es ein/);
});
test('Echter Firefox öffnet Seiten und meldet Fehler', {skip: !findFirefox() && 'kein Firefox'}, async t => {
  const port = await serve(t, (q, r) => { r.setHeader('content-type', 'text/html'); r.end('<title>x</title><p style="width:900px">Breit</p><script>setTimeout(()=>{nurhier()},50)</script>'); }), r = await compareBrowsers([openFirefox], [{url: `http://127.0.0.1:${port}/`, name: 'Start'}], []);
  assert.deepEqual(r.notes, []); assert.match(r.found.map(f => f.what).join('\n'), /nurhier/); assert.match(r.found.map(f => f.what).join('\n'), /zu breit/); assert.equal(r.photos[0].data[0], 0x89);
});
test('Safari: spricht mit safaridriver und erklärt die fehlende Erlaubnis', {skip: isWin && 'Safari gibt es nur auf dem Mac'}, async t => {
  const dir = tempDir('red-safari-'); t.after(() => clear(dir)); writeFileSync(path.join(dir, 's.mjs'), `import http from 'node:http'; http.createServer((q, r) => { const no = process.env.RED_NEIN, u = q.url, send = (v, c = 200) => { r.statusCode = c; r.setHeader('content-type', 'application/json'); r.end(JSON.stringify({value: v})); }; if (u === '/status') return send({ready: true}); if (u === '/session' && no) return send({message: "You must enable 'Allow remote automation'"}, 500); if (u === '/session') return send({sessionId: 'x'}); if (u.endsWith('/execute/sync')) return send('["Die Seite ist leer"]'); if (u.endsWith('/screenshot')) return send('iVBO'); send(null); }).listen(process.argv[3], '127.0.0.1');`);
  program(dir, 'safaridriver', `exec "${process.execPath}" "${dir}/s.mjs" "$@"`); const file = path.join(dir, 'safaridriver'), s = await openSafari({file}), r = await s.see('http://127.0.0.1/', {width: 390, height: 844}); assert.deepEqual(r.found, ['Die Seite ist leer']); await s.close();
  process.env.RED_NEIN = '1'; t.after(() => { delete process.env.RED_NEIN; }); await assert.rejects(openSafari({file}), /Entfernte Automation/);
});
test('iPhone: Funde, Bilder und Video aus dem Simulator werden übernommen', {skip: isWin && 'nur auf dem Mac'}, async t => {
  const {hub, p, dir} = await setup(t, good); await hub.updateProject(p.id, {iosScheme: 'App', iosDevices: 'iPhone 16 Pro, iPad'}); const seen = [];
  hub.shell = async (command, task, signal, env) => { seen.push(env); assert.match(command, /walk\.sh/); writeFileSync(path.join(env.RED_LOOP_OUT, 'ios.json'), JSON.stringify({clicks: 3, typed: 1, late: false, risky: ['Löschen'], photos: ['ios-0.png\tStart'], found: [{what: '«Neu» tut nichts', level: 'schlimm', place: 'Start'}, {what: '«Neu» tut nichts', level: 'schlimm', place: '«Mehr»'}]})); writeFileSync(path.join(env.RED_LOOP_OUT, 'ios-0.png'), 'x'); writeFileSync(path.join(env.RED_LOOP_OUT, 'durchklicken.mp4'), 'film'); return {code: 0, out: ''}; };
  const a = await hub.addTask({project: p.id, kind: 'walk'}); if (process.platform !== 'darwin') { for (let i = 0; i < 500 && a.status !== 'fehler'; i++) await new Promise(r => setTimeout(r, 10)); assert.match(a.error, /nur auf einem Mac/); hub.anyMac = true; await hub.resume(a.id); } for (let i = 0; i < 1000 && a.status !== 'fertig'; i++) await new Promise(r => setTimeout(r, 10)); assert.equal(a.status, 'fertig', a.error);
  assert.equal(seen[0].RED_LOOP_DEVICE, 'iPhone 16 Pro'); assert.match(a.out.walk, /3 Knöpfe gedrückt, 1 Feld ausgefüllt, 1 Fund[\s\S]*Start; «Mehr»[\s\S]*«Löschen»/); assert.deepEqual(a.files.map(f => f.name), ['durchklicken.mp4']); assert.equal(a.photos[0].name, 'Start'); assert.ok(dir);
});
