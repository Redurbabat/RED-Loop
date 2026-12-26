import {homedir, tmpdir} from 'node:os';
import {realpathSync} from 'node:fs';
import path from 'node:path';

const quote = p => `"${p.replace(/[\\"]/g, '\\$&')}"`, real = p => { try { return realpathSync(p); } catch { return p; } };
/** Regeln für sandbox-exec (macOS): Schreiben nur im Arbeitsordner und in Zwischenspeichern, Schlüssel sind unlesbar. */
export function profile({worktree, home = homedir(), hubHome, extra = []}) {
  const write = [worktree, ...extra, tmpdir(), '/tmp', '/var/tmp', '/var/folders', '/dev', ...['.npm', '.cache', '.swiftpm', '.gradle', '.cocoapods', 'Library/Caches', 'Library/Developer', 'Library/org.swift.swiftpm'].map(p => path.join(home, p))].map(real);
  const secret = ['.ssh', '.aws', '.gnupg', '.config/gh', '.claude', '.claude-pro', '.codex', '.netrc', '.git-credentials', 'Library/Keychains', 'Library/Messages', 'Library/Mail'].map(p => real(path.join(home, p)));
  const paths = list => list.map(p => `(subpath ${quote(p)})`).join(' ');
  // Die letzte passende Regel gilt: darum wird der Arbeitsordner in ~/.red-loop am Schluss wieder erlaubt.
  return ['(version 1)', '(allow default)', '(deny file-write*)', `(allow file-write* ${paths(write)})`, `(deny file-read* file-write* ${paths([...secret, real(hubHome)])})`, `(allow file-read* file-write* ${paths([worktree, ...extra].map(real))})`, `(allow file-read-metadata (subpath ${quote(real(hubHome))}))`].join('\n');
}
export const canSandbox = () => process.platform === 'darwin';
