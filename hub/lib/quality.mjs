/** Code-Qualität ohne KI: Doppeltes, Unbenutztes, Kompliziertes, Abhängigkeiten, Aufbau-Regeln, offene Baustellen. Dazu Messungen beim Testen. */
import {mkdir, readFile, readdir, rm} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import * as repo from './git.mjs';
import {run} from './exec.mjs';
import {judgeLeaks, leaks} from './walk.mjs';

const CODE = /\.(m?[jt]sx?|cjs|py|swift|kt|java|go|rs|rb|php|vue|svelte|c|h|cpp|cs)$/i, JS = /\.(m?[jt]sx?|cjs|vue|svelte)$/i, SKIP = /(^|\/)(node_modules|vendor|dist|build|Pods|DerivedData|coverage|\.next|graphify-out|\.agents|\.claude)\/|\.min\.|\.d\.ts$/i;
export const TESTS = /(^|\/)(tests?|__tests__|specs?|[\w-]*Tests|UITests)\/|[._-](test|spec)\.\w+$|(^|\/)test_[^/]+\.py$|Tests?\.(swift|kt|java|cs)$/i;
const BRACES = /\.(m?[jt]sx?|cjs|swift|kt|java|go|rs|php|vue|svelte|c|h|cpp|cs)$/i, WORDS = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'function', 'else', 'do', 'guard', 'with']);
const lineAt = (text, i) => { let n = 1; for (let k = text.indexOf('\n'); k >= 0 && k < i; k = text.indexOf('\n', k + 1)) n++; return n; };

/** Ersetzt Texte und Kommentare durch Leerzeichen, Zeilen und Längen bleiben. So zählen Klammern in Texten nicht mit. */
export function blank(text, py = false) {
  let out = '', i = 0; const hide = n => { for (const c of text.slice(i, i + n)) out += c === '\n' ? '\n' : ' '; i += n; };
  while (i < text.length) {
    const c = text[i], two = text.slice(i, i + 2);
    if (py ? c === '#' : two === '//') { const e = text.indexOf('\n', i); hide((e < 0 ? text.length : e) - i); }
    else if (!py && two === '/*') { const e = text.indexOf('*/', i + 2); hide((e < 0 ? text.length : e + 2) - i); }
    else if (text.startsWith('"""', i) || (py && text.startsWith("'''", i))) { const e = text.indexOf(text.slice(i, i + 3), i + 3); hide((e < 0 ? text.length : e + 3) - i); }
    else if (c === '"' || c === "'" || c === '`') { let j = i + 1; while (j < text.length && text[j] !== c && (c === '`' || text[j] !== '\n')) j += text[j] === '\\' ? 2 : 1; hide(Math.min(j + 1, text.length) - i); }
    // Regex-Literal in JS: nur dort, wo keine Division stehen kann.
    else if (!py && c === '/' && /(?:^|[=(,:;!&|?{}[\n]|=>|return|typeof)\s*$/.test(out.slice(-12))) { let j = i + 1, set = false; while (j < text.length && text[j] !== '\n' && (set || text[j] !== '/')) { if (text[j] === '\\') j++; else if (text[j] === '[') set = true; else if (text[j] === ']') set = false; j++; } if (text[j] === '/') hide(j + 1 - i); else { out += c; i++; } }
    else { out += c; i++; }
  }
  return out;
}
const branches = s => (s.match(/\b(?:if|for|while|case|catch|guard|elif|except|when)\b|&&|\|\||\?\?|\?(?![.?:])/g) ?? []).length;
/** Funktionen mit ihrer Zahl von Verzweigungen. Eine grobe Schätzung, aber überall gleich gezählt. */
export function functionsOf(file, text) {
  const list = [];
  if (/\.py$/i.test(file)) { const lines = blank(text, true).split('\n'); lines.forEach((l, i) => { const m = l.match(/^(\s*)(?:async\s+)?def\s+(\w+)/); if (!m) return; let j = i + 1; while (j < lines.length && (!lines[j].trim() || lines[j].match(/^\s*/)[0].length > m[1].length)) j++; list.push({file, name: m[2], line: i + 1, lines: j - i, score: 1 + branches(lines.slice(i, j).join('\n'))}); }); return list; }
  if (!BRACES.test(file)) return list; const code = blank(text), open = [];
  for (let i = 0; i < code.length; i++) {
    if (code[i] === '{') { const head = code.slice(Math.max(0, i - 400), i).split(/[;{}]/).at(-1).replace(i > 400 ? /^\w+/ : /^$/, ''), m = /\b(?:class|object|interface|struct|enum|extension|namespace)\s+\w/.test(head) ? null : head.match(/(?:function\*?|func|fun|fn)\s+(\w+)[^]*$/) ?? head.match(/(\w+)\s*[:=]\s*(?:async\s*)?(?:function\*?\s*\w*\s*)?\([^]*\)\s*(?:=>)?\s*$/) ?? head.match(/(\w+)\s*[:=]\s*(?:async\s+)?\w+\s*=>\s*$/) ?? head.match(/(?:^|[\s,])#?(\w+)\s*\([^]*\)\s*(?:[\w<>[\]:.?*& ]+)?\s*$/); open.push(m && !WORDS.has(m[1]) ? {name: m[1], at: i - (head.length - head.search(/\S|$/))} : null); }
    else if (code[i] === '}') { const f = open.pop(); if (f) { const body = code.slice(f.at, i); list.push({file, name: f.name, line: lineAt(code, f.at), lines: body.split('\n').length, score: 1 + branches(body)}); } }
  }
  return list;
}
/** Gleiche Stellen ab acht Zeilen mit Inhalt. Einrückung zählt nicht. */
export function duplicatesOf(files, size = 8) {
  const seen = new Map(), out = [], rows = files.map(({file, text}) => ({file, lines: text.split('\n').map((t, i) => ({t: t.trim(), n: i + 1})).filter(l => l.t.length > 3 && !/^(\/\/|\*|#|import |from |\}|\)|\]|<\/)/.test(l.t))})), taken = new Set();
  rows.forEach((r, a) => { for (let i = 0; i + size <= r.lines.length; i++) { const key = r.lines.slice(i, i + size).map(l => l.t).join('\n'); if (key.length < 160) continue; if (!seen.has(key)) seen.set(key, []); seen.get(key).push([a, i]); } });
  for (const spots of seen.values()) { if (spots.length < 2) continue; const [[a, i], [b, j]] = spots; if (taken.has(`${a}:${i}:${b}:${j}`) || (a === b && j < i + size)) continue; let n = 0; const A = rows[a].lines, B = rows[b].lines; while (i + n < A.length && j + n < B.length && A[i + n].t === B[j + n].t && !(a === b && i + n >= j)) { taken.add(`${a}:${i + n}:${b}:${j + n}`); n++; } if (n >= size) out.push({lines: n, spots: [[a, i], [b, j], ...spots.slice(2)].map(([f, k]) => ({file: rows[f].file, line: rows[f].lines[k].n}))}); }
  return out.sort((x, y) => y.lines - x.lines);
}
/** Wer benutzt wen: gelesen aus import, require und from. */
export function linksOf(files) {
  const names = new Set(files.map(f => f.file)), out = [], ENDS = ['', '.js', '.mjs', '.ts', '.tsx', '.jsx', '.vue', '.svelte', '/index.js', '/index.ts', '/index.tsx'];
  for (const {file, text} of files) {
    const to = new Set(); if (JS.test(file)) for (const m of text.matchAll(/(?:\bfrom|\bimport|\brequire\(|\bimport\()\s*['"]([^'"\n]+)['"]/g)) { if (!m[1].startsWith('.')) continue; const base = path.posix.join(path.posix.dirname(file), m[1].split('?')[0]), hit = ENDS.map(e => base + e).find(x => names.has(x)) ?? (/\.js$/.test(base) ? ['.ts', '.tsx'].map(e => base.replace(/\.js$/, e)).find(x => names.has(x)) : null); if (hit) to.add(hit); }
    if (/\.py$/.test(file)) for (const m of text.matchAll(/^\s*(?:from\s+(\.*[\w.]*)\s+import|import\s+([\w.]+))/gm)) { const x = m[1] ?? m[2], up = x.match(/^\.*/)[0].length, dir = up ? path.posix.join(path.posix.dirname(file), '../'.repeat(up - 1)) : '', base = path.posix.join(dir, x.slice(up).replaceAll('.', '/')), hit = [`${base}.py`, `${base}/__init__.py`].find(y => names.has(y)); if (hit) to.add(hit); }
    for (const t of to) if (t !== file) out.push({from: file, to: t});
  }
  return out;
}
/** «ui -> lib» heisst: Dateien in ui dürfen lib nicht benutzen. Eine Regel pro Zeile. */
export function readLayers(text) { return String(text ?? '').split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#')).slice(0, 50).map(l => { const m = l.match(/^([\w@./ -]+?)\s*(?:->|→)\s*([\w@./ -]+)$/); if (!m) throw new Error(`Diese Regel ist nicht lesbar: «${l.slice(0, 80)}». Beispiel: src/ui -> src/server`); return {from: m[1].trim().replace(/\/+$/, ''), to: m[2].trim().replace(/\/+$/, '')}; }); }
export const breaks = (links, rules) => links.flatMap(l => rules.filter(r => l.from.startsWith(`${r.from}/`) && l.to.startsWith(`${r.to}/`)).map(r => ({...l, rule: `${r.from} -> ${r.to}`})));
/** Ein Name, der im ganzen Projekt nur einmal vorkommt, wird nirgends benutzt. Nur ein Hinweis: Manches wird von aussen aufgerufen. */
export function unusedOf(files, links) {
  const count = new Map(); for (const {text} of files) for (const w of text.match(/[A-Za-z_$][\w$]*/g) ?? []) count.set(w, (count.get(w) ?? 0) + 1);
  const names = []; for (const {file, text} of files) { if (TESTS.test(file)) continue; const code = blank(text, /\.py$/.test(file)); for (const m of code.matchAll(/(?:^|[\s;{}])(?:(?:export\s+)?(?:async\s+)?(?:function\*?|class)|(?:export\s+)(?:const|let)|def|(?:private\s+|static\s+)*func|fun)\s+([A-Za-z_$][\w$]*)/g)) if (count.get(m[1]) === 1 && !/\boverride\b|@\w+\s*$/.test(code.slice(Math.max(0, m.index - 40), m.index + m[0].length)) && !/^(main|test|setUp|body|init|_.*)$/i.test(m[1])) names.push({file, name: m[1], line: lineAt(code, m.index + m[0].length)}); }
  const used = new Set(links.map(l => l.to)), linked = new Set(links.flatMap(l => [l.from, l.to])), all = files.map(f => f.text).join('\n'), lonely = files.filter(f => JS.test(f.file) && !TESTS.test(f.file) && !used.has(f.file) && linked.size > 3 && !/(^|\/)(index|main|app|server|config|[\w.-]+\.config)\.\w+$/i.test(f.file) && all.split(path.posix.basename(f.file)).length === 1 && !new RegExp(`['"/]${path.posix.basename(f.file).replace(/\.\w+$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"]`).test(all)).map(f => f.file);
  return {names, files: lonely};
}
export async function readCode(root, ref = 'HEAD') {
  const list = (await repo.git(root, ['ls-tree', '-r', '-l', '-z', ref])).split('\0').map(l => l.match(/^\d+ blob (\w+)\s+(\d+)\t(.+)$/s)).filter(m => m && CODE.test(m[3]) && !SKIP.test(m[3]) && +m[2] < 400_000).slice(0, 3000), out = await run('git', ['cat-file', '--batch'], {cwd: root, input: list.map(m => m[1]).join('\n') + '\n', maxOutput: 80_000_000, timeout: 60_000});
  // Die Längen gelten in Bytes, darum wird im Puffer gezählt.
  const data = Buffer.from(out.out), files = []; let at = 0; for (const m of list) { const e = data.indexOf(10, at); if (e < 0) break; files.push({file: m[3], text: data.subarray(e + 1, e + 1 + Number(m[2])).toString()}); at = e + 2 + Number(m[2]); } return files;
}
/** Zeilen, die beim Testen nie liefen. V8 meldet Bereiche, die innersten gelten. */
export function coverOf(text, scripts) {
  const hit = new Uint8Array(text.length); for (const functions of scripts) { const mine = new Uint8Array(text.length).fill(1); for (const f of functions) for (const r of f.ranges) mine.fill(r.count ? 1 : 0, r.startOffset, r.endOffset); for (let i = 0; i < hit.length; i++) hit[i] |= mine[i]; }
  let at = 0, all = 0, ran = 0; const missed = []; for (const [n, l] of text.split('\n').entries()) { const body = l.trim(); if (body && !/^(\/\/|\/?\*|[{}()[\];,]+$)/.test(body)) { all++; const from = at + l.indexOf(body); let ok = true; for (let i = from; i < from + body.length; i++) if (!hit[i]) { ok = false; break; } if (ok) ran++; else missed.push(n + 1); } at += l.length + 1; } return {all, ran, missed};
}
const spans = list => { const out = []; for (const n of list) { const l = out.at(-1); if (l && n === l[1] + 1) l[1] = n; else out.push([n, n]); } return out.map(([a, b]) => a === b ? String(a) : `${a} bis ${b}`); };

export const quality = {
  async codeCheck(id) {
    const project = this.project(id), head = (await repo.git(project.path, ['rev-parse', 'HEAD'])).trim(), key = `${head}:${project.layers ?? ''}`, cache = this.codeChecks ??= new Map(); if (cache.get(id)?.key === key) return cache.get(id).data;
    const files = await readCode(project.path), own = files.filter(f => !TESTS.test(f.file)), links = linksOf(files), dup = duplicatesOf(own), functions = own.flatMap(f => functionsOf(f.file, f.text)).sort((a, b) => b.score - a.score), unused = unusedOf(files, links), rules = readLayers(project.layers), debts = [];
    for (const {file, text} of files) for (const m of text.matchAll(/(?:\/\/|#|\/\*|\*|<!--)\s*(TODO|FIXME|HACK|XXX)\b:?\s*(.*)/g)) debts.push({file, line: lineAt(text, m.index), what: m[1], text: m[2].replace(/(\*\/|-->).*$/, '').trim().slice(0, 160)});
    await Promise.all(debts.slice(0, 40).map(async d => { const r = await run('git', ['blame', '-L', `${d.line},${d.line}`, '--porcelain', 'HEAD', '--', d.file], {cwd: project.path}); const at = Number(r.out.match(/^author-time (\d+)$/m)?.[1]); d.at = at ? at * 1000 : null; })); debts.sort((a, b) => (a.at ?? 9e15) - (b.at ?? 9e15));
    // Dateien, die sich im Kreis brauchen, lassen sich schlecht einzeln ändern.
    const to = new Map(); for (const l of links) to.set(l.from, [...(to.get(l.from) ?? []), l.to]); const circles = [], state = new Map(), walk = (f, way) => { state.set(f, 1); for (const n of to.get(f) ?? []) if (state.get(n) === 1) { if (circles.length < 10) circles.push([...way.slice(way.indexOf(n)), n]); } else if (!state.has(n)) walk(n, [...way, n]); state.set(f, 2); }; for (const f of to.keys()) if (!state.has(f)) walk(f, [f]);
    const data = {files: files.length, lines: files.reduce((n, f) => n + f.text.split('\n').length, 0), duplicates: {n: dup.length, lines: dup.reduce((n, d) => n + d.lines, 0), list: dup.slice(0, 15)}, hard: functions.filter(f => f.score > 15).slice(0, 15), hardAll: functions.filter(f => f.score > 15).length, unused: {names: unused.names.slice(0, 30), files: unused.files.slice(0, 20), n: unused.names.length + unused.files.length}, debts: {n: debts.length, list: debts.slice(0, 20)}, breaks: breaks(links, rules).slice(0, 30), rules: rules.length, circles, links: links.slice(0, 1500), measured: project.measured ?? null};
    cache.set(id, {key, data}); return data;
  },
  /** Neue Verstösse gegen den Aufbau. Alte bleiben liegen, sonst müsste jeder Auftrag erst aufräumen. */
  async checkLayers(task, project) {
    if (!project.layers || !task.base || task.kind === 'check') return null; const rules = readLayers(project.layers), [now, before] = await Promise.all([readCode(task.worktree), readCode(task.worktree, task.base)]), old = new Set(breaks(linksOf(before), rules).map(b => `${b.from}>${b.to}`)), fresh = breaks(linksOf(now), rules).filter(b => !old.has(`${b.from}>${b.to}`));
    if (!fresh.length) return null; this.log('warn', `Verstoss gegen den Aufbau: ${fresh[0].from} benutzt ${fresh[0].to}`, task); return this.needFix(task, `Der Aufbau des Projekts verbietet diese Verbindungen. Löse die Aufgabe ohne sie:\n${fresh.slice(0, 20).map(b => `- ${b.from} benutzt ${b.to} (Regel: ${b.rule})`).join('\n')}`, ['test']);
  },
  /** Lässt die Tests laufen und misst dabei, welche Zeilen dran waren und wo die Zeit bleibt. */
  async do_measure(task, project, signal) {
    if (!project.test) throw new Error('Dafür braucht das Projekt einen Testbefehl'); const folder = path.join(task.worktree, repo.ATTACHED, 'messung'), cover = path.join(folder, 'abdeckung'), speed = path.join(folder, 'tempo'); await mkdir(cover, {recursive: true, mode: 0o700}); await mkdir(speed, {recursive: true, mode: 0o700});
    try {
      const began = Date.now(), first = await this.shell(project.test, task, signal, {NODE_V8_COVERAGE: cover}); if (signal.aborted) return {status: 'gestoppt'}; const ms = Date.now() - began;
      const root = task.worktree, scripts = new Map(), inside = url => { if (!url?.startsWith('file:')) return null; let f; try { f = fileURLToPath(url); } catch { return null; } const r = path.relative(root, f).replaceAll(path.sep, '/'); return r && !r.startsWith('..') && !SKIP.test(r) && !TESTS.test(r) ? r : null; };
      for (const name of (await readdir(cover)).slice(0, 400)) { let j; try { j = JSON.parse(await readFile(path.join(cover, name), 'utf8')); } catch { continue; } for (const s of j.result ?? []) { const f = inside(s.url); if (f) { if (!scripts.has(f)) scripts.set(f, []); scripts.get(f).push(s.functions); } } }
      const list = []; for (const [file, runs] of scripts) { const text = await readFile(path.join(root, file), 'utf8').catch(() => null); if (text !== null && text.length < 500_000) list.push({file, ...coverOf(text, runs)}); }
      const code = (await readCode(root)).filter(f => /\.(m?js|cjs)$/.test(f.file) && !TESTS.test(f.file)), never = code.filter(f => !scripts.has(f.file)).map(f => f.file); let all = list.reduce((n, f) => n + f.all, 0), ran = list.reduce((n, f) => n + f.ran, 0);
      const second = list.length ? await this.shell(project.test, task, signal, {NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --cpu-prof "--cpu-prof-dir=${speed.replaceAll('\\', '/')}"`.trim()}) : null; if (signal.aborted) return {status: 'gestoppt'}; const hot = new Map();
      if (second) for (const name of (await readdir(speed)).slice(0, 200)) { let p; try { p = JSON.parse(await readFile(path.join(speed, name), 'utf8')); } catch { continue; } const nodes = new Map(p.nodes.map(n => [n.id, n])); (p.samples ?? []).forEach((s, i) => { const c = nodes.get(s)?.callFrame, f = inside(c?.url); if (!f) return; const key = `${f}\0${c.functionName || '(ohne Namen)'}\0${c.lineNumber + 1}`; hot.set(key, (hot.get(key) ?? 0) + (p.timeDeltas?.[i] ?? 0) / 1000); }); }
      const slow = [...hot].map(([k, t]) => { const [file, name, line] = k.split('\0'); return {file, name, line: Number(line), ms: Math.round(t)}; }).filter(x => x.ms >= 5).sort((a, b) => b.ms - a.ms).slice(0, 10), share = all ? ran / all : null, sec = `${(ms / 1000).toFixed(1).replace('.', ',')} s`; list.sort((a, b) => (b.all - b.ran) - (a.all - a.ran));
      project.measured = {at: Date.now(), commit: task.base, share, ms, green: first.code === 0, files: list.slice(0, 60).map(f => ({file: f.file, share: f.all ? f.ran / f.all : 1, missed: f.all - f.ran})), never: never.slice(0, 40), slow}; this.codeChecks?.delete(project.id);
      task.out.research = [first.code === 0 ? `Die Tests sind grün und brauchen ${sec}.` : `**Die Tests sind rot** (Code ${first.code}). Die Zahlen unten sind darum unvollständig.`, '', ...(share === null ? ['Die Abdeckung liess sich nicht messen. Das geht nur, wenn die Tests mit Node laufen und den Code direkt laden.'] : [`**Abdeckung: ${Math.round(share * 100)} % der Zeilen** in ${list.length} ${list.length === 1 ? 'Datei' : 'Dateien'}, die beim Testen geladen wurden.`, '', 'Hier fehlt am meisten:', ...list.filter(f => f.missed.length).slice(0, 12).map(f => `- \`${f.file}\`: ${Math.round(f.ran / f.all * 100)} %, nie gelaufen: Zeile ${spans(f.missed).slice(0, 8).join(', ')}${spans(f.missed).length > 8 ? ' und weitere' : ''}`)]), ...(never.length && share !== null ? ['', `Gar nicht geladen: ${never.slice(0, 15).map(f => `\`${f}\``).join(', ')}${never.length > 15 ? ` und ${never.length - 15} weitere` : ''}`] : []), ...(slow.length ? ['', 'Hier rechnet der Code am längsten:', ...slow.map(s => `- \`${s.file}\`, Zeile ${s.line}, ${s.name}: ${s.ms} ms`)] : [])].join('\n'); return null;
    } finally { await rm(folder, {recursive: true, force: true, maxRetries: 5}); await repo.cleanup(task.worktree); }
  },
  async do_leak(task, project, signal) {
    let site, browser; try {
      browser = await this.openChrome({signal}); site = await this.openSite(task, project, signal); const r = await leaks(browser, site.url, {signal, log: text => this.log('out', text, task)}); if (signal.aborted) return {status: 'gestoppt'}; if (!r.pressed.length) throw new Error('Auf der Startseite gibt es keinen Knopf, den RED Loop gefahrlos drücken kann');
      const j = judgeLeaks(r), mb = n => `${(n / 1e6).toFixed(1).replace('.', ',')} MB`, a = r.series[1], z = r.series.at(-1), bad = [j.heap && `Der Speicher wächst jede Runde: ${mb(a.heap)} auf ${mb(z.heap)}`, j.nodes && `Elemente bleiben liegen: ${a.nodes} auf ${z.nodes}`, j.listeners && `Ereignis-Horcher werden nicht entfernt: ${a.listeners} auf ${z.listeners}`].filter(Boolean);
      task.out.research = `${bad.length ? `**Verdacht auf ein Speicherleck.**\n\n${bad.map(b => `- ${b}`).join('\n')}\n\nEs kann auch gewollt sein, zum Beispiel wenn ein Knopf jedes Mal einen neuen Eintrag anlegt.` : '**Kein Leck gefunden.** Der Speicher bleibt stabil.'}\n\n${r.series.length} Runden, gedrückt: ${r.pressed.map(p => `«${p}»`).join(', ')}.\n\n${r.series.map((s, i) => `- Runde ${i + 1}: ${mb(s.heap)}, ${s.nodes} Elemente, ${s.listeners} Horcher`).join('\n')}`; return null;
    } catch (error) { if (signal.aborted) return {status: 'gestoppt'}; throw error; } finally { await browser?.close(); await site?.stop(); await repo.cleanup(task.worktree).catch(() => {}); }
  },
  /** Probiert einen Datenbank-Umbau an einer Kopie. Das Original wird nur gelesen. */
  async do_dbtest(task, project, signal) {
    if (!project.db || !project.migrate) throw new Error('Trage beim Projekt die SQLite-Datei und den Umbau-Befehl ein'); const source = path.resolve(project.path, project.db), folder = path.join(task.worktree, repo.ATTACHED), copy = path.join(folder, 'kopie.sqlite'); await mkdir(folder, {recursive: true}); let sqlite; try { sqlite = await import('node:sqlite'); } catch { throw new Error('Dieses Node kann SQLite noch nicht. Nötig ist Node 22.13 oder neuer'); }
    const quote = n => `"${String(n).replaceAll('"', '""')}"`, look = file => { const db = new sqlite.DatabaseSync(file, {readOnly: true}); try { const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(t => t.name); return {ok: Object.values(db.prepare('PRAGMA integrity_check').get())[0], keys: db.prepare('PRAGMA foreign_key_check').all().length, tables: Object.fromEntries(tables.map(t => [t, {rows: Number(db.prepare(`SELECT count(*) n FROM ${quote(t)}`).get().n), columns: db.prepare(`PRAGMA table_info(${quote(t)})`).all().map(c => c.name)}]))}; } finally { db.close(); } };
    // Mit VACUUM INTO kommt auch mit, was noch im Schreibprotokoll steht. Einfaches Kopieren würde das verlieren.
    try { const db = new sqlite.DatabaseSync(source, {readOnly: true}); try { db.exec(`VACUUM INTO '${copy.replaceAll("'", "''")}'`); } finally { db.close(); } } catch (error) { throw new Error(`Die Datenbank ist nicht lesbar: ${error.message}`); }
    const before = look(copy), go = () => this.shell(project.migrate, task, signal, {RED_LOOP_DB: copy}), first = await go(); if (signal.aborted) return {status: 'gestoppt'}; if (first.code !== 0) throw new Error(`Der Umbau scheitert schon an der Kopie: ${first.out.trim().slice(-300)}`);
    const after = look(copy), second = await go(); if (signal.aborted) return {status: 'gestoppt'}; const again = second.code === 0 ? look(copy) : null, rows = [], bad = [];
    for (const t of new Set([...Object.keys(before.tables), ...Object.keys(after.tables)])) { const a = before.tables[t], b = after.tables[t]; if (!b) bad.push(`Tabelle «${t}» ist weg, darin waren ${a.rows} Einträge`); else if (!a) rows.push(`- neue Tabelle «${t}» mit ${b.rows} Einträgen`); else { const gone = a.columns.filter(c => !b.columns.includes(c)), fresh = b.columns.filter(c => !a.columns.includes(c)); if (b.rows < a.rows) bad.push(`«${t}» hat nur noch ${b.rows} statt ${a.rows} Einträge`); if (gone.length) bad.push(`«${t}» verliert die Spalten ${gone.join(', ')}`); rows.push(`- «${t}»: ${b.rows} Einträge${fresh.length ? `, neu: ${fresh.join(', ')}` : ''}`); } }
    if (after.ok !== 'ok') bad.push(`Die Datei ist danach beschädigt: ${after.ok}`); if (after.keys > before.keys) bad.push(`${after.keys - before.keys} Verweise zeigen ins Leere`); if (!again) bad.push('Ein zweites Mal ausgeführt bricht der Umbau ab'); else if (JSON.stringify(again) !== JSON.stringify(after)) bad.push('Ein zweites Mal ausgeführt ändert der Umbau die Daten nochmals');
    task.out.research = `${bad.length ? `**Noch nicht bereit.** ${bad.length} ${bad.length === 1 ? 'Problem' : 'Probleme'}:\n\n${bad.map(b => `- ${b}`).join('\n')}` : '**Der Umbau klappt** an einer Kopie deiner Daten. Nichts ging verloren, auch beim zweiten Mal.'}\n\nDanach:\n\n${rows.join('\n')}\n\nDeine echte Datenbank wurde nur gelesen.`; task.dbOk = !bad.length; await rm(copy, {force: true}); return null;
  },
};
