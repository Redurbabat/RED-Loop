/** Bessere KI-Arbeit: wer hier was am besten kann, häufige Fehler, klickbarer Entwurf, einzeln annehmen, Übriggebliebenes, Tempo und veraltete Anleitungen. */
import {copyFile, mkdir, readFile} from 'node:fs/promises';
import path from 'node:path';
import {ENGINES} from './engines.mjs';
import {run} from './exec.mjs';
import * as repo from './git.mjs';
import {best, report} from './learn.mjs';
import {TESTS, linksOf, readCode, unusedOf} from './quality.mjs';
import {KINDS} from './roles.mjs';

const DAY = 86_400_000, middle = l => { const x = [...l].sort((a, b) => a - b); return x.length ? x[Math.floor(x.length / 2)] : null; };

// ---- 32: Fehler, die eine KI immer wieder macht. Erkannt an der Meldung, ohne KI.
export const FAULTS = {
  syntax:  [/SyntaxError|Unexpected token|unexpected indent|IndentationError|Parse error|expected ';'/, 'Der Code war nicht lesbar', 'Lies jede geänderte Datei am Schluss nochmals ganz: Klammern, Kommas und Anführungszeichen müssen aufgehen.'],
  imports: [/Cannot find (?:module|package)|ERR_MODULE_NOT_FOUND|ModuleNotFoundError|No module named|does not provide an export|is not exported/, 'Eine benutzte Datei oder ein Paket fehlte', 'Prüfe bei jedem Import, ob es Datei, Paket und Namen wirklich gibt.'],
  names:   [/ReferenceError|is not defined|NameError|Cannot find name|cannot find '\w+' in scope|undeclared identifier/, 'Ein Name wurde benutzt, den es nicht gibt', 'Benutze nur Namen, die in dieser Datei erklärt oder eingebunden sind.'],
  types:   [/\berror TS\d+|is not assignable to|TypeError|AttributeError|cannot convert value|Cannot read propert/, 'Falsche Art von Wert, zum Beispiel leer statt Text', 'Rechne damit, dass ein Wert leer oder von anderer Art ist, und schau die echten Datenformen nach.'],
  tests:   [/AssertionError|assert\.|Expected.*(?:Received|but)|FAIL(?:ED)?\b|not ok \d+|✖|✗/, 'Bestehende Tests wurden rot', 'Lies zuerst die Tests zu den Dateien, die du änderst, und ändere kein Verhalten, das sie festhalten.'],
  look:    [/Kontrast|abgeschnitten|überlapp|zu klein|44 ?px|Handy-Ansicht|unlesbar/i, 'Die Oberfläche war nicht sauber', 'Prüfe Kontrast, Handybreite und Knöpfe ab 44 px, bevor du fertig meldest.'],
  safety:  [/Sicherheitslücke|XSS|Injection|ohne Anmeldung|ohne Erlaubnis|Schlüssel im Code|Path Traversal/i, 'Eine Sicherheitslücke kam hinein', 'Behandle jede Eingabe als fremd und prüfe bei jeder neuen Adresse, wer sie benutzen darf.'],
  gaps:    [/fehlt (?:noch|im|die|der|das|ein)|nicht umgesetzt|unvollständig|vergessen|nur teilweise/i, 'Ein Teil des Auftrags fehlte', 'Geh den Auftrag am Schluss Satz für Satz durch und hake jeden Punkt ab.'],
};
export const faultsIn = text => Object.keys(FAULTS).filter(k => FAULTS[k][0].test(String(text))).slice(0, 2);
/** Nur, was wirklich öfter vorkam: mindestens zweimal in den letzten 60 Tagen. */
export function usual(list, engine, now = Date.now()) {
  const n = {}; for (const f of list ?? []) if (f.engine === engine && now - f.at < 60 * DAY) n[f.key] = (n[f.key] ?? 0) + 1;
  return Object.entries(n).filter(([k, v]) => v >= 2 && FAULTS[k]).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([key, n]) => ({key, n, what: FAULTS[key][1], tip: FAULTS[key][2]}));
}

// ---- 33: Der Entwurf ist eine einzige Seite, ohne Netz und ohne Zugriff auf RED Loop.
export const MOCK_CSP = "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'; frame-ancestors 'self'";
export function readMock(text) {
  const html = (text.match(/```(?:html)?\s*\n([\s\S]*?)```/i)?.[1] ?? text.match(/<!doctype html[\s\S]*<\/html>/i)?.[0] ?? '').trim(), note = text.replace(/```(?:html)?\s*\n[\s\S]*?```/i, '').replace(/<!doctype html[\s\S]*<\/html>/i, '').trim();
  if (!/<(?:html|body|main|div)\b/i.test(html)) return {error: 'Es fehlt die Seite. Schreib sie ganz in einen Block ```html'};
  if (!/<(?:button|a|input|select|summary|label)\b|onclick|addEventListener/i.test(html)) return {error: 'Auf der Seite lässt sich nichts anklicken'};
  if (/<(?:script|link|img|iframe)\b[^>]*\b(?:src|href)\s*=\s*["']?(?:https?:)?\/\//i.test(html)) return {error: 'Die Seite lädt etwas aus dem Internet. Alles muss in der einen Datei stehen'};
  return html.length > 400_000 ? {error: 'Die Seite ist zu gross'} : {html, note: note.slice(0, 4000)};
}

// ---- 34: Eine Änderung in einzelne Stellen zerlegen.
export function pieces(diff) {
  return diff.split(/^(?=diff --git )/m).filter(p => p.startsWith('diff --git ')).map(part => {
    const lines = part.replace(/\n$/, '').split('\n'), first = lines.findIndex(l => l.startsWith('@@ ')), head = first < 0 ? lines : lines.slice(0, first), of = p => head.find(l => l.startsWith(p))?.slice(p.length).replace(/\t$/, ''), hunks = [];
    if (first >= 0) for (const l of lines.slice(first)) l.startsWith('@@ ') ? hunks.push([l]) : hunks.at(-1).push(l);
    const names = head[0].match(/^diff --git a\/(.+) b\/(.+)$/), from = of('--- a/') ?? of('rename from ') ?? names?.[1], to = of('+++ b/') ?? of('rename to ') ?? names?.[2];
    return {path: to ?? from, from, added: head.some(l => l.startsWith('new file')), gone: head.some(l => l.startsWith('deleted file')), moved: head.some(l => l.startsWith('rename ')), head, hunks};
  });
}
export const pieceKey = hunk => hunk.match(/^@@ [^@]+ @@/)?.[0] ?? '';

// ---- 38: Wörter, die mit dieser Änderung aus dem Code verschwunden sind, in den Anleitungen aber noch stehen.
export function lostWords(diff) {
  const words = new Set(), now = new Set(), take = (set, l) => { for (const m of l.matchAll(/--[a-z][\w-]{2,}|\b[a-z]+(?:[A-Z][a-z0-9]+)+\b|\b[A-Z][A-Z0-9]+_[A-Z0-9_]+\b|\b[a-z]+_[a-z0-9_]+\b/g)) set.add(m[0]); for (const m of l.matchAll(/(['"`>])([^'"`<>{}$\n]{4,40})(?=['"`<])/g)) if (/^[A-Za-zÄÖÜäöüß/][\wÄÖÜäöüß ./-]+$/.test(m[2].trim())) set.add(m[2].trim()); };
  for (const p of pieces(diff)) { if (DOCS.test(p.path) || TESTS.test(p.path)) continue; if (p.gone || p.moved) words.add(p.from); for (const h of p.hunks) for (const l of h) if (l[0] === '-') take(words, l.slice(1)); else if (l[0] === '+') take(now, l.slice(1)); }
  return [...words].filter(w => !now.has(w) && w.length >= 4).slice(0, 80);
}
const DOCS = /\.(md|mdx|rst|adoc)$/i;

export const besser = {
  /** Wer kann in diesem Projekt was? Reicht es hier noch nicht für ein Urteil, steht das dabei. */
  abilities(id) {
    this.project(id); const marks = this.store.stats.marks, here = marks.filter(m => m.project === id), rows = report(here), kinds = [...new Set(here.map(m => m.kind))].filter(k => KINDS[k]);
    return {kinds: kinds.map(kind => {
      const list = rows.filter(r => r.kinds[kind]).map(r => { const mine = [...new Map(here.map(m => [m.task, m])).values()].filter(m => m.engine === r.engine && m.kind === kind); return {engine: r.engine, label: r.label, n: mine.length, score: r.kinds[kind].score, first: mine.filter(m => m.result === 'ja' && !m.wishes).length, ms: middle(mine.map(m => m.ms).filter(Boolean))}; }).sort((a, b) => b.score - a.score || b.n - a.n), sure = list.filter(r => r.n >= 3).map(r => r.engine);
      return {kind, label: KINDS[kind].label, list, best: sure.length > 1 ? best(here, kind, sure) : null, close: sure.length > 1};
    }), faults: Object.keys(ENGINES).map(e => ({engine: e, label: ENGINES[e].label, list: usual((this.store.stats.faults ?? []).filter(f => f.project === id), e)})).filter(x => x.list.length), auto: this.config.roles.developer === 'auto'};
  },
  faultList() { return Object.keys(ENGINES).map(e => ({engine: e, label: ENGINES[e].label, list: usual(this.store.stats.faults, e)})).filter(x => x.list.length); },
  noteFault(task, text) {
    const engine = task.builder; if (!engine) return; const list = this.store.stats.faults ??= []; let any = false;
    for (const key of faultsIn(text)) if (!list.some(f => f.task === task.id && f.key === key)) { list.push({at: Date.now(), task: task.id, project: task.project, engine, key}); any = true; }
    if (any) { list.splice(0, list.length - 500); this.store.saveStats().catch(() => {}); }
  },
  faultText(engine) { const list = usual(this.store.stats.faults, engine); return list.length ? `DAS GING BEI DIR SCHON ÖFTER SCHIEF (achte diesmal besonders darauf):\n${list.map(f => `- ${f.what}, ${f.n}-mal. ${f.tip}`).join('\n')}` : null; },

  // ---- Klickbarer Entwurf
  async do_mock(task, project, signal) {
    const old = task.mock && await readFile(this.mockFile(task.mock), 'utf8').catch(() => null);
    const {got, end} = await this.askShape(task, `Du bist der UI/UX-Designer. Baue zu diesem Auftrag einen klickbaren Entwurf, damit der Besitzer ihn ausprobieren kann, bevor jemand die echte App ändert. Sieh dir zuerst die Oberfläche des Projekts an und übernimm Farben, Schrift, Abstände und Wörter. Ändere nichts am Projekt.\n\nEine einzige HTML-Datei: alles CSS und JavaScript darin, nichts aus dem Internet, kein Speichern im Browser. Beispieldaten sind erfunden und klar als Beispiel erkennbar. Alle wichtigen Wege lassen sich durchklicken, auch leer und Fehler. Gut lesbar am Handy und am Computer.\n\nAntworte mit der ganzen Datei in einem Block \`\`\`html und darunter höchstens fünf kurzen Sätzen: was man ausprobieren soll und was noch offen ist.\n\nAUFTRAG:\n${task.text}${old ? `\n\nBISHERIGER ENTWURF (Material, ändere ihn nach dem Auftrag):\n${old.slice(0, 120_000)}` : ''}`, readMock, signal, [], 'designer'); if (end) return end;
    const save = await this.resultFolder(task); await save('entwurf.html', got.html); task.out.research = `Der Entwurf ist fertig. Klick ihn durch. Er ist nur ein Muster, deine App ist unverändert.${got.note ? `\n\n${got.note}` : ''}`;
    if (this.hasChrome()) try { await this.chrome(async b => { const list = []; for (const [name, width, height] of [['Handy', 390, 844], ['Computer', 1280, 800]]) { const page = await b.page({width, height}); await page.html(got.html); list.push({name, data: await page.photo()}); } task.photos = await this.keepShots(task, list); task.photo = task.photos[0].file; }, signal); } catch (error) { if (signal.aborted) return {status: 'gestoppt'}; task.notes.push(`Keine Vorschau: ${error.message}`); }
    return null;
  },
  mockFile(id) { const t = this.task(id); if (t.kind !== 'mock' || !t.files?.length) throw new Error('Hier gibt es keinen Entwurf'); return path.join(this.store.home, 'ergebnisse', t.id, 'entwurf.html'); },
  /** `build` macht aus dem Entwurf einen Auftrag, sonst entsteht ein neuer Entwurf mit dem Wunsch. */
  async fromMock(id, {text = '', build = false} = {}) {
    const t = this.task(id); this.mockFile(id); text = String(text).trim().slice(0, 5000); if (!build && !text) throw new Error('Bitte den Änderungswunsch eingeben');
    const x = await this.addTask({project: t.project, kind: build ? 'design' : 'mock', text: build ? `${t.text}${text ? `\n\n${text}` : ''}` : `${t.text}\n\nÄnderung am Entwurf: ${text}`, extra: {mock: id}}); return {id: x.id};
  },
  async mockText(task) {
    if (!task.mock || task.kind === 'mock' || !task.worktree) return null; let file; try { file = this.mockFile(task.mock); } catch { return null; }
    const to = path.join(task.worktree, repo.ATTACHED, 'entwurf.html'); await mkdir(path.dirname(to), {recursive: true}); if (!await copyFile(file, to).then(() => true, () => false)) return null;
    return `ENTWURF: Der Besitzer hat diesen klickbaren Entwurf ausprobiert und gutgeheissen. Er liegt in ${repo.ATTACHED}/entwurf.html. Baue Aufbau, Wörter und Abläufe genau so, aber mit den Mitteln und dem Stil dieses Projekts. Beispieldaten gehören nicht in die App.`;
  },

  // ---- Einzeln annehmen
  async keepParts(id, {commit, drop} = {}) {
    await this.tryEnd(id); const task = this.task(id); if (task.status !== 'freigabe' || task.proposal || !task.worktree) throw new Error('Das geht nur bei Aufträgen, die auf Freigabe warten');
    if (!commit || commit !== task.commit) throw new Error('Der Stand hat sich geändert. Bitte neu ansehen'); if (this.busy) throw new Error('Einen Moment, es läuft noch etwas');
    if (!Array.isArray(drop) || !drop.length || drop.length > 2000) throw new Error('Wähle zuerst, was wegfallen soll');
    const all = pieces(await repo.diffOf(task.worktree, task.base, task.commit)), tree = task.worktree; let gone = 0, patch = ''; const whole = [];
    for (const d of drop) if (!all.some(p => p.path === d?.path)) throw new Error('Diese Stelle gibt es nicht mehr. Bitte neu ansehen');
    for (const p of all) {
      const mine = drop.filter(d => d.path === p.path); if (!mine.length) continue; const keys = new Set(mine.map(d => d.at)), hit = p.hunks.filter(x => keys.has(pieceKey(x[0])));
      if (keys.has('*') || (hit.length === p.hunks.length && hit.length)) { whole.push(p); gone += Math.max(1, p.hunks.length); continue; }
      if (hit.length !== keys.size) throw new Error('Diese Stelle gibt es nicht mehr. Bitte neu ansehen');
      patch += `${p.head.join('\n')}\n${hit.map(x => x.join('\n')).join('\n')}\n`; gone += hit.length;
    }
    if (whole.length === all.length) throw new Error('Dann bleibt nichts übrig. Nimm «Verwerfen»');
    this.busy = id;
    try {
      if (patch) { const r = await run('git', ['apply', '-R', '--whitespace=nowarn', '-'], {cwd: tree, input: patch}); if (r.code !== 0) throw new Error('Diese Stellen hängen zusammen und lassen sich nicht einzeln weglassen'); }
      for (const p of whole) { if (p.added || p.moved) await repo.git(tree, ['rm', '-q', '-f', '--', p.path]); if (!p.added) await repo.git(tree, ['checkout', task.base, '--', p.from]); }
      await repo.commitAll(tree, `RED Loop: ohne ${gone} ${gone === 1 ? 'Stelle' : 'Stellen'}`);
    } catch (error) { await repo.git(tree, ['reset', '-q', '--hard', task.commit]).catch(() => {}); throw error; } finally { this.busy = null; }
    // Der Rest muss für sich allein laufen: darum nochmals testen.
    Object.assign(task, {status: 'wartet', steps: [...task.steps, 'test', 'shot', 'report'], step: task.steps.length, fixes: 0, notes: [`${gone} ${gone === 1 ? 'Stelle' : 'Stellen'} hast du weggelassen`], commit: null, tested: null, photo: null, photos: [], diffs: [], updated: Date.now()});
    this.protocol('Nur einen Teil behalten', task, {weg: gone}); await this.changed(); this.tick(); return {gone};
  },

  // ---- Nach der Arbeit: Was ist jetzt übrig, was stimmt in der Anleitung nicht mehr, wurde es langsamer?
  async afterWork(task, project) {
    if (!['build', 'design', 'local'].includes(task.kind)) return null; task.leftover = []; task.stale = [];
    try {
      const diff = await repo.diffOf(task.worktree, task.base), touched = pieces(diff);
      if (touched.some(p => p.hunks.some(h => h.some(l => l[0] === '-')))) {
        const [now, before] = await Promise.all([readCode(task.worktree), readCode(task.worktree, task.base)]), old = new Set(unusedOf(before, linksOf(before)).names.map(x => `${x.file}:${x.name}`)), had = new Set(before.flatMap(f => f.text.match(/[A-Za-z_$][\w$]*/g) ?? []));
        // Nur was es vorher schon gab und gebraucht wurde. Neues ist vielleicht für den nächsten Auftrag.
        task.leftover = unusedOf(now, linksOf(now)).names.filter(x => had.has(x.name) && !old.has(`${x.file}:${x.name}`)).slice(0, 12);
      }
      const words = lostWords(diff);
      if (words.length) { const has = async (word, spec) => (await run('git', ['-c', 'core.quotepath=off', 'grep', '-n', '-I', '-F', ...(/^\w+$/.test(word) ? ['-w'] : []), '-e', word, 'HEAD', '--', ...spec], {cwd: task.worktree, maxOutput: 200_000})).out; const DOC = ['*.md', '*.mdx', '*.rst', '*.adoc'], skip = /^HEAD:(?:.*\/)?(?:CHANGELOG|HISTORY|NEWS|LICENSE)/i;
        for (const word of words) { const lines = (await has(word, DOC)).split('\n').filter(l => l && !skip.test(l)); if (!lines.length || (await has(word, ['.', ...DOC.map(d => `:!${d}`)])).trim()) continue; const m = lines[0].match(/^HEAD:(.+?):(\d+):/); if (m) task.stale.push({word, file: m[1], line: Number(m[2])}); if (task.stale.length >= 10) break; } }
    } catch (error) { this.log('info', `Nachschau übersprungen: ${error.message}`, task); }
    if (task.stale.length && project.keepDocs === 'an' && !task.docsAsked) {
      task.docsAsked = true; task.problem = staleText(task.stale); task.steps.splice(task.step + 1, 0, 'fix', ...(project.test ? ['test'] : []), 'report'); this.log('info', 'Die Anleitung nennt Dinge, die es nicht mehr gibt. Sie wird nachgeführt', task); return true;
    }
    return null;
  },
  /** Behebt, was die Nachschau gefunden hat: Anleitung nachziehen oder Übriggebliebenes entfernen. */
  async tidyTask(id, what) {
    const t = this.task(id), text = what === 'anleitung' && t.stale?.length ? staleText(t.stale) : what === 'uebrig' && t.leftover?.length ? `Seit dieser Änderung wird das vermutlich nicht mehr gebraucht. Prüfe es, auch in Tests und Konfiguration, und entferne, was sicher unbenutzt ist:\n${t.leftover.map(x => `- ${x.name} in ${x.file}:${x.line}`).join('\n')}` : null;
    if (!text) throw new Error('Hier gibt es nichts aufzuräumen'); const project = this.project(t.project), lessons = [...project.lessons ?? []]; await this.change(id, text); project.lessons = lessons; await this.changed();
  },
  /** Ladezeit vorher und nachher, je der mittlere von drei Aufrufen. Kleine Unterschiede sind Zufall und zählen nicht. */
  notePace(task, when, ms) {
    if (!Number.isFinite(ms)) return; task.pace = {...(when === 'vorher' ? {} : task.pace), [when]: Math.round(ms)}; const {vorher: a, nachher: b} = task.pace;
    if (a && b && b > a * 1.4 && b - a > 250) { task.pace.slow = true; const note = `Die App lädt langsamer als vorher: ${(b / 1000).toFixed(1)} statt ${(a / 1000).toFixed(1)} Sekunden`; if (!task.notes.includes(note)) task.notes.push(note); this.log('warn', note, task); }
  },
};
const staleText = list => `Die Anleitung passt nicht mehr zum Code. Diese Wörter gibt es im Code nicht mehr. Führe die Stellen nach und lies den Abschnitt darum herum mit. Ändere nur Anleitungen, keinen Code:\n${list.map(s => `- «${s.word}» in ${s.file}, Zeile ${s.line}`).join('\n')}`;
export const loadTime = async (page, url) => { const all = []; for (let i = 0; i < 3; i++) { await page.go(url); const ms = await page.run("(() => { const n = performance.getEntriesByType('navigation')[0]; return n ? Math.max(n.loadEventEnd, n.domContentLoadedEventEnd) : null; })()").catch(() => null); if (ms) all.push(ms); } return middle(all); };
