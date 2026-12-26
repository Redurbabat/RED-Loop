import {mkdir} from 'node:fs/promises';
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
/** Baut den Start. `open` = Ordner zum Schreiben, `closed` = Ordner, die unlesbar werden. */
export async function winBox({command, cwd, hubHome, open = [], shell = shellFile(), home = homedir(), env = process.env}) {
  const own = path.join(hubHome, 'sandkasten'), folders = [cwd, own, ...open]; for (const f of [path.join(own, 'tmp'), path.join(own, 'npm'), ...open]) await mkdir(f, {recursive: true});
  // Das erste Git Bash legt gemeinsamen Speicher an, und das darf die niedrige Stufe nicht. Darum wartet daneben ein normales, bis der Befehl fertig ist.
  const script = `Add-Type -TypeDefinition $env:RED_BOX_CODE; $dir=$env:RED_BOX_DIR; $cmd=$env:RED_BOX_CMD; $shell=$env:RED_BOX_SHELL; foreach ($p in ($env:RED_BOX_CLOSED -split '\\|')) { if ($p) { [RedBox]::Mark($p, $(if (Test-Path -LiteralPath $p -PathType Container) {'S:(ML;OICI;NRNW;;;ME)'} else {'S:(ML;;NRNW;;;ME)'})) } }; foreach ($p in ($env:RED_BOX_OPEN -split '\\|')) { if ($p) { [RedBox]::Mark($p, 'S:(ML;OICI;NW;;;LW)') } }; foreach ($n in 'CODE','DIR','CMD','SHELL','CLOSED','OPEN') { [Environment]::SetEnvironmentVariable('RED_BOX_' + $n, $null) }; $keep = $null; if ($shell) { $i = New-Object Diagnostics.ProcessStartInfo $shell, '-c "echo da; read x"'; $i.UseShellExecute = $false; $i.CreateNoWindow = $true; $i.RedirectStandardInput = $true; $i.RedirectStandardOutput = $true; $keep = [Diagnostics.Process]::Start($i); [void]$keep.StandardOutput.ReadLine() }; $code = 1; try { $code = [RedBox]::Run($cmd, $dir) } finally { if ($keep) { $keep.StandardInput.Close(); if (-not $keep.WaitForExit(3000)) { $keep.Kill() } } }; exit $code`;
  const [file, args] = powershell(script), temp = path.join(own, 'tmp');
  return {file, args, env: {...env, TEMP: temp, TMP: temp, TMPDIR: temp, npm_config_cache: path.join(own, 'npm'), RED_BOX_CODE: CODE, RED_BOX_DIR: cwd, RED_BOX_SHELL: /bash\.exe$/i.test(shell) ? shell : '', RED_BOX_CMD: `${quote(shell)} -c ${quote(command)}`, RED_BOX_CLOSED: once(secretFolders(home, hubHome)).join('|'), RED_BOX_OPEN: once(folders).join('|')}};
}
