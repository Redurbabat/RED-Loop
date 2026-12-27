/** Befehle aus Projekten in der Linux-Umgebung von Windows (WSL). */
import {run} from './exec.mjs';

/** Listet die Linux-Umgebungen. wsl.exe schreibt UTF-16, darum fallen die Null-Zeichen weg. */
export const readDistros = out => out.replace(/\0/g, '').split(/\r?\n/).map(l => l.trim()).filter(l => /^[\w.+-]+$/.test(l) && !/^docker-desktop/.test(l));
export const distros = async (runner = run) => { const r = await runner('wsl.exe', ['--list', '--quiet'], {timeout: 20_000}); return r.code === 0 ? readDistros(r.out) : []; };
export const linuxPath = file => { const m = String(file).match(/^([a-z]):[\\/](.*)$/i); if (!m) throw new Error('Für Linux muss das Projekt auf einem Laufwerk wie C: liegen'); return `/mnt/${m[1].toLowerCase()}/${m[2].replaceAll('\\', '/')}`; };
/**
 * Sandbox unter Linux: Der Arbeitsordner wird an einen neuen Ort gehängt, danach verschwinden alle Windows-Laufwerke, die Brücke zu
 * Windows-Programmen und die Ordner mit Schlüsseln. Die zweite Hülle hält diese Decken fest, sonst liessen sie sich wieder wegziehen.
 * $1 = Arbeitsordner, $2 = Befehl, $3 = Ordner der Laufwerke, $4 = Brücke
 */
export const BOX = `set -e
ip link set lo up 2>/dev/null || true
w=$(mktemp -d /tmp/red-loop-XXXXXX); mount --bind "$1" "$w"; dns=$(cat /etc/resolv.conf 2>/dev/null || true)
mount -t tmpfs tmpfs "$3"; if [ -L /etc/resolv.conf ]; then to=$(readlink -m /etc/resolv.conf); mkdir -p "$(dirname "$to")" 2>/dev/null || true; printf '%s\\n' "$dns" > "$to" 2>/dev/null || true; fi
[ -z "$4" ] || [ ! -d "$4" ] || mount -t tmpfs tmpfs "$4"
for s in .ssh .aws .gnupg .claude .claude-pro .codex .config/gh .kube .docker; do [ ! -d "$HOME/$s" ] || mount -t tmpfs tmpfs "$HOME/$s"; done
for s in .netrc .git-credentials .npmrc; do [ ! -f "$HOME/$s" ] || mount --bind /dev/null "$HOME/$s"; done
cd "$w"; unset WSL_INTEROP WSLENV; code=0; unshare -rm sh -c "$2" || code=$?
cd /; umount "$w" 2>/dev/null && rmdir "$w" 2>/dev/null || true; exit $code`;
/** Internet: «offen» lässt alles durch, sonst gibt es gar keines. Eine Liste erlaubter Seiten erreicht Linux von hier aus nicht. */
export function wslCommand({command, folder, sandbox, net = 'offen', env = {}}) {
  const at = linuxPath(folder), set = Object.entries(env).map(([k, v]) => `${k}=${/^[a-z]:[\\/]/i.test(v) ? linuxPath(v) : v}`), inner = ['env', ...set];
  return {file: 'wsl.exe', args: ['--cd', '~', '--exec', ...inner, ...(sandbox ? ['unshare', `-rm${net === 'offen' ? '' : 'n'}`, 'sh', '-c', BOX, 'red-loop', at, command, '/mnt', '/run/WSL'] : ['sh', '-c', 'cd "$1" && exec sh -c "$2"', 'red-loop', at, command])]};
}
