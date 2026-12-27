/** Zusammenspiel mit Windows und Mac: Programme durchklicken, Linux-Umgebung, Ruhezustand, Akku und Einträge im System. */
import {mkdir, realpath, rm, stat} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {macBinary, makeDesk, walkDesk} from './desk.mjs';
import {run} from './exec.mjs';
import * as repo from './git.mjs';
import {isWin} from './windows.mjs';
import {distros} from './wsl.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url)), one = (n, a, b) => `${n} ${n === 1 ? a : b}`, POWERSHELL = () => path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const quoted = text => isWin ? `"${text}"` : `'${text.replaceAll("'", `'\\''`)}'`;
export const desktop = {
  /** Baut das Programm, startet es in der Sandbox und drückt seine Knöpfe. */
  async walkProgram(task, project, signal) {
    if (process.platform === 'linux' && !this.fakeDesk) throw new Error('Programme durchklicken geht nur unter Windows und auf dem Mac'); if (/["`$%\n]/.test(project.desk)) throw new Error('Im Namen des Programms stehen Zeichen, die nicht gehen');
    if (project.deskBuild) { this.log('info', 'Baut das Programm', task); const r = await this.shell(project.deskBuild, task, signal, {}, 30 * 60_000); if (signal.aborted) return {status: 'gestoppt'}; if (r.code !== 0) throw new Error(`Das Programm baut nicht: ${r.out.trim().slice(-400)}`); }
    const file = path.resolve(task.worktree, project.desk), inside = path.relative(task.worktree, file); if (inside.startsWith('..') || path.isAbsolute(inside)) throw new Error('Das Programm muss im Projekt liegen'); if (!await stat(file).catch(() => null)) throw new Error(`Das Programm ${project.desk} gibt es nach dem Bauen nicht`);
    const exe = this.fakeDesk ? file : process.platform === 'darwin' ? await macBinary(file) : file, temp = path.join(task.worktree, repo.ATTACHED), desk = (this.fakeDesk ?? makeDesk)(exe, {temp}); await mkdir(temp, {recursive: true}); let running = null, last = null;
    const start = async () => { running?.abort(); const mine = running = new AbortController(); this.shell(quoted(isWin ? exe.replaceAll('\\', '/') : exe), task, AbortSignal.any([signal, mine.signal]), {}, 15 * 60_000).then(r => { last = r; }, () => {}); };
    let d; try { d = await walkDesk({desk, start: this.fakeDesk ? async () => {} : start, signal, log: text => this.log('out', text, task), ...this.deskPace}); } catch (error) { if (signal.aborted) return {status: 'gestoppt'}; throw last?.code ? new Error(`${error.message}. Letzte Meldung: ${last.out.trim().slice(-300) || `Code ${last.code}`}`) : error; } finally { running?.abort(); desk.close(); await rm(temp, {recursive: true, force: true}).catch(() => {}); await repo.cleanup(task.worktree).catch(() => {}); }
    if (!d || signal.aborted) return {status: 'gestoppt'}; task.photos = await this.keepShots(task, d.photos.slice(0, 18)); task.photo = task.photos[0]?.file ?? null;
    task.out.walk = task.out.research = [`${path.basename(project.desk)}: ${one(d.clicks, 'Knopf', 'Knöpfe')} gedrückt, ${one(d.views, 'Ansicht', 'Ansichten')} gesehen, ${d.found.length ? one(d.found.length, 'Fund', 'Funde') : 'nichts gefunden'}.`, ...(d.found.length ? ['', ...d.found.slice(0, 40).map(f => `- **${f.level}**: ${f.what}. Ort: ${f.where.slice(0, 3).join('; ')}`)] : []), '', `Nicht geprüft: Tippen, Ziehen, Menüs mit der rechten Maustaste${d.risky.length ? `, Knöpfe mit Folgen (${d.risky.slice(0, 8).map(x => `«${x}»`).join(', ')})` : ''}${d.late || d.rest ? ', weitere Knöpfe' : ''}.`].join('\n');
    this.log(d.found.length ? 'warn' : 'done', task.out.walk.split('\n')[0], task); return null;
  },

  /** Schaut regelmässig auf die Uhr. Ein grosser Sprung heisst: Der Rechner hat geschlafen. */
  pulse(now = Date.now()) {
    const last = this.pulseAt; this.pulseAt = now; if (!last || now - last < 120_000) return false; this.wokeAt = now; const min = Math.round((now - last) / 60_000);
    this.log('info', `Der Rechner hat ${min >= 90 ? `etwa ${Math.round(min / 60)} Stunden` : one(min, 'Minute', 'Minuten')} geschlafen. Es geht weiter`); this.machineAt = 0; setTimeout(() => this.refreshEngines().then(() => this.tick(), () => {}), 4000).unref(); return true;
  },
  /** Bricht ein Schritt ab, weil der Rechner geschlafen hat, läuft er einmal von selbst neu. */
  afterSleep(task, began, now = Date.now()) { if (!this.wokeAt || began > this.wokeAt || now - this.wokeAt > 10 * 60_000 || task.woke === this.wokeAt) return false; task.woke = this.wokeAt; return true; },
  /** Am Akku höchstens ein Auftrag aufs Mal. */
  lanes() { return this.machineNow?.power === 'akku' && this.config.saver !== false ? 1 : this.config.parallel; },

  async linuxState() { return isWin || this.fakeDistros ? {there: true, list: await (this.fakeDistros ?? distros)()} : {there: false, list: []}; },
  /** Sucht zu einem Ordner oder einer Datei das Projekt. */
  async findPlace(at) {
    if (typeof at !== 'string' || !path.isAbsolute(at)) throw new Error('Diesen Ort gibt es nicht'); const real = await realpath(at).catch(() => null), info = real && await stat(real); if (!info) throw new Error('Diesen Ort gibt es nicht');
    const same = isWin || process.platform === 'darwin' ? s => s.toLowerCase() : s => s, hits = []; for (const p of this.state.projects) { const root = await realpath(p.path).catch(() => p.path), rel = path.relative(same(root), same(real)); if (!rel.startsWith('..') && !path.isAbsolute(rel)) hits.push({id: p.id, file: path.relative(root, real).replaceAll('\\', '/'), long: root.length}); }
    const hit = hits.sort((a, b) => b.long - a.long)[0], folder = info.isDirectory() ? real : path.dirname(real); return hit ? {project: hit.id, file: hit.file} : {project: null, folder, git: (await run('git', ['rev-parse', '--is-inside-work-tree'], {cwd: folder})).out.trim() === 'true'};
  },
  /** Rechtsklick im Explorer und Sprungliste der Taskleiste. */
  async systemEntries(on) { if (!isWin) return {there: false, on: false}; const r = await run(POWERSHELL(), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(ROOT, 'hub', 'installer', 'extras.ps1'), ...(on === undefined ? ['-Ask'] : on ? [] : ['-Off'])], {timeout: 60_000}); if (r.code !== 0) throw new Error(`Windows lehnt ab: ${r.out.trim().slice(-300)}`); return {there: true, on: /^AN\b/m.test(r.out)}; },
};
