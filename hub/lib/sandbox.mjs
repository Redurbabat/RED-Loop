import {homedir, tmpdir} from 'node:os';
import {realpathSync} from 'node:fs';
import path from 'node:path';

const quote = p => `"${p.replace(/[\\"]/g, '\\$&')}"`, real = p => { try { return realpathSync(p); } catch { return p; } };
/** Regeln für sandbox-exec (macOS): Schreiben nur im Arbeitsordner und in Zwischenspeichern, Schlüssel sind unlesbar. */
export function profile({worktree, home = homedir(), hubHome, extra = [], closed = false}) {
  const write = [worktree, ...extra, tmpdir(), '/tmp', '/var/tmp', '/var/folders', '/dev', ...['.npm', '.cache', '.swiftpm', '.gradle', '.cocoapods', 'Library/Caches', 'Library/Developer', 'Library/org.swift.swiftpm'].map(p => path.join(home, p))].map(real);
  const secret = ['.ssh', '.aws', '.gnupg', '.config/gh', '.claude', '.claude-pro', '.codex', '.netrc', '.git-credentials', 'Library/Keychains', 'Library/Messages', 'Library/Mail'].map(p => real(path.join(home, p)));
  const paths = list => list.map(p => `(subpath ${quote(p)})`).join(' ');
  // Die letzte passende Regel gilt: darum wird der Arbeitsordner in ~/.red-loop am Schluss wieder erlaubt.
  return ['(version 1)', '(allow default)', '(deny file-write*)', `(allow file-write* ${paths(write)})`, `(deny file-read* file-write* ${paths([...secret, real(hubHome)])})`, `(allow file-read* file-write* ${paths([worktree, ...extra].map(real))})`, `(allow file-read-metadata (subpath ${quote(real(hubHome))}))`,
    // Gesperrt: nur dieser Rechner und lokale Verbindungen zwischen Programmen. Erlaubte Seiten gehen über den Türsteher.
    ...(closed ? ['(deny network*)', '(allow network* (local ip "localhost:*"))', '(allow network-outbound (remote ip "localhost:*"))', '(allow network* (local unix-socket))', '(allow network-outbound (remote unix-socket))'] : [])].join('\n');
}
export const canSandbox = () => ['darwin', 'win32'].includes(process.platform);
