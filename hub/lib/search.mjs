import {readFile, writeFile, mkdir} from 'node:fs/promises';
import path from 'node:path';
import {git} from './git.mjs';
import {moveFile} from './windows.mjs';

/** Suche im Code: nach Wörtern immer, nach Bedeutung, wenn Ollama ein passendes Modell hat. Alles bleibt auf dem Rechner. */
const CODE = /\.(m?[jt]sx?|cjs|py|swift|kt|java|go|rs|rb|php|html|css|vue|svelte|sh|sql|c|h|cpp|cs|md|json|ya?ml|toml)$/i, SKIP = /(^|\/)(node_modules|vendor|dist|build|Pods|DerivedData)\/|\.min\.|\.lock$|package-lock|(^|\/)\.env/i, SIZE = 40, STEP = 30;
const SAME = [['anmelden', 'login', 'signin', 'auth'], ['abmelden', 'logout', 'signout'], ['speichern', 'save', 'store', 'persist'], ['laden', 'load', 'fetch', 'read'], ['löschen', 'delete', 'remove', 'entfernen'], ['suche', 'suchen', 'search', 'find'], ['knopf', 'button'], ['farbe', 'color', 'theme'], ['fehler', 'error', 'exception'], ['einstellung', 'einstellungen', 'settings', 'config'], ['nutzer', 'benutzer', 'user'], ['passwort', 'password'], ['datei', 'file'], ['bild', 'image', 'picture', 'photo'], ['zahlung', 'bezahlen', 'payment', 'checkout'], ['test', 'tests', 'spec'], ['kalender', 'calendar'], ['notiz', 'notizen', 'note', 'notes'], ['liste', 'list'], ['fenster', 'dialog', 'modal', 'window'], ['sicherung', 'backup'], ['mitteilung', 'notification', 'push', 'nachricht', 'message']];
const FILLER = new Set('der die das und oder ein eine einen einer ist sind wird werden wo wie was wer den dem des im in an auf mit von zu für the a an of to in is are where how what for and or'.split(' '));
export const words = text => text.replace(/([a-zäöü0-9])([A-ZÄÖÜ])/g, '$1 $2').toLowerCase().split(/[^a-z0-9äöüß]+/).filter(w => w.length > 1 && !FILLER.has(w));
/** Zerlegt eine Datei in überlappende Stücke. */
export const pieces = text => { const lines = text.split('\n'), out = []; for (let i = 0; i === 0 || i + SIZE - STEP < lines.length; i += STEP) out.push({line: i + 1, text: lines.slice(i, i + SIZE).join('\n')}); return out.filter(p => p.text.trim()); };
/** Wörter gewichtet: seltene zählen mehr, gleichbedeutende (deutsch und englisch) etwas weniger. */
export function byWords(list, query) {
  const asked = [...new Set(words(query))], terms = new Map(); for (const w of asked) { terms.set(w, 1); for (const x of SAME.find(g => g.includes(w)) ?? []) if (!terms.has(x)) terms.set(x, .7); }
  const docs = list.map(p => { const all = p.words ??= words(`${p.file} ${p.file} ${p.text}`), m = new Map(); for (const w of all) m.set(w, (m.get(w) ?? 0) + 1); return {p, m, n: all.length}; }), mean = docs.reduce((n, d) => n + d.n, 0) / Math.max(1, docs.length);
  const weights = [...terms].map(([w, f]) => { const hit = x => { let n = x.get(w) ?? 0; if (w.length > 4) for (const [k, v] of x) if (k !== w && k.length > 4 && (k.startsWith(w) || w.startsWith(k))) n += v * .6; return n; }, counts = docs.map(d => hit(d.m)), df = counts.filter(Boolean).length; return {f, counts, idf: Math.log(1 + (docs.length - df + .5) / (df + .5))}; });
  return docs.map((d, i) => ({p: d.p, score: weights.reduce((s, w) => { const c = w.counts[i]; return s + (c ? w.f * w.idf * (c * 2.2) / (c + 1.2 * (.25 + .75 * d.n / mean)) : 0); }, 0)})).filter(x => x.score > 0).sort((a, b) => b.score - a.score);
}
const pack = v => { const n = Math.hypot(...v) || 1, out = Buffer.alloc(v.length); v.forEach((x, i) => out.writeInt8(Math.max(-127, Math.min(127, Math.round(x / n * 512))), i)); return out.toString('base64'); }, unpack = s => { const b = Buffer.from(s, 'base64'); return new Int8Array(b.buffer, b.byteOffset, b.length); };
const close = (a, b) => { let s = 0, x = 0, y = 0; for (let i = 0; i < a.length; i++) { s += a[i] * b[i]; x += a[i] ** 2; y += b[i] ** 2; } return s / (Math.sqrt(x * y) || 1); };

export class CodeSearch {
  /** `embed(texte, art)` liefert Zahlenreihen oder null, wenn es kein Modell gibt. */
  constructor({home, embed}) { Object.assign(this, {folder: path.join(home, 'suche'), embed, open: new Map(), busy: new Map()}); }
  async pieces(project) {
    const rows = (await git(project.path, ['ls-tree', '-r', '-l', '-z', 'HEAD'], {maxOutput: 20_000_000})).split('\0').map(l => l.match(/^\d+ blob (\w+)\s+(\d+)\t(.+)$/s)).filter(m => m && CODE.test(m[3]) && !SKIP.test(m[3]) && +m[2] > 0 && +m[2] < 200_000).slice(0, 4000);
    const old = this.open.get(project.id) ?? {files: new Map(), vectors: await readFile(path.join(this.folder, `${project.id}.json`), 'utf8').then(JSON.parse, () => ({}))}, files = new Map();
    for (let i = 0; i < rows.length; i += 24) await Promise.all(rows.slice(i, i + 24).map(async ([, blob,, file]) => { const known = old.files.get(blob + file); if (known) return void files.set(blob + file, known); const text = await git(project.path, ['cat-file', 'blob', blob]).catch(() => ''); if (!text.includes('\0')) files.set(blob + file, pieces(text).map((p, n) => ({...p, file, key: `${blob}:${n}`}))); }));
    const state = {files, vectors: old.vectors}; this.open.set(project.id, state); return {list: [...files.values()].flat(), state};
  }
  /** Rechnet fehlende Zahlenreihen nach. Läuft im Hintergrund, die Suche nach Wörtern geht sofort. */
  learn(project) {
    if (this.busy.has(project.id)) return this.busy.get(project.id).done; const at = {done: null, ready: 0, total: 0}; this.busy.set(project.id, at);
    return at.done = (async () => {
      const {list, state} = await this.pieces(project), want = new Set(list.map(p => p.key)), missing = list.filter(p => !state.vectors[p.key]); at.total = missing.length; for (const k of Object.keys(state.vectors)) if (!want.has(k)) delete state.vectors[k];
      for (let i = 0; i < missing.length; i += 16) { const part = missing.slice(i, i + 16), made = await this.embed(part.map(p => `${p.file}\n${p.text}`.slice(0, 6000)), 'search_document'); if (!made) break; made.forEach((v, n) => { state.vectors[part[n].key] = pack(v); }); at.ready = i + part.length; }
      if (at.ready) { await mkdir(this.folder, {recursive: true, mode: 0o700}); const file = path.join(this.folder, `${project.id}.json`); await writeFile(`${file}.tmp`, JSON.stringify(state.vectors), {mode: 0o600}); await moveFile(`${file}.tmp`, file); }
    })().catch(() => {}).finally(() => this.busy.delete(project.id));
  }
  async find(project, query, {limit = 8, deep = true} = {}) {
    query = String(query ?? '').trim().slice(0, 500); if (!query) return {hits: [], deep: false}; const {list, state} = await this.pieces(project), score = new Map(), add = (ranked, weight) => ranked.slice(0, 60).forEach(({p}, i) => score.set(p, (score.get(p) ?? 0) + weight / (20 + i)));
    add(byWords(list, query), 1); const have = list.filter(p => state.vectors[p.key]); let used = false;
    if (deep && have.length > list.length / 2) { const q = (await this.embed([query], 'search_query').catch(() => null))?.[0]; if (q) { const v = unpack(pack(q)); add(have.map(p => ({p, score: close(v, unpack(state.vectors[p.key]))})).sort((a, b) => b.score - a.score), 1.3); used = true; } }
    const hits = [], seen = new Map(); for (const [p] of [...score].sort((a, b) => b[1] - a[1])) { const n = seen.get(p.file) ?? 0; if (n > 1 || hits.some(h => h.file === p.file && Math.abs(h.from - p.line) < SIZE)) continue; seen.set(p.file, n + 1); const terms = words(query), lines = p.text.split('\n'), best = lines.map((l, i) => [words(l).filter(w => terms.some(t => w.startsWith(t) || t.startsWith(w))).length, i]).sort((a, b) => b[0] - a[0] || a[1] - b[1])[0], start = best[0] ? best[1] : Math.max(0, lines.findIndex(l => l.trim())); hits.push({file: p.file, from: p.line, line: p.line + start, text: lines.slice(start, start + 5).join('\n').slice(0, 600)}); if (hits.length >= limit) break; }
    return {hits, deep: used, pieces: list.length, learnt: have.length};
  }
}
