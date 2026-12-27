import {homedir} from 'node:os';
import {writeFile} from 'node:fs/promises';
import path from 'node:path';
import {run} from './exec.mjs';
import {findProgram, isWin, launch, powershell, shellFile} from './windows.mjs';

const isMac = process.platform === 'darwin', winget = id => ['winget', ['install', '--id', id, '-e', '--silent', '--accept-source-agreements', '--accept-package-agreements', '--disable-interactivity']];
/** Nur diese festen Befehle lassen sich per Klick starten. Aus dem Browser kommt nie ein Befehl, nur sein Name. */
export const INSTALL = {
  git: {label: 'Git', get: () => isWin ? winget('Git.Git') : isMac ? ['xcode-select', ['--install']] : null, note: isMac ? 'Auf dem Mac öffnet sich ein Fenster von Apple. Dort auf Installieren drücken.' : null},
  claude: {label: 'Claude Code', get: () => ['npm', ['install', '-g', '@anthropic-ai/claude-code']]},
  codex: {label: 'Codex', get: () => ['npm', ['install', '-g', '@openai/codex']]},
  ollama: {label: 'Ollama', get: () => isWin ? winget('Ollama.Ollama') : isMac ? ['brew', ['install', '--cask', 'ollama']] : null},
  gh: {label: 'GitHub CLI', get: () => isWin ? winget('GitHub.cli') : isMac ? ['brew', ['install', 'gh']] : null},
  cloudflared: {label: 'Cloudflare Tunnel', get: () => isWin ? winget('Cloudflare.cloudflared') : isMac ? ['brew', ['install', 'cloudflared']] : null},
  model: {label: 'Modell für Ollama', get: hub => ['ollama', ['pull', hub.benchView().tip.model]]},
};
/** Anmeldungen brauchen ein echtes Fenster, darin öffnet das Programm selbst den Browser. */
export const LOGIN = {
  'claude-max': {label: 'Claude Max', args: ['claude', 'auth', 'login']}, codex: {label: 'Codex', args: ['codex', 'login']}, gh: {label: 'GitHub', args: ['gh', 'auth', 'login', '--web', '--hostname', 'github.com', '--git-protocol', 'https']},
  'claude-pro': {label: 'Claude Pro', args: ['claude', 'auth', 'login'], pro: true},
};
/** Ein frisch installiertes Programm steht erst in einem neuen PATH. Unter Windows liest RED Loop ihn neu ein. */
export async function refreshPath() {
  if (!isWin) return; const r = await run(...powershell(`[Console]::Out.Write([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User'))))`), {timeout: 30_000}); if (r.code !== 0) return;
  const have = new Set((process.env.PATH ?? '').split(';').map(x => x.toLowerCase())), more = Buffer.from(r.out.trim(), 'base64').toString().split(';').filter(x => x && !have.has(x.toLowerCase())); if (more.length) process.env.PATH = `${process.env.PATH};${more.join(';')}`;
}
const can = command => isWin ? Boolean(findProgram(command)) : true, clean = text => text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/[\b\r]/g, '\n').split('\n').map(l => l.trim()).filter(l => l.length > 2 && !/^[\s█▒░|/\\-]+$/.test(l));

export const setup = {
  setupView() { return this.fixing ?? null; },
  canInstall: id => { const x = INSTALL[id]?.get({benchView: () => ({tip: {model: ''}})}); return Boolean(x) && (isWin || isMac || ['npm', 'ollama'].includes(x[0])); },
  /** Installiert ein Programm. Läuft im Hintergrund, der Stand kommt über setupView. */
  startInstall(id, exec = run) {
    if (!Object.hasOwn(INSTALL, id)) throw new Error('Das lässt sich nicht installieren'); if (this.fixing?.running) throw new Error(`${this.fixing.label} wird gerade installiert`);
    const {label, get, note} = INSTALL[id], wanted = get(this); if (!wanted) throw new Error('Auf diesem System bitte von Hand installieren'); const [command, args] = wanted;
    if (!can(command)) throw new Error(command === 'winget' ? 'Dafür fehlt der App-Installer von Windows. Er ist kostenlos im Microsoft Store' : `Dafür fehlt ${command}`);
    const stop = new AbortController(), state = this.fixing = {id, label, running: true, line: 'Wird gestartet', note: note ?? null, error: null}; this.stopInstall = () => stop.abort(); this.protocol(`${label} wird installiert`);
    this.installed = (async () => {
      const r = await exec(command, args, {timeout: 40 * 60_000, signal: stop.signal, cwd: homedir(), env: {...process.env, NO_COLOR: '1', HOMEBREW_NO_AUTO_UPDATE: '1'}, onLine: l => { const [last] = clean(l).slice(-1); if (last) { state.line = last.slice(0, 160); this.emit('change'); } }});
      if (r.reason === 'stopped') throw new Error('Abgebrochen');
      if (r.reason === 'start') throw new Error(command === 'brew' ? 'Dafür braucht es Homebrew von brew.sh, oder du lädst das Programm von Hand' : `${command} ist nicht installiert`);
      if (r.code !== 0 && !/already installed|bereits installiert|No available upgrade|0x8A15002B/i.test(r.out)) throw new Error(/EACCES|permission denied/i.test(r.out) ? `Keine Berechtigung. Im Terminal ausführen: sudo ${[command, ...args].join(' ')}` : clean(r.out).slice(-2).join(' ').slice(0, 300) || `Beendet mit Code ${r.code}`);
      await refreshPath(); await this.refreshEngines(); state.line = note ? 'Gestartet' : 'Fertig'; this.log('done', `${label}: ${state.line}`);
    })().catch(error => { state.error = error.message; this.log('warn', `${label}: ${error.message}`); }).finally(() => { state.running = false; this.emit('change'); });
  },
  /** Öffnet ein Terminal-Fenster mit der Anmeldung. */
  async openLogin(id, exec = run) {
    if (!Object.hasOwn(LOGIN, id)) throw new Error('Unbekannte Anmeldung'); const {args, pro, label} = LOGIN[id], folder = path.join(homedir(), '.claude-pro');
    if (isWin) {
      const start = launch(args[0], args.slice(1)); if (!start) throw new Error(`${label} ist noch nicht installiert`);
      const r = await exec(...powershell(`if ($env:RED_LOOP_PRO) { $env:CLAUDE_CONFIG_DIR = $env:RED_LOOP_PRO }; Start-Process -FilePath $env:ComSpec -ArgumentList '/k', $env:RED_LOOP_LOGIN -WorkingDirectory $HOME`), {env: {...process.env, RED_LOOP_LOGIN: args.join(' '), ...(pro ? {RED_LOOP_PRO: folder} : {})}, timeout: 30_000}); if (r.code !== 0) throw new Error('Das Fenster liess sich nicht öffnen');
    } else if (isMac) {
      const file = path.join(this.store.home, `anmelden-${id}.command`); await writeFile(file, `#!/bin/zsh -l\nclear\n${pro ? 'export CLAUDE_CONFIG_DIR="$HOME/.claude-pro"\n' : ''}${args.join(' ')}\necho\necho "Fertig. Du kannst dieses Fenster schliessen."\n`, {mode: 0o700});
      if ((await exec('open', [file])).code !== 0) throw new Error('Das Fenster liess sich nicht öffnen');
    } else throw new Error(`Bitte im Terminal ausführen: ${args.join(' ')}`);
  },
  /** Name und Adresse für Git. Sie stehen später in jedem gespeicherten Stand. */
  async nameGit(name, mail) {
    name = String(name ?? '').trim(); mail = String(mail ?? '').trim(); if (!name || name.length > 100 || /[<>\n\0]/.test(name)) throw new Error('Bitte einen Namen eingeben'); if (!/^[^\s@<>]+@[^\s@<>]+$/.test(mail) || mail.length > 200) throw new Error('Bitte eine gültige E-Mail-Adresse eingeben');
    for (const [k, v] of [['user.name', name], ['user.email', mail]]) { const r = await run('git', ['config', '--global', k, v]); if (r.code !== 0) throw new Error('Git nimmt den Namen nicht an'); }
  },
};
export const gitShell = () => !isWin || Boolean(shellFile());
