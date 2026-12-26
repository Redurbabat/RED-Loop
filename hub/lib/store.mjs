import {openBoards} from './board.mjs';
import {link, mkdir, readFile, readdir, rm, writeFile, chmod} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {homedir} from 'node:os';
import path from 'node:path';
import {ROLES} from './roles.mjs';
import {keychainFor, openConfig, sealConfig} from './vault.mjs';
import {isWin, moveFile} from './windows.mjs';

export const expandHome = value => /^~[\\/]/.test(value ?? '') ? path.join(homedir(), value.slice(2)) : value;

const defaults = () => ({
  token: randomBytes(32).toString('hex'),
  telegram: {botToken: '', chatId: ''},
  night: {enabled: true, start: '22:00', end: '06:00', importIssues: false},
  roles: Object.fromEntries(Object.entries(ROLES).map(([id, r]) => [id, r.engine])),
  claudeProDir: '~/.claude-pro', ollamaModel: '', maxFixes: 3, remoteHost: '',
  parallel: 2, fallback: false, autoSkills: true, ownRoles: [], partner: null, tray: true, monthly: true, paintUrl: '', apple: null, sandbox: false, skillFolders: [], apps: [], reposDir: '~/Developer', mcp: {enabled: false, write: false, token: ''}, homeServer: {url: '', token: ''}, local: {enabled: false, projects: null, auto: false, open: 3}, net: {mode: 'offen', hosts: []}, questions: true, autoSplit: true, keychain: false, passkeys: [], backupKey: '', homeBackup: false, shortcutKey: '', push: {publicKey: '', privateKey: '', devices: []}, desktop: true, weekly: {enabled: true, day: 0, time: '18:00'},
});

async function readJson(file, fallback) {
  try { return JSON.parse(await readFile(file, 'utf8')); }
  catch (error) {
    if (error.code === 'ENOENT') return fallback;
    // Eine kaputte Datei nie still überschreiben: darin stehen Aufträge und Zugänge.
    throw new Error(`${file} ist nicht lesbar (${error.message}). Bitte prüfen oder umbenennen.`);
  }
}

let parts = 0;
export async function openStore(home, {ring = keychainFor(home)} = {}) {
  await mkdir(home, {recursive: true, mode: 0o700});
  await chmod(home, 0o700);
  const files = {config: path.join(home, 'config.json'), state: path.join(home, 'state.json'), stats: path.join(home, 'stats.json'), board: path.join(home, 'board.json'), local: path.join(home, 'local.json')};
  const base = defaults(), raw = await readJson(files.config, {}); let key = null;
  if (raw.vault) { key = await ring.read(); if (!key) throw new Error(isWin ? 'Windows gibt den Schlüssel von RED Loop nicht frei. Er gehört zu dem Konto und Rechner, wo er angelegt wurde.' : 'Der Mac-Schlüsselbund gibt den Schlüssel von RED Loop nicht frei. Bitte am Mac anmelden, den Zugriff erlauben und neu starten.'); }
  const saved = openConfig(raw, key);
  const config = {...base, ...saved, telegram: {...base.telegram, ...saved.telegram}, night: {...base.night, ...saved.night}, weekly: {...base.weekly, ...saved.weekly}, roles: {...base.roles, ...saved.roles}, mcp: {...base.mcp, ...saved.mcp}, homeServer: {...base.homeServer, ...saved.homeServer}, local: {...base.local, ...saved.local}, net: {...base.net, ...saved.net}, push: {...base.push, ...saved.push}};
  const state = await readJson(files.state, {projects: [], tasks: [], paused: false}), stats = {steps: [], ends: [], system: [], marks: [], usage: [], ...await readJson(files.stats, {})};
  const board = openBoards(await readJson(files.board, {})), local = await readJson(files.local, {});
  let chain = Promise.resolve(); const sealed = () => key ? sealConfig(config, key) : config;
  const write = (file, value) => {
    const text = JSON.stringify(value, null, 1);
    const run = async () => { const part = `${file}.${process.pid}.${++parts}.tmp`; await writeFile(part, text, {mode: 0o600}); try { await moveFile(part, file); } catch (error) { await rm(part, {force: true}); throw error; } };
    return chain = chain.then(run, run);
  };
  const store = {home, config, state, stats, board, local, saveBoard: () => write(files.board, board), saveLocal: () => write(files.local, local), saveStats: () => write(files.stats, stats), saveConfig: () => write(files.config, sealed()), saveState: () => write(files.state, state)};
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
