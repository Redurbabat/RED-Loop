import {AsyncLocalStorage} from 'node:async_hooks';
import {randomBytes} from 'node:crypto';
import {mkdir, readdir, rm, writeFile} from 'node:fs/promises';
import {gunzipSync, gzipSync} from 'node:zlib';
import path from 'node:path';
import {ENGINES} from './engines.mjs';
import * as repo from './git.mjs';
import {run} from './exec.mjs';
import {best, guess, report, skillMarks} from './learn.mjs';
import {findSecrets} from './secrets.mjs';
import {readHead} from './skills.mjs';
import {listOnHome, readFromHome, saveToHome} from './home.mjs';
import {open, seal} from './vault.mjs';

/** Wer gerade handelt. Der Server setzt es pro Anfrage, das Protokoll liest es. */
export const actor = new AsyncLocalStorage();
const RATED = ['build', 'design', 'local', 'video', 'research', 'debate', 'council'], MAIN = {research: 'research', debate: 'research', council: 'research', learn: 'planner', style: 'planner', goal: 'planner', local: 'boss'};
const quiet = {...process.env, GIT_TERMINAL_PROMPT: '0'};
const cut = (text, size) => text.length > size ? `${text.slice(0, size)}\n[gekürzt]` : text;

/** Fragen des Planers. Höchstens drei, sonst wird es ein Verhör. */
export function parseQuestions(text) {
  const at = text.match(/^\W*FRAGEN:\s*\n?([\s\S]+)$/m); if (!at) return null;
  const list = at[1].split('\n').map(l => l.replace(/^\s*(?:\d+[.)]|[-*])\s*/, '').trim()).filter(Boolean).slice(0, 3).map(l => l.slice(0, 500)); return list.length ? list : null;
}
export const tooBig = text => /^\W*ZU GROSS\W*$/m.test(text.trim().split('\n')[0]);

/** Alles, womit RED Loop aus Erfahrung lernt, und was Freigaben sicherer macht. Wird in Hub eingehängt. */
export const smart = {
  protocol(what, task, more = {}) { const who = actor.getStore()?.by ?? 'RED Loop'; return this.audit.add({by: who, what, ...(task ? {task: task.id, title: task.title, project: this.state.projects.find(p => p.id === task.project)?.name ?? null} : {}), ...more}).catch(error => this.log('error', `Protokoll nicht gespeichert: ${error.message}`)); },

  rate(task, result) {
    if (!RATED.includes(task.kind) || !task.builder) return;
    this.store.stats.marks = this.store.stats.marks.filter(m => m.task !== task.id);
    this.record('marks', {task: task.id, kind: task.kind, project: task.project, engine: task.builder, result, wishes: task.feedback.length, skills: (task.skills ?? []).map(s => s.name), ms: (task.history ?? []).reduce((n, x) => n + x.ms, 0)});
  },
  async helped(id, good) { const task = this.task(id); if (task.status !== 'fertig' || !['research', 'debate', 'council'].includes(task.kind)) throw new Error('Das lässt sich nicht bewerten'); task.good = Boolean(good); this.rate(task, good ? 'ja' : 'nein'); await this.changed(); },
  skillMarks() { return skillMarks(this.store.stats.marks); },
  grades() { return report(this.store.stats.marks); },
  /** Eine Rückmeldung bleibt beim Projekt und geht bei den nächsten Aufträgen mit. */
  lesson(project, text, task) { const list = project.lessons ??= []; list.push({id: randomBytes(4).toString('hex'), at: Date.now(), text: text.trim().replace(/\s+/g, ' ').slice(0, 600), title: task.title}); list.splice(0, list.length - 30); },
  async dropLesson(projectId, id, keep) {
    const project = this.project(projectId), x = project.lessons?.find(l => l.id === id); if (!x) throw new Error('Diese Rückmeldung gibt es nicht mehr');
    if (keep) this.addRule(project, x.text); project.lessons = project.lessons.filter(l => l !== x); await this.changed();
  },
  addRule(project, text) { const rules = `${project.rules ? `${project.rules}\n` : ''}- ${text.trim().replace(/\s+/g, ' ')}`; if (rules.length > 6000) throw new Error('Das Projekt-Gedächtnis ist voll. Bitte dort aufräumen'); project.rules = rules; },

  /** Bestes Zeugnis für diese Art, sonst wer mehr frei hat. Ein Auftrag bleibt bei seiner KI, solange sie kann. */
  choose(task, role) {
    if (role === 'guardian') { const first = ENGINES[task.builder]?.kind, free = Object.keys(ENGINES).filter(e => !ENGINES[e].readOnly && this.engines[e].ready && !this.blocked(e)); return free.find(e => ENGINES[e].kind !== first) ?? task.builder ?? this.freest(); }
    const ids = [this.claudeId(), 'codex'].filter(e => this.engines[e].ready && !this.blocked(e)); if (role === 'boss' || !task.kind || !ids.length) return this.freest();
    if (ids.includes(task.picked)) return task.picked;
    const top = best(this.store.stats.marks, task.kind, ids, task.project); task.picked = top ?? this.freest(); if (top && task.id) this.log('info', `${ENGINES[top].label} gewählt: bestes Zeugnis bei dieser Art`, task); return task.picked;
  },
  estimate({project, kind}) {
    const engine = this.engineFor({kind}, MAIN[kind] ?? 'developer'), u = this.engines[engine]?.usage, known = u && typeof u.utilization === 'number' && !(u.resetsAt < this.now().getTime()), g = guess(this.store.stats.ends, {kind, project, engine, steps: this.stepsOf(kind), done: this.store.stats.steps}), free = known ? Math.max(0, 1 - u.utilization) : null;
    return {...g, engine: ENGINES[engine]?.label ?? null, free, window: known ? u.type : null, tight: free !== null && (g.share ? g.share > free : free < .1)};
  },

  async answer(id, text) {
    const task = this.task(id); if (task.status !== 'frage') throw new Error('Hier ist keine Frage offen');
    text = String(text ?? '').trim().slice(0, 5000);
    if (task.asks === 'quelle') { const yes = /^ja\b/i.test(text); Object.assign(task, {asks: null, questions: null, status: yes ? 'wartet' : 'gestoppt', updated: Date.now()}); await this.protocol(yes ? 'Auffälliger Text trotzdem erlaubt' : 'Auffälliger Text abgelehnt', task); await this.changed(); this.tick(); return; }
    if (task.asks === 'pakete') { this.answerPackages(task, /^ja\b/i.test(text)); await this.changed(); this.tick(); return; }
    Object.assign(task, {answers: {questions: task.questions, text: text || 'Keine Antwort. Entscheide selbst sinnvoll und nenne am Schluss, was du angenommen hast.'}, questions: null, status: 'wartet', updated: Date.now()}); await this.changed(); this.tick();
  },
  /** Der Nutzer will doch alles in einem Stück. */
  async whole(id) {
    const task = this.task(id); if (task.status !== 'freigabe' || !task.proposal || !task.wasKind) throw new Error('Das geht bei diesem Auftrag nicht');
    Object.assign(task, {kind: task.wasKind, wasKind: null, noSplit: true, proposal: null, status: 'wartet', steps: [...task.steps, ...this.ownSteps(task.wasKind, this.stepsOf(task.wasKind)).slice(1)], step: task.steps.length, notes: [], updated: Date.now()}); await this.changed(); this.tick();
  },

  skillHome() { return path.join(this.store.home, 'skills'); },
  /** Schreibt aus einem guten Auftrag einen Entwurf für einen Skill. Gespeichert wird erst, wenn der Nutzer ihn gelesen hat. */
  async draftSkill(id) {
    const task = this.task(id), project = this.project(task.project); if (task.status !== 'fertig' || !task.commit) throw new Error('Das geht nur bei freigegebenen Aufträgen');
    if (this.writing) throw new Error('Es wird gerade schon ein Skill geschrieben'); const engine = this.engineFor({}, 'planner'); if (!this.engines[engine]?.ready || this.blocked(engine)) throw new Error('Dafür ist gerade keine KI bereit'); this.writing = true;
    try {
      const diff = cut(await repo.diffOf(project.path, task.base, task.commit).catch(() => ''), 40_000);
      const answer = await this.runEngine(engine, {config: this.config, cwd: project.path, signal: AbortSignal.timeout(6 * 60_000), prompt: `Aus diesem gelungenen Auftrag soll ein wiederverwendbarer Skill werden: eine kurze Anleitung, mit der eine KI ähnliche Aufträge gleich gut macht. Schreibe nur, was allgemein gilt: Vorgehen, Regeln, typische Fehler, Prüfpunkte. Keine Namen von Personen, keine Schlüssel, nichts, was nur für diesen einen Auftrag gilt.\n\nAntworte nur mit dem Inhalt der Datei SKILL.md, genau so aufgebaut:\n---\nname: kurzer-name-mit-bindestrichen\ndescription: Wann man diesen Skill benutzt, in ein bis zwei Sätzen mit den Wörtern, die in solchen Aufträgen vorkommen.\n---\n\n# Titel\n\nAnleitung, höchstens 60 Zeilen.\n\nAUFTRAG:\n${cut(task.text, 6000)}\n\nWÜNSCHE DES BESITZERS:\n${task.feedback.join('\n') || '-'}\n\nÄNDERUNGEN:\n${diff}`});
      if (answer.usage) this.noteUsage(engine, answer.usage); if (!answer.ok) throw new Error(answer.limit ? `Limit von ${ENGINES[engine].label} erreicht` : answer.stopped ? 'Keine Antwort innert 6 Minuten' : answer.error);
      const text = answer.text.slice(Math.max(0, answer.text.indexOf('---\n'))).replace(/\n```\s*$/, '').trim(); if (!readHead(text)) throw new Error('Die KI hat keinen lesbaren Skill geschrieben. Bitte nochmals'); return {text};
    } finally { this.writing = false; }
  },
  async saveSkill(text) {
    const head = readHead(String(text ?? '').slice(0, 60_000)); if (!head || !head.does || !head.body) throw new Error('Oben müssen name und description zwischen --- stehen, darunter die Anleitung');
    if (!/^[a-z0-9][a-z0-9-]{1,59}$/.test(head.name)) throw new Error('Der Name darf nur kleine Buchstaben, Zahlen und Bindestriche haben');
    const folder = path.join(this.skillHome(), head.name); await mkdir(folder, {recursive: true, mode: 0o700}); await writeFile(path.join(folder, 'SKILL.md'), `${String(text).trim()}\n`, {mode: 0o600}); this.skillCache = null; await this.protocol(`Skill ${head.name} gespeichert`); return {name: head.name};
  },
  async removeSkill(name) { if (!/^[a-z0-9][a-z0-9-]{1,59}$/.test(name) || !(await readdir(this.skillHome()).catch(() => [])).includes(name)) throw new Error('Nur eigene Skills lassen sich hier löschen'); await rm(path.join(this.skillHome(), name), {recursive: true, force: true}); this.skillCache = null; await this.protocol(`Skill ${name} gelöscht`); },

  /** Sucht in allem, was hochgeladen würde, auch in Zwischenschritten. */
  async scan(task, commit = task.commit) {
    const most = 60_000_000, out = await repo.git(task.worktree, ['-c', 'core.quotepath=off', 'log', '-p', '--no-ext-diff', '--no-textconv', '--no-color', '--format=', `${task.base}..${commit}`], {maxOutput: most});
    if (out.length >= most) return [{file: 'Alle Dateien', line: null, kind: 'Die Änderung ist zu gross zum Durchsuchen'}]; return [...findSecrets(out), ...await this.mailsIn(task.worktree, out)];
  },

  /** Rückgängig: nicht übernommene Branches verschwinden von GitHub, übernommene Arbeit wird als neuer Auftrag zurückgenommen. */
  async undo(id) {
    const task = this.task(id), project = this.project(task.project), cwd = project.path, git = args => run('git', args, {cwd, env: quiet, timeout: 120_000});
    if (task.status !== 'fertig' || !task.commit || task.kind === 'undo') throw new Error('Rückgängig geht nur bei freigegebenen Aufträgen'); if (task.undone || task.undoTask) throw new Error('Dieser Auftrag ist schon zurückgenommen'); if (this.busy) throw new Error('Einen Moment, es läuft noch etwas'); this.busy = id;
    let from = null;
    try {
      const remote = (await git(['remote', 'get-url', 'origin'])).code === 0; if (remote && (await git(['fetch', '--quiet', 'origin'])).code !== 0) throw new Error('GitHub ist nicht erreichbar. Ob die Arbeit schon übernommen ist, lässt sich gerade nicht prüfen');
      const main = remote ? (await git(['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'])).out.trim() : '', here = (await git(['rev-parse', '--abbrev-ref', 'HEAD'])).out.trim();
      const refs = []; for (const r of [main, remote ? `origin/${here}` : '', 'HEAD']) if (r && (await git(['rev-parse', '--verify', '--quiet', `${r}^{commit}`])).code === 0) refs.push(r);
      const inside = async (commit, r) => (await git(['merge-base', '--is-ancestor', commit, r])).code === 0, count = Number((await git(['rev-list', '--count', `${task.base}..${task.commit}`])).out.trim()) || 1;
      for (const r of refs) if (await inside(task.commit, r)) { from = {ref: r, range: `${task.base}..${task.commit}`}; break; }
      if (!from && task.pr) {
        const view = await run('gh', ['pr', 'view', task.pr, '--json', 'state,mergeCommit'], {cwd, timeout: 30_000}); let pr = {}; try { pr = JSON.parse(view.out); } catch { throw new Error('GitHub sagt gerade nicht, ob der Pull Request übernommen ist'); }
        const oid = pr.state === 'MERGED' ? pr.mergeCommit?.oid : null;
        if (pr.state === 'MERGED') { for (const r of refs) if (oid && await inside(oid, r)) { const same = async (a, b) => (await repo.diffOf(cwd, a, b, true)).trim(), whole = count === 1 || await same(task.base, task.commit) === await same(`${oid}~1`, oid); from = {ref: r, range: whole ? `${oid}~1..${oid}` : `${oid}~${count}..${oid}`}; break; } if (!from) throw new Error('Der Pull Request ist übernommen, aber der Stand fehlt hier. Bitte das Projekt zuerst aktualisieren'); }
      }
      if (!from) {
        if (task.link) {
          const there = (await git(['ls-remote', 'origin', `refs/heads/${task.branch}`])).out.trim().split(/\s/)[0];
          if (there && !there.startsWith(task.commit)) throw new Error('Auf diesem Branch liegt inzwischen neue Arbeit. Bitte auf GitHub ansehen');
          if (there) await repo.git(cwd, ['push', 'origin', '--delete', task.branch]);
        }
        Object.assign(task, {undone: Date.now(), link: null, pr: null, updated: Date.now()}); this.rate(task, 'nein'); this.log('done', 'Freigabe zurückgenommen, der Branch bleibt auf diesem Rechner', task); await this.protocol('Zurückgenommen', task); await this.changed(); return {done: true};
      }
    } finally { this.busy = null; }
    const start = (await git(['rev-parse', from.ref])).out.trim(), next = await this.addTask({text: `Rückgängig: ${task.title}`, project: task.project, kind: 'undo', skills: [], high: true, extra: {start, undo: {of: task.id, range: from.range}}});
    task.undoTask = next.id; this.rate(task, 'nein'); await this.protocol('Rückgängig gestartet', task); await this.changed(); return {id: next.id};
  },
  async undoStep(task, signal) {
    const {range} = task.undo, r = await run('git', ['revert', '--no-commit', '--no-edit', range], {cwd: task.worktree, env: quiet, timeout: 120_000, signal}); if (signal.aborted) return {status: 'gestoppt'};
    if (r.code === 0) { if (!await repo.commitAll(task.worktree, task.title)) throw new Error('Davon ist nichts mehr da, was man zurücknehmen könnte'); task.out.develop = 'Die Änderungen sind zurückgenommen. Alles, was später dazukam, bleibt.'; return null; }
    // Dieselben Stellen wurden seither geändert: dann nimmt eine KI es von Hand heraus.
    await run('git', ['revert', '--abort'], {cwd: task.worktree}); await repo.git(task.worktree, ['reset', '--hard', 'HEAD']);
    task.text = `${task.title}\n\nNimm diese früheren Änderungen zurück. Alles, was seither dazugekommen ist, bleibt erhalten.\n\n${cut(await repo.git(task.worktree, ['diff', '--no-ext-diff', '--no-textconv', ...range.split('..')]), 40_000)}`;
    task.notes.push('Die Stellen wurden seither geändert, darum nimmt eine KI es von Hand zurück'); task.steps.splice(task.step + 1, 0, 'develop'); return null;
  },

  /** Verschlüsselte Sicherung auf Red Home. Der Schlüssel dazu bleibt hier und beim Nutzer. */
  async homeSave() {
    const {homeServer, backupKey} = this.config; if (!homeServer.token) throw new Error('Zuerst Red Home verbinden'); if (!/^[0-9a-f]{64}$/.test(backupKey)) throw new Error('Zuerst die Sicherung auf Red Home einschalten');
    const {config, state, stats, board} = this.store, data = seal(Buffer.from(backupKey, 'hex'), gzipSync(JSON.stringify({at: Date.now(), config, state, stats, board}))); await saveToHome(homeServer, data, this.now().getDay()); this.state.homeSaved = Date.now(); await this.changed();
  },
  homeList() { if (!this.config.homeServer.token) throw new Error('Zuerst Red Home verbinden'); return listOnHome(this.config.homeServer); },
  async homeLoad(day, keyText) {
    const key = String(keyText || this.config.backupKey).toLowerCase().replace(/[^0-9a-f]/g, ''); if (key.length !== 64) throw new Error('Bitte den Wiederherstellungs-Schlüssel eingeben');
    const box = await readFromHome(this.config.homeServer, Number(day)); let data; try { data = JSON.parse(gunzipSync(open(Buffer.from(key, 'hex'), box), {maxOutputLength: 500_000_000}).toString()); } catch { throw new Error('Der Schlüssel passt nicht zu dieser Sicherung'); }
    const at = new Date(data.at), name = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}-redhome`; await this.store.putBackup(name, data); return {name};
  },
};
