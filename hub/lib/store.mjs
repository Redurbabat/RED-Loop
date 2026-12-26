import {mkdir, readFile, readdir, rename, rm, writeFile, chmod} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {homedir} from 'node:os';
import path from 'node:path';
import {ROLES} from './roles.mjs';

export const expandHome = value => value?.startsWith('~/') ? path.join(homedir(), value.slice(2)) : value;

const defaults = () => ({
  token: randomBytes(32).toString('hex'),
  telegram: {botToken: '', chatId: ''},
  night: {enabled: true, start: '22:00', end: '06:00', importIssues: false},
  roles: Object.fromEntries(Object.entries(ROLES).map(([id, r]) => [id, r.engine])),
  claudeProDir: '~/.claude-pro', ollamaModel: '', maxFixes: 3, remoteHost: '',
  parallel: 2, fallback: false, autoSkills: true, sandbox: false, skillFolders: [], apps: [], reposDir: '~/Developer', mcp: {enabled: false, write: false, token: ''}, homeServer: {url: '', token: ''}, local: {enabled: false, projects: null, auto: false, open: 3}, desktop: true, weekly: {enabled: true, day: 0, time: '18:00'},
});

async function readJson(file, fallback) {
  try { return JSON.parse(await readFile(file, 'utf8')); }
  catch (error) {
    if (error.code === 'ENOENT') return fallback;
    // Eine kaputte Datei nie still überschreiben: darin stehen Aufträge und Zugänge.
    throw new Error(`${file} ist nicht lesbar (${error.message}). Bitte prüfen oder umbenennen.`);
  }
}

export async function openStore(home) {
  await mkdir(home, {recursive: true, mode: 0o700});
  await chmod(home, 0o700);
  const files = {config: path.join(home, 'config.json'), state: path.join(home, 'state.json'), stats: path.join(home, 'stats.json'), board: path.join(home, 'board.json'), local: path.join(home, 'local.json')};
  const base = defaults(), saved = await readJson(files.config, {});
  const config = {...base, ...saved, telegram: {...base.telegram, ...saved.telegram}, night: {...base.night, ...saved.night}, weekly: {...base.weekly, ...saved.weekly}, roles: {...base.roles, ...saved.roles}, mcp: {...base.mcp, ...saved.mcp}, homeServer: {...base.homeServer, ...saved.homeServer}, local: {...base.local, ...saved.local}};
  const state = await readJson(files.state, {projects: [], tasks: [], paused: false}), stats = {steps: [], ends: [], system: [], ...await readJson(files.stats, {})};
  const board = {rev: 0, nodes: [], edges: [], saved: [], ...await readJson(files.board, {})}, local = await readJson(files.local, {});
  let chain = Promise.resolve();
  const write = (file, value) => {
    const text = JSON.stringify(value, null, 1);
    const run = async () => { await writeFile(`${file}.tmp`, text, {mode: 0o600}); await rename(`${file}.tmp`, file); };
    return chain = chain.then(run, run);
  };
  const store = {home, config, state, stats, board, local, saveBoard: () => write(files.board, board), saveLocal: () => write(files.local, local), saveStats: () => write(files.stats, stats), saveConfig: () => write(files.config, config), saveState: () => write(files.state, state)};
  const vault = path.join(home, 'backups'), day = /^\d{4}-\d\d-\d\d(-vorher)?$/;
  store.listBackups = async () => (await readdir(vault).catch(() => [])).filter(n => day.test(n)).sort().reverse();
  /** Eine Kopie pro Tag, die letzten 14 bleiben. Sie liegt auf demselben Rechner und schützt nicht vor einem Defekt. */
  store.backup = async name => {
    if (!day.test(name)) throw new Error('Unbekannte Sicherung');
    const folder = path.join(vault, name), part = `${folder}.tmp`; await chain.catch(() => {});
    await rm(part, {recursive: true, force: true}); await mkdir(part, {recursive: true, mode: 0o700});
    for (const [key, value] of Object.entries({config, state, stats, board})) await writeFile(path.join(part, `${key}.json`), JSON.stringify(value), {mode: 0o600});
    await rm(folder, {recursive: true, force: true}); await rename(part, folder);
    for (const old of (await store.listBackups()).filter(n => !n.endsWith('-vorher')).slice(14)) await rm(path.join(vault, old), {recursive: true, force: true});
  };
  store.readBackup = async name => {
    if (!day.test(name)) throw new Error('Unbekannte Sicherung');
    const read = async key => JSON.parse(await readFile(path.join(vault, name, `${key}.json`), 'utf8'));
    return {config: await read('config'), state: await read('state'), stats: await read('stats'), board: await read('board').catch(error => { if (error.code === 'ENOENT') return null; throw error; })};
  };
  await store.saveConfig();
  return store;
}
