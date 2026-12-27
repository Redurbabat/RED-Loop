import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {good, setup, tempDir} from './mac-hub-helfer.mjs';
import {run} from '../hub/lib/exec.mjs';
import {isWin} from '../hub/lib/windows.mjs';

// Eigene Datei: Die Zeitgrenze gilt je Datei, und auf Windows ARM brauchen diese drei allein rund fünf Minuten.
const file = p => fileURLToPath(new URL(`../hub/${p}`, import.meta.url));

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
test('Programmstart: Was Windows schon beim Start abbricht, startet nochmals, ein echter Fehler nicht', async () => {
  const play = (...results) => { let n = 0; return {start: async () => results[n++], count: () => n}; }, broken = {code: 0xC0000142, out: '', reason: null}, fine = {code: 0, out: 'ja', reason: null};
  const a = play(broken, broken, fine); assert.equal((await run('x', [], {}, a.start)).out, 'ja'); assert.equal(a.count(), 3);
  const b = play(broken, broken, broken, fine); assert.equal((await run('x', [], {}, b.start)).code, 0xC0000142); assert.equal(b.count(), 3, 'nach drei Versuchen ist Schluss');
  for (const real of [{code: 1, out: '', reason: null}, {...broken, out: 'hat schon gearbeitet'}, {...broken, reason: 'stopped'}]) { const c = play(real, fine); assert.equal(await run('x', [], {}, c.start), real); assert.equal(c.count(), 1); }
});
