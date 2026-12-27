import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {good, settle, setup, tempDir} from './mac-hub-helfer.mjs';
import {run} from '../hub/lib/exec.mjs';
import {makeDesk, walkDesk} from '../hub/lib/desk.mjs';
import {isWin, powershell} from '../hub/lib/windows.mjs';
import {BOX, linuxPath, readDistros, wslCommand} from '../hub/lib/wsl.mjs';
import {readLink} from '../hub/ui/phone.js';

const file = p => fileURLToPath(new URL(`../hub/${p}`, import.meta.url)), isMac = process.platform === 'darwin', n = (label, more = {}) => ({role: 'Button', label, key: '', state: '', on: true, click: true, x: 0, y: 0, w: 80, h: 30, win: 'Probe', ...more});
/** Ein erfundenes Programm: «Zählen» ändert etwas, «Tot» nichts, «Bruch» stürzt ab, «Mehr» öffnet eine Ansicht. */
function fake() {
  let up = true, count = 0, inside = false; const pressed = [], view = () => inside ? [n('Innen tot'), n('Zurück')] : [n(`Text ${count}`, {role: 'Text', click: false}), n('Zählen'), n('Tot'), n('Bruch'), n('Mehr'), n('Alles löschen'), n('Beenden'), n('', {key: 'x'}), n('Aus', {on: false})];
  return {pressed, desk: {look: async () => up ? view() : [], press: async i => { const x = view()[i]; pressed.push(x.label); if (x.label === 'Zählen') count++; if (x.label === 'Bruch') up = false; if (x.label === 'Mehr') inside = true; if (x.label === 'Zurück') inside = false; }, shot: async () => null, alive: async () => up, stop: async () => { up = true; count = 0; inside = false; }, close() {}}};
}
test('Programm durchklicken: findet tote Knöpfe, Abstürze und Namenlose, lässt Heikles in Ruhe', async t => {
  const f = fake(), r = await walkDesk({desk: f.desk, start: async () => {}, rest: 1}), said = r.found.map(x => x.what).join('\n'); assert.match(said, /stürzt ab .*«Bruch»/); assert.match(said, /«Tot» tut nichts/); assert.match(said, /«Innen tot» tut nichts/); assert.match(said, /1 Knopf hat keinen Namen/); assert.doesNotMatch(said, /Zählen|Mehr»|Aus/); assert.equal(r.found[0].level, 'schlimm');
  assert.deepEqual(r.risky.sort(), ['Alles löschen', 'Beenden']); assert.ok(!f.pressed.some(x => /löschen|Beenden/.test(x)));
  const {hub, p} = await setup(t, good, {files: {'app.exe': 'x'}}); hub.fakeDesk = () => fake().desk; hub.deskPace = {rest: 1}; await hub.updateProject(p.id, {desk: 'app.exe'}); const a = await hub.addTask({project: p.id, kind: 'walk', text: ''}); await settle(hub, a.id, 'fertig'); assert.match(hub.task(a.id).out.walk, /^app\.exe: \d+ Knöpfe gedrückt/);
  await hub.updateProject(p.id, {desk: '../fremd.exe'}); const b = await hub.addTask({project: p.id, kind: 'walk', text: ''}); await settle(hub, b.id, 'fehler'); assert.match(hub.task(b.id).error, /muss im Projekt liegen/);
});

test('Ruhezustand: ein abgebrochener Schritt läuft einmal neu', async t => {
  let times = 0; const {hub, p} = await setup(t, async (e, o) => { if (!/Umsetzungsplan/.test(o.prompt)) return good(e, o); if (++times === 1) hub.pulse(1000 + 3_600_000); if (times < 3) throw new Error('Verbindung weg'); return good(e, o); });
  assert.equal(hub.pulse(1000), false); assert.equal(hub.pulse(21_000), false); hub.pulseAt = 1000; const real = Date.now; Object.defineProperty(hub, 'wokeAt', {get() { return this.woken ? this.woken : 0; }, set() { this.woken = real(); }, configurable: true});
  const a = await hub.addTask({project: p.id, text: 'Baue etwas'}); await settle(hub, a.id, 'fehler'); assert.equal(times, 2, 'Einmal neu, dann ist es ein echter Fehler'); assert.match(hub.logs.map(l => l.text).join('\n'), /60 Minuten/);
  hub.machineNow = {power: 'akku'}; assert.equal(hub.lanes(), 1); hub.config.saver = false; assert.equal(hub.lanes(), hub.config.parallel);
});

test('Ort aus dem Explorer: findet das Projekt', async t => {
  const {hub, p, root} = await setup(t, good, {files: {'src/a.js': '1'}}); assert.deepEqual(await hub.findPlace(path.join(root, 'src', 'a.js')), {project: p.id, file: 'src/a.js'}); assert.equal((await hub.findPlace(root)).project, p.id);
  const other = tempDir('fremd'); const r = await hub.findPlace(other); assert.equal(r.project, null); assert.equal(r.git, false); await assert.rejects(hub.findPlace('src'), /gibt es nicht/); await assert.rejects(hub.findPlace(path.join(root, 'weg')), /gibt es nicht/);
  assert.equal(readLink(`#neu?ordner=${encodeURIComponent('C:\\Ä b\\x')}`).place, 'C:\\Ä b\\x');
});

const spaces = process.platform === 'linux' && spawnSync('unshare', ['-rmn', 'true']).status === 0;
test('Linux-Umgebung: Pfade und Befehl', () => {
  assert.deepEqual(readDistros('U\0b\0u\0n\0t\0u\0\r\0\n\0docker-desktop\r\nDebian\r\nWindows Subsystem for Linux has no'), ['Ubuntu', 'Debian']); assert.equal(linuxPath('C:\\Users\\a b\\x'), '/mnt/c/Users/a b/x'); assert.throws(() => linuxPath('\\\\server\\x'), /Laufwerk/);
  const c = wslCommand({command: 'npm test', folder: 'D:\\x', sandbox: true, net: 'zu', env: {CI: '1', RED_LOOP_OUT: 'C:\\out'}}); assert.ok(c.args.includes('-rmn') && c.args.includes('RED_LOOP_OUT=/mnt/c/out') && c.args.includes('npm test')); assert.ok(!wslCommand({command: 'x', folder: 'D:\\x', sandbox: false}).args.includes('unshare'));
});
test('Linux-Umgebung: Sandbox hält Laufwerke, Schlüssel und Internet zu', {skip: spaces ? false : 'nur unter Linux'}, () => {
  const dir = tempDir('wsl'), at = p => path.join(dir, p); for (const d of ['lauf/c/p', 'heim/.ssh', 'bruecke']) mkdirSync(at(d), {recursive: true}); writeFileSync(at('heim/.ssh/id'), 'geheim'); writeFileSync(at('heim/.npmrc'), 'geheim'); writeFileSync(at('lauf/c/fremd'), 'fremd');
  const go = c => { const r = spawnSync('unshare', ['-rmn', 'sh', '-c', BOX, 'x', at('lauf/c/p'), c, at('lauf'), at('bruecke')], {env: {...process.env, HOME: at('heim')}, encoding: 'utf8'}); return {code: r.status, out: r.stdout + r.stderr}; };
  assert.equal(go('echo x > neu; exit 7').code, 7); assert.equal(readFileSync(at('lauf/c/p/neu'), 'utf8'), 'x\n'); for (const c of [`cat ${at('lauf/c/fremd')}`, 'cat ~/.ssh/id ~/.npmrc', `umount ${at('lauf')}; cat ${at('lauf/c/fremd')}`]) assert.doesNotMatch(go(c).out, /^(fremd|geheim)/m, c);
  assert.notEqual(go(`node -e "require('net').connect(53,'1.1.1.1').on('error',()=>process.exit(3)).on('connect',()=>process.exit(0))"`).code, 0);
});

test('Outlook: klare Meldung, wenn es fehlt', {skip: isWin ? false : 'nur unter Windows'}, async () => {
  const lines = [{jsonrpc: '2.0', id: 1, method: 'tools/call', params: {name: 'outlook_termine', arguments: {von: '2026-01-05T00:00', bis: '2026-01-06T00:00'}}}].map(x => JSON.stringify(x)).join('\n'), r = await run(process.execPath, [file('mac-apps.mjs'), 'outlook'], {input: `${lines}\n`, timeout: 60_000}); assert.match(r.out, /Outlook/); assert.match(r.out, /nicht da|\[/);
});

test('Windows: Rechtsklick, Sprungliste und Absprung', {skip: isWin ? false : 'nur unter Windows'}, async t => {
  const {hub} = await setup(t, good); assert.equal((await hub.systemEntries(true)).on, true); assert.equal((await hub.systemEntries()).on, true); const q = await run('reg', ['query', 'HKCU\\Software\\Classes\\*\\shell\\RED-Loop\\command', '/ve']); assert.match(q.out, /senden\.vbs" "%1"/); assert.equal((await hub.systemEntries(false)).on, false); assert.equal((await hub.systemEntries()).on, false);
  const s = http.createServer((a, b) => b.end('ok')); await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => { s.closeAllConnections(); s.close(); }); const env = {...process.env, RED_LOOP_PORT: String(s.address().port)}, said = path.join(tempDir('senden'), 'link.txt'), go = async (...a) => { const r = await run(path.win32.join(process.env.SystemRoot, 'System32', 'wscript.exe'), ['//B', file('installer/senden.vbs'), ...a], {env: {...env, RED_LOOP_SAID: said}, timeout: 60_000}); assert.equal(r.code, 0, r.out); return readFileSync(said, 'utf8'); }; assert.match(await go('/seite', 'neu'), /\/#neu$/); assert.match(await go('C:\\Ä b\\x.txt'), /#neu\?ordner=C%3A%5C%C3%84%20b%5Cx\.txt$/);
});
test('Windows: gesperrtes Internet gilt für curl und Node', {skip: isWin ? false : 'nur unter Windows'}, async t => {
  const {hub, p, root} = await setup(t, good); Object.assign(hub.config, {sandbox: true, net: {mode: 'zu', hosts: []}}); const task = {id: 'abcdef0123', project: p.id, worktree: root, title: 'x'}, stop = new AbortController(); for (const c of ['curl -sSf https://registry.npmjs.org/', 'npm view left-pad version --fetch-retries=0']) { const r = await hub.shell(c, task, stop.signal, {}, 80_000); assert.notEqual(r.code, 0, `${c}\n${r.out}`); }
});

const SWIFT = `import AppKit
final class D: NSObject, NSApplicationDelegate { let l = NSTextField(labelWithString: "0"); var n = 0; var w: NSWindow!
  @objc func count() { n += 1; l.stringValue = String(n) }; @objc func dead() {}; @objc func crash() { fatalError("weg") }
  func applicationDidFinishLaunching(_ x: Notification) { w = NSWindow(contentRect: NSRect(x: 200, y: 300, width: 300, height: 200), styleMask: [.titled, .closable], backing: .buffered, defer: false); w.title = "Probe"; let s = NSStackView(views: [l, NSButton(title: "Zählen", target: self, action: #selector(count)), NSButton(title: "Tot", target: self, action: #selector(dead)), NSButton(title: "Bruch", target: self, action: #selector(crash))]); s.orientation = .vertical; w.contentView = s; w.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true) } }
let d = D(); NSApplication.shared.setActivationPolicy(.regular); NSApplication.shared.delegate = d; NSApplication.shared.run()`;
const FORMS = `Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing -OutputType WindowsApplication -OutputAssembly $env:ZIEL -TypeDefinition @'
using System; using System.Windows.Forms;
public static class P { [STAThread] public static void Main() { var f = new Form { Text = "Probe", Width = 320, Height = 260 }; var l = new Label { Text = "0", Top = 10, Left = 10 }; int n = 0; f.Controls.Add(l); Add(f, "Zaehlen", 40, (s, e) => { n++; l.Text = n.ToString(); }); Add(f, "Tot", 80, (s, e) => { }); Add(f, "Bruch", 120, (s, e) => { Environment.Exit(3); }); Application.Run(f); }
  static void Add(Form f, string t, int y, EventHandler h) { var b = new Button { Text = t, Top = y, Left = 10, Width = 120 }; b.Click += h; f.Controls.Add(b); } }
'@`;
// Die Zeit ist die Summe der Grenzen darin: Bauen 80, Fenster 20, Durchklicken 60 Sekunden.
test('Echtes Programm auf diesem Rechner durchklicken', {skip: isWin || isMac ? false : 'nur Windows und Mac', timeout: 170_000}, async t => {
  const {hub} = await setup(t, good), dir = tempDir('probe'), exe = path.join(dir, isWin ? 'Probe.exe' : 'Probe'); if (isWin) { const [f, a] = powershell(FORMS), r = await run(f, a, {env: {...process.env, ZIEL: exe}, timeout: 60_000}); assert.equal(r.code, 0, r.out); } else { writeFileSync(path.join(dir, 'main.swift'), SWIFT); const r = await run('swiftc', ['-o', exe, path.join(dir, 'main.swift')], {timeout: 80_000}); if (r.code !== 0) return t.skip(`Swift geht hier nicht: ${r.out.slice(-200)}`); }
  const desk = makeDesk(exe, {temp: dir}), look = desk.look; let seen = []; desk.look = async () => { const l = await look(); if (l.length) seen = l; return l; }; t.after(() => desk.close()); let r; try { r = await walkDesk({desk, start: async () => { hub.shell(`"${exe.replaceAll('\\', '/')}"`, {id: 'abcdef0123', worktree: dir}, new AbortController().signal, {}, 80_000); }, rest: 500, most: 6, time: 60_000, patience: 20_000}); } catch (error) { if (isMac && /Bedienungshilfen/.test(error.message)) return t.skip(error.message); throw error; }
  const said = r.found.map(x => x.what).join('\n'); assert.match(said, /«Bruch»/, `${r.clicks} gedrückt, gesehen: ${JSON.stringify(seen)}`); assert.match(said, /«Tot» tut nichts/); assert.doesNotMatch(said, /Z(ä|ae)hlen/); if (isWin) assert.ok(r.photos[0].data.length > 500);
});
