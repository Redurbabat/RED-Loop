import {mkdir, realpath, rm} from 'node:fs/promises';
import {homedir} from 'node:os';
import path from 'node:path';
import {run} from './exec.mjs';

/** Bilder für die KI liegen im Arbeitsordner, kommen aber nie in einen Commit. */
export const ATTACHED = '.red-loop-anhang';

export async function git(cwd, args, options = {}) {
  const result = await run('git', args, {cwd, timeout: 120_000, env: {...process.env, GIT_TERMINAL_PROMPT: '0'}, ...options});
  if (result.code !== 0) throw new Error(`git ${args[0]}: ${(result.error || result.out).trim().slice(-300) || result.reason || `fehlgeschlagen (Code ${result.code})`}`);
  return result.out;
}

export async function inspectRepo(folder) {
  const root = await realpath(folder);
  if (root === await realpath(homedir()).catch(() => null)) throw new Error('Das ist dein ganzer Benutzerordner. Bitte den Ordner eines einzelnen Projekts angeben');
  const top = await git(root, ['rev-parse', '--show-toplevel']).catch(() => ''); if (!top || await realpath(top.trim()) !== root) throw new Error('Bitte den Hauptordner des Git-Projekts angeben');
  await git(root, ['rev-parse', '--verify', 'HEAD']);
  return root;
}

export async function repoStatus(root) {
  try {
    const out = await git(root, ['status', '--porcelain=v2', '--branch', '--untracked-files=normal']);
    const head = name => out.match(new RegExp(`^# branch\\.${name} (.+)$`, 'm'))?.[1];
    const [, ahead = 0, behind = 0] = head('ab')?.match(/\+(\d+) -(\d+)/) ?? [];
    const last = (await git(root, ['log', '-1', '--format=%s'])).trim();
    return {branch: head('head'), commit: head('oid'), ahead: +ahead, behind: +behind, changed: out.split('\n').filter(l => l && l[0] !== '#').length, last, github: await githubUrl(root)};
  } catch (error) { return {error: error.message}; }
}

export async function githubUrl(root) {
  const remote = (await run('git', ['remote', 'get-url', 'origin'], {cwd: root})).out.trim();
  const match = remote.match(/github\.com[:/]([\w.-]+)\/([\w.-]+?)(?:\.git)?$/); if (match) return `https://github.com/${match[1]}/${match[2]}`;
  const lab = remote.match(/(?:^|@|\/\/)(gitlab\.[\w.-]+)[:/]((?:[\w.-]+\/)+[\w.-]+?)(?:\.git)?$/); return lab ? `https://${lab[1]}/${lab[2]}` : null;
}

export async function addWorktree(root, folder, wanted, start = 'HEAD') {
  await mkdir(path.dirname(folder), {recursive: true, mode: 0o700});
  const base = (await git(root, ['rev-parse', '--verify', `${start}^{commit}`])).trim();
  let branch = wanted; for (let n = 2; (await run('git', ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`], {cwd: root})).code === 0; n++) branch = `${wanted}-${n}`;
  await git(root, ['worktree', 'add', '-b', branch, folder, base], {timeout: 20 * 60_000}); // Grosse Projekte brauchen länger als zwei Minuten.
  return {base, branch};
}
export async function removeWorktree(root, folder, branch) {
  // Zweimal --force: Ein abgebrochenes Anlegen lässt den Ordner gesperrt zurück.
  await run('git', ['worktree', 'remove', '--force', '--force', folder], {cwd: root, timeout: 5 * 60_000}); await run('git', ['worktree', 'unlock', folder], {cwd: root});
  await rm(folder, {recursive: true, force: true, maxRetries: 5, retryDelay: 100});
  await run('git', ['worktree', 'prune'], {cwd: root});
  if (branch) await run('git', ['branch', '-D', branch], {cwd: root});
}
export async function commitAll(folder, message) {
  await git(folder, ['add', '-A', '--', '.', `:(exclude)${ATTACHED}`]);
  if ((await run('git', ['diff', '--cached', '--quiet'], {cwd: folder})).code === 0) return false;
  await git(folder, ['commit', '-F', '-'], {input: message});
  return true;
}
/** Nach einem Absturz bleibt die Sperre von Git liegen, und jeder Commit scheitert. Nur für eigene Arbeitsordner, wo sonst niemand arbeitet. */
export async function unlock(folder) {
  const at = await git(folder, ['rev-parse', '--absolute-git-dir']).catch(() => ''); if (!/[\\/]worktrees[\\/][^\\/]+$/.test(at.trim())) return;
  for (const name of ['index.lock', 'HEAD.lock']) await rm(path.join(at.trim(), name), {force: true});
}
/** Nur im Wegwerf-Arbeitsordner: entfernt, was ein Testlauf hinterlassen hat. Ignorierte Dateien bleiben. */
export async function cleanup(folder) { await git(folder, ['checkout', '--', '.']); await git(folder, ['clean', '-fd', '-e', ATTACHED]); }
export const lastCommit = async folder => Number((await git(folder, ['log', '-1', '--format=%ct'])).trim()) * 1000;
export const headOf = async folder => (await git(folder, ['rev-parse', 'HEAD'])).trim();
export const diffOf = (folder, base, head = 'HEAD', stat = false) => git(folder, ['-c', 'core.quotepath=off', 'diff', '--no-ext-diff', '--no-textconv', ...(stat ? ['--stat=100'] : []), `${base}..${head}`]);
