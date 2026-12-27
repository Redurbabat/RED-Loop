/** Whiteboard, zweiter Teil: Tafel in Tafel, Web-Anfrage, E-Mail-Entwurf, Warten auf ein Ja, Verlauf und Abspielen. */
import {mkdir, readFile, rename, rm, stat, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {STEPS} from './roles.mjs';
import {judgeText, stripHidden} from './shield.mjs';

const report = t => t.out.research ?? t.out.develop ?? '', KEEP = 40, GAP = 10 * 60_000;
/** Ersetzt $EINGABE durch das Ergebnis der Karten davor, passend zur Stelle: Adresse, JSON oder Text. */
export const fillIn = (text, value, how = 'text') => text.replace(/\$EINGABE\b/g, () => how === 'url' ? encodeURIComponent(value.trim()) : how === 'json' ? JSON.stringify(value).slice(1, -1) : value);
/** Erste Zeile Methode und Adresse, danach Kopfzeilen, nach einer Leerzeile der Inhalt. */
export function readRequest(text) {
  const [first, ...rest] = text.replaceAll('\r', '').trim().split('\n'), m = first.trim().match(/^(?:(GET|POST|PUT|PATCH|DELETE)\s+)?(https?:\/\/\S+)$/i); if (!m || !URL.canParse(m[2].replaceAll('$EINGABE', 'x'))) throw new Error('Die erste Zeile muss so aussehen: GET https://beispiel.ch/daten');
  const at = rest.findIndex(l => !l.trim()), lines = (at < 0 ? rest : rest.slice(0, at)).filter(l => l.trim()), headers = {}; for (const l of lines) { const x = l.match(/^([\w-]{1,60}):\s*(.*)$/); if (!x) throw new Error(`Diese Zeile verstehe ich nicht: ${l.slice(0, 60)}. Vor dem Inhalt braucht es eine Leerzeile`); headers[x[1]] = x[2].trim(); }
  const method = (m[1] ?? 'GET').toUpperCase(), body = at < 0 ? '' : rest.slice(at + 1).join('\n').trim(); if (body && method === 'GET') throw new Error('Eine GET-Anfrage hat keinen Inhalt. Nimm POST'); return {method, url: m[2], headers, body};
}
/** «An:», «Betreff:», Leerzeile, Text. */
export function readMail(text) {
  const [head, ...rest] = text.replaceAll('\r', '').trim().split(/\n\s*\n/), get = k => head.match(new RegExp(`^${k}:[ \\t]*(.+)$`, 'im'))?.[1].trim() ?? '', to = get('An').split(/[,;]\s*/).filter(Boolean), subject = get('Betreff').slice(0, 300);
  if (to.length > 50 || to.some(a => !/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(a))) throw new Error('Bei «An:» steht keine gültige Adresse'); if (!subject || !rest.join('').trim()) throw new Error('Eine E-Mail braucht «An:», «Betreff:», eine Leerzeile und Text'); return {to, subject, body: rest.join('\n\n').trim()};
}
/** Ein Entwurf, den jedes Mailprogramm öffnet. X-Unsent macht ihn in Outlook gleich bearbeitbar. */
export const mailFile = ({to, subject, body}) => { const word = s => /^[\x20-\x7e]*$/.test(s) ? s : (s.match(/.{1,14}/gsu) ?? []).map(p => `=?utf-8?B?${Buffer.from(p).toString('base64')}?=`).join('\r\n '); return [`To: ${to.join(', ')}`, `Subject: ${word(subject.replace(/[\r\n]+/g, ' '))}`, 'X-Unsent: 1', 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', Buffer.from(body.replace(/\r?\n/g, '\r\n')).toString('base64').replace(/.{76}/g, '$&\r\n'), ''].join('\r\n'); };

export const canvas = {
  /** Setzt für jede Karte «Andere Tafel» deren KIs ein. Vorne kommt herein, was davor steht, hinten geht das Ergebnis weiter. */
  flatten(board, way = [board.id]) {
    if (!board.nodes.some(n => n.kind === 'tafel')) return board; let {nodes, edges} = board; const starts = new Map();
    for (const n of board.nodes.filter(x => x.kind === 'tafel')) {
      if (!n.ref) throw new Error('Bei einer Karte «Andere Tafel» ist noch keine gewählt'); if (way.includes(n.ref)) throw new Error('Eine Tafel kann sich nicht selbst enthalten'); if (way.length > 3) throw new Error('Tafeln lassen sich höchstens dreimal ineinander legen'); const inner = this.flatten(this.board(n.ref), [...way, n.ref]), key = id => `${n.id}-${id}`;
      const copies = inner.nodes.filter(x => !['clock', 'area'].includes(x.type)).map(x => ({...x, id: key(x.id), ...(x.type === 'ai' ? {task: n.inner?.[x.id] ?? null, from: {card: n, id: x.id}} : {})})), has = new Set(copies.map(x => x.id)), links = inner.edges.map(e => ({...e, from: key(e.from), to: key(e.to)})).filter(e => has.has(e.from) && has.has(e.to)), ais = copies.filter(x => x.type === 'ai'), kind = id => copies.find(x => x.id === id)?.type; if (!ais.length) throw new Error(`In der Tafel «${this.board(n.ref).name}» ist keine KI`);
      const first = ais.filter(a => !links.some(e => e.to === a.id && ['ai', 'when'].includes(kind(e.from)))), last = ais.filter(a => !links.some(e => e.from === a.id && (kind(e.to) === 'ai' || kind(e.to) === 'when' && links.some(x => x.from === e.to)))), bare = ais.filter(a => !links.some(e => e.to === a.id && kind(e.from) === 'folder')), own = this.board(n.ref).project;
      const of = id => nodes.find(x => x.id === id)?.type, more = edges.filter(e => e.to === n.id).flatMap(e => (of(e.from) === 'folder' ? own ? [] : bare : first).map(a => ({...e, to: a.id}))).concat(edges.filter(e => e.from === n.id).flatMap(e => last.map(a => ({...e, from: a.id})))); if (own) { const id = key('ordner'); copies.push({id, type: 'folder', ref: own}); links.push(...bare.map(a => ({from: id, to: a.id}))); }
      starts.set(n.id, first.map(a => a.id)); nodes = nodes.filter(x => x !== n).concat(copies); edges = edges.filter(e => e.from !== n.id && e.to !== n.id).concat(links, more);
    }
    return {...board, nodes, edges, starts};
  },
  /** Merkt sich, welcher Auftrag zu welcher Karte gehört, auch bei Karten aus einer anderen Tafel. */
  tie(node, id) { const {card, id: inner} = node.from ?? {}; node.task = id; if (!card) return; (card.inner ??= {})[inner] = id; this.tie(card, id); },
  /** Alles, was davor herauskam. */
  given(task) { return (task.inputs ?? []).map(id => this.state.tasks.find(t => t.id === id)).filter(t => t && t.status !== 'ausgelassen').map(report).join('\n\n'); },

  async do_web(task, project, signal) {
    if (task.asks === 'ja' && task.answers) { task.asks = null; if (/^nein\b/i.test(task.answers.text)) { task.out.research = ''; throw new Error('Du hast die Antwort abgelehnt, weil sie auffällig war'); } return null; }
    if (!this.may(project.id, 'web')) throw new Error('In diesem Projekt ist das Internet gesperrt. Das stellst du bei den Rechten um'); const q = readRequest(task.text), input = this.given(task), url = fillIn(q.url, input, 'url'), body = q.body ? fillIn(q.body, input, /^[[{]/.test(q.body) ? 'json' : 'text') : undefined; if (/^[[{]/.test(q.body) && !Object.keys(q.headers).some(k => /^content-type$/i.test(k))) q.headers['content-type'] = 'application/json';
    let r; try { r = await fetch(url, {method: q.method, headers: q.headers, body, redirect: q.method === 'GET' ? 'follow' : 'manual', signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)])}); } catch (error) { if (signal.aborted) return {status: 'gestoppt'}; throw new Error(`${new URL(url).host} antwortet nicht: ${error.cause?.code ?? error.message}`); }
    const parts = []; let size = 0; for await (const c of r.body ?? []) { size += c.length; if (size > 5_000_000) throw new Error('Die Antwort ist grösser als 5 MB'); parts.push(c); } const data = Buffer.concat(parts), type = r.headers.get('content-type') ?? '', words = /text|json|xml|javascript|csv/.test(type) || !type;
    let text = words ? data.toString('utf8') : ''; if (/html/.test(type)) text = text.replace(/<(script|style|noscript)\b[^]*?<\/\1>/gi, '').replace(/<\/(p|div|li|h\d|tr|section|article)>|<br[^>]*>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
    if (!words && data.length) { const folder = path.join(this.store.home, 'ergebnisse', task.id), name = `antwort.${{'image/png': 'png', 'image/jpeg': 'jpg', 'application/pdf': 'pdf', 'application/zip': 'zip'}[type.split(';')[0]] ?? 'bin'}`; await mkdir(folder, {recursive: true, mode: 0o700}); await writeFile(path.join(folder, name), data, {mode: 0o600}); task.files = [{name, size: data.length}]; text = `Die Antwort ist eine Datei (${type.split(';')[0]}).`; }
    if (!r.ok) throw new Error(`${new URL(url).host} meldet ${r.status}: ${text.trim().slice(0, 200) || r.statusText}`); const bad = judgeText(text); task.out.research = stripHidden(text).trim().slice(0, 20_000) || `Erledigt, ohne Inhalt in der Antwort (${r.status}).`; if (!bad.length) return null;
    Object.assign(task, {asks: 'ja', shown: task.out.research.slice(0, 6000), questions: [`Die Antwort von ${new URL(url).host} ${bad.join(' und ')}. Trotzdem an die nächste KI geben?`]}); return {status: 'frage'};
  },
  /** Schreibt nur einen Entwurf. Senden macht dein Mailprogramm. */
  async do_mail(task) {
    const m = readMail(task.text), input = this.given(task), mail = {...m, subject: fillIn(m.subject, input).replace(/\s+/g, ' ').trim().slice(0, 300), body: fillIn(m.body, input).slice(0, 100_000)}, folder = path.join(this.store.home, 'ergebnisse', task.id), name = 'entwurf.eml'; await mkdir(folder, {recursive: true, mode: 0o700}); await writeFile(path.join(folder, name), mailFile(mail), {mode: 0o600}); task.files = [{name, size: (await stat(path.join(folder, name))).size}]; task.mail = {to: mail.to, subject: mail.subject, body: mail.body.slice(0, 1500), cut: mail.body.length > 1500};
    task.out.research = `Entwurf an ${mail.to.join(', ')}\nBetreff: ${mail.subject}\n\n${mail.body.slice(0, 15_000)}`; return null;
  },
  async do_ja(task) {
    if (!task.answers) { const before = this.given(task).trim(); task.asks = 'ja'; task.questions = [task.text]; task.shown = before.slice(0, 6000) || null; return {status: 'frage'}; } const said = task.answers.text; task.asks = null;
    if (!/^nein\b/i.test(said)) { task.out.research = `Der Besitzer hat zugestimmt${/^ja\W*$/i.test(said) ? '.' : `: ${said}`}\n\n${this.given(task)}`.trim().slice(0, 20_000); return null; } task.out.research = `Der Besitzer hat Nein gesagt: ${said}`;
    if (this.state.tasks.some(t => t.gates?.some(g => g.task === task.id))) throw new Error('Du hast Nein gesagt'); return {status: 'ausgelassen'};
  },

  historyFile(id) { if (!/^[0-9a-f]{8}$/.test(id)) throw new Error('Unbekannte Tafel'); return path.join(this.store.home, 'tafeln', `${id}.json`); },
  async boardHistory(id) { return JSON.parse(await readFile(this.historyFile(id), 'utf8').catch(() => '[]')); },
  /** Hält den bisherigen Stand fest: höchstens alle zehn Minuten, und immer, wenn auf einmal viel verschwindet. */
  keepBoard(board, next) {
    if (!board.nodes.length && !board.strokes?.length) return; const {nodes, edges, strokes} = structuredClone({nodes: board.nodes, edges: board.edges, strokes: board.strokes ?? []}), at = this.now().getTime(), gone = nodes.length - next.nodes.filter(n => nodes.some(o => o.id === n.id)).length;
    this.keeping = (this.keeping ?? Promise.resolve()).then(async () => { const list = await this.boardHistory(board.id); if (list[0] && at - list[0].at < GAP && gone < Math.max(3, nodes.length * .3)) return; const same = JSON.stringify([list[0]?.nodes, list[0]?.edges, list[0]?.strokes]) === JSON.stringify([nodes, edges, strokes]); if (same) return; list.unshift({at, nodes, edges, strokes}); const file = this.historyFile(board.id); await mkdir(path.dirname(file), {recursive: true, mode: 0o700}); await writeFile(`${file}.neu`, JSON.stringify(list.slice(0, KEEP)), {mode: 0o600}); await rename(`${file}.neu`, file); }).catch(error => this.log('warn', `Verlauf der Tafel: ${error.message}`));
  },
  async boardVersions(id) { this.board(id); await this.keeping; return (await this.boardHistory(id)).map(({at, nodes}) => ({at, cards: nodes.length, names: nodes.filter(n => n.type === 'ai' && n.text).slice(0, 3).map(n => n.text.split('\n')[0].slice(0, 60))})); },
  async boardVersion(id, at) { this.board(id); const v = (await this.boardHistory(id)).find(x => x.at === Number(at)); if (!v) throw new Error('Diesen Stand gibt es nicht mehr'); return v; },
  async dropHistory(id) { await this.keeping; await rm(this.historyFile(id), {force: true}); },
  /** Was beim letzten Lauf wann geschah, in der richtigen Reihenfolge. */
  replay(id) {
    const out = []; for (const n of this.board(id).nodes) if (n.type === 'ai') for (const x of n.inner ? Object.values(n.inner) : [n.task]) { const t = this.state.tasks.find(y => y.id === x); if (!t) continue; if (t.status === 'ausgelassen') out.push({node: n.id, at: t.updated, ms: 0, what: 'Nicht nötig', result: 'uebersprungen'}); for (const s of t.history ?? []) if (s.result !== 'uebersprungen' && s.step !== 'setup' && s.step !== 'report') out.push({node: n.id, at: s.at, ms: s.ms, what: STEPS[s.step]?.label ?? 'Eigene Rolle', engine: s.engine, result: s.result}); }
    return {list: out.sort((a, b) => a.at - b.at).slice(-200)};
  },
};
