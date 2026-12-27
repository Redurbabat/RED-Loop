import {execFileSync, spawn, spawnSync} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import {readFile, rename, rm, writeFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import path from 'node:path';

/** Alles, was unter Windows anders geht. Auf anderen Systemen bleibt `launch` ohne Wirkung. */
export const isWin = process.platform === 'win32';
const W = path.win32, system = (env = process.env) => W.join(env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows', 'System32');
const get = (env, name) => env[Object.keys(env).sort().find(k => k.toUpperCase() === name)] ?? '';
const POWERSHELL = () => W.join(system(), 'WindowsPowerShell', 'v1.0', 'powershell.exe');

/** Sucht ein Programm nur im PATH und an den üblichen Orten, nie im Arbeitsordner: Dort könnte die KI eine falsche git.exe ablegen. */
export function findProgram(name, env = process.env, exists = existsSync) {
  const ends = /\.(exe|com|cmd|bat)$/i.test(name) ? [''] : ['.exe', '.com', '.cmd', '.bat'];
  const folders = /[\\/]/.test(name) ? W.isAbsolute(name) ? [''] : [] : [...get(env, 'PATH').split(';').map(f => f.trim().replace(/^"|"$/g, '')).filter(f => W.isAbsolute(f)), W.join(get(env, 'USERPROFILE') || homedir(), '.local', 'bin'), ...(get(env, 'APPDATA') ? [W.join(get(env, 'APPDATA'), 'npm')] : [])];
  for (const folder of folders) for (const end of ends) { const file = folder ? W.join(folder, name + end) : name + end; if (exists(file)) return file; }
  return null;
}
/** Hinter den .cmd-Dateien von npm steckt ein Programm für Node. Direkt gestartet braucht es kein cmd.exe, das Sonderzeichen anders liest. */
export function behindShim(file, {read = f => readFileSync(f, 'utf8'), exists = existsSync} = {}) {
  const folder = W.dirname(file), base = W.basename(file).replace(/\.cmd$/i, '').toLowerCase(), node = exists(W.join(folder, 'node.exe')) ? W.join(folder, 'node.exe') : process.execPath;
  if (base === 'npm' || base === 'npx') { const cli = W.join(folder, 'node_modules', 'npm', 'bin', `${base}-cli.js`); if (exists(cli)) return {command: node, args: [cli]}; }
  let text; try { text = read(file); } catch { return null; }
  // Nur Dateien, die npm selbst gemacht hat. Eigene .cmd-Dateien stellen vielleicht noch etwas ein.
  if (!/find_dp0|%_prog%|%~dp0\\node\.exe/i.test(text)) return null;
  const inner = text.match(/"%(?:~dp0|dp0%)\\?([^"%]+\.(?:js|cjs|mjs|exe))"\s+%\*/i)?.[1]; if (!inner) return null;
  const target = W.join(folder, inner); if (!exists(target)) return null; return /\.exe$/i.test(target) ? {command: target, args: []} : {command: node, args: [target]};
}
const quote = text => `"${String(text).replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, '$1$1')}"`, caret = text => text.replace(/([()\][%!^"`<>&|;, *?])/g, '^$1');
/** Findet heraus, wie ein Programm wirklich gestartet wird. Gibt null zurück, wenn es fehlt. */
export function launch(command, args, env = process.env, {win = isWin, exists = existsSync, read} = {}) {
  if (!win) return {command, args, options: {detached: true}};
  const file = findProgram(command, env, exists), options = {windowsHide: true}; if (!file) return null;
  if (command === 'git') args = ['-c', 'core.longpaths=true', ...args];
  if (!/\.(cmd|bat)$/i.test(file)) return {command: file, args, options};
  const real = behindShim(file, {exists, ...(read ? {read} : {})}); if (real) return {command: real.command, args: [...real.args, ...args], options};
  if (args.some(a => /[\r\n]/.test(a))) return null;
  // Zweimal maskiert: einmal liest cmd.exe die Zeile, einmal die Datei selbst.
  return {command: W.join(system(env), 'cmd.exe'), args: ['/d', '/s', '/c', `"${[caret(W.normalize(file)), ...args.map(a => caret(caret(quote(a))))].join(' ')}"`], options: {...options, windowsVerbatimArguments: true}};
}
/** Für Programme, die andere starten (Claude, Codex): derselbe Befehl ohne .cmd. */
export function plainCommand(command, args) { const x = isWin && launch(command, args); return !x ? {command, args} : x.options.windowsVerbatimArguments ? {command: 'cmd', args: ['/c', command, ...args]} : {command: x.command, args: x.args}; }

/** Beendet ein Programm mit allem, was es gestartet hat. */
export function killTree(child, signal, wait = false) {
  if (!child.pid) return;
  if (!isWin) { try { process.kill(-child.pid, signal); } catch { /* schon beendet */ } return; }
  const file = W.join(system(), 'taskkill.exe'), args = ['/pid', String(child.pid), '/t', '/f'], options = {windowsHide: true, stdio: 'ignore'};
  if (wait) spawnSync(file, args, {...options, timeout: 5000}); else spawn(file, args, options).on('error', () => child.kill());
}

let shell;
/** Die Shell für Befehle aus Projekten. Unter Windows die von Git, damit $PORT, && und Anführungszeichen überall gleich gehen. */
export function shellFile() {
  if (!isWin) return '/bin/sh'; if (shell) return shell;
  const git = findProgram('git'); if (!git) return null; const roots = [W.dirname(W.dirname(git))];
  try { roots.push(W.resolve(execFileSync(git, ['--exec-path'], {encoding: 'utf8', windowsHide: true, timeout: 10_000}).trim(), '..', '..', '..')); } catch { /* der erste Ordner genügt meist */ }
  return shell = roots.map(r => W.join(r, 'bin', 'sh.exe')).find(f => existsSync(f)) ?? null;
}

/** PowerShell mit festem Skript. Werte gehen nur als Umgebung oder Eingabe hinein, nie in den Text des Skripts. */
export const powershell = script => [POWERSHELL(), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(`$ProgressPreference='SilentlyContinue';$ErrorActionPreference='Stop';${script}`, 'utf16le').toString('base64')]];
export const openLink = link => [W.join(system(), 'rundll32.exe'), ['url.dll,FileProtocolHandler', link]];
export const AWAKE = `Add-Type -Namespace Red -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);'; if ([Red.Power]::SetThreadExecutionState([uint32]2147483649) -eq 0) { exit 1 }; [Console]::Out.WriteLine('wach'); Wait-Process -Id $env:RED_LOOP_PID`;
export const TOAST = `$null=[Windows.UI.Notifications.ToastNotificationManager,Windows.UI.Notifications,ContentType=WindowsRuntime]; $x=[Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02); $t=$x.GetElementsByTagName('text'); $null=$t.Item(0).AppendChild($x.CreateTextNode($env:RED_LOOP_TITLE)); $null=$t.Item(1).AppendChild($x.CreateTextNode($env:RED_LOOP_TEXT)); [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe').Show([Windows.UI.Notifications.ToastNotification]::new($x))`;

/** Schützt den Schlüssel mit dem Windows-Konto (DPAPI). Nur dieses Konto auf diesem Rechner kann ihn wieder lesen. */
export function accountRing(home, run) {
  const file = path.join(home, 'schluessel.dpapi'), convert = async (way, input) => { const r = await run(...powershell(`Add-Type -AssemblyName System.Security; [Console]::Out.Write([Convert]::ToBase64String([System.Security.Cryptography.ProtectedData]::${way}([Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()), $null, 'CurrentUser')))`), {input, timeout: 60_000}); return r.code === 0 ? r.out.trim() : null; };
  return {
    async read() { const box = await readFile(file, 'utf8').catch(() => null), text = box && await convert('Unprotect', box), key = text && Buffer.from(text, 'base64'); return key?.length === 32 ? key : null; },
    async write(key) { const box = await convert('Protect', key.toString('base64')); if (!box) throw new Error('Windows nimmt den Schlüssel nicht an'); await writeFile(file, box, {mode: 0o600}); },
  };
}

const RUN = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', NAME = 'RED Loop', reg = () => W.join(system(), 'reg.exe');
/** Startet RED Loop unsichtbar bei der Anmeldung und nach einem Absturz neu. Ein normales Beenden bleibt beendet. */
export function startScript({node, server, home, port}) {
  const q = text => `'${String(text).replace(/['\u2018\u2019\u201a\u201b]/g, '$&$&')}'`;
  return `\ufeff$env:RED_LOOP_HOME = ${q(home)}\r\n$env:RED_LOOP_PORT = ${q(port)}\r\n$env:RED_LOOP_QUIET = '1'\r\ndo {\r\n  & ${q(node)} ${q(server)} 2>> ${q(W.join(home, 'server.log'))}\r\n  $code = $LASTEXITCODE\r\n  if ($code -eq 75) { Start-Sleep -Seconds 1 } elseif ($code -ne 0) { Start-Sleep -Seconds 30 }\r\n} while ($code -ne 0)\r\n`;
}
export const winAutostart = {
  on: async run => (await run(reg(), ['query', RUN, '/v', NAME])).code === 0,
  async set(on, {home, port, server}, run) {
    const file = path.join(home, 'start.ps1');
    if (!on) { await run(reg(), ['delete', RUN, '/v', NAME, '/f']); await rm(file, {force: true}); return; }
    await writeFile(file, startScript({node: process.execPath, server, home, port}), {mode: 0o600});
    const r = await run(reg(), ['add', RUN, '/v', NAME, '/t', 'REG_SZ', '/f', '/d', `"${POWERSHELL()}" -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "${file}"`]);
    if (r.code !== 0) { await rm(file, {force: true}); throw new Error(`Windows lehnt ab: ${r.out.trim().slice(-200)}`); }
  },
};

/** Virenscanner halten frische Dateien kurz fest. Darum ein paar Versuche. */
export async function moveFile(from, to) {
  for (let i = 0; ; i++) try { return await rename(from, to); } catch (error) { if (!isWin || i === 8 || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code)) throw error; await new Promise(r => setTimeout(r, 40 * 2 ** Math.min(i, 5))); }
}
/** Namen, die Windows anders liest, als sie aussehen: Datenströme, Kurznamen, Punkt oder Leerzeichen am Ende. */
export const oddName = (part, win = isWin) => win && (/[:*?"<>|]|[. ]$|~\d/.test(part) && part !== '.' && part !== '..');
