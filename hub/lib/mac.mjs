import {existsSync} from 'node:fs';
import {access, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {ENGINES} from './engines.mjs';
import {run} from './exec.mjs';
import {TOAST, isWin, openLink, powershell, shellFile, winAutostart} from './windows.mjs';

const LABEL = 'ch.red-loop.hub', isMac = process.platform === 'darwin';
const exists = file => access(file).then(() => true, () => false);
const xml = text => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

export const plistFile = (home = homedir()) => path.join(home, 'Library', 'LaunchAgents', `${LABEL}.plist`);
/** Startet RED Loop bei der Anmeldung und nach einem Absturz. Ein normales Beenden bleibt beendet. */
export function plist({node, server, home, port, env}) {
  const pair = (k, v) => `    <key>${xml(k)}</key><string>${xml(v)}</string>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key><array><string>${xml(node)}</string><string>${xml(server)}</string></array>
  <key>EnvironmentVariables</key><dict>
${[['PATH', env.PATH ?? ''], ['RED_LOOP_HOME', home], ['RED_LOOP_PORT', port], ['RED_LOOP_QUIET', '1']].map(([k, v]) => pair(k, v)).join('\n')}
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>ThrottleInterval</key><integer>30</integer>
  <key>StandardErrorPath</key><string>${xml(path.join(home, 'server.log'))}</string>
</dict></plist>
`;
}
const SERVER = fileURLToPath(new URL('../server.mjs', import.meta.url));
export const autostartOn = () => isWin ? winAutostart.on(run) : exists(plistFile());
/** Node und server.mjs, wie sie im Startskript stehen. */
export const startFiles = text => isWin ? (/^\s*& '((?:[^']|'')+)' '((?:[^']|'')+)'/m.exec(text)?.slice(1) ?? []).map(f => f.replaceAll("''", "'")) : [...text.matchAll(/<string>(\/[^<]*(?:\/node|server\.mjs))<\/string>/g)].map(m => m[1].replaceAll('&amp;', '&'));
/** Zeigt der automatische Start noch auf den alten Ort oder das alte Node, wird er beim Start still erneuert. Sonst käme nach dem nächsten Neustart nichts. */
export async function healAutostart({home, port}) {
  if ((!isWin && !isMac) || !await autostartOn()) return false; const old = await readFile(isWin ? path.join(home, 'start.ps1') : plistFile(), 'utf8').catch(() => null); if (!old) return false;
  // Nur wenn Node oder RED Loop dort nicht mehr liegt. Ein zweites RED Loop zum Ausprobieren soll den Start nicht an sich ziehen.
  const files = startFiles(old); if (!files.length || !files.some(f => !existsSync(f))) return false; await setAutostart(true, {home, port}); return true;
}
/** Öffnet das Dashboard im normalen Browser. */
export const openDashboard = async link => { if (isWin) await run(...openLink(link)); else if (isMac) await run('open', [link]); };
export async function setAutostart(on, {home, port}) {
  if (isWin) return winAutostart.set(on, {home, port, server: SERVER}, run);
  if (!isMac) throw new Error('Der automatische Start geht nur auf Mac und Windows');
  const file = plistFile(), domain = `gui/${process.getuid()}`;
  if (on) {
    await mkdir(path.dirname(file), {recursive: true});
    await writeFile(file, plist({node: process.execPath, server: SERVER, home, port, env: process.env}), {mode: 0o600});
    // Solange dieses Fenster läuft, ist der Port belegt. Danach übernimmt der automatische Start von selbst.
    const result = await run('launchctl', ['bootstrap', domain, file]);
    if (result.code !== 0 && !/already|in progress|Input\/output/i.test(result.out)) { await rm(file, {force: true}); throw new Error(`macOS lehnt ab: ${result.out.trim().slice(-200)}`); }
  } else {
    await rm(file, {force: true});
    // Nicht den eigenen Prozess beenden: er läuft bis zum Abmelden weiter.
    if (process.env.XPC_SERVICE_NAME !== LABEL) await run('launchctl', ['bootout', `${domain}/${LABEL}`]);
  }
}

/** Mitteilung oben rechts. Text geht als Argument hinein und wird nie als Skript gelesen. */
export async function notifyDesktop(text) {
  if (!isMac && !isWin) return;
  const [title, ...rest] = text.split('\n').filter(Boolean);
  if (isWin) { await run(...powershell(TOAST), {timeout: 20_000, env: {...process.env, RED_LOOP_TITLE: title.slice(0, 100), RED_LOOP_TEXT: rest.join(' ').slice(0, 200) || 'RED Loop'}}); return; }
  await run('osascript', ['-e', 'on run argv', '-e', 'display notification (item 2 of argv) with title (item 1 of argv)', '-e', 'end run', title.slice(0, 100), rest.join(' ').slice(0, 200) || 'RED Loop'], {timeout: 10_000});
}

/** Prüft alles, was RED Loop braucht. `need: false` heisst: geht auch ohne. */
export async function checkSetup({hub, telegram, projects}) {
  const {config} = hub, ok = async (command, args, options = {}) => run(command, args, {timeout: 20_000, ...options});
  const list = [], add = (label, state, note, fix = null, need = false) => list.push({label, ok: state, note, need, ...(state ? {} : {...fix, ...(fix?.install && !hub.canInstall(fix.install) ? {install: null} : {})})});
  const [git, name, mail, gh, xcode] = await Promise.all([ok('git', ['--version']), ok('git', ['config', '--global', 'user.name']), ok('git', ['config', '--global', 'user.email']), ok('gh', ['auth', 'status']), isMac ? ok('xcodebuild', ['-version']) : null, hub.refreshEngines()]);
  add('Node.js', Number(process.versions.node.split('.')[0]) >= 22, `Version ${process.versions.node}`, {fix: 'Version 22 oder neuer von nodejs.org installieren'}, true);
  add('Git', git.code === 0, git.code === 0 ? git.out.trim().replace('git version ', 'Version ') : 'Nicht installiert', isWin ? {fix: 'Git für Windows installieren, danach RED Loop neu starten', install: 'git', command: 'winget install --id Git.Git -e'} : {fix: 'Entwicklerwerkzeuge installieren', install: 'git', command: 'xcode-select --install'}, true);
  if (isWin && git.code === 0) add('Shell von Git', Boolean(shellFile()), shellFile() ? 'Bereit' : 'Nicht gefunden', {fix: 'Damit laufen Testbefehle. Git für Windows neu installieren', command: 'winget install --id Git.Git -e'}, true);
  const named = name.out.trim() && mail.out.trim();
  add('Git-Name', Boolean(named), named ? name.out.trim() : 'Ohne Name kann RED Loop nichts speichern', {fix: 'Name eintragen, danach dasselbe mit user.email', form: 'git', command: 'git config --global user.name "Dein Name"'}, true);
  const install = {claude: 'npm install -g @anthropic-ai/claude-code', codex: 'npm install -g @openai/codex'}, login = {'claude-max': 'claude auth login', 'claude-pro': isWin ? '$env:CLAUDE_CONFIG_DIR="$HOME\\.claude-pro"; claude auth login' : 'CLAUDE_CONFIG_DIR=~/.claude-pro claude auth login', codex: 'codex login'};
  const anyWriter = Object.keys(ENGINES).some(id => !ENGINES[id].readOnly && hub.engines[id].ready);
  for (const [id, e] of Object.entries(ENGINES)) {
    const {ready, note} = hub.engines[id], missing = note === 'Nicht installiert';
    add(e.label, ready === true, note, e.kind === 'ollama' ? {fix: note === 'Kein Modell geladen' ? 'Ein Modell laden' : 'Ollama von ollama.com installieren und öffnen', ...(note === 'Kein Modell geladen' ? {command: `ollama pull ${hub.benchView().tip.model}`, install: 'model'} : {install: 'ollama'})} : {fix: missing ? 'Installieren' : 'Anmelden', command: missing ? install[e.kind] : login[id], ...(missing ? {install: e.kind} : {login: id})}, !e.readOnly && !anyWriter);
  }
  add('GitHub', gh.code === 0, gh.code === 0 ? 'Angemeldet' : gh.reason === 'start' ? 'Programm gh ist nicht installiert' : 'Nicht angemeldet', gh.reason === 'start' ? {fix: 'Nur für Issues und Pull Requests nötig', install: 'gh', command: isWin ? 'winget install --id GitHub.cli -e' : 'brew install gh'} : {fix: 'Nur für Issues und Pull Requests nötig', command: 'gh auth login', login: 'gh'});
  add('Telegram', telegram.ready(), telegram.ready() ? 'Schlüssel und Chat sind eingetragen' : 'Nicht eingerichtet', {fix: 'Unten Bot-Schlüssel und Chat-Nummer eintragen'});
  if (isMac) { add('Xcode', xcode.code === 0, xcode.code === 0 ? xcode.out.split('\n')[0] : 'Nicht bereit', {fix: 'Nur für iPhone- und Mac-Apps nötig. Aus dem App Store installieren und einmal öffnen'}); }
  if (isMac || isWin) { const on = await autostartOn(); add('Automatischer Start', on, on ? 'Eingeschaltet' : 'Ausgeschaltet', {fix: `Unten unter «${isWin ? 'Windows' : 'Mac'}» einschalten`}); }
  for (const p of projects) { const there = await exists(path.join(p.path, '.git')); add(`Projekt ${p.name}`, there && Boolean(p.test), !there ? 'Ordner fehlt' : p.test ? `Test: ${p.test}` : 'Kein Testbefehl', {fix: there ? 'Unter Projekte einen Testbefehl eintragen, sonst wird nichts getestet' : 'Ordner wurde verschoben oder gelöscht'}); }
  if (!projects.length) add('Projekt', false, 'Noch keines eingetragen', {fix: 'Unter Projekte einen Ordner hinzufügen'}, true);
  return list;
}
