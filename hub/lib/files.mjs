import {open, readFile, readdir, realpath, stat} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {oddName} from './windows.mjs';

const HIDDEN = /^(\.git|node_modules|\.DS_Store|DerivedData|\.env.*|\.dev\.vars.*|.*\.(pem|key|p8|p12|mobileprovision))$/i;

async function resolveInside(root, relative) {
  const parts = relative.split('/').filter(Boolean);
  if (parts.some(p => p.split('\\').some(x => oddName(x)))) throw new Error('Dieser Pfad ist gesperrt');
  const target = await realpath(path.join(root, ...parts)), inside = path.relative(root, target);
  if (inside.startsWith('..') || path.isAbsolute(inside) || [...parts, ...inside.split(path.sep)].some(p => HIDDEN.test(p))) throw new Error('Dieser Pfad ist gesperrt');
  return target;
}
export const IMAGE = {png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp'};
/** Nur Rasterbilder. SVG kann Skripte enthalten und bleibt Text. */
export async function readImage(root, relative) {
  const target = await resolveInside(root, relative), type = IMAGE[path.extname(target).slice(1).toLowerCase()], info = await stat(target);
  if (!type || !info.isFile() || info.size > 15 * 2 ** 20) throw new Error('Kein anzeigbares Bild');
  return {type, data: await readFile(target)};
}
/** Prüft den Inhalt, nicht den Namen: nur echte PNG, JPEG, GIF und WebP. */
export function imageKind(data) {
  const at = (from, to) => data.subarray(from, to).toString('latin1');
  return at(1, 4) === 'PNG' && data[0] === 0x89 ? 'png' : data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff ? 'jpg' : /^GIF8[79]a$/.test(at(0, 6)) ? 'gif' : at(0, 4) === 'RIFF' && at(8, 12) === 'WEBP' ? 'webp' : null;
}
export async function browse(root, relative = '') {
  const target = await resolveInside(root, relative), info = await stat(target);
  if (info.isDirectory()) {
    const entries = (await readdir(target, {withFileTypes: true})).filter(e => !HIDDEN.test(e.name) && (e.isDirectory() || e.isFile()));
    return {type: 'dir', entries: entries.map(e => ({name: e.name, dir: e.isDirectory()})).sort((a, b) => b.dir - a.dir || a.name.localeCompare(b.name, 'de'))};
  }
  if (!info.isFile()) throw new Error('Keine normale Datei');
  const handle = await open(target);
  try {
    const buffer = Buffer.alloc(Math.min(info.size, 256 * 1024));
    await handle.read(buffer, 0, buffer.length, 0);
    return buffer.includes(0) ? {type: 'binary', size: info.size} : {type: 'file', size: info.size, text: buffer.toString('utf8'), cut: info.size > buffer.length};
  } finally { await handle.close(); }
}
/** Sucht Git-Projekte in den üblichen Ordnern. Läuft nur auf Knopfdruck, weil macOS dafür nachfragen kann. */
export async function findRepos(home = os.homedir()) {
  const found = [];
  const look = async (folder, depth) => {
    let entries; try { entries = await readdir(folder, {withFileTypes: true}); } catch { return; }
    if (entries.some(e => e.name === '.git')) return void found.push(folder);
    if (depth) for (const e of entries) if (e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules' && found.length < 60) await look(path.join(folder, e.name), depth - 1);
  };
  for (const name of ['Developer', 'Projects', 'Projekte', 'Code', 'GitHub', 'repos', 'source', 'Documents', 'Desktop', 'OneDrive']) await look(path.join(home, name), 2);
  return found;
}
