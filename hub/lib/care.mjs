/** Pflege: betroffene Tests zuerst, Pakete teilen, aufräumen, Speicher, Tempo und Fehlerbericht. */
import {createHash} from 'node:crypto';
import {constants} from 'node:fs';
import {access, cp, lstat, mkdir, readFile, readdir, rename, rm, stat, statfs, utimes, writeFile} from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {ENGINES} from './engines.mjs';
import {run} from './exec.mjs';
import * as repo from './git.mjs';

const GB = 2 ** 30, DAY = 86_400_000, there = file => access(file).then(() => true, () => false);
const INSTALL = /^\s*(?:npm (?:ci|install|i)|yarn(?: install)?|bun install)(?:\s+--?[\w-]+(?:=[\w-]+)?)*\s*$/, LOCKS = ['package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'bun.lock', 'bun.lockb'];
const TEST_FILE = /(?:^|\/)(?:test_[^/]+\.py|[^/]+_test\.(?:py|go)|[^/]+[.-](?:test|spec)\.[cm]?[jt]sx?|(?:tests?|__tests__)\/[^/]+\.[cm]?[jt]sx?)$/, SAFE = /^[\w@+][\w./@+-]*$/;
/** Wie man einzelne Testdateien startet. Nur bei Programmen, wo das sicher stimmt. */
export function someTests(command) {
  if (/(?:^|&&\s*)node --test\b[^&|;]*$/.test(command)) return `${command.match(/node --test(?:\s+--[\w-]+(?:=\S+)?)*/)[0]} {dateien}`;
  if (/^(?:npx )?vitest\b[^&|;]*$/.test(command)) return 'npx vitest run {dateien}'; if (/^(?:npx )?jest\b[^&|;]*$/.test(command)) return 'npx jest {dateien}';
  return /^(?:python3? -m )?pytest\b[^&|;]*$/.test(command) ? `${command.match(/^(?:python3? -m )?pytest/)[0]} {dateien}` : null;
}
const NET_TEXT = /ENOTFOUND|EAI_AGAIN|ENETUNREACH|ENETDOWN|ECONNRESET|ETIMEDOUT|fetch failed|connection error|unable to connect|stream disconnected|error sending request|network (?:error|is unreachable)|routing discovery failed/i;
/** Ist das Internet da? Fragt nur an, ob Claude, ChatGPT oder GitHub die Tür öffnen, und schickt nichts hin. */
export async function online(hosts = ['api.anthropic.com', 'chatgpt.com', 'github.com'], port = 443, wait = 6000) {
  const knock = host => new Promise((yes, no) => { const s = net.connect({host, port}), end = f => { clearTimeout(timer); s.destroy(); f(); }, timer = setTimeout(() => end(no), wait); s.once('connect', () => end(yes)); s.once('error', () => end(no)); });
  return Promise.any(hosts.map(knock)).then(() => true, () => false);
}
export async function sizeOf(folder) {
  let n = 0; for (const e of await readdir(folder, {withFileTypes: true}).catch(() => [])) { const file = path.join(folder, e.name); n += e.isDirectory() ? await sizeOf(file) : (await lstat(file).catch(() => ({size: 0}))).size; } return n;
}
export const care = {
  /** Testdateien, die geändert wurden oder eine geänderte Datei beim Namen nennen. */
  async nearTests(task) {
    const lines = async args => (await repo.git(task.worktree, args)).split('\n').filter(Boolean), changed = await lines(['diff', '--name-only', '--diff-filter=d', `${task.base}..HEAD`]); if (!changed.length || changed.length > 40) return [];
    const tests = (await lines(['ls-files'])).filter(f => TEST_FILE.test(f) && SAFE.test(f)).slice(0, 1500), names = changed.filter(f => !tests.includes(f)).map(f => path.posix.basename(f).replace(/\.[^.]+$/, '')).filter(n => n.length > 1 && n !== 'index'), out = new Set(tests.filter(f => changed.includes(f)));
    if (names.length) { const near = new RegExp(`[/'"\`. ](?:${names.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?:\\.[\\w]+)?['"\`\\s]`); for (const f of tests) if (!out.has(f) && near.test(await readFile(path.join(task.worktree, f), 'utf8').catch(() => ''))) out.add(f); }
    return out.size > 20 || out.size === tests.length ? [] : [...out];
  },
  async quickTest(task, project, signal) {
    let command = project.testSome; if (!command) { let full = project.test; if (/^npm (?:run )?test$/.test(full.trim())) full = await readFile(path.join(task.worktree, 'package.json'), 'utf8').then(t => JSON.parse(t).scripts?.test ?? '', () => ''); command = someTests(full); }
    if (!command?.includes('{dateien}')) return null; const files = await this.nearTests(task).catch(() => []); if (!files.length) return null;
    this.log('info', `Zuerst ${files.length === 1 ? 'der betroffene Test' : `${files.length} betroffene Tests`}`, task); const line = command.replaceAll('{dateien}', files.join(' ')), result = await this.shell(line, task, signal, {}, 10 * 60_000); return {...result, line, files};
  },

  /** Gleiche Sperrdatei, gleiche Pakete: einmal laden, danach kopieren. Gemerkt wird, bevor eine KI etwas ändern kann. */
  async packageStore(task, project) {
    if (this.config.sharePackages === false || !INSTALL.test(project.setup ?? '')) return null; const lock = (await Promise.all(LOCKS.map(async f => await there(path.join(task.worktree, f)) ? f : null))).find(Boolean); if (!lock) return null;
    const read = f => readFile(path.join(task.worktree, f)).catch(() => ''); let pack; try { pack = JSON.parse(await read('package.json')); } catch { return null; }
    // Eigene Skripte beim Einrichten und Unterprojekte legen auch anderswo Dateien ab. Dann lieber richtig einrichten.
    if (pack.workspaces || ['preinstall', 'install', 'postinstall', 'prepare'].some(k => pack.scripts?.[k])) return null; const key = createHash('sha256').update(`${process.version} ${process.platform} ${process.arch} ${project.setup}`).update(await read(lock)).update(await read('package.json')).update(await read('.npmrc')).digest('hex').slice(0, 20);
    return {from: path.join(this.store.home, 'pakete', project.id, key), to: path.join(task.worktree, 'node_modules')};
  },
  async takePackages(task, project) {
    const s = await this.packageStore(task, project); if (!s || !await there(s.from) || await there(s.to)) return false;
    try { await cp(s.from, s.to, {recursive: true, verbatimSymlinks: true, mode: constants.COPYFILE_FICLONE}); const now = new Date(); await utimes(s.from, now, now); this.log('info', 'Pakete vom letzten Mal übernommen', task); return true; }
    catch (error) { await rm(s.to, {recursive: true, force: true}); this.log('warn', `Pakete liessen sich nicht übernehmen: ${error.message}`, task); return false; }
  },
  async keepPackages(task, project) {
    const s = await this.packageStore(task, project); if (!s || await there(s.from) || !await there(s.to) || (await this.space()).free < 5 * GB) return; const part = `${s.from}.neu`;
    try { await rm(part, {recursive: true, force: true}); await mkdir(path.dirname(part), {recursive: true}); await cp(s.to, part, {recursive: true, verbatimSymlinks: true, mode: constants.COPYFILE_FICLONE}); await rename(part, s.from); for (const old of await readdir(path.dirname(s.from))) if (old !== path.basename(s.from)) await rm(path.join(path.dirname(s.from), old), {recursive: true, force: true}); }
    catch (error) { await rm(part, {recursive: true, force: true}).catch(() => {}); this.log('warn', `Pakete liessen sich nicht merken: ${error.message}`, task); }
  },

  /** Freier Platz, höchstens alle 20 Sekunden neu gelesen. */
  async space() { if (!this.disk || Date.now() - this.disk.at > 20_000) { const s = await (this.readDisk ?? statfs)(this.store.home).catch(() => null); this.disk = {at: Date.now(), free: s ? s.bavail * s.bsize : Infinity, all: s ? s.blocks * s.bsize : null}; } return this.disk; },
  /** Steht ein Schritt still, weil kein Platz mehr da ist? Dann liest er frisch nach. */
  async diskFull() { this.disk = null; await this.space(); return Boolean(this.diskWait()); },

  /** Was eine KI ohne Netz meldet, ist oft unklar. Darum fragt RED Loop selbst nach. Drei kurze Aussetzer zählen auch, wenn das Netz schon wieder da ist. */
  async netLost(task, engine, text) {
    if (!['claude', 'codex', 'gemini'].includes(ENGINES[engine]?.kind)) return false; const now = this.now().getTime(), old = task.offline;
    if (old && now - old.since > 12 * 3_600_000) { delete task.offline; return false; }
    const up = await this.probeNet(); if (up && (!NET_TEXT.test(text ?? '') || old?.blips >= 3)) { delete task.offline; return false; }
    task.offline = {since: old?.since ?? now, n: (old?.n ?? 0) + 1, blips: (old?.blips ?? 0) + (up ? 1 : 0)}; return true;
  },
  netWait() { return {status: 'limit', resumeAt: this.now().getTime() + 5 * 60_000, error: 'Kein Internet'}; },
  diskWait() { return this.disk?.free < GB ? 'Zu wenig Speicherplatz auf diesem Rechner' : null; },
  async watchDisk() {
    const {free} = await this.space(), level = free < GB ? 2 : free < 5 * GB ? 1 : 0, text = `${(free / GB).toFixed(1).replace('.', ',')} GB frei`;
    if (level > (this.diskLevel ?? 0)) { this.log(level > 1 ? 'error' : 'warn', `Speicher fast voll: ${text}`); await this.notify(level > 1 ? `Speicher voll: nur noch ${text}. Neue Aufträge warten. Unter Einstellungen kannst du aufräumen.` : `Speicher wird knapp: ${text}. Unter Einstellungen kannst du aufräumen.`); } this.diskLevel = level;
  },
  /** Was sich ohne Verlust löschen lässt. Nie dabei: offene Arbeit und alles, was auf Freigabe wartet. */
  async clutter() {
    const {home} = this.store, known = new Map(this.state.tasks.map(t => [t.id, t])), items = [], add = async (group, folder, label) => items.push({group, folder, label, size: await sizeOf(folder)}), names = async f => (await readdir(path.join(home, f), {withFileTypes: true}).catch(() => [])).filter(e => e.isDirectory()).map(e => e.name);
    for (const id of await names('worktrees')) { const t = known.get(id), folder = path.join(home, 'worktrees', id); if (/^[0-9a-f]{10}$/.test(id) && (!t || (['fertig', 'ausgelassen'].includes(t.status) && !this.running.has(id) && t.worktree !== folder))) await add('Arbeitsordner ohne Auftrag', folder, t?.title ?? id); }
    for (const place of ['shots', 'entwuerfe', 'ergebnisse', 'gespraeche']) for (const id of await names(place)) if (/^[0-9a-f]{10}$/.test(id) && !known.has(id)) await add('Bilder und Dateien gelöschter Aufträge', path.join(home, place, id), id);
    for (const id of await names('pakete')) if (/^[0-9a-f]{8}$/.test(id)) await add('Gemerkte Pakete', path.join(home, 'pakete', id), this.state.projects.find(p => p.id === id)?.name ?? 'Entferntes Projekt');
    return items;
  },
  async clutterView() { const items = await this.clutter(), groups = {}; for (const x of items) { const g = groups[x.group] ??= {n: 0, size: 0}; g.n++; g.size += x.size; } const {free} = await this.space(); return {free: Number.isFinite(free) ? free : null, days: this.diskDays(), size: items.reduce((n, x) => n + x.size, 0), groups: Object.entries(groups).map(([label, g]) => ({label, ...g}))}; },
  async tidy() {
    if (this.busy || this.running.size) throw new Error('Zuerst die laufenden Aufträge fertig machen lassen'); const items = await this.clutter(); let size = 0;
    for (const x of items) { if (x.group === 'Arbeitsordner ohne Auftrag') for (const p of this.state.projects) await run('git', ['worktree', 'unlock', x.folder], {cwd: p.path, timeout: 10_000}); await rm(x.folder, {recursive: true, force: true, maxRetries: 5, retryDelay: 200}).then(() => { size += x.size; }, error => this.log('warn', `${x.label}: ${error.message}`)); }
    for (const p of this.state.projects) await run('git', ['worktree', 'prune'], {cwd: p.path, timeout: 30_000}); this.disk = null; this.log('done', `Aufgeräumt: ${Math.round(size / 2 ** 20)} MB frei gemacht`); return {n: items.length, size};
  },
  /** Gemerkte Pakete, die 30 Tage niemand brauchte. */
  async dropOldPackages() { const root = path.join(this.store.home, 'pakete'); for (const p of await readdir(root).catch(() => [])) for (const k of await readdir(path.join(root, p)).catch(() => [])) { const s = await stat(path.join(root, p, k)).catch(() => null); if (s && Date.now() - s.mtimeMs > 30 * DAY) await rm(path.join(root, p, k), {recursive: true, force: true}); } },

  /** Jeder Start wird gemessen. So fällt auf, wenn ein Update RED Loop langsamer macht. */
  noteStart(ms, version) { const s = this.store.stats; (s.starts ??= []).push({at: Date.now(), ms: Math.round(ms), version}); s.starts.splice(0, s.starts.length - 60); this.store.saveStats().catch(() => {}); const {slower, now, before} = this.startSpeed(); if (slower) this.log('warn', `RED Loop startet seit dem Update langsamer: ${now} statt ${before} ms`); },
  startSpeed() {
    const all = this.store.stats.starts ?? [], last = all.at(-1); if (!last) return {now: null}; const mid = xs => xs.length ? xs.map(x => x.ms).sort((a, b) => a - b)[Math.floor(xs.length / 2)] : null, now = mid(all.filter(x => x.version === last.version).slice(-7)), older = all.filter(x => x.version !== last.version).slice(-7), before = mid(older);
    return {now, before, slower: older.length >= 3 && now > before * 1.5 && now - before > 300};
  },
  /** Zum Weitergeben gedacht: keine Namen, Pfade, Adressen, Texte oder Schlüssel. */
  async problemReport(version) {
    const plain = text => this.hide(String(text)), problems = this.logs.filter(l => ['error', 'warn'].includes(l.level)).slice(-25), count = {}; for (const t of this.state.tasks) count[t.status] = (count[t.status] ?? 0) + 1; const {free} = await this.space(), c = this.config;
    return ['RED Loop Fehlerbericht', '', `Stand: ${version}`, `System: ${process.platform} ${os.release()} ${process.arch}, Node ${process.version}, ${Math.round(os.totalmem() / GB)} GB RAM, ${Number.isFinite(free) ? `${Math.round(free / GB)} GB frei` : 'Speicher unbekannt'}`, `KIs: ${Object.entries(this.engines).map(([id, e]) => `${ENGINES[id].label} ${e.ready ? 'bereit' : 'nicht bereit'}`).join(', ')}`, `Projekte: ${this.state.projects.length}, Aufträge: ${Object.entries(count).map(([k, n]) => `${n} ${k}`).join(', ') || 'keine'}`, `Eingestellt: Sandbox ${c.sandbox ? 'ein' : 'aus'}, Internet ${c.net.mode}, gleichzeitig ${c.parallel}, Nacht ${c.night.enabled ? 'ein' : 'aus'}, lokale KI ${c.local.enabled ? 'ein' : 'aus'}`, `Start: ${this.startSpeed().now ?? '?'} ms`, '', 'Letzte Meldungen:', ...(problems.length ? problems.map(l => `${new Date(l.at).toLocaleString('de-CH')} ${l.level === 'error' ? 'Fehler' : 'Warnung'}: ${plain(l.text).slice(0, 300)}`) : ['keine'])].join('\n');
  },
  hide(text) {
    const {projects} = this.state, words = [...projects.flatMap(p => [p.path, p.name]), ...this.state.tasks.map(t => t.title), this.config.remoteHost, this.config.away?.host, this.away?.host, os.hostname(), os.userInfo().username].filter(w => w && w.length > 2).sort((a, b) => b.length - a.length);
    text = text.replaceAll(os.homedir(), '~'); for (const w of words) text = text.replaceAll(w, '[…]');
    return text.replace(/\bhttps?:\/\/\S+/g, '[Adresse]').replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[E-Mail]').replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '[IP]').replace(/(?:[A-Za-z]:)?[\\/][^\s:'"]*[\\/][^\s:'"]+/g, '[Pfad]').replace(/\b(?=[\w-]*\d)(?=[\w-]*[A-Za-z])[\w-]{20,}\b/g, '[Schlüssel]').replace(/«[^»]*»/g, '«…»');
  },
};
