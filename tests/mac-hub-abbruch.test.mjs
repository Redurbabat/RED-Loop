import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {addWorktree, removeWorktree} from '../hub/lib/git.mjs';

test('Abgebrochene Arbeitskopie: gesperrter Rest blockiert den nächsten Versuch nicht', async t => {
  const base = mkdtempSync(path.join(tmpdir(), 'red-abbruch-')); t.after(() => rmSync(base, {recursive: true, force: true, maxRetries: 5}));
  const root = path.join(base, 'projekt'), git = (...a) => execFileSync('git', a, {cwd: root, encoding: 'utf8'});
  execFileSync('git', ['init', '-q', root]); writeFileSync(path.join(root, 'a.txt'), 'a'); git('add', '.'); git('-c', 'user.name=t', '-c', 'user.email=t@localhost', 'commit', '-qm', 'a');
  for (const weg of [false, true]) {
    const folder = path.join(base, `kopie-${weg}`); await addWorktree(root, folder, 'red-loop/x'); git('worktree', 'lock', '--reason', 'initializing', folder);
    if (weg) rmSync(folder, {recursive: true, force: true});
    await removeWorktree(root, folder, null); assert.ok(!existsSync(folder));
    await addWorktree(root, folder, 'red-loop/x'); assert.ok(existsSync(path.join(folder, 'a.txt')));
  }
});
