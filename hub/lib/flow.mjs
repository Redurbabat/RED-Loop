/** Alles, was auf dem Whiteboard läuft: Tafeln, Bedingungen, Auslöser und der Entwurf aus einem Satz. */
import {randomBytes} from 'node:crypto';
import {BARE, cleanBoard, folders, planBoard, readDraft, targets} from './board.mjs';
import {ENGINES} from './engines.mjs';
import {pickSkills} from './skills.mjs';
import * as repo from './git.mjs';
import {HUB_EVENTS, newsText} from './loops.mjs';
import {judgeText} from './shield.mjs';
import {readMail, readRequest} from './canvas.mjs';
import {dayName, due, OPEN} from './hub.mjs';

const DONE = ['freigabe', 'fertig'], newId = () => randomBytes(4).toString('hex'), report = t => t.out.research ?? t.out.develop ?? '';
/** Findet Schreibfehler schon vor dem Start. */
export const checkCard = n => n.kind === 'web' ? readRequest(n.text) : readMail(n.text.replaceAll('$EINGABE', 'x'));
export const flow = {
  board(id) { const {boards} = this.store.board, b = id ? boards.find(x => x.id === id) : boards[0]; if (!b) throw Object.assign(new Error('Diese Tafel gibt es nicht mehr'), {status: 404}); return b; },
  readBoard(id) { const {boards, saved} = this.store.board; return {...(boards.find(b => b.id === id) ?? boards[0]), saved, list: boards.map(({id, name, project}) => ({id, name, project}))}; },
  async saveBoard(input) {
    const board = this.board(input.id); if (input.rev !== board.rev) throw Object.assign(new Error('Das Whiteboard wurde woanders geändert'), {status: 409});
    const old = Object.fromEntries(board.nodes.map(n => [n.id, n])); const next = cleanBoard(input, board); this.keepBoard(board, next); Object.assign(board, next, {rev: board.rev + 1});
    // Ein neu eingeschalteter Auslöser holt nichts nach, was vorher war.
    for (const n of board.nodes) if (n.type === 'clock') { const o = old[n.id], same = o?.on && n.on && ['event', 'time'].every(k => o[k] === n[k]) && String(o.days) === String(n.days); if (!same) n.last = n.on && n.event === 'zeit' && due({...n, last: null}, this.now()) ? dayName(this.now()) : null; }
    await this.store.saveBoard(); this.emit('change'); return {rev: board.rev};
  },
  async addBoard({name, project = null}) {
    const {boards} = this.store.board; if (boards.length >= 60) throw new Error('Höchstens 60 Tafeln'); if (project) this.project(project); name = String(name ?? '').trim().slice(0, 60) || (project ? this.project(project).name : `Tafel ${boards.length + 1}`);
    const board = {id: newId(), name, project, rev: 0, nodes: [], edges: [], strokes: []}; boards.push(board); await this.store.saveBoard(); return {id: board.id};
  },
  async changeBoard(id, {name, project}) { const board = this.board(id); if (name !== undefined) board.name = String(name).trim().slice(0, 60) || board.name; if (project !== undefined) { if (project) this.project(project); board.project = project || null; } await this.store.saveBoard(); this.emit('change'); },
  async removeBoard(id) { const {boards} = this.store.board, board = this.board(id); if (boards.length < 2) throw new Error('Die letzte Tafel bleibt. Du kannst sie leeren'); boards.splice(boards.indexOf(board), 1); await this.dropHistory(id); await this.store.saveBoard(); this.emit('change'); },
  async runBoard(start, id, extra = {}, news = '') {
    const board = this.board(id), flat = this.flatten(board); if (start !== null) start = [start].flat().flatMap(x => flat.starts?.get(x) ?? [x]); const plans = planBoard(flat, {start, check: checkCard, projects: this.state.projects, skills: await this.skillList(), apps: this.config.apps, tasks: this.state.tasks, engines: this.engines, pick: o => this.config.autoSkills ? pickSkills(this.skillCache.list, {...o, marks: this.skillMarks()}) : []});
    const ids = [], paused = this.state.paused; this.state.paused = true;
    try {
      for (const p of plans) {
        // Kann die KI selbst nichts ändern, schreibt sie Entwürfe und Claude oder Codex kontrolliert.
        const reads = ['research', 'debate', 'image', 'walk', ...BARE].includes(p.kind), local = ENGINES[p.engine].readOnly && !reads, e = p.engine, other = this.otherVendor(e), check = other && this.engines[other].ready ? {reviewer: other} : {};
        const engines = BARE.includes(p.kind) ? null : local ? {coder: e} : p.kind === 'debate' ? {research: e} : p.kind === 'image' ? {artist: e} : p.kind === 'walk' ? {uicheck: e} : {planner: e, designer: e, developer: e, fixer: e, research: e, ...check}, inputs = p.inputs.map(n => n.task).filter(Boolean);
        const task = await this.addTask({text: news && !BARE.includes(p.kind) && start.includes(p.node.id) ? p.text.slice(0, 20_000 - news.length) + news : p.text, project: p.project, kind: local ? 'local' : p.kind, engines, skills: p.skills, apps: p.apps, images: p.images, after: p.base?.task ?? null, inputs, extra: {...extra, board: board.id, noSplit: true, ...(p.loop ? {loop: p.loop} : {}), gates: p.gates.map(({ai, when, side}) => ({task: ai.task, when, side}))}}); this.tie(p.node, task.id); ids.push(task.id);
      }
    } finally { this.state.paused = paused; }
    board.rev++; await this.store.saveBoard(); await this.changed(); this.tick(); return {ids, rev: board.rev};
  },
  async saveTemplate({name, nodes, edges}) {
    name = String(name ?? '').trim().slice(0, 60); if (!name) throw new Error('Bitte einen Namen eingeben'); const all = this.store.board, clean = cleanBoard({nodes, edges}, null); if (!clean.nodes.length) throw new Error('Das Whiteboard ist leer'); if (all.saved.length >= 40) throw new Error('Höchstens 40 Vorlagen');
    for (const n of clean.nodes) if (n.type === 'clock') n.on = false; all.saved.push({id: newId(), name, nodes: clean.nodes, edges: clean.edges}); await this.store.saveBoard(); return {saved: all.saved};
  },
  async removeTemplate(id) { const all = this.store.board; all.saved = all.saved.filter(t => t.id !== id); await this.store.saveBoard(); return {saved: all.saved}; },

  /** Ja, nein oder noch offen (undefined). Beide Zweige einer Bedingung sehen dieselbe Antwort. */
  verdict(task, when) {
    if (when.test === 'klappt') return DONE.includes(task.status); if (when.test === 'tests') return DONE.includes(task.status) && task.tested === true;
    if (when.test === 'text') return report(task).toLowerCase().includes(when.text.toLowerCase());
    return task.checks?.[`${when.id}:${when.text}`];
  },
  /** Darf ein Auftrag los? Eingänge sind offen, lebendig oder tot. Ein lebendiger genügt, wenn keiner mehr offen ist. */
  judge(task) {
    const find = id => this.state.tasks.find(t => t.id === id), gates = task.gates ?? [], direct = (task.inputs ?? []).filter(x => !gates.some(g => g.task === x)); let alive = 0, dead = 0;
    const open = t => ({wait: OPEN.includes(t.status) ? `Nach «${t.title}»` : `«${t.title}» ist nicht fertig`});
    for (const x of direct) { const t = find(x); if (!t) continue; if (t.status === 'ausgelassen') dead++; else if (DONE.includes(t.status)) alive++; else return open(t); }
    for (const g of gates) { const t = find(g.task); if (!t || t.status === 'ausgelassen') { dead++; continue; } if (![...DONE, 'fehler'].includes(t.status)) return open(t); const yes = this.verdict(t, g.when); if (yes === undefined) return {wait: 'Die Bedingung wird geprüft', ask: {task: t, when: g.when}}; yes === (g.side === 'ja') ? alive++ : dead++; }
    return dead && !alive ? {skip: true} : {go: true};
  },
  /** Lässt tote Zweige aus und stellt offene Fragen an eine KI. */
  settle() {
    let changed = false;
    for (let again = true; again;) { again = false;
      for (const task of this.state.tasks) if (task.status === 'wartet' && !this.running.has(task.id) && (task.gates?.length || task.inputs?.length)) {
        const j = this.judge(task); if (j.ask) this.askGate(task, j.ask);
        if (j.skip) { Object.assign(task, {status: 'ausgelassen', updated: Date.now()}); this.log('info', 'Nicht nötig, die Bedingung trifft nicht zu', task); again = changed = true; }
        // Wer davor ausfiel, hat keinen Stand, auf dem man aufbauen kann. Dann gilt der von noch weiter vorne.
        if (j.go) for (let b; (b = task.after && this.state.tasks.find(t => t.id === task.after)) && (b.status === 'ausgelassen' || (b.status === 'fehler' && task.gates?.some(g => g.task === b.id)));) task.after = b.after ?? null;
      } }
    if (changed) this.changed();
  },
  async askGate(waiting, {task, when}) {
    const key = `${when.id}:${when.text}`; this.asking ??= new Set(); if (this.state.paused || this.asking.has(task.id + key)) return; this.asking.add(task.id + key);
    try {
      const yes = await this.askYes(task, when.text); (task.checks ??= {})[key] = yes; this.log('info', `Bedingung «${when.text.slice(0, 80)}»: ${yes ? 'Ja' : 'Nein'}`, waiting);
    } catch (error) { for (const t of this.state.tasks) if (t.status === 'wartet' && t.gates?.some(g => g.task === task.id && `${g.when.id}:${g.when.text}` === key)) { Object.assign(t, {status: 'fehler', error: `Die Bedingung liess sich nicht prüfen: ${error.message}`, updated: Date.now()}); this.log('error', t.error, t); } }
    finally { this.asking.delete(task.id + key); } await this.changed(); this.tick();
  },

  /** Zeit und neue Commits, alle paar Sekunden. */
  async clocks() {
    const now = this.now(), check = now.getTime() - (this.commitsAt ?? 0) > 60_000; if (check) this.commitsAt = now.getTime();
    for (const board of this.store.board.boards) for (const c of board.nodes) if (c.type === 'clock' && c.on) {
      if (c.event === 'zeit' && due(c, now)) { c.last = dayName(now); await this.fire(board, c); }
      if (c.event === 'commit' && check) { const first = targets(board, c)[0], p = first && folders(board, this.state.projects).get(first); if (!p) continue; const head = await repo.headOf(p.path).catch(() => null); if (!head || head === c.last) continue; const news = c.last !== null; c.last = head; if (news) await this.fire(board, c); else await this.store.saveBoard(); }
      if (HUB_EVENTS[c.event] && this.pollGithub(c, now.getTime())) { const first = targets(board, c)[0], p = first && folders(board, this.state.projects).get(first); if (!p) continue; try { const last = c.last, n = await this.githubNews(c, p.path); if (n) await this.fire(board, c, newsText(n) + (n.more ? `\n\nDazu ${n.more} weitere.` : '')); else if (last !== c.last) await this.store.saveBoard(); } catch (error) { if (c.note !== error.message) { c.note = error.message; this.log('warn', `Tafel «${board.name}»: ${error.message}`); await this.store.saveBoard(); this.emit('change'); } } }
    }
  },
  /** Nach einer Freigabe. Aufträge derselben Tafel zählen nicht, sonst würde sie sich selbst immer neu starten. */
  async released(task) {
    if (task.kind === 'undo') return;
    for (const board of this.store.board.boards) if (task.board !== board.id) for (const c of board.nodes) if (c.type === 'clock' && c.on && c.event === 'freigabe' && targets(board, c).some(n => folders(board, this.state.projects).get(n)?.id === task.project)) await this.fire(board, c);
  },
  async fire(board, c, news = '') {
    const starts = targets(board, c), wait = starts.flatMap(n => [n.task, ...Object.values(n.inner ?? {})]).map(x => this.state.tasks.find(t => t.id === x)).find(t => t && [...OPEN, 'freigabe'].includes(t.status));
    const bad = news ? judgeText(news) : []; if (bad.length) { this.log('warn', `Tafel «${board.name}»: nicht gestartet. Der fremde Text ${bad.join(' und ')}`); this.notify(`Tafel «${board.name}» nicht gestartet: Der fremde Text ${bad.join(' und ')}.`); }
    else if (!starts.length) this.log('warn', `Tafel «${board.name}»: Der Auslöser ist mit keiner KI verbunden`); else if (wait) this.log('warn', `Tafel «${board.name}»: übersprungen, «${wait.title}» ist noch offen`);
    else await this.runBoard(starts.map(n => n.id), board.id, {schedule: c.id}, news).then(() => this.log('info', `Tafel «${board.name}» gestartet`), error => this.log('error', `Tafel «${board.name}»: ${error.message}`));
    await this.store.saveBoard();
  },

  /** Aus einem Satz wird ein Ablauf. Er wird nur gezeichnet, nie gestartet. */
  async draftBoard({text, project}) {
    text = String(text ?? '').trim(); if (!text || text.length > 4000) throw new Error('Bitte in ein paar Sätzen sagen, was passieren soll'); if (this.drafting) throw new Error('Es wird gerade schon eine Tafel gebaut');
    const engine = this.engineFor({}, 'planner'), id = this.engines[engine]?.ready && !this.blocked(engine) ? engine : Object.keys(ENGINES).find(e => this.engines[e].ready && !this.blocked(e)); if (!id) throw new Error('Dafür ist gerade keine KI bereit'); this.drafting = true;
    try {
      const p = this.state.projects.find(x => x.id === project), ready = Object.keys(ENGINES).filter(e => this.engines[e].ready);
      const a = await this.runEngine(id, {config: this.config, cwd: p?.path ?? this.store.home, signal: AbortSignal.timeout(4 * 60_000), prompt: `Der Besitzer beschreibt, was KIs für ihn tun sollen. Zeichne daraus einen Ablauf aus Karten und Linien. So wenige Karten wie möglich, höchstens 8. Ändere keine Dateien.\n\nKARTEN\n- {"id":"a","type":"ai","engine":"${ready.join('|')}","kind":"build|design|research|debate","text":"genauer Auftrag"}: eine KI. build und design ändern Code und testen selbst, research liest und antwortet, debate lässt zwei KIs beraten. ollama ist lokal und gratis, aber schwach: nur für kleine Aufgaben. Eine KI hinter einer anderen bekommt deren Ergebnis.\n- {"id":"b","type":"when","test":"klappt|tests|text|frage","text":"gesuchtes Wort oder Ja-Nein-Frage"}: eine Bedingung. Genau ein Eingang von einer KI, Ausgänge zu KIs mit "ja" oder "nein".\n- {"id":"c","type":"clock","event":"zeit|commit|freigabe|issue|pr|rot","days":[1,2,3,4,5],"time":"08:00"}: startet die verbundenen KIs. 0 ist Sonntag. issue, pr und rot kommen von GitHub. Nur, wenn etwas von selbst starten soll.\n- {"id":"d","type":"note","text":"Infos für mehrere KIs"}: nur wenn nötig.\nLINIEN: ["von","zu"] oder von einer Bedingung ["b","zu","ja"]. Kein Kreis.\n\nAntworte nur mit JSON: {"cards":[...],"lines":[...]}\n\nWUNSCH:\n${text}`});
      if (a.usage) this.noteUsage(id, a.usage); if (!a.ok) throw new Error(a.limit ? `Limit von ${ENGINES[id].label} erreicht` : a.stopped ? 'Keine Antwort innert 4 Minuten' : a.error); const draft = readDraft(a.text, newId); if (!draft) throw new Error('Die KI hat keinen lesbaren Ablauf gezeichnet. Bitte nochmals, etwas genauer'); return draft;
    } finally { this.drafting = false; }
  },
  boardImages() { return [...this.store.board.boards, ...this.store.board.saved].flatMap(b => b.nodes.filter(n => ['image', 'file'].includes(n.type) && n.ref).map(n => n.ref)); },
};
