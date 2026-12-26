import {lstat, mkdir, readFile, readdir, realpath, rm, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {oddName} from './windows.mjs';

const BLOCK = /<{5,} ?SUCHEN\r?\n([\s\S]*?)\r?\n?={5,}\r?\n([\s\S]*?)\r?\n?>{5,} ?ERSETZEN/g;
const LOCKED = /(^|\/)(\.git|node_modules|\.red-loop-anhang|\.github\/workflows|\.env[^/]*|\.dev\.vars[^/]*|[^/]*\.(pem|key|p8|p12|mobileprovision))(\/|$)/i;
/** Nur Pfade im Projekt. Schlüssel, Git und Arbeitsabläufe auf GitHub sind für die lokale KI tabu. */
export function safePath(file) {
  if (typeof file !== 'string') return null; const clean = path.posix.normalize(file.trim().replaceAll('\\', '/').replace(/^\.\//, ''));
  return clean && clean !== '.' && !clean.startsWith('..') && !path.isAbsolute(clean) && !LOCKED.test(clean) && !clean.split('/').some(p => oddName(p)) && clean.length < 300 && !/[\0\n]/.test(clean) ? clean : null;
}
const list = text => { const at = text.indexOf('['), end = text.lastIndexOf(']'); try { const v = JSON.parse(text.slice(at, end + 1)); return Array.isArray(v) ? v : null; } catch { return null; } };
export function parseJobs(text) {
  const jobs = list(text); if (!jobs) return null;
  return jobs.slice(0, 10).map(j => ({file: safePath(j?.file), task: String(j?.task ?? '').trim().slice(0, 6000), read: (Array.isArray(j?.read) ? j.read : []).map(safePath).filter(Boolean).slice(0, 4), rounds: 0, state: 'offen', problem: null})).filter(j => j.file && j.task);
}
export function parseVerdicts(text, jobs) {
  const found = list(text); if (!found) return null;
  return jobs.map((j, i) => { const v = found.find(x => x?.nr === i + 1); return v ? {ok: v.ok === true, problem: String(v.problem ?? '').slice(0, 3000)} : {ok: false, problem: 'Zu diesem Teil fehlt das Urteil'}; });
}
/** Der Code aus der Antwort: ganze Datei bei neuen, genaue Ersetzungen bei bestehenden Dateien. */
export function readCode(answer, old) {
  if (old === null) {
    const fences = [...answer.matchAll(/```[^\n]*\n([\s\S]*?)\n?```/g)].map(m => m[1]).sort((a, b) => b.length - a.length); if (!fences.length) return {error: 'Die Antwort enthält keinen Code zwischen ``` und ```'};
    return {text: `${fences[0].trimEnd()}\n`};
  }
  // Windows speichert Zeilenenden oft als CRLF. Verglichen wird ohne, gespeichert wie vorher.
  const crlf = old.includes('\r\n') && !/(^|[^\r])\n/.test(old); if (crlf) { const r = readCode(answer, old.replaceAll('\r\n', '\n')); return r.error ? r : {text: r.text.replaceAll('\n', '\r\n')}; }
  let text = old, count = 0;
  for (const [, find, put] of answer.replaceAll('\r\n', '\n').matchAll(BLOCK)) {
    count++; if (!find.trim()) return {error: 'Ein SUCHEN-Teil ist leer'};
    const parts = text.split(find); if (parts.length !== 2) return {error: parts.length < 2 ? `Diese Stelle gibt es in der Datei nicht genau so:\n${find.slice(0, 400)}` : `Diese Stelle gibt es mehrmals, nimm mehr Zeilen dazu:\n${find.slice(0, 400)}`};
    text = parts.join(put);
  }
  return count ? text === old ? {error: 'Es wurde nichts geändert'} : {text} : {error: 'Die Antwort enthält keinen Block mit SUCHEN und ERSETZEN'};
}
/** Entwürfe liegen ausserhalb des Projekts, bis sie geprüft sind. */
export class Drafts {
  constructor(folder, root) { this.folder = folder; this.root = root; }
  async draft(file) { return readFile(path.join(this.folder, file), 'utf8').catch(() => null); }
  async original(file) {
    const target = path.join(this.root, file), real = await realpath(target).catch(() => null); if (!real) return null;
    if (path.relative(await realpath(this.root), real).startsWith('..')) throw new Error(`${file} führt aus dem Projekt hinaus`);
    return readFile(real, 'utf8').catch(() => null);
  }
  async read(file) { return await this.draft(file) ?? this.original(file); }
  async write(file, text) { const target = path.join(this.folder, file); await mkdir(path.dirname(target), {recursive: true, mode: 0o700}); await writeFile(target, text, {mode: 0o600}); }
  /** Übernimmt einen geprüften Entwurf an seine Stelle im Arbeitsordner. */
  async take(file) {
    const text = await this.draft(file); if (text === null) throw new Error(`Der Entwurf ${file} fehlt`);
    // Kein Teil des Pfads darf ein Verweis sein, auch keiner ins Leere: sonst entstünde die Datei ausserhalb.
    let at = this.root; for (const part of file.split('/')) { at = path.join(at, part); const info = await lstat(at).catch(() => null); if (!info) break; if (info.isSymbolicLink()) throw new Error(`${file} führt über einen Verweis. Das ist gesperrt`); }
    const target = path.join(this.root, file); await mkdir(path.dirname(target), {recursive: true}); await writeFile(target, text);
  }
  async all() { return (await readdir(this.folder, {recursive: true, withFileTypes: true}).catch(() => [])).filter(e => e.isFile()).map(e => path.relative(this.folder, path.join(e.parentPath, e.name)).replaceAll(path.sep, '/')); }
  async clear() { await rm(this.folder, {recursive: true, force: true}); }
}
