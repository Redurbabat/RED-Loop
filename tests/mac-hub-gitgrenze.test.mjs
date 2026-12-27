import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, mkdirSync, rmSync, writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import path from 'node:path';
import {run} from '../hub/lib/exec.mjs';
import {commitAll, inspectRepo, removeWorktree} from '../hub/lib/git.mjs';
import {app, clear, good, settle, setup, sh, tempDir} from './mac-hub-helfer.mjs';

/** Ein Projekt, das in einem fremden Git-Repo liegt, wie wenn der ganze Benutzerordner ein Repo ist. */
function inside(t) { const dir = tempDir('fremd-'); t.after(() => clear(dir)); const outer = app(dir, 'aussen'); return {outer, stand: () => [sh(outer, 'rev-parse', 'HEAD'), sh(outer, 'for-each-ref', '--format=%(refname)'), sh(outer, 'worktree', 'list')]}; }

test('Git-Grenze: ein Ordner ohne eigenes Git benutzt nie das Repo darüber', async t => {
  const {outer, stand} = inside(t), before = stand(), lost = path.join(outer, 'verloren'); mkdirSync(lost); writeFileSync(path.join(lost, 'neu.js'), 'x');
  await assert.rejects(commitAll(lost, 'falsch')); await removeWorktree(lost, path.join(outer, 'weg'), 'main').catch(() => {}); assert.deepEqual(stand(), before); assert.equal(sh(outer, 'diff', '--cached', '--name-only'), '');
  await assert.rejects(inspectRepo(lost), /Hauptordner/); assert.notEqual((await run(process.execPath, ['-e', "process.exit(require('child_process').spawnSync('git',['rev-parse','HEAD']).status)"], {cwd: lost})).code, 0, 'auch Programme einer KI finden es nicht');
});
test('Git-Grenze: Unterordner eines echten Projekts und Arbeitsordner gehen weiter', async t => {
  const {outer} = inside(t), own = app(outer, 'eigen', {'src/a.js': '1'}); assert.equal(await inspectRepo(own), own);
  const r = await run(process.execPath, ['-e', "process.stdout.write(require('child_process').execFileSync('git',['rev-parse','--show-prefix'],{cwd:'src'}))"], {cwd: own}); assert.equal(r.out.trim(), 'src/');
});
test('Git-Grenze: verliert ein Projekt sein Git, endet der Auftrag mit Fehler statt im fremden Repo', async t => {
  const {outer, stand} = inside(t), {hub} = await setup(t, good), own = app(outer, 'eigen'), p = await hub.addProject({path: own}); rmSync(path.join(own, '.git'), {recursive: true, force: true}); assert.ok(!existsSync(path.join(own, '.git'))); const before = stand();
  const task = await settle(hub, (await hub.addTask({text: 'Ändern', project: p.id})).id, 'fehler', 'freigabe'); assert.equal(task.status, 'fehler'); assert.deepEqual(stand(), before);
});
test('Git-Grenze: der ganze Benutzerordner ist kein Projekt', async () => { await assert.rejects(inspectRepo(homedir()), /Benutzerordner/); });
