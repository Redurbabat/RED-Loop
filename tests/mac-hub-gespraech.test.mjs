import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync, symlinkSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {createServer} from '../hub/server.mjs';
import {createParser} from '../hub/lib/engines.mjs';
import {readRuns} from '../hub/lib/trace.mjs';
import {isWin} from '../hub/lib/windows.mjs';
import {good, settle, setup} from './mac-hub-helfer.mjs';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
test('Gespräch: Texte ungekürzt, Werkzeuge und Bilder, nur aus dem Arbeitsordner', async t => {
  const long = `Fertig. ${'Wort '.repeat(300)}`.trim(), {hub, p, dir} = await setup(t, async (id, o) => {
    if (o.write) { writeFileSync(path.join(dir, 'geheim.png'), PNG); if (!isWin) symlinkSync(path.join(dir, 'geheim.png'), path.join(o.cwd, 'link.png')); const mine = path.join(o.cwd, '.red-loop-anhang', 'vorlage-1.png');
      o.onEvent({t: 'say', text: 'Ich schaue das Bild an.'}); for (const file of [mine, 'link.png', path.join(dir, 'geheim.png'), 'fehlt.png']) o.onEvent({t: 'tool', name: 'Read', file}); o.onEvent({t: 'tool', name: 'Edit', file: path.join(o.cwd, 'a.js')}); o.onEvent({t: 'say', text: long}); await good(id, o); return {ok: true, text: long}; }
    return good(id, o);
  });
  const {name} = await hub.addUpload(PNG), a = await hub.addTask({text: 'Wie im Bild', project: p.id, images: [name], engines: {developer: 'claude-max'}}); await settle(hub, a.id, 'freigabe');
  const {runs, live, old} = await hub.talk(a.id), dev = runs.find(r => r.role === 'developer'); assert.equal(live, false); assert.equal(old, false); assert.equal(dev.ok, true); assert.ok(dev.end >= dev.at); assert.match(dev.ask, /Wie im Bild/);
  assert.deepEqual(dev.items.filter(x => x.t === 'say').map(x => x.text), ['Ich schaue das Bild an.', long]); const pics = dev.items.filter(x => x.t === 'pic'); assert.equal(pics.length, 1); assert.equal(pics[0].seen, true); assert.equal(pics[0].name, '.red-loop-anhang/vorlage-1.png'); assert.deepEqual(dev.items.filter(x => x.t === 'tool').map(x => [x.name, x.what]), [['Edit', 'a.js']]);
  const all = await hub.talks(); assert.equal(all.pics.filter(x => x.task === a.id).length, 1); assert.ok(all.runs.some(r => r.task === a.id && r.last === `${long.slice(0, 400)} …`));

  const s = createServer({hub, telegram: {ready: () => false, restart() {}}, port: 0}); await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => { s.closeAllConnections(); s.close(); }); const base = `http://127.0.0.1:${s.address().port}`, get = (where, cookie) => fetch(base + where, {headers: cookie ? {cookie} : {}});
  const login = async body => (await fetch(`${base}/api/login`, {method: 'POST', headers: {origin: base, 'content-type': 'application/json'}, body: JSON.stringify(body)})).headers.get('set-cookie').split(';')[0], me = await login({token: hub.config.token});
  const invite = await (await fetch(`${base}/api/guests`, {method: 'POST', headers: {origin: base, cookie: me, 'content-type': 'application/json'}, body: '{"name":"Gast"}'})).json(), guest = await login({guest: invite.link.split('#gast=')[1]}), pic = `/api/tasks/${a.id}/bild?n=${pics[0].file}`;
  const r = await get(pic, me); assert.equal(r.headers.get('content-type'), 'image/png'); assert.deepEqual(Buffer.from(await r.arrayBuffer()), PNG); assert.equal((await get(`/api/tasks/${a.id}/bild?n=../text.jsonl`, me)).status, 404); assert.equal((await get(`/api/tasks/${a.id}/bild?n=text.jsonl`, me)).status, 404);
  for (const where of [pic, `/api/tasks/${a.id}/gespraech`, '/api/gespraeche', '/api/heute?t=0', '/api/shift/report']) { assert.equal((await get(where)).status, 401); assert.equal((await get(where, guest)).status, 403); assert.equal((await get(where, me)).status, 200); }
  assert.equal((await (await get('/api/heute?t=0', me)).json()).waits.length, 1); assert.equal((await (await get('/api/heute?t=1', me)).json()).waits.length, 0); assert.ok((await (await get('/neues.json', me)).json()).items.length);
  const folder = hub.talkDir(a.id); assert.ok(existsSync(folder)); assert.ok(!readFileSync(path.join(hub.store.home, 'state.json'), 'utf8').includes('Ich schaue das Bild an')); await hub.discard(a.id); assert.ok(!existsSync(folder));
});
test('Gespräch: ein alter Auftrag zeigt seine Berichte, ein Fehler steht dabei', async t => {
  const {hub, p} = await setup(t, async (id, o) => o.write ? {ok: false, error: 'Netz weg'} : good(id, o)), a = await hub.addTask({text: 'Eins', project: p.id}); await settle(hub, a.id, 'fehler'); const dev = (await hub.talk(a.id)).runs.find(r => r.role === 'developer'); assert.equal(dev.ok, false); assert.equal(dev.error, 'Netz weg');
  hub.state.tasks.push({...hub.task(a.id), id: 'abcdefabcd', out: {plan: 'Der alte Plan'}, history: [{step: 'plan', at: 5, ms: 7, engine: 'Codex', result: 'ok'}, {step: 'test', at: 9, ms: 1, engine: null, result: 'ok'}]}); const x = await hub.talk('abcdefabcd'); assert.equal(x.old, true); assert.equal(x.runs.length, 1); assert.equal(x.runs[0].items[0].text, 'Der alte Plan');
});
test('Gespräch: Ereignisse von Claude, Codex und Gemini', () => {
  const read = (kind, list) => { const out = [], p = createParser(kind, () => {}, e => out.push(e)); for (const e of list) p.line(JSON.stringify(e)); return out; }, big = 'x'.repeat(900);
  assert.deepEqual(read('claude', [{type: 'assistant', message: {content: [{type: 'text', text: big}, {type: 'tool_use', name: 'Read', input: {file_path: '/a/b.png'}}]}}]), [{t: 'say', text: big}, {t: 'tool', name: 'Read', file: '/a/b.png', what: ''}]);
  assert.deepEqual(read('codex', [{type: 'item.completed', item: {type: 'agent_message', text: big}}, {type: 'item.completed', item: {type: 'command_execution', command: 'ls'}}]), [{t: 'say', text: big}, {t: 'tool', name: 'Befehl', what: 'ls'}]);
  assert.deepEqual(read('gemini', [{type: 'message', role: 'assistant', content: 'Ich ', delta: true}, {type: 'message', role: 'assistant', content: 'lese', delta: true}, {type: 'tool_use', tool_name: 'read_file', parameters: {file_path: 'a'}}])[0], {t: 'say', text: 'Ich lese'});
  assert.equal(readRuns('kaputt\n{"r":"1","t":"start","label":"A"}\n{"r":"2","t":"say","text":"ohne Anfang"}\n').length, 1);
});
