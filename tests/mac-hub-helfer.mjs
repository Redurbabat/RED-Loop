import {execFileSync} from 'node:child_process';
import {chmodSync, mkdirSync, mkdtempSync, realpathSync, statSync, symlinkSync, writeFileSync} from 'node:fs';
import {rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {openStore} from '../hub/lib/store.mjs';
import {Hub} from '../hub/lib/hub.mjs';
import {isWin, shellFile} from '../hub/lib/windows.mjs';

/** Ganzer Name statt Windows-Kurzname wie RUNNER~1. */
export const tempDir = name => realpathSync.native(mkdtempSync(path.join(tmpdir(), name)));
/** Räumt auf, ohne zu blockieren: Unter Windows halten auslaufende Programme den Ordner noch kurz fest. */
export const clear = dir => rm(dir, {recursive: true, force: true, maxRetries: isWin ? 20 : 5, retryDelay: 100});
/** Legt ein nachgestelltes Programm ab. Unter Windows zusätzlich als .cmd, wie es npm macht. */
export function program(bin, name, body) {
  mkdirSync(bin, {recursive: true}); writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`); chmodSync(path.join(bin, name), 0o755);
  if (isWin) writeFileSync(path.join(bin, `${name}.cmd`), `@"${shellFile()}" "%~dp0${name}" %*\r\n`);
}
/** Verweis anlegen. Auf Ordner geht es unter Windows ohne besondere Rechte, auf Dateien nur mit Entwicklermodus. Meldet, ob es ihn gibt. */
export function link(t, target, at) {
  try { symlinkSync(target, at, isWin && statSync(target, {throwIfNoEntry: false})?.isDirectory() ? 'junction' : undefined); return true; }
  catch (error) { if (!isWin || error.code !== 'EPERM' || process.env.GITHUB_ACTIONS) throw error; t.diagnostic('Windows erlaubt hier keine Verweise auf Dateien, dieser Teil ist nicht geprüft'); return false; }
}
export const sh = (cwd, ...args) => execFileSync('git', args, {cwd, encoding: 'utf8', stdio: 'pipe'}).trim();
export function app(dir, name, files = {'a.js': 'export const a = 1;\n'}) {
  const root = path.join(dir, name); execFileSync('git', ['init', '-q', '-b', 'main', root]);
  for (const [k, v] of [['user.name', 'Test'], ['user.email', 'test@example.invalid'], ['commit.gpgsign', 'false'], ['core.autocrlf', 'false']]) sh(root, 'config', k, v);
  for (const [f, text] of Object.entries(files)) { mkdirSync(path.dirname(path.join(root, f)), {recursive: true}); writeFileSync(path.join(root, f), text); } sh(root, 'add', '-A'); sh(root, 'commit', '-qm', 'Start'); return root;
}
export const skill = (root, name, does, body = 'Regel eins') => { mkdirSync(path.join(root, name), {recursive: true}); writeFileSync(path.join(root, name, 'SKILL.md'), `---\nname: ${name}\ndescription: ${does}\n---\n\n${body}\n`); };
export async function setup(t, engine, {files, config = {}, skills = []} = {}) {
  const dir = tempDir('red-board-'); t.after(() => clear(dir));
  const roots = path.join(dir, 'skills'); mkdirSync(roots); for (const s of skills) skill(roots, ...s);
  const root = app(dir, 'app', files), store = await openStore(path.join(dir, 'home')); Object.assign(store.config, config);
  const hub = new Hub(store, {engine, skillRoots: [['Test', roots]], probeEngine: async () => ({ready: true, note: 'Bereit'})}); await hub.refreshEngines();
  return {dir, root, store, hub, p: await hub.addProject({path: root})};
}
export const until = async (check, what = 'Bedingung') => { for (let i = 0; i < (process.platform === 'linux' ? 2000 : 6000); i++) { if (check()) return; await new Promise(r => setTimeout(r, 10)); } throw new Error(`${what} nicht erreicht`); };
export const settle = async (hub, id, ...states) => { await until(() => states.includes(hub.task(id).status) && !hub.running.has(id), String(states)).catch(e => { throw new Error(`${e.message} (ist ${hub.task(id).status}: ${hub.task(id).error})`); }); return hub.task(id); };
let n = 100; export const good = async (id, {write, cwd, prompt}) => { if (write) writeFileSync(path.join(cwd, 'a.js'), `export const a = ${n++};\n`); return {ok: true, text: /BEFUND/.test(prompt) ? 'BEFUND: OK' : `Bericht ${id}`}; };
export const node = (id, type, extra) => ({id: id.repeat(8), type, x: 0, y: 0, ...extra});
export const edge = (a, b) => ({from: a.repeat(8), to: b.repeat(8)});

