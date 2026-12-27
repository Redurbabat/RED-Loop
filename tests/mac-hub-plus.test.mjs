import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {clear, program, tempDir} from './mac-hub-helfer.mjs';
import {openStore} from '../hub/lib/store.mjs';
import {Hub, due, parseProposal} from '../hub/lib/hub.mjs';
import {imageKind} from '../hub/lib/files.mjs';
import {plist} from '../hub/lib/mac.mjs';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const sh = (cwd, ...args) => execFileSync('git', args, {cwd, encoding: 'utf8', stdio: 'pipe'}).trim();
function app(dir, name) {
  const root = path.join(dir, name); execFileSync('git', ['init', '-q', '-b', 'main', root]);
  for (const [k, v] of [['user.name', 'Test'], ['user.email', 'test@example.invalid'], ['commit.gpgsign', 'false'], ['core.autocrlf', 'false']]) sh(root, 'config', k, v);
  writeFileSync(path.join(root, 'a.txt'), 'alt\n'); sh(root, 'add', '-A'); sh(root, 'commit', '-qm', 'Start'); return root;
}
async function setup(t, engine, {project = {}, now, config = {}} = {}) {
  const dir = tempDir('red-plus-'); t.after(() => clear(dir));
  const root = app(dir, 'app'), store = await openStore(path.join(dir, 'home')), messages = []; Object.assign(store.config, config);
  const hub = new Hub(store, {engine, now, probeEngine: async () => ({ready: true, note: 'Bereit'})}); hub.notify = async text => { messages.push(text); };
  await hub.refreshEngines(); const p = await hub.addProject({path: root}); await hub.updateProject(p.id, project);
  return {dir, root, store, hub, messages, p};
}
const until = async (check, what = 'Bedingung') => { for (let i = 0; i < (process.platform === 'linux' ? 2000 : 6000); i++) { if (check()) return; await new Promise(r => setTimeout(r, 10)); } throw new Error(`${what} nicht erreicht`); };
const settle = async (hub, id, ...states) => { await until(() => states.includes(hub.task(id).status) && !hub.running.has(id), `${states} (ist ${hub.task(id).status}: ${hub.task(id).error})`); return hub.task(id); };
let n = 0; const good = async (id, {write, cwd, prompt}) => { if (write) writeFileSync(path.join(cwd, 'a.txt'), `neu ${n++}\n`); return {ok: true, text: /BEFUND/.test(prompt) ? 'BEFUND: OK' : 'Erledigt'}; };
/** Stellt ein Programm nach, das hier fehlt. */
function fake(t, dir, tools) {
  const bin = path.join(dir, 'bin'), old = process.env.PATH; mkdirSync(bin, {recursive: true}); for (const [name, body] of Object.entries(tools)) program(bin, name, body);
  process.env.PATH = `${bin}${path.delimiter}${old}`; t.after(() => { process.env.PATH = old; });
}

test('Zwei Projekte laufen gleichzeitig, im selben Projekt läuft nur ein Auftrag', async t => {
  let open = 0, most = 0; const {hub, p, dir} = await setup(t, async (id, o) => { most = Math.max(most, ++open); for (let i = 0; i < 8 || (most < 2 && i < 500); i++) await new Promise(r => setTimeout(r, 10)); open--; return good(id, o); });
  const q = await hub.addProject({path: app(dir, 'zwei')}), a = await hub.addTask({text: 'a', project: p.id}), b = await hub.addTask({text: 'b', project: p.id}), c = await hub.addTask({text: 'c', project: q.id});
  assert.deepEqual([...hub.running.keys()], [a.id, c.id]); assert.equal(hub.snapshot().running.length, 2);
  await hub.stop(c.id); assert.equal(hub.task(c.id).status, 'gestoppt'); assert.ok(hub.running.has(a.id), 'Stopp trifft nur einen');
  await hub.resume(c.id); for (const x of [a, b, c]) await settle(hub, x.id, 'freigabe'); assert.equal(most, 2);
});

test('Grosses Ziel: Vorschlag bestätigen, Teile bauen aufeinander auf', async t => {
  const list = [{text: 'Erster Teil', kind: 'build'}, {text: 'Zweiter Teil', kind: 'design'}];
  const {hub, p, messages} = await setup(t, async (id, o) => o.prompt.includes('ZIEL:') ? {ok: true, text: `Gern:\n\`\`\`json\n${JSON.stringify(list)}\n\`\`\``} : good(id, o));
  const goal = await hub.addTask({text: 'Kalender', project: p.id, kind: 'goal'}); await settle(hub, goal.id, 'freigabe');
  assert.deepEqual(goal.proposal, list); assert.match(messages.at(-1), /Vorschlag bereit/); await assert.rejects(hub.approve(goal.id, null)); assert.equal(hub.state.tasks.length, 1, 'Ohne Bestätigung startet nichts');
  await hub.acceptGoal(goal.id, list); const [, one, two] = hub.state.tasks; assert.equal(two.after, one.id); assert.match(hub.waitReason(two), /Nach «Erster Teil»/);
  await settle(hub, two.id, 'freigabe'); assert.ok(two.base.startsWith(one.commit)); assert.equal(two.kind, 'design'); assert.equal(hub.store.stats.ends.length, 2, 'Das Ziel selbst zählt nicht');
  assert.equal(parseProposal('keine Liste'), null); assert.equal(parseProposal('[{"text":" "}]'), null); assert.equal(parseProposal(JSON.stringify([{text: 'x', kind: 'check'}]))[0].kind, 'build');
});
test('Fällt ein Teil weg, rückt der nächste nach. Ist er freigegeben, beginnt er bei dessen Stand', async t => {
  const {hub, p} = await setup(t, good); await hub.pauseAll(true);
  const a = await hub.addTask({text: 'a', project: p.id}), b = await hub.addTask({text: 'b', project: p.id, after: a.id}), c = await hub.addTask({text: 'c', project: p.id, after: b.id});
  await hub.discard(b.id); assert.equal(c.after, a.id); await hub.pauseAll(false); await settle(hub, c.id, 'freigabe'); await hub.approve(a.id, a.commit);
  await hub.pauseAll(true); const d = await hub.addTask({text: 'd', project: p.id, after: a.id}); await hub.discard(a.id); assert.equal(d.after, null); await hub.pauseAll(false); await settle(hub, d.id, 'freigabe'); assert.ok(d.base.startsWith(a.commit));
});

test('Limit: weicht nur auf Wunsch aus und nie auf ein zweites Claude-Konto', async t => {
  const used = [], engine = async (id, o) => { used.push(id); return id === 'claude-max' ? {ok: false, limit: {resetsAt: Date.now() + 3_600_000}, error: 'usage limit'} : good(id, o); };
  const {hub, p} = await setup(t, engine); const a = await hub.addTask({text: 'a', project: p.id}); await settle(hub, a.id, 'limit'); assert.deepEqual(used, ['claude-max']);
  hub.config.fallback = true; hub.engines['claude-max'].blockedUntil = null; await hub.resume(a.id); await settle(hub, a.id, 'freigabe');
  assert.ok(used.includes('codex')); assert.match(a.notes.join(), /Programmierer: Codex statt Claude Max 5x/); assert.equal(a.history.filter(x => x.step === 'develop').at(-1).engine, 'Codex');
  const roles = hub.config.roles; assert.equal(hub.engineFor(a, 'developer'), 'codex'); hub.engines.codex.ready = false; assert.equal(hub.engineFor(a, 'developer'), roles.developer, 'ohne Codex wird gewartet');
  for (const e of ['ollama', 'gemini', 'lmstudio']) hub.engines[e].ready = false; used.length = 0; await hub.chat('Hallo'); assert.equal(used.length, 0, 'auch der Chat wechselt nicht zum zweiten Konto');
});

test('Zwei Lösungen: Claude und Codex arbeiten getrennt am selben Auftrag', async t => {
  const wrote = []; const {hub, p} = await setup(t, async (id, o) => { if (o.write) wrote.push(id); return good(id, o); });
  const {group} = await hub.addTask({text: 'x', project: p.id, compare: true}), pair = hub.state.tasks.filter(x => x.group === group); assert.deepEqual(pair.map(x => x.variant), ['Claude Max 5x', 'Codex']);
  for (const x of pair) await settle(hub, x.id, 'freigabe'); assert.deepEqual(wrote, ['claude-max', 'codex']); assert.notEqual(pair[0].branch, pair[1].branch); assert.equal(pair[0].base, pair[1].base);
  hub.engines.codex.ready = false; await assert.rejects(hub.addTask({text: 'x', project: p.id, compare: true}), /Es fehlt: Codex/);
});

test('RED UI prüft Design-Aufträge mit Bild und schickt Mängel zurück', async t => {
  let checks = 0; const seen = [];
  const {hub, p, dir} = await setup(t, async (id, o) => { if (o.prompt.includes('RED UI,')) { seen.push(o.images.map(f => existsSync(f))); return {ok: true, text: ++checks === 1 ? 'Knopf zu klein\nBEFUND: FEHLER' : 'BEFUND: OK'}; } return good(id, o); }, {project: {test: 'true'}});
  writeFileSync(path.join(dir, 'bild.png'), PNG); await hub.updateProject(p.id, {shot: `cp '${path.join(dir, 'bild.png')}' "$RED_LOOP_SHOT"`});
  const x = await hub.addTask({text: 'x', project: p.id, kind: 'design'}); await settle(hub, x.id, 'freigabe');
  assert.equal(checks, 2); assert.deepEqual(seen, [[true], [true]]); assert.equal(x.fixes, 1); assert.deepEqual(x.steps.slice(-5), ['fix', 'test', 'shot', 'uicheck', 'report']); assert.equal(x.before.length, 1); assert.equal(x.photos.length, 1);
  assert.equal(sh(x.worktree, 'ls-files'), 'a.txt', 'Bilder kommen nie in den Commit');
  await hub.discard(x.id); assert.ok(!existsSync(path.join(dir, 'home/shots', x.id)));
});

test('Angehängte Bilder und das Projekt-Gedächtnis erreichen die KI', async t => {
  const seen = []; const {hub, p} = await setup(t, async (id, o) => { seen.push(o); return good(id, o); }, {project: {rules: 'Farben nie ändern'}});
  await assert.rejects(hub.addUpload(Buffer.from('<svg onload=1>')), /Es gehen Bilder/); assert.equal(imageKind(PNG), 'png'); const {name} = await hub.addUpload(PNG);
  for (const bad of ['../config.json', 'x.png', 'config.json']) await assert.rejects(hub.addTask({text: 'x', project: p.id, images: [bad]}), /Unbekannter Anhang/);
  const x = await hub.addTask({text: 'x', project: p.id, images: [name]}); await settle(hub, x.id, 'freigabe');
  assert.ok(seen.every(o => o.prompt.includes('Farben nie ändern') && o.prompt.includes('.red-loop-anhang/vorlage-1.png') && o.images.length === 1)); assert.equal(sh(x.worktree, 'ls-files'), 'a.txt');
  await hub.change(x.id, 'Bitte  kurz', true); assert.equal(hub.project(p.id).rules, 'Farben nie ändern\n- Bitte kurz'); await settle(hub, x.id, 'freigabe');
});

test('Nur testen braucht keine KI und füllt die Projekt-Ampel', async t => {
  let calls = 0; const {hub, p, messages} = await setup(t, async () => { calls++; return {ok: true, text: 'x'}; });
  const none = await hub.addTask({project: p.id, kind: 'check'}); assert.match((await settle(hub, none.id, 'fehler')).error, /Kein Testbefehl/);
  await hub.updateProject(p.id, {test: 'grep -q alt a.txt'}); const a = await hub.addTask({project: p.id, kind: 'check'}); await assert.rejects(hub.addTask({project: p.id, kind: 'check'}), /laufen schon/);
  await settle(hub, a.id, 'fertig'); assert.equal(hub.project(p.id).health.ok, true); assert.equal(a.worktree, null); messages.length = 0;
  await hub.updateProject(p.id, {test: 'false'}); const b = await hub.addTask({project: p.id, kind: 'check'}); await settle(hub, b.id, 'fehler'); assert.equal(hub.project(p.id).health.ok, false); assert.match(messages[0], /Tests sind rot/);
  assert.equal(calls, 0); assert.equal(hub.store.stats.steps.length + hub.store.stats.ends.length, 0);
});

test('Zeitplan startet einmal am Tag, holt Verpasstes nach und stapelt nichts', async t => {
  let time = new Date(2026, 0, 5, 9); const {hub, p} = await setup(t, good, {now: () => time}); hub.config.weekly.enabled = false; await hub.pauseAll(true);
  assert.ok(due({days: [1], time: '08:00', last: null}, time)); assert.ok(!due({days: [2], time: '08:00'}, time)); assert.ok(!due({days: [1], time: '10:00'}, time));
  for (const bad of [{days: []}, {days: [9]}, {time: '25:00'}, {text: ' '}, {kind: 'x'}]) await assert.rejects(hub.addSchedule({project: p.id, text: 'x', days: [1], time: '08:00', ...bad}));
  const plan = await hub.addSchedule({project: p.id, text: 'Sicherheit prüfen', kind: 'research', days: [1, 2], time: '08:00'});
  await hub.clockwork(); assert.equal(hub.state.tasks.length, 0, 'heute war die Zeit schon vorbei');
  time = new Date(2026, 0, 6, 11); await hub.clockwork(); await hub.clockwork(); assert.equal(hub.state.tasks.length, 1);
  time = new Date(2026, 0, 12, 8, 1); await hub.clockwork(); assert.equal(hub.state.tasks.length, 1, 'letzter Auftrag ist noch offen');
  await hub.removeSchedule(plan.id); assert.equal(hub.schedules.length, 0);
});

test('Wochenbericht kommt einmal und nur mit Inhalt', async t => {
  let time = new Date(2026, 0, 4, 19); const {hub, p, messages} = await setup(t, good, {now: () => time}); await hub.clockwork(); assert.equal(messages.length, 0);
  const at = new Date(2026, 0, 10).getTime(); await hub.record('ends', {at, task: 'a', ok: true, project: p.id}); await hub.record('steps', {at, step: 'develop', engine: 'Codex', ms: 3_900_000, result: 'ok', project: p.id});
  time = new Date(2026, 0, 11, 18, 1); await hub.clockwork(); await hub.clockwork(); assert.equal(messages.length, 1); assert.match(messages[0], /geschafft: 1 von 1/); assert.match(messages[0], /1 h 5 min/); assert.equal(hub.snapshot().reports.length, 1);
});

test('Tägliche Sicherung lässt sich zurückholen und behält den Zugangsschlüssel', async t => {
  let time = new Date(2026, 0, 5, 9); const {hub, p, store, dir} = await setup(t, good, {now: () => time}); hub.config.weekly.enabled = false;
  const x = await hub.addTask({text: 'x', project: p.id}); await settle(hub, x.id, 'freigabe'); await hub.clockwork(); assert.deepEqual(await store.listBackups(), ['2026-01-05']);
  const {token} = store.config; await hub.discard(x.id); store.config.maxFixes = 9; await hub.restore('2026-01-05');
  const back = hub.task(x.id); assert.equal(back.status, 'fehler'); assert.match(back.error, /Arbeitsordner fehlt/); assert.equal(store.config.maxFixes, 3); assert.equal(store.config.token, token); assert.equal(hub.state.paused, true); assert.ok((await store.listBackups()).includes('2026-01-05-vorher'));
  await hub.pauseAll(false); await hub.resume(x.id); await settle(hub, x.id, 'freigabe');
  await assert.rejects(hub.restore('../home'), /Unbekannte Sicherung/);
  for (let d = 10; d < 28; d++) await store.backup(`2026-01-${d}`); const names = (await store.listBackups()).filter(b => !b.endsWith('vorher')); assert.equal(names.length, 14); assert.equal(names[0], '2026-01-27'); assert.ok(readdirSync(path.join(dir, 'home/backups')).every(b => !b.endsWith('.tmp')));
});

test('Pull Request erst nach der Freigabe, einmal, mit genauem Branch', async t => {
  const {hub, p, dir} = await setup(t, good), log = path.join(dir, 'gh.log'); fake(t, dir, {gh: `echo "$@" >> '${log}'; cat >> '${log}'; echo https://github.com/x/y/pull/7`});
  const x = await hub.addTask({text: 'Titel "mit" $(Zeichen)', project: p.id}); await settle(hub, x.id, 'freigabe'); await assert.rejects(hub.pullRequest(x.id), /Zuerst freigeben/);
  await hub.approve(x.id, x.commit); await assert.rejects(hub.pullRequest(x.id), /auf GitHub/); x.link = 'https://github.com/x/y/compare/z';
  assert.equal(await hub.pullRequest(x.id), 'https://github.com/x/y/pull/7'); await hub.pullRequest(x.id);
  const text = readFileSync(log, 'utf8'); assert.equal(text.match(/pr create/g).length, 1); assert.ok(text.includes(`--head ${x.branch}`)); assert.ok(text.includes('$(Zeichen)')); assert.match(text, /Nicht getestet/);
});

test('iPhone-Bilder: baut einmal, fotografiert jedes Gerät, ein fehlendes Gerät stört nicht', {skip: (process.platform === 'win32' || existsSync('/usr/bin/plutil')) && 'nur mit nachgestelltem Xcode'}, async t => {
  const {hub, p, dir} = await setup(t, good), log = path.join(dir, 'x.log'); writeFileSync(path.join(dir, 'bild.png'), PNG);
  fake(t, dir, {xcodebuild: `echo build >> '${log}'; while [ "$1" != -derivedDataPath ]; do shift; done; mkdir -p "$2/Build/Products/Debug-iphonesimulator/Red Fit.app"`, sleep: ':', xcrun: `echo "$2 $3" >> '${log}'; case "$2:$3" in bootstatus:"iPhone X") exit 1;; io:*) cp '${path.join(dir, 'bild.png')}' "$5";; esac`});
  // plutil gibt es nur auf dem Mac, darum steht hier eine Kopie des Skripts mit festem Wert.
  const script = readFileSync(new URL('../hub/ios-shot.sh', import.meta.url), 'utf8'); assert.ok(script.includes('/usr/bin/plutil'));
  const copy = path.join(dir, 'ios.sh'); writeFileSync(copy, script.replace(/\$\(\/usr\/bin\/plutil[^)]*\)/, 'ch.red.fit'));
  const shell = hub.shell.bind(hub); hub.shell = (c, task, s, env) => shell(c, task, s, {...env, ...(env?.RED_LOOP_SCRIPT ? {RED_LOOP_SCRIPT: copy} : {})});
  await hub.updateProject(p.id, {iosScheme: 'Red Fit', iosDevices: 'iPhone 16, iPhone X, iPhone SE (3rd generation)'}); const x = await hub.addTask({text: 'x', project: p.id}); await settle(hub, x.id, 'freigabe');
  assert.deepEqual(x.photos.map(s => s.name), ['iPhone 16', 'iPhone SE (3rd generation)']); assert.equal(x.before.length, 2); assert.equal(readFileSync(log, 'utf8').match(/^build$/gm).length, 2);
});

test('Autostart-Datei: Sonderzeichen sind sicher, normales Beenden bleibt beendet', () => {
  const text = plist({node: '/a b/node', server: '/x/<&>.mjs', home: '/h', port: 7878, env: {PATH: '/bin'}});
  assert.ok(text.includes('/x/&lt;&amp;&gt;.mjs')); assert.match(text, /SuccessfulExit<\/key><false\/>/); assert.ok(!text.includes('token'));
});
