import {mkdir, readFile, rename, writeFile, chmod} from 'node:fs/promises';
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
  const files = {config: path.join(home, 'config.json'), state: path.join(home, 'state.json'), stats: path.join(home, 'stats.json')};
  const base = defaults(), saved = await readJson(files.config, {});
  const config = {...base, ...saved, telegram: {...base.telegram, ...saved.telegram}, night: {...base.night, ...saved.night}, roles: {...base.roles, ...saved.roles}};
  const state = await readJson(files.state, {projects: [], tasks: [], paused: false}), stats = {steps: [], ends: [], system: [], ...await readJson(files.stats, {})};
  let chain = Promise.resolve();
  const write = (file, value) => {
    const text = JSON.stringify(value, null, 1);
    const run = async () => { await writeFile(`${file}.tmp`, text, {mode: 0o600}); await rename(`${file}.tmp`, file); };
    return chain = chain.then(run, run);
  };
  const store = {home, config, state, stats, saveStats: () => write(files.stats, stats), saveConfig: () => write(files.config, config), saveState: () => write(files.state, state)};
  await store.saveConfig();
  return store;
}
