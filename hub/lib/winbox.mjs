import {createHash} from 'node:crypto';
import {cp, mkdir, readdir, rename, rm, stat} from 'node:fs/promises';
import {homedir} from 'node:os';
import {existsSync} from 'node:fs';
import path from 'node:path';
import {powershell, shellFile} from './windows.mjs';

/**
 * Sandbox für Windows: Der Befehl läuft auf der Stufe «Niedrig», wie Webseiten im Browser. Er kann dann nur in Ordner schreiben,
 * die RED Loop dafür markiert. Ordner mit Schlüsseln bekommen eine Marke, die der niedrigen Stufe auch das Lesen verbietet.
 */
const CODE = `
using System; using System.ComponentModel; using System.Runtime.InteropServices; using System.Text;
public static class RedBox {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] struct SI { public int cb; public string a, desktop, title; public int x, y, w, h, cx, cy, fill, flags; public short show, r2; public IntPtr r3, i, o, e; }
  [StructLayout(LayoutKind.Sequential)] struct PI { public IntPtr p, t; public int pid, tid; }
  [StructLayout(LayoutKind.Sequential)] struct LABEL { public IntPtr sid; public int attr; }
  [DllImport("advapi32", SetLastError=true)] static extern bool OpenProcessToken(IntPtr p, uint a, out IntPtr t);
  [DllImport("advapi32", SetLastError=true)] static extern bool DuplicateTokenEx(IntPtr t, uint a, IntPtr s, int l, int k, out IntPtr n);
  [DllImport("advapi32", SetLastError=true, CharSet=CharSet.Unicode)] static extern bool ConvertStringSidToSid(string s, out IntPtr sid);
  [DllImport("advapi32", SetLastError=true)] static extern bool SetTokenInformation(IntPtr t, int c, ref LABEL l, int n);
  [DllImport("advapi32")] static extern int GetLengthSid(IntPtr s);
  [DllImport("advapi32", SetLastError=true, CharSet=CharSet.Unicode)] static extern bool CreateProcessAsUser(IntPtr t, string app, StringBuilder cmd, IntPtr pa, IntPtr ta, bool inherit, uint f, IntPtr env, string dir, ref SI si, out PI pi);
  [DllImport("kernel32")] static extern IntPtr GetCurrentProcess();
  [DllImport("kernel32")] static extern IntPtr GetStdHandle(int n);
  [DllImport("kernel32")] static extern bool SetHandleInformation(IntPtr h, uint m, uint f);
  [DllImport("kernel32")] static extern uint WaitForSingleObject(IntPtr h, uint ms);
  [DllImport("kernel32")] static extern bool GetExitCodeProcess(IntPtr h, out int c);
  [DllImport("advapi32", SetLastError=true, CharSet=CharSet.Unicode)] static extern bool ConvertStringSecurityDescriptorToSecurityDescriptor(string s, int r, out IntPtr sd, IntPtr n);
  [DllImport("advapi32", SetLastError=true)] static extern bool GetSecurityDescriptorSacl(IntPtr sd, out bool there, out IntPtr acl, out bool d);
  [DllImport("advapi32", CharSet=CharSet.Unicode)] static extern int SetNamedSecurityInfo(string n, int type, uint what, IntPtr o, IntPtr g, IntPtr dacl, IntPtr sacl);
  static void Check(bool ok) { if (!ok) throw new Win32Exception(Marshal.GetLastWin32Error()); }
  public static void Mark(string path, string sddl) { IntPtr sd, acl; bool there, d; Check(ConvertStringSecurityDescriptorToSecurityDescriptor(sddl, 1, out sd, IntPtr.Zero)); Check(GetSecurityDescriptorSacl(sd, out there, out acl, out d)); int r = SetNamedSecurityInfo(path, 1, 0x10, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, acl); if (r != 0) throw new Win32Exception(r); }
  public static int Run(string cmd, string dir) {
    IntPtr mine, low, sid; Check(OpenProcessToken(GetCurrentProcess(), 0x2000000, out mine)); Check(DuplicateTokenEx(mine, 0x2000000, IntPtr.Zero, 2, 1, out low)); Check(ConvertStringSidToSid("S-1-16-4096", out sid));
    LABEL l = new LABEL(); l.sid = sid; l.attr = 0x20; Check(SetTokenInformation(low, 25, ref l, Marshal.SizeOf(l) + GetLengthSid(sid)));
    SI si = new SI(); si.cb = Marshal.SizeOf(si); si.flags = 0x100; si.i = GetStdHandle(-10); si.o = GetStdHandle(-11); si.e = GetStdHandle(-12); foreach (IntPtr h in new IntPtr[] {si.i, si.o, si.e}) SetHandleInformation(h, 1, 1);
    PI pi; Check(CreateProcessAsUser(low, null, new StringBuilder(cmd), IntPtr.Zero, IntPtr.Zero, true, 0x08000000, IntPtr.Zero, dir, ref si, out pi)); WaitForSingleObject(pi.p, 0xFFFFFFFF); int code; GetExitCodeProcess(pi.p, out code); return code;
  }
}`;
const marked = new Set(), once = list => list.filter(p => !marked.has(p) && marked.add(p));
const quote = text => `"${String(text).replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, '$1$1')}"`;
export const secretFolders = (home = homedir(), hubHome) => [hubHome, ...['.ssh', '.aws', '.gnupg', '.claude', '.claude-pro', '.codex', '.netrc', '.git-credentials', '.config/gh', 'AppData/Roaming/GitHub CLI'].map(p => path.join(home, p))].filter(p => p && existsSync(p));
/**
 * Alle Git Bash derselben Installation teilen sich Speicher. Hat ein normales ihn angelegt, darf die niedrige Stufe nicht hinein und
 * bricht sofort ab. Darum hat die Sandbox eine eigene Kopie der Unix-Programme (ohne Handbücher), einmal je Git-Version.
 * Ein Verweis genügt nicht, Git löst ihn auf. Die Kopie liegt neben dem gesperrten Ordner, dort darf die Sandbox lesen, aber nicht schreiben.
 */
const making = new Map();
export async function ownGit(hubHome, shell) {
  const root = shell.match(/^(.+?)(?:\\usr)?\\bin\\(?:ba)?sh\.exe$/i)?.[1], core = root && path.join(root, 'usr', 'bin', 'msys-2.0.dll'); if (!core || !existsSync(core)) return null;
  const {size, mtimeMs} = await stat(core), home = `${hubHome}-git`, name = createHash('sha256').update(`${root.toLowerCase()} ${size} ${mtimeMs}`).digest('hex').slice(0, 12), folder = path.join(home, name);
  if (!making.has(folder)) making.set(folder, copyGit(root, home, name).catch(error => { making.delete(folder); throw error; })); await making.get(folder);
  const system = ['ucrt64', 'mingw64', 'clangarm64', 'mingw32'].find(d => existsSync(path.join(root, d, 'bin', 'git.exe')));
  return {folder, bash: path.join(folder, 'usr', 'bin', 'bash.exe'), system, paths: [system && path.join(root, system, 'bin'), path.join(folder, 'usr', 'bin')].filter(Boolean)};
}
async function copyGit(root, home, name) {
  const folder = path.join(home, name); if (existsSync(folder)) return;
  const part = `${folder}.${process.pid}.neu`, skip = /[\\/]usr[\\/]share[\\/](?:doc|man|info|vim|locale|licenses|nano|bash-completion)$/i; await mkdir(path.join(part, 'tmp'), {recursive: true});
  try {
    for (const d of ['usr', 'etc']) await cp(path.join(root, d), path.join(part, d), {recursive: true, filter: from => !skip.test(from)});
    await rename(part, folder).catch(error => { if (!existsSync(folder)) throw error; });
  } finally { await rm(part, {recursive: true, force: true}).catch(() => {}); }
  for (const old of await readdir(home)) if (/^[0-9a-f]{12}$/.test(old) && old !== name) await rm(path.join(home, old), {recursive: true, force: true}).catch(() => {});
}
/** Baut den Start. `open` = Ordner zum Schreiben, `closed` = Ordner, die unlesbar werden. */
export async function winBox({command, cwd, hubHome, open = [], shell = shellFile(), home = homedir(), env = process.env}) {
  const own = path.join(hubHome, 'sandkasten'), folders = [cwd, own, ...open]; for (const f of [path.join(own, 'tmp'), path.join(own, 'npm'), ...open]) await mkdir(f, {recursive: true});
  const git = await ownGit(hubHome, shell), key = Object.keys(env).find(k => k.toLowerCase() === 'path') ?? 'Path';
  // Git und Node sehen jeden Ordner auf dem Weg an. Die Ordner dazwischen sind darum sichtbar, was sonst darin liegt, auch Neues, bleibt gesperrt (gemessen: nur diese eine vererbte Marke tut beides).
  const way = []; for (let d = path.dirname(cwd); d.startsWith(hubHome + path.sep); d = path.dirname(d)) way.unshift(d);
  const script = `Add-Type -TypeDefinition $env:RED_BOX_CODE; $dir=$env:RED_BOX_DIR; $cmd=$env:RED_BOX_CMD; foreach ($p in ($env:RED_BOX_CLOSED -split '\\|')) { if ($p) { [RedBox]::Mark($p, $(if (Test-Path -LiteralPath $p -PathType Container) {'S:(ML;OICI;NRNW;;;ME)'} else {'S:(ML;;NRNW;;;ME)'})) } }; foreach ($p in ($env:RED_BOX_WAY -split '\\|')) { if ($p) { [RedBox]::Mark($p, 'S:(ML;OICIIO;NRNW;;;ME)') } }; foreach ($p in ($env:RED_BOX_OPEN -split '\\|')) { if ($p) { [RedBox]::Mark($p, 'S:(ML;OICI;NW;;;LW)') } }; foreach ($n in 'WAY','CODE','DIR','CMD','CLOSED','OPEN') { [Environment]::SetEnvironmentVariable('RED_BOX_' + $n, $null) }; exit [RedBox]::Run($cmd, $dir)`;
  const [file, args] = powershell(script), temp = path.join(own, 'tmp');
  return {file, args, env: {...env, ...(git && {[key]: [...git.paths, env[key]].join(';'), ...(git.system && {MSYSTEM: git.system.toUpperCase()})}), RED_BOX_WAY: way.join('|'), TEMP: temp, TMP: temp, TMPDIR: temp, npm_config_cache: path.join(own, 'npm'), RED_BOX_CODE: CODE, RED_BOX_DIR: cwd, RED_BOX_CMD: `${quote(git?.bash ?? shell)} -c ${quote(command)}`, RED_BOX_CLOSED: once(secretFolders(home, hubHome)).join('|'), RED_BOX_OPEN: once(folders).join('|')}};
}
