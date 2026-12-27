import {openBoards} from './board.mjs';
import {existsSync} from 'node:fs';
import {link, mkdir, readFile, readdir, rename, rm, writeFile, chmod} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {homedir} from 'node:os';
import path from 'node:path';
import {KINDS, ROLES} from './roles.mjs';
import {keychainFor, openConfig, sealConfig} from './vault.mjs';
import {isWin, moveFile} from './windows.mjs';

export const expandHome = value => /^~[\\/]/.test(value ?? '') ? path.join(homedir(), value.slice(2)) : value;

const defaults = () => ({
  token: randomBytes(32).toString('hex'),
  telegram: {botToken: '', chatId: ''},
  night: {enabled: true, start: '22:00', end: '06:00', importIssues: false},
  roles: Object.fromEntries(Object.entries(ROLES).map(([id, r]) => [id, r.engine])),
  claudeProDir: '~/.claude-pro', ollamaModel: '', maxFixes: 3, remoteHost: '',
  parallel: 2, sharePackages: true, archiveDays: 30, shotDays: 0, selfTest: true, quiet: {enabled: false, start: '22:00', end: '07:00'}, fallback: false, autoSkills: true, ownRoles: [], partner: null, tray: true, monthly: true, paintUrl: '', apple: null, sandbox: false, skillFolders: [], extensions: {}, apps: [], reposDir: '~/Developer', mcp: {enabled: false, write: false, token: ''}, homeServer: {url: '', token: ''}, server: {host: ''}, house: null, notes: {read: false, write: false, status: true, results: true, morning: true, list: {page: '', project: ''}}, local: {enabled: false, projects: null, auto: false, open: 3}, net: {mode: 'offen', hosts: []}, questions: true, autoSplit: true, keychain: false, passkeys: [], backupKey: '', homeBackup: false, shortcutKey: '', push: {publicKey: '', privateKey: '', devices: []}, desktop: true, weekly: {enabled: true, day: 0, time: '18:00'},
});

async function readJson(file, fallback) {
  try { return JSON.parse(await readFile(file, 'utf8')); }
  catch (error) {
    if (error.code === 'ENOENT') return fallback;
    // Eine kaputte Datei nie still überschreiben: darin stehen Aufträge und Zugänge.
    throw new Error(`${file} ist nicht lesbar (${error.message}). Bitte prüfen oder umbenennen.`);
  }
}

/** Kaputte Datei (zum Beispiel nach einem Stromausfall): beiseitelegen, nie löschen, und den letzten guten Stand aus den täglichen Sicherungen nehmen. */
async function readOrHeal(home, name, fallback, healed) {
  const file = path.join(home, `${name}.json`); let error; try { return await readJson(file, fallback); } catch (e) { error = e; }
  if (!/nicht lesbar/.test(error.message) || !(await readFile(file, 'utf8').then(() => true, () => false))) throw error; // nur bei kaputtem Inhalt, nicht bei fehlenden Rechten
  const vault = path.join(home, 'backups'), days = (await readdir(vault).catch(() => [])).filter(n => /^\d{4}-\d\d-\d\d$/.test(n)).sort().reverse(); let good = null, day = null;
  for (const d of days) { good = await readJson(path.join(vault, d, `${name}.json`), null).catch(() => null); if (good && typeof good === 'object') { day = d; break; } }
  if (!good && ['config', 'state'].includes(name)) throw error;
  const aside = `${file}.kaputt-${new Date().toISOString().slice(0, 19).replace(/\D/g, '')}`; await rename(file, aside); if (good) await writeFile(file, JSON.stringify(good), {mode: 0o600});
  healed.push(`${name}.json war kaputt. ${good ? `Der Stand vom ${day} ist zurückgeholt` : 'Dieser Teil beginnt leer'}. Die kaputte Datei liegt daneben: ${path.basename(aside)}`); return good ?? fallback;
}
/** Einzelne unlesbare Aufträge dürfen nicht das ganze Programm aufhalten. */
async function sortOut(home, state, healed) {
  for (const key of ['projects', 'tasks']) if (!Array.isArray(state[key])) state[key] = [];
  const fine = t => t && typeof t.id === 'string' && typeof t.text === 'string' && typeof t.title === 'string' && Object.hasOwn(KINDS, t.kind ?? '') && Array.isArray(t.steps) && typeof t.status === 'string' && t.out && typeof t.out === 'object', bad = state.tasks.filter(t => !fine(t)); if (bad.length) { const name = `aussortiert-${Date.now()}.json`; await writeFile(path.join(home, name), JSON.stringify(bad, null, 1), {mode: 0o600}); state.tasks = state.tasks.filter(fine); healed.push(`${bad.length} ${bad.length === 1 ? 'unlesbarer Auftrag liegt' : 'unlesbare Aufträge liegen'} jetzt in ${name}`); }
  for (const t of state.tasks) for (const key of ['notes', 'feedback', 'skipped']) if (!Array.isArray(t[key])) t[key] = [];
}

let parts = 0;
export async function openStore(home, {ring = keychainFor(home)} = {}) {
  await mkdir(home, {recursive: true, mode: 0o700});
  await chmod(home, 0o700);
  const files = {config: path.join(home, 'config.json'), state: path.join(home, 'state.json'), stats: path.join(home, 'stats.json'), board: path.join(home, 'board.json'), local: path.join(home, 'local.json')};
  const base = defaults(), healed = [], raw = await readOrHeal(home, 'config', {}, healed); let key = null;
  if (raw.vault) { key = await ring.read(); if (!key) throw new Error(isWin ? 'Windows gibt den Schlüssel von RED Loop nicht frei. Er gehört zu dem Konto und Rechner, wo er angelegt wurde.' : 'Der Mac-Schlüsselbund gibt den Schlüssel von RED Loop nicht frei. Bitte am Mac anmelden, den Zugriff erlauben und neu starten.'); }
  const saved = openConfig(raw, key);
  const config = {...base, ...saved, telegram: {...base.telegram, ...saved.telegram}, night: {...base.night, ...saved.night}, quiet: {...base.quiet, ...saved.quiet}, weekly: {...base.weekly, ...saved.weekly}, roles: {...base.roles, ...saved.roles}, mcp: {...base.mcp, ...saved.mcp}, homeServer: {...base.homeServer, ...saved.homeServer}, notes: {...base.notes, ...saved.notes}, local: {...base.local, ...saved.local}, net: {...base.net, ...saved.net}, push: {...base.push, ...saved.push}};
  const state = await readOrHeal(home, 'state', {projects: [], tasks: [], paused: false}, healed), stats = {steps: [], ends: [], system: [], marks: [], usage: [], ...await readOrHeal(home, 'stats', {}, healed)};
  if (healed.some(x => x.startsWith('state'))) { state.paused = true; for (const t of state.tasks) if (t.worktree && !existsSync(t.worktree)) Object.assign(t, {worktree: null, step: 0, steps: [...KINDS[t.kind].steps], commit: null, tested: null, status: 'fehler', error: 'Der Arbeitsordner fehlt. «Nochmals versuchen» beginnt von vorne'}); }
  await sortOut(home, state, healed);
  const board = openBoards(await readOrHeal(home, 'board', {}, healed)), local = await readOrHeal(home, 'local', {}, healed);
  let chain = Promise.resolve(); const sealed = () => key ? sealConfig(config, key) : config;
  // Wartet für diese Datei schon ein Schreiben, genügt es: Es nimmt den Stand von dann, also den neuesten.
  const queued = new Map();
  const write = (file, read) => {
    if (queued.has(file)) return queued.get(file);
    const run = async () => { queued.delete(file); const text = JSON.stringify(read(), null, 1), part = `${file}.${process.pid}.${++parts}.tmp`; await writeFile(part, text, {mode: 0o600, flush: true}); try { await moveFile(part, file); } catch (error) { await rm(part, {force: true}); throw error; } };
    chain = chain.then(run, run); queued.set(file, chain); return chain;
  };
  const store = {home, healed, config, state, stats, board, local, saveBoard: () => write(files.board, () => board), saveLocal: () => write(files.local, () => local), saveStats: () => write(files.stats, () => stats), saveConfig: () => write(files.config, sealed), saveState: () => write(files.state, () => state)};
  const vault = path.join(home, 'backups'), day = /^\d{4}-\d\d-\d\d(-vorher|-redhome)?$/;
  store.listBackups = async () => (await readdir(vault).catch(() => [])).filter(n => day.test(n)).sort().reverse();
  /** Eine Kopie pro Tag, die letzten 14 bleiben. Sie liegt auf demselben Rechner und schützt nicht vor einem Defekt. */
  store.backup = async name => {
    if (!day.test(name)) throw new Error('Unbekannte Sicherung');
    const folder = path.join(vault, name), part = `${folder}.tmp`; await chain.catch(() => {});
    await rm(part, {recursive: true, force: true}); await mkdir(part, {recursive: true, mode: 0o700});
    for (const [key, value] of Object.entries({config: sealed(), state, stats, board})) await writeFile(path.join(part, `${key}.json`), JSON.stringify(value), {mode: 0o600});
    await rm(folder, {recursive: true, force: true}); await moveFile(part, folder);
    for (const old of (await store.listBackups()).filter(n => /\d$/.test(n)).slice(14)) await rm(path.join(vault, old), {recursive: true, force: true});
  };
  store.putBackup = async (name, data) => { if (!day.test(name)) throw new Error('Unbekannte Sicherung'); const folder = path.join(vault, name); await mkdir(folder, {recursive: true, mode: 0o700}); for (const k of ['config', 'state', 'stats', 'board']) if (data[k]) await writeFile(path.join(folder, `${k}.json`), JSON.stringify(k === 'config' && key ? sealConfig(data[k], key) : data[k]), {mode: 0o600}); };
  store.readBackup = async name => {
    if (!day.test(name)) throw new Error('Unbekannte Sicherung');
    const read = async key => JSON.parse(await readFile(path.join(vault, name, `${key}.json`), 'utf8'));
    const old = await read('config'); if (old.vault && !key && !(key = await ring.read())) throw new Error('Diese Sicherung braucht den Schlüssel aus dem Schlüsselbund');
    return {config: openConfig(old, key), state: await read('state'), stats: await read('stats'), board: await read('board').catch(error => { if (error.code === 'ENOENT') return null; throw error; })};
  };
  /** Ein: erst schreiben, zurücklesen und vergleichen, dann umstellen. So geht nie ein Zugang verloren. Alte Sicherungen bleiben, wie sie sind. */
  store.useKeychain = async on => {
    if (on && !key) { const fresh = await ring.read() ?? randomBytes(32); await ring.write(fresh); const back = await ring.read(); if (!back?.equals(fresh)) throw new Error('Der Schlüsselbund gibt den Schlüssel nicht zurück. Es bleibt alles, wie es war'); key = fresh; }
    if (!on) key = null; config.keychain = on; await store.saveConfig();
  };
  // Der allererste Start: Startet gleichzeitig ein zweites RED Loop, gilt, was zuerst da war. Sonst hätten beide einen anderen Zugangsschlüssel.
  if (!raw.token) { const part = `${files.config}.${process.pid}.${++parts}.tmp`; await writeFile(part, JSON.stringify(sealed(), null, 1), {mode: 0o600}); const first = await link(part, files.config).then(() => true, error => error.code !== 'EEXIST'); await rm(part, {force: true}); if (!first && (await readJson(files.config, {})).token) return openStore(home, {ring}); }
  await store.saveConfig();
  return store;
}
