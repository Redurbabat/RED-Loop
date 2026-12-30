import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {pictureFile, readPictures} from '../hub/lib/dauer.mjs';
import {claudeArgs, readUsage} from '../hub/lib/engines.mjs';
import {setup, sh, until} from './mac-hub-helfer.mjs';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const part = (wer, titel, extra = {}) => ({wer, art: 'build', titel, text: titel, dateien: [], ...extra}), deal = (arbeit, extra = {}) => JSON.stringify({ergebnis: 'So machen wir es.', offen: [], arbeit, ...extra});
/** Nachgestellte KIs: Jede Runde baut eine neue Datei. */
async function room(t, {limit = () => null, more = {}, work = () => ({}), chrome} = {}) {
  const calls = []; let n = 0, file = 0, last = false; const s = await setup(t, async (id, o) => {
    calls.push({id, ...o}); const l = limit(id, o, calls); if (l) return {ok: false, limit: l, error: 'Limit'}; if (o.chrome) return chrome(o);
    if (/Schlusskontrolle:/.test(o.prompt)) last = true; else if (/24\/7-Runde \d/.test(o.prompt)) last = false; if (o.chat) return {ok: true, chat: o.chat.id ?? `c-${id}-${++n}`, text: /Fasse es für den Besitzer/.test(o.prompt) ? deal(last ? [] : [part('claude', `Datei teil${++file}`, work(file))], more) : /so zusammengefasst/.test(o.prompt) ? 'BEFUND: OK' : 'Ja\nSTAND: EINIG'};
    if (o.write) { const f = /Datei (\w+)/.exec(o.prompt.slice(o.prompt.indexOf('AUFTRAG')))[1]; writeFileSync(path.join(o.cwd, `${f}.txt`), 'x\n'); } return {ok: true, text: /BEFUND/.test(o.prompt) ? 'BEFUND: OK' : 'Bericht'};
  }); s.hub.chatHomes = {'claude-max': path.join(s.dir, 'cl'), 'claude-pro': path.join(s.dir, 'cp'), codex: path.join(s.dir, 'cx')}; s.hub.codexHome = path.join(s.dir, 'cx'); t.after(() => s.hub.dauerStop()); return {...s, calls};
}
const round = (hub, p, n) => until(() => { hub.dauerStep().catch(() => {}); return hub.state.dauer.jobs[p.id]?.round >= n; }, `Runde ${n}`);
const full = (hub, id, used, inMs = 3_600_000) => { hub.engines[id].usage = {utilization: used, resetsAt: hub.now().getTime() + inMs, type: 'five_hour', at: hub.now().getTime()}; };

test('24/7: plant, baut, prüft und beginnt von selbst die nächste Runde, alles nur hier', async t => {
  const {hub, p, root, calls} = await room(t); const head = sh(root, 'rev-parse', 'HEAD'); await assert.rejects(hub.dauerStart({projects: []}), /mindestens ein Projekt/); await hub.dauerStart({projects: [p.id], wish: 'Weniger Knöpfe'}); await assert.rejects(hub.dauerStart({projects: [p.id]}), /läuft schon/);
  await round(hub, p, 2); const d = hub.duo(hub.state.dauer.jobs[p.id].duo); assert.match(calls[0].prompt, /24\/7-Runde 1[^]*Weniger Knöpfe/); assert.ok(calls.some(c => /24\/7-Runde 2[^]*SCHON GEMACHT[^]*Datei teil1/.test(c.prompt)) || d.text.includes('Datei teil1'));
  assert.deepEqual([...new Set(calls.map(c => c.id))].sort(), ['claude-max', 'codex'], 'Claude Pro bleibt draussen'); assert.equal(hub.dauerDone(d).length >= 1, true); assert.equal(sh(root, 'rev-parse', 'HEAD'), head); assert.equal(sh(root, 'status', '--porcelain'), ''); assert.ok(calls.every(c => !c.chrome));
  const kept = JSON.parse(readFileSync(path.join(hub.store.home, 'state.json'), 'utf8')).dauer; assert.equal(kept.projects[0], p.id, 'ein Neustart macht weiter');
});

test('24/7: Pause hält an, Weiter macht weiter, Beenden behält die fertigen Teile', async t => {
  const {hub, p, calls} = await room(t); await hub.dauerStart({projects: [p.id]}); await hub.dauerPause(); const n = calls.length, d = hub.duo(hub.state.dauer.jobs[p.id].duo); for (let i = 0; i < 5; i++) { await hub.dauerStep(); hub.duoClock(); await new Promise(r => setTimeout(r, 30)); } assert.equal(calls.length, n); assert.equal(hub.dauerView().paused, true); assert.notEqual(hub.duoPhase(d), 'redet');
  await hub.dauerGoOn(); await round(hub, p, 2); await hub.dauerStop(); assert.ok(hub.state.dauer.ended); assert.ok(hub.duoTasks(d).some(x => x.status === 'freigabe')); assert.equal(hub.dauerOn(), null);
});

test('24/7: unter 10 % frei ruht eine KI, die andere übernimmt, und Claude Pro nur, wenn gewählt', async t => {
  const {hub, p} = await room(t); await hub.dauerStart({projects: [p.id]}); await hub.dauerPause(); const s = hub.state.dauer; full(hub, 'codex', .89); assert.equal(hub.dauerPick(s, 'codex'), 'codex'); full(hub, 'codex', .91); assert.equal(hub.dauerPick(s, 'codex'), 'claude-max'); full(hub, 'claude-max', .95, 1_800_000);
  assert.equal(hub.dauerPick(s, 'codex'), null, 'ohne Claude Pro warten sie'); s.paused = false; const back = hub.dauerView().back; assert.equal(back, hub.engines['claude-max'].usage.resetsAt); s.crew = ['claude-max', 'codex', 'claude-pro']; assert.equal(hub.dauerPick(s, 'codex'), 'claude-pro'); full(hub, 'codex', .2); assert.equal(hub.dauerPick(s, 'claude-max'), 'codex', 'Pro geht gleich wieder zurück');
});

test('24/7: am Limit bleibt es aktiv und arbeitet nach dem Zurücksetzen von selbst weiter', async t => {
  const {hub, p, calls} = await room(t); full(hub, 'codex', .95, 600); full(hub, 'claude-max', .95, 600); await hub.dauerStart({projects: [p.id]}); assert.equal(calls.length, 0); assert.ok(hub.dauerView().back); await round(hub, p, 1); await until(() => calls.length > 0, 'Arbeit nach dem Zurücksetzen');
});

test('24/7: ein echtes Limit mitten im Gespräch gibt an die andere KI weiter', async t => {
  let hit = false; const {hub, p, calls} = await room(t, {limit: id => id === 'codex' && !hit ? (hit = true, {resetsAt: Date.now() + 3_600_000}) : null}); await hub.dauerStart({projects: [p.id]}); await until(() => { hub.duoClock(); return hub.duoTasks(hub.duo(hub.state.dauer.jobs[p.id].duo)).some(x => x.status === 'freigabe'); }, 'Teil fertig'); assert.equal(calls.filter(c => c.id === 'codex').length, 1); assert.ok(!calls.some(c => c.id === 'claude-pro'));
});

test('24/7: offene Fragen halten nichts auf und stehen für später da', async t => {
  let n = 0; const s = await room(t, {more: {get offen() { return n++ ? [] : [{frage: 'Blau oder rot?', claude: 'Blau', chatgpt: 'Rot'}]; }}}); await s.hub.dauerStart({projects: [s.p.id]}); await until(() => { s.hub.dauerStep().catch(() => {}); return s.hub.state.dauer.notes.length; }, 'Frage'); assert.equal(s.hub.state.dauer.notes[0].text, 'Blau oder rot?'); await round(s.hub, s.p, 2);
});

test('24/7: private Projekte bleiben draussen, Skills sind immer an', async t => {
  const {hub, p} = await room(t); hub.config.autoSkills = false; const list = [{id: 'a1', name: 'knoepfe-bauen', does: 'Hilft beim Bauen von Knöpfen und Formularen', files: []}]; hub.skillList = async () => list; assert.ok(Array.isArray(await hub.dauerSkills('Knöpfe bauen und Formulare', 'build', p.id))); await hub.updateProject?.(p.id, {rights: {cloud: false}}); if (!hub.may(p.id, 'cloud')) await assert.rejects(hub.dauerStart({projects: [p.id]}), /privat|Recht/i);
});

test('Google Flow: Bild kommt ins Projekt, höchstens so viele wie erlaubt, und ohne Bild geht es weiter', async t => {
  assert.equal(pictureFile('src/bild.png'), 'src/bild.png'); for (const bad of ['../x.png', '/x.png', 'a/../../x.png', '.git/x.png', 'x.svg', 'C:\\x.png', 'node_modules/x.png']) assert.equal(pictureFile(bad), null, bad); assert.equal(readPictures([{datei: 'a.png', beschreibung: 'Ein ruhiges Glas'}, {datei: '../b.png', beschreibung: 'Ein ruhiges Glas'}]).length, 1);
  const args = claudeArgs({write: false, web: false, chrome: true}); assert.ok(args.includes('--chrome')); assert.ok(!claudeArgs({write: false, web: false}).includes('--chrome'));
  let shots = 0; const {hub, p, dir, calls} = await room(t, {work: () => ({bilder: [{datei: 'bilder/kopf.png', beschreibung: 'Eine Schleife aus klarem Glas'}, {datei: 'bilder/zwei.png', beschreibung: 'Ein zweites Bild aus Glas'}]}), chrome: () => { writeFileSync(path.join(dir, 'laden', `Glas_${++shots}.png`), PNG); return {ok: true, text: 'Fertig\nFLOW: OK'}; }}); mkdirSync(path.join(dir, 'laden')); hub.downloads = path.join(dir, 'laden');
  await hub.dauerStart({projects: [p.id], flow: true, flowMax: 1}); await until(() => hub.duoTasks(hub.duo(hub.state.dauer.jobs[p.id].duo)).some(x => x.status === 'freigabe'), 'Teil mit Bild'); const task = hub.duoTasks(hub.duo(hub.state.dauer.jobs[p.id].duo))[0]; assert.equal(shots, 1); assert.equal(calls.find(c => c.chrome).id, 'claude-max'); assert.match(calls.find(c => c.chrome).prompt, /nie ein Video/);
  assert.ok(existsSync(path.join(task.worktree, 'bilder', 'kopf.png'))); assert.match(task.notes.join(), /zwei\.png» fehlt: Für heute sind genug/); assert.match(task.text, /kopf\.png liegt bereit[^]*zwei\.png gibt es nicht/);
});

test('24/7: eine KI allein plant, baut und prüft selbst', async t => {
  const {hub, p, calls} = await room(t); await assert.rejects(hub.dauerStart({projects: [p.id], crew: []}), /mindestens eine KI/); await hub.dauerStart({projects: [p.id], crew: ['claude-max']}); await until(() => hub.duoTasks(hub.duo(hub.state.dauer.jobs[p.id].duo)).some(x => x.status === 'freigabe'), 'Teil fertig'); assert.deepEqual([...new Set(calls.map(c => c.id))], ['claude-max']); assert.ok(hub.duoView(hub.state.dauer.jobs[p.id].duo).msgs.filter(m => m.by).every(m => m.by === hub.dauerView().crew[0].label));
});

test('24/7: Bilder macht immer Claude, und Claude Pro allein ist der normale Claude', async t => {
  const {hub, p} = await room(t); await hub.dauerStart({projects: [p.id], crew: ['codex'], flow: true}); assert.equal(hub.state.dauer.flow, 0); assert.equal(hub.dauerView().painter, null); await hub.dauerPause(); const s = hub.state.dauer; await hub.dauerSet({crew: ['codex', 'claude-pro'], flow: 5}); assert.equal(s.flow, 5); assert.equal(hub.dauerPick(s, 'claude-max'), 'claude-pro'); assert.equal(hub.dauerPick(s, 'codex'), 'codex'); await assert.rejects(hub.dauerSet({crew: ['lokal']}), /mindestens eine KI/); await hub.dauerSet({crew: ['claude-pro']}); assert.equal(hub.dauerPick(s, 'codex'), 'claude-pro');
});

test('24/7: entscheidet Rückfragen selbst, bei Sicherheitsfragen gilt Nein', async t => {
  const {hub, p} = await room(t); await hub.dauerStart({projects: [p.id]}); await round(hub, p, 2); await hub.dauerPause(); const s = hub.state.dauer, d = hub.duo(s.jobs[p.id].duo), [task] = hub.duoTasks(d); assert.ok(hub.dauerOf(task), 'Aufträge aus 24/7 fragen gar nicht erst nach');
  Object.assign(task, {status: 'frage', asks: null, questions: ['Blau oder rot?']}); await hub.dauerAnswer(s, d); assert.match(task.answers.text, /Entscheide selbst/); assert.match(s.notes.at(-1).text, /Blau oder rot/);
  Object.assign(task, {status: 'frage', asks: 'quelle', questions: ['Auffälliger Text']}); await hub.dauerAnswer(s, d); assert.equal(task.status, 'gestoppt'); assert.match(s.notes.at(-1).text, /abgelehnt/);
});

test('24/7: übernimmt Fertiges nur mit Erlaubnis selbst ins Projekt, nie bei roten Tests', async t => {
  const {hub, p, root} = await room(t); await hub.dauerStart({projects: [p.id]}); assert.equal(hub.dauerView().take, false); const head = sh(root, 'rev-parse', 'HEAD'); await round(hub, p, 2); assert.equal(sh(root, 'rev-parse', 'HEAD'), head, 'ohne Erlaubnis bleibt das Projekt, wie es ist');
  await hub.dauerSet({take: true}); await until(() => { hub.dauerStep().catch(() => {}); return sh(root, 'rev-parse', 'HEAD') !== head; }, 'im Projekt'); assert.match(sh(root, 'ls-files'), /teil1\.txt/); await round(hub, p, 4); assert.match(sh(root, 'ls-files'), /teil3\.txt/, 'auch die nächste Runde kommt an');
  await hub.dauerPause(); const s = hub.state.dauer, d = hub.duo(s.jobs[p.id].duo), now = sh(root, 'rev-parse', 'HEAD'), one = hub.duoTasks(d)[0]; Object.assign(one, {status: 'freigabe', tested: false}); await hub.dauerTake(s, d); assert.equal(sh(root, 'rev-parse', 'HEAD'), now); assert.match(s.notes.at(-1).text, /Tests rot/); one.status = 'fertig';
});

test('24/7: liest den Verbrauch von Claude und schont Sitzung und Woche', async t => {
  const now = Date.UTC(2026, 11, 30, 1), list = readUsage('Current session: 15% used · resets Dec 30, 7:20am (Europe/Zurich)\nCurrent week (all models): 91% used · resets Jan 2, 2027, 8am (Europe/Zurich)\nCurrent week (Fable): 99% used · resets Jan 2, 2027, 8am (Europe/Zurich)', now);
  assert.deepEqual(list, [{type: 'five_hour', utilization: .15, resetsAt: Date.UTC(2026, 11, 30, 6, 20)}, {type: 'seven_day', utilization: .91, resetsAt: Date.UTC(2027, 0, 2, 7)}]); assert.equal(readUsage('Current session: 5% used · resets 12am (Europe/Zurich)', now)[0].resetsAt, Date.UTC(2026, 11, 30, 23)); assert.deepEqual(readUsage('Unknown command'), []);
  const {hub, p, calls} = await room(t), hour = 3_600_000, at = Date.now(); hub.askUsage = async id => id === 'claude-max' ? [{type: 'five_hour', utilization: .2, resetsAt: at + hour}, {type: 'seven_day', utilization: .93, resetsAt: at + 50 * hour}] : null; hub.engines.codex.ready = false;
  hub.state.paused = false; hub.dauerQuota({crew: ['claude-max']}, at); await until(() => hub.engines['claude-max'].quota, 'Verbrauch'); await hub.dauerStart({projects: [p.id], crew: ['claude-max']}); assert.equal(hub.dauerSpent('claude-max'), at + 50 * hour, 'die volle Woche zählt, auch wenn die Sitzung frei ist'); assert.equal(calls.length, 0, 'am Limit beginnt nichts'); assert.equal(hub.dauerView().crew[0].quota.length, 2); assert.ok(hub.dauerView().back);
});

test('24/7: zwei Teile mit derselben Stelle werden zuerst zusammengeführt und kommen dann ins Projekt', async t => {
  const {hub, p, root} = await room(t); await hub.dauerStart({projects: [p.id]}); await round(hub, p, 2); await hub.dauerPause(); await until(() => !hub.running.size && !hub.duoRuns.size, 'ruhig'); const s = hub.state.dauer, d = hub.duo(s.jobs[p.id].duo), ready = hub.duoTasks(d).filter(x => x.status === 'freigabe'), one = ready[0], base = one.base, git = (...a) => sh(root, ...a);
  const make = (name, text) => { git('checkout', '-q', '-b', name, base); writeFileSync(path.join(root, 'notiz.md'), text); git('add', '-A'); git('commit', '-qm', name); const c = git('rev-parse', 'HEAD').trim(); git('checkout', '-q', 'main'); return c; }; const first = make('eins', 'eins\n'), last = make('zwei', 'zwei\n'), copy = {...one, id: 'bbbbbbbbbb', commit: last, after: one.id, worktree: null, branch: null}; one.commit = first; hub.state.tasks.push(copy); d.tasks = [one.id, copy.id];
  const n = hub.state.tasks.length; assert.equal(await hub.dauerTake(s, d), 'baut'); assert.equal(hub.state.tasks.length, n + 1); const join = hub.state.tasks.at(-1); assert.match(join.text, /zusammenführen/); assert.equal(join.after, copy.id); assert.deepEqual(join.join, [one.id]); assert.equal(git('ls-files', 'notiz.md').trim(), '', 'das Projekt bleibt solange unberührt');
  join.status = 'gestoppt'; d.tasks.pop(); assert.equal(await hub.dauerTake(s, d), null); assert.match(s.notes.at(-1).text, /passen nicht zusammen/, 'kein zweites Mal für denselben Stand'); join.status = 'fertig'; d.tasks.push(join.id); assert.equal(await hub.dauerTake(s, d), 'baut', 'einzeln freigegeben: neu zusammenführen');
});
