/** Gespräch: was jeder Agent bekommen, angeschaut, getan und gesagt hat. Liegt pro Auftrag auf diesem Rechner und kommt nie in ein Repo. */
import {createHash, randomBytes} from 'node:crypto';
import {appendFile, mkdir, readFile, readdir, realpath, stat, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {ENGINES} from './engines.mjs';
import {imageKind} from './files.mjs';

export const TALKS = 'gespraeche';
const LINES = 3000, PICS = 80, BIG = 10 * 2 ** 20, cut = (text, n) => { const s = String(text ?? '').trim(); return s.length > n ? `${s.slice(0, n)} …` : s; };
const PIC = /\.(?:png|jpe?g|gif|webp)$/i;
export const PICNAME = /^[0-9a-f]{16}\.(?:png|jpg|gif|webp)$/;

/** Aus den Zeilen werden Durchgänge: einer pro Agent und Schritt. */
export function readRuns(text) {
  const runs = new Map(); for (const line of text.split('\n')) {
    let e; try { e = JSON.parse(line); } catch { continue; }
    if (e.t === 'start') { runs.set(e.r, {id: e.r, at: e.at, end: null, role: e.role, label: e.label, engine: e.engine, ask: e.ask, ok: null, error: null, items: []}); continue; }
    if (e.t === 'me') { runs.set(e.r, {id: e.r, me: true, at: e.at, end: e.at, label: 'Du', engine: null, ok: true, error: null, items: [{t: 'say', at: e.at, text: e.text}]}); continue; }
    const run = runs.get(e.r); if (!run) continue;
    if (e.t === 'end') { run.end = e.at; run.ok = e.ok; run.error = e.error ?? null; continue; }
    // Dasselbe Bild steht einmal da. Öffnet der Agent ein Bild, das er bekommen hat, zählt es als angeschaut.
    if (e.t === 'pic') { const old = run.items.find(x => x.t === 'pic' && x.file === e.file); if (old) { old.seen ||= e.seen; continue; } }
    const {r, ...rest} = e; run.items.push(rest);
  }
  return [...runs.values()];
}

export const trace = {
  talkDir(id) { return path.join(this.store.home, TALKS, id); },
  /** Beginnt einen Durchgang. Alles wird der Reihe nach geschrieben, Fehler dabei halten den Auftrag nie auf. */
  talkStart(task, {role, label, engine, ask, images = []}) {
    const r = `${Date.now().toString(36)}${randomBytes(3).toString('hex')}`, dir = this.talkDir(task.id), root = task.worktree, counts = (this.talkCounts ??= new Map()); let last = '', queue = Promise.resolve();
    const later = job => { queue = queue.then(job).catch(error => { if (!this.talkBroken) { this.talkBroken = true; this.log('warn', `Gespräch nicht gespeichert: ${error.message}`, task); } }); return queue; };
    const write = async e => {
      if (!counts.has(task.id)) { await mkdir(dir, {recursive: true, mode: 0o700}); counts.set(task.id, (await readFile(path.join(dir, 'text.jsonl'), 'utf8').catch(() => '')).split('\n').length); }
      const n = counts.get(task.id); if (n > LINES && !['start', 'end'].includes(e.t)) return; counts.set(task.id, n + 1); await appendFile(path.join(dir, 'text.jsonl'), `${JSON.stringify({r, ...e})}\n`, {mode: 0o600});
    };
    const put = e => { const at = Date.now(); return later(() => write({at, ...e})); };
    const near = file => { const p = path.relative(root, path.resolve(root, file)); return p.startsWith('..') || path.isAbsolute(p) ? file : p.replaceAll('\\', '/'); };
    /** Nur Bilder aus dem Arbeitsordner. Zeigt ein Link hinaus, bleibt das Bild weg. */
    const pic = (file, seen, at = Date.now()) => later(async () => {
      const real = await realpath(path.resolve(root, file)).catch(() => null), home = await realpath(root); if (!real?.startsWith(home + path.sep) || (await stat(real)).size > BIG) return;
      const data = await readFile(real), kind = imageKind(data); if (!kind) return; const name = `${createHash('sha256').update(data).digest('hex').slice(0, 16)}.${kind}`;
      await mkdir(dir, {recursive: true, mode: 0o700}); const have = (await readdir(dir)).filter(f => PICNAME.test(f)); if (!have.includes(name)) { if (have.length >= PICS) return; await writeFile(path.join(dir, name), data, {mode: 0o600}); }
      await write({at, t: 'pic', file: name, name: near(file), seen});
    });
    put({t: 'start', role, label, engine: ENGINES[engine]?.label ?? engine, ask: cut(ask, 6000)});
    // Codex bekommt die Bilder direkt gezeigt. Claude und Gemini öffnen sie selbst, lokale KIs sehen keine.
    if (!ENGINES[engine]?.readOnly) for (const f of images) if (PIC.test(f)) pic(f, ENGINES[engine]?.kind === 'codex');
    return {
      event: e => {
        if (e.t === 'say') { const text = cut(e.text, 12_000); if (text) { last = text; put({t: 'say', text}); } return; }
        if (e.file && PIC.test(e.file)) return void pic(e.file, true);
        put({t: 'tool', name: String(e.name).slice(0, 80), what: cut(e.file ? near(e.file) : e.what, 400)});
      },
      end: answer => { const text = cut(answer?.text, 12_000); if (text && text !== last) put({t: 'say', text}); return put({t: 'end', ok: Boolean(answer?.ok), ...(answer?.ok ? {} : {error: answer?.stopped ? 'Gestoppt' : cut(answer?.error ?? 'Abgebrochen', 600)})}); },
    };
  },
  async talkRuns(id) {
    const file = path.join(this.talkDir(id), 'text.jsonl'), info = await stat(file).catch(() => null); if (!info) return []; const memo = this.talkMemo ??= new Map(), old = memo.get(id); if (old?.key === `${info.mtimeMs}:${info.size}`) return old.runs;
    const runs = readRuns(await readFile(file, 'utf8')); memo.delete(id); memo.set(id, {key: `${info.mtimeMs}:${info.size}`, runs}); if (memo.size > 60) memo.delete(memo.keys().next().value); return runs;
  },
  /** Ältere Aufträge haben nur Berichte. Daraus entsteht ein kurzes Gespräch, ohne Bilder. */
  async talk(id) {
    const task = this.task(id), live = this.running.has(id), runs = await this.talkRuns(id); if (runs.length) return {live, old: false, stars: task.stars ?? [], brief: task.brief ?? null, runs};
    const history = (task.history ?? []).filter(x => x.engine), latest = new Map(history.map((x, i) => [x.step, i]));
    return {live, old: history.length > 0, stars: task.stars ?? [], runs: history.map((x, i) => ({id: `alt${i}`, at: x.at, end: x.at + x.ms, role: null, step: x.step, label: null, engine: x.engine, ask: '', ok: x.result === 'ok' || x.result === 'fertig', error: null, items: latest.get(x.step) === i && task.out?.[x.step] ? [{t: 'say', at: x.at + x.ms, text: cut(task.out[x.step], 12_000)}] : []}))};
  },
  /** Alles auf einen Blick: die letzten Durchgänge und alle Bilder, das Neueste zuerst. */
  async talks() {
    const tasks = this.state.tasks.filter(t => !t.archived).sort((a, b) => b.updated - a.updated).slice(0, 40), runs = [], pics = [];
    const all = await Promise.all(tasks.map(t => this.talkRuns(t.id)));
    for (const [i, t] of tasks.entries()) {
      const seen = new Set(), who = {task: t.id, title: t.title, project: t.project}, busy = this.running.has(t.id);
      for (const x of all[i]) {
        const mine = x.items.filter(e => e.t === 'pic'); for (const p of mine) if (!seen.has(p.file)) { seen.add(p.file); pics.push({...who, at: p.at, from: x.label, seen: p.seen, file: p.file, name: p.name}); }
        if (!x.me) runs.push({...who, id: x.id, at: x.at, end: x.end, label: x.label, engine: x.engine, ok: x.ok, error: x.error, live: busy && !x.end, last: cut(x.items.findLast(e => e.t === 'say')?.text, 400), tools: x.items.filter(e => e.t === 'tool').length, pics: mine.slice(0, 6).map(p => ({file: p.file, name: p.name})), more: Math.max(0, mine.length - 6)});
      }
      for (const [when, list] of [['vorher', t.before], ['nachher', t.photos]]) for (const [n, p] of (list ?? []).entries()) pics.push({...who, at: t.updated, from: null, when, n, name: p.name || (when === 'vorher' ? 'Vorher' : 'Nachher'), v: t.updated});
    }
    return {runs: runs.sort((a, b) => b.at - a.at).slice(0, 80), pics: pics.sort((a, b) => b.at - a.at).slice(0, 200)};
  },
  async talkPic(id, name) { this.task(id); if (!PICNAME.test(name)) throw new Error('Unbekanntes Bild'); const data = await readFile(path.join(this.talkDir(id), name)); return {data, type: `image/${name.endsWith('.jpg') ? 'jpeg' : name.split('.')[1]}`}; },
};
