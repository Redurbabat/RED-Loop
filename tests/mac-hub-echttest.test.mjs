import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {good, setup} from './mac-hub-helfer.mjs';
import {VOICE} from '../hub/lib/house.mjs';

const haus = async (t, fields) => {
  const set = [], server = createServer(async (q, r) => { let b = ''; for await (const c of q) b += c; const send = (c, d) => { r.writeHead(c, {'content-type': 'application/json'}); r.end(JSON.stringify(d)); }; if (q.url === '/api/') return send(200, {}); if (q.method === 'POST') { const d = JSON.parse(b); set.push(d); if (fields[d.entity_id]) fields[d.entity_id] = {state: d.value, last_changed: new Date().toISOString()}; return send(200, []); } const f = fields[q.url.split('/').pop()]; return f ? send(200, f) : send(404, {}); });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); t.after(() => { server.closeAllConnections(); server.close(); }); return {set, url: `http://127.0.0.1:${server.address().port}`};
};
const B = 'input_text.red_loop_befehl', A = 'input_text.red_loop_stand', now = () => new Date().toISOString();

test('Echter Test: jede bereite KI wird gefragt, Fehler und Fehlendes stehen getrennt, nichts Persönliches im Bericht', async t => {
  const asked = [], {hub, dir} = await setup(t, async (id, o) => { asked.push(id); return id === 'codex' ? {ok: false, error: `Nicht angemeldet als a.b@example.invalid in ${dir}/geheim`} : id === 'claude-pro' ? {ok: false, limit: {resetsAt: Date.now() + 1000}} : {ok: true, text: 'OK'}; });
  const probe = hub.probeEngine; hub.probeEngine = async id => id === 'gemini' ? {ready: false, note: 'Fehlt'} : probe(id); const sent = [], r = await hub.trialRun({telegram: async () => { sent.push('t'); return true; }, phone: async () => false}), by = Object.fromEntries(r.list.map(x => [x.label, x]));
  assert.equal(by['Claude Max 5x'].state, 'ok'); assert.equal(by.Codex.state, 'rot'); assert.doesNotMatch(JSON.stringify(r), /example\.invalid|geheim/); assert.equal(by['Claude Pro'].state, 'aus'); assert.equal(by.Gemini.state, 'aus'); assert.ok(!asked.includes('gemini'));
  assert.deepEqual(sent, ['t']); assert.equal(by.Telegram.state, 'ok'); assert.equal(by['Handy-Mitteilung'].state, 'rot'); for (const k of ['Von unterwegs', 'Zweiter Rechner', 'Home Assistant', 'Red Home']) assert.equal(by[k].state, 'aus', k); assert.equal(hub.state.trial, r);
  asked.length = 0; await Promise.all([hub.trialRun(), hub.trialRun()]); assert.equal(asked.filter(x => x === 'claude-max').length, 1, 'zweimal geklickt läuft er nur einmal');
});
test('Sprachbefehl: Auftrag, Pause, Stand, zu alt, Feld fehlt, ausgeschaltet', async t => {
  const fields = {[B]: {state: '', last_changed: now()}, [A]: {state: '', last_changed: now()}}, {set, url} = await haus(t, fields), {hub} = await setup(t, good); await hub.houseSet({url, token: 'x'});
  fields[B] = {state: 'bau einen Kalender', last_changed: now()}; await hub.houseTick(); assert.equal(hub.state.tasks.length, 0, 'ohne Häkchen passiert nichts'); assert.equal(set.length, 0);
  await hub.pauseAll(true); await hub.houseSet({voice: true}); await hub.houseTick(); assert.equal(hub.houseError, null); assert.equal(hub.state.tasks.length, 1); assert.equal(hub.state.tasks[0].source, 'haus'); assert.equal(fields[B].state, ''); assert.match(fields[A].state, /Auftrag für app ist angelegt/); await hub.houseTick(); assert.equal(hub.state.tasks.length, 1, 'nur einmal');
  fields[B] = {state: 'weiter', last_changed: now()}; await hub.houseVoice(); assert.equal(hub.state.paused, false); fields[B] = {state: 'Pause.', last_changed: now()}; await hub.houseVoice(); assert.equal(hub.state.paused, true); assert.match(fields[A].state, /^Pause/);
  fields[B] = {state: 'lösche alles', last_changed: new Date(Date.now() - 3_600_000).toISOString()}; await hub.houseVoice(); assert.equal(hub.state.tasks.length, 1); assert.match(fields[A].state, /zu alt/);
  delete fields[B]; await hub.houseVoice(); assert.match((await hub.houseView()).voiceNote, /fehlt noch/); for (const x of [B, A, 'conversation']) assert.ok(VOICE.includes(x), x); assert.ok(!VOICE.includes('\t'));
});
