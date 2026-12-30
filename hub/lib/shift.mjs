/** Dauerlauf: arbeitet eine Auftragsdatei Abschnitt für Abschnitt ab und verbessert danach selbständig weiter, bis zur Endzeit. */
import {randomBytes} from 'node:crypto';
import {open, readdir, stat} from 'node:fs/promises';
import {homedir} from 'node:os';
import path from 'node:path';
import {ENGINES} from './engines.mjs';
import {run} from './exec.mjs';
import * as repo from './git.mjs';
import {dayName, due, minutes} from './clock.mjs';

/** Unter 10 % frei wird eine KI geschont, statt sie bis zum Anschlag laufen zu lassen. */
export const RESERVE = .1;
const GOOD = ['freigabe', 'fertig'], BUSY = ['wartet', 'laeuft', 'pausiert', 'limit', 'frage'], HOUR = 3_600_000, MAX_TEXT = 60_000;
/** Diese Rollen kontrollieren. Sie nehmen zuerst den anderen Anbieter als der Programmierer. */
const CONTROL = ['analyst', 'reviewer', 'guardian', 'uicheck'];
const HEAD = /^#{2,4}[ \t]+((?:Bogen|Etappe|Schritt|Phase|Teil|Block|Paket)[ \t]+(\d+)\b.*)$/gmi;

/** Abschnitte einer Auftragsdatei und der erste Stopp-Punkt, wenn einer darin steht. */
export function readOrder(text) {
  const plain = String(text ?? '').replace(/^(```|~~~)[\s\S]*?^\1/gm, ''), stages = [...plain.matchAll(HEAD)].slice(0, 40).map(m => ({title: m[1].trim().slice(0, 120), nr: Number(m[2])}));
  const first = plain.match(/(?:Bogen|Etappe|Schritt|Phase|Teil|Block|Paket)[ \t]+(\d+)(?:[ \t]*(?:und|bis|,)[ \t]*(\d+))?[ \t]+zuerst/i), nr = first && Number(first[2] ?? first[1]), stop = first ? stages.findIndex(s => s.nr === nr) : -1;
  return {stages: stages.map(s => s.title), stop: stop < 0 ? null : stop};
}

/** Themen, wenn die Datei erledigt ist. Jede Runde nimmt das nächste. */
export const TOPICS = [
  {name: 'Design', kind: 'design', does: 'Aussehen: einheitliche Abstände, Schriften, Farben, Ecken und Symbole, hell und dunkel, nichts doppelt, verdeckt oder abgeschnitten'},
  {name: 'Bedienung', kind: 'design', does: 'Bedienung: weniger Schritte bis zum Ziel, klare Wörter auf Knöpfen, verständliche leere, ladende und fehlerhafte Zustände'},
  {name: 'Fehler', kind: 'build', does: 'echte Fehler: falsches Verhalten, Abstürze, Datenverlust, Grenzfälle. Zu jedem behobenen Fehler gehört ein Test'},
  {name: 'Handy', kind: 'design', does: 'Handy: Knöpfe mindestens 44 px, Schrift mindestens 13 px, nichts hinter Leisten, Tastatur verdeckt keine Eingabe'},
  {name: 'Tempo', kind: 'build', does: 'Tempo: langsame Stellen, unnötige Arbeit und ruckelnde Übergänge, ohne das Verhalten zu ändern'},
];

const readTopics = list => { const names = TOPICS.map(t => t.name), mine = [...new Set((Array.isArray(list) ? list : []).map(String))]; if (mine.some(x => !names.includes(x))) throw new Error('Dieses Thema gibt es nicht'); return mine.length === names.length ? [] : mine; };
const stageText = (s, i) => `${s.stages[i]}\n\nSetze aus der Auftragsdatei «${s.file}» genau diesen Abschnitt vollständig um: «${s.stages[i]}». Die ganze Datei steht unten. Ihre Regeln gelten. Mach nichts aus späteren Abschnitten.${i === 0 ? ' Prüfe zuerst im Code, ob die Angaben der Datei zum heutigen Stand noch stimmen, und nenne jede Abweichung im Bericht.' : ''} Einen Branch, Commits und Tests macht das System. Kein Merge, kein Veröffentlichen, keine Daten löschen.`;
const stopText = s => `Stopp-Punkt vorbereiten\n\nDie Abschnitte bis und mit «${s.stages[s.stop]}» aus «${s.file}» sind gebaut. Lies, was die Datei bis zum ersten Stopp-Punkt sonst noch verlangt, und ergänze nur, was davon fehlt. Fang keinen späteren Abschnitt an. Schreib am Schluss einen Bericht mit höchstens zehn Zeilen: was geht, was gemessen wurde, was nicht geprüft ist.`;
const ideaText = (s, topic, past, taste) => `Verbesserung ${s.round}: ${topic.name}\n\nFinde selbst die eine Verbesserung, die dem Besitzer am meisten bringt, und setze sie ganz um. Thema: ${topic.does}. Belege sie an einer Stelle im Code. Klein genug, dass man sie in einem Mal prüfen kann. Halte dich an die Regeln und das Design des Projekts. Kein Merge, kein Veröffentlichen, keine Daten löschen.${s.stages.length ? `\n\nDiese Abschnitte der Auftragsdatei warten auf den Besitzer, fang sie nicht an: ${s.stages.slice((s.stop ?? s.stages.length - 1) + 1).join('; ') || 'keine'}.` : ''}${past.length ? `\n\nSchon gemacht oder abgelehnt, nicht wiederholen:\n${past.map(t => `- ${t}`).join('\n')}` : ''}${taste ? `\n\n${taste}` : ''}`;

/** Codex meldet sein Kontingent nur in der eigenen Verlaufsdatei. Fehlt sie oder sieht sie anders aus, bleibt der Stand unbekannt. */
export async function codexUsage(home = process.env.CODEX_HOME || path.join(homedir(), '.codex')) {
  let folder = path.join(home, 'sessions');
  try {
    for (let i = 0; i < 3; i++) { const next = (await readdir(folder)).filter(n => /^\d+$/.test(n)).sort().at(-1); if (!next) return null; folder = path.join(folder, next); }
    const files = await Promise.all((await readdir(folder)).filter(n => n.endsWith('.jsonl')).map(async n => ({file: path.join(folder, n), at: (await stat(path.join(folder, n))).mtimeMs})));
    for (const {file, at} of files.sort((a, b) => b.at - a.at).slice(0, 3)) {
      const f = await open(file); let text; try { const {size} = await f.stat(), n = Math.min(size, 400_000), b = Buffer.alloc(n); await f.read(b, 0, n, size - n); text = b.toString('utf8'); } finally { await f.close(); }
      for (const line of text.split('\n').reverse()) {
        if (!line.includes('"rate_limits"')) continue; let e; try { e = JSON.parse(line); } catch { continue; }
        const r = e.payload?.rate_limits, all = [r?.primary, r?.secondary].filter(w => typeof w?.used_percent === 'number').map(w => ({utilization: w.used_percent / 100, resetsAt: w.resets_at ? w.resets_at * 1000 : w.resets_in_seconds ? at + w.resets_in_seconds * 1000 : null, type: w.window_minutes > 1000 ? 'seven_day' : 'five_hour'}));
        if (all.length) return {status: 'allowed', ...all.sort((a, b) => b.utilization - a.utilization)[0], seen: at};
      }
    }
  } catch { /* kein Verlauf da */ }
  return null;
}

async function startPoint(root, branch) {
  if (!branch) return {base: (await repo.git(root, ['rev-parse', 'HEAD'])).trim(), from: 'dem heutigen Stand'};
  if (!/^[\w][\w./-]{0,199}$/.test(branch) || branch.includes('..')) throw new Error('Dieser Branch-Name geht nicht');
  const fresh = (await run('git', ['fetch', '--quiet', 'origin', `+refs/heads/${branch}:refs/remotes/origin/${branch}`], {cwd: root, timeout: 120_000, env: {...process.env, GIT_TERMINAL_PROMPT: '0'}})).code === 0;
  const find = async ref => { const r = await run('git', ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], {cwd: root}); return r.code === 0 ? r.out.trim() : null; }, [here, there] = [await find(`refs/heads/${branch}`), await find(`refs/remotes/origin/${branch}`)];
  if (!here && !there) throw new Error(`Den Branch «${branch}» gibt es weder hier noch auf GitHub`);
  const inside = async (a, b) => (await run('git', ['merge-base', '--is-ancestor', a, b], {cwd: root})).code === 0;
  if (here && there && here !== there && !(await inside(there, here))) { if (await inside(here, there)) return {base: there, from: `${branch} auf GitHub`, note: 'GitHub ist weiter als dieser Rechner, darum gilt der Stand von GitHub'}; return {base: here, from: `${branch} auf diesem Rechner`, note: 'Dieser Rechner und GitHub haben verschiedene Commits. Es gilt der Stand auf diesem Rechner'}; }
  return {base: here ?? there, from: `${branch} ${here ? 'auf diesem Rechner' : 'auf GitHub'}`, note: here && there && here !== there ? 'Auf diesem Rechner liegen Commits, die noch nicht auf GitHub sind. Sie sind dabei' : fresh ? null : 'GitHub war nicht erreichbar, es gilt der letzte bekannte Stand'};
}

export const shift = {
  /** `max` ist der Zeitpunkt, ab dem Claude Max statt Claude Pro arbeitet. Das entscheidet die Uhr, nie ein Limit. */
  async startShift({project: id, branch = '', file = '', text = '', stop = null, until, max = null, spread = false, topics = [], others = []}) {
    const project = this.project(id), now = this.now().getTime(); this.checkRights(id, 'build');
    if (this.state.shift && !this.state.shift.ended) throw new Error('Es läuft schon ein Dauerlauf');
    until = Number(until); max = max ? Number(max) : null; if (!(until > now + 10 * 60_000) || until > now + 48 * HOUR) throw new Error('Das Ende muss zwischen 10 Minuten und 48 Stunden entfernt sein');
    if (typeof text !== 'string' || text.length > MAX_TEXT) throw new Error('Die Auftragsdatei darf höchstens 60 000 Zeichen haben');
    topics = readTopics(topics); others = await this.shiftOthers(id, others);
    const {stages} = readOrder(text); if (text.trim() && !stages.length) stages.push('Auftragsdatei umsetzen'); stop = stages.length ? Math.max(0, Math.min(stages.length - 1, Number.isInteger(stop) ? stop : stages.length - 1)) : null;
    const point = await startPoint(project.path, String(branch).trim()), state = await repo.repoStatus(project.path), notes = [`Start bei ${point.from}`]; if (point.note) notes.push(point.note);
    if (state.changed) notes.push(`${state.changed} geänderte ${state.changed === 1 ? 'Datei liegt' : 'Dateien liegen'} ohne Commit auf diesem Rechner. Der Dauerlauf fasst sie nicht an und sieht sie nicht`);
    if (!project.test) notes.push('Dieses Projekt hat keinen Testbefehl. Geprüft wird nur durch KIs');
    this.state.shift = {id: randomBytes(4).toString('hex'), project: id, file: String(file).slice(0, 120) || 'Auftrag', text: text.trim(), stages, stop, next: 0, tries: 0, held: false, round: 0, fails: 0, bases: Object.fromEntries([[id, point.base], ...others.map(o => [o.id, o.base])]), others: others.map(o => o.id), topics, branch: String(branch).trim(), from: now, until, max, spread: spread === true, pace: {}, rest: null, task: null, done: [], notes, ended: null, why: null};
    this.log('info', `Dauerlauf gestartet: ${project.name}`); await this.changed(); await this.shiftStep(); return this.shiftView();
  },
  async stopShift(why = 'Von dir beendet') {
    const s = this.state.shift; if (!s || s.ended) return; s.ended = this.now().getTime(); s.why = why;
    for (const t of this.state.tasks) if (t.shift === s.id) { if (this.running.has(t.id)) t.hold = true; else if (['wartet', 'limit'].includes(t.status)) Object.assign(t, {status: 'pausiert', resumeAt: null, error: null}); }
    const text = this.shiftReport(); this.log('done', `Dauerlauf beendet: ${why}`); (this.state.reports ??= []).push({at: s.ended, text}); this.state.reports.splice(0, this.state.reports.length - 24); await this.changed(); await this.notify(text);
  },
  shiftReport() {
    const s = this.state.shift, list = s.done.map(id => this.state.tasks.find(t => t.id === id)).filter(Boolean), good = list.filter(t => GOOD.includes(t.status)), bad = list.filter(t => !GOOD.includes(t.status)), row = t => `- ${t.title}${t.tested ? ' (Tests grün)' : t.tested === false ? ' (Tests rot)' : ' (ohne Tests)'}`;
    return [`Dauerlauf ${this.project(s.project).name}: ${s.why}`, ...(good.length ? ['', 'Fertig, wartet auf deine Freigabe:', ...good.map(row)] : ['', 'Es wurde nichts fertig.']), ...(bad.length ? ['', 'Nicht geschafft:', ...bad.map(t => `- ${t.title}${t.error ? `: ${t.error.slice(0, 160)}` : ''}`)] : []), ...(s.notes.length ? ['', ...s.notes.map(n => `Hinweis: ${n}.`)] : [])].join('\n');
  },
  shiftView() { const {text, pace, bases, ...s} = this.state.shift ?? {}; return this.state.shift ? {...s, engines: this.shiftCrew(), next5: s.ended ? [] : this.shiftNext(5)} : null; },
  /** Die gewählten Themen der Reihe nach, bei mehreren Projekten abwechselnd. */
  shiftIdea(round) { const s = this.state.shift, list = s.topics?.length ? TOPICS.filter(t => s.topics.includes(t.name)) : TOPICS, all = [s.project, ...(s.others ?? [])].filter(id => this.state.projects.some(p => p.id === id)); return {topic: list[Math.floor(round / all.length) % list.length], project: all[round % all.length], many: all.length > 1}; },
  /** Was als Nächstes drankommt. Bei Verbesserungen steht nur das Thema fest, die Idee findet der Agent selbst. */
  shiftNext(n) {
    const s = this.state.shift, out = [], busy = s.task && this.state.tasks.find(t => t.id === s.task); let next = s.next + (busy?.order ? 1 : 0), {round} = s; const last = s.stop + (s.stages.length > s.stop + 1 ? 1 : 0);
    while (out.length < n) if (!s.held && s.stages.length && next <= last) { out.push({text: next > s.stop ? 'Stopp-Punkt vorbereiten' : s.stages[next], idea: false}); next++; } else { const {topic, project, many} = this.shiftIdea(round++); out.push({text: topic.name, idea: true, project: many ? project : null}); }
    return out;
  },
  async shiftOthers(id, list) {
    list = [...new Set((Array.isArray(list) ? list : []).map(String))].filter(x => x !== id); if (list.length > 4) throw new Error('Höchstens fünf Projekte in einem Dauerlauf');
    return Promise.all(list.map(async x => { const p = this.project(x); this.checkRights(x, 'build'); return {id: x, base: (await startPoint(p.path, '')).base}; }));
  },
  /** Alle bisherigen Verbesserungen in diesem Projekt, auch aus früheren Dauerläufen, und was davon gefiel. */
  shiftPast(project) {
    const all = this.state.tasks.filter(t => t.shift && t.project === project && !t.order && [...GOOD, 'ausgelassen'].includes(t.status)), line = t => `${t.title}: ${(t.out.develop ?? '').trim().replace(/\s+/g, ' ').slice(0, 220)}`, short = t => t.title.replace(/^Verbesserung \d+: /, '') + (t.out.develop ? ` (${t.out.develop.trim().replace(/\s+/g, ' ').slice(0, 120)})` : ''), good = all.filter(t => t.liked === 'gut').slice(-4), bad = all.filter(t => t.liked === 'schlecht').slice(-4);
    return {past: all.slice(-20).map(line), taste: [good.length && `Das gefiel dem Besitzer, mehr davon:\n${good.map(t => `- ${short(t)}`).join('\n')}`, bad.length && `Das gefiel ihm nicht, mach nichts in dieser Art:\n${bad.map(t => `- ${short(t)}`).join('\n')}`].filter(Boolean).join('\n\n')};
  },
  async likeShift(id, how) { const task = this.task(id); if (!task.shift || task.order) throw new Error('Bewerten geht nur bei Verbesserungen aus dem Dauerlauf'); if (!['gut', 'schlecht', null].includes(how)) throw new Error('Gut oder schlecht?'); task.liked = how; await this.changed(); },

  // ---- Fester Plan: an gewählten Tagen von selbst
  async planShift(b) {
    if (b === null) { this.state.shiftPlan = null; await this.changed(); return; }
    const days = [...new Set((Array.isArray(b.days) ? b.days : []).map(Number))].filter(d => d >= 0 && d < 7).sort(), clock = /^([01]\d|2[0-3]):[0-5]\d$/; if (!days.length) throw new Error('Wähle mindestens einen Tag'); if (!clock.test(b.time ?? '') || !clock.test(b.end ?? '') || b.time === b.end) throw new Error('Bitte Beginn und Ende als Uhrzeit angeben'); if (b.maxTime && !clock.test(b.maxTime)) throw new Error('Die Uhrzeit für Claude Max stimmt nicht');
    const project = this.project(b.project).id; this.checkRights(project, 'build'); const others = (await this.shiftOthers(project, b.others)).map(o => o.id), now = this.now();
    this.state.shiftPlan = {days, time: b.time, end: b.end, maxTime: b.maxTime || null, project, others, topics: readTopics(b.topics), spread: b.spread === true, last: due({days, time: b.time, last: null}, now) ? dayName(now) : null}; await this.protocol('Plan für den Dauerlauf gespeichert'); await this.changed(); return this.state.shiftPlan;
  },
  async shiftClock() {
    const p = this.state.shiftPlan, now = this.now(); if (!p || this.state.paused || (this.state.shift && !this.state.shift.ended) || !due(p, now)) return; p.last = dayName(now);
    const at = (clock, from) => { const d = new Date(from); d.setHours(0, minutes(clock), 0, 0); if (d <= from) d.setDate(d.getDate() + 1); return d.getTime(); }, begin = new Date(now); begin.setHours(0, minutes(p.time), 0, 0); const until = at(p.end, begin), max = p.maxTime ? at(p.maxTime, begin) : null;
    if (until - now.getTime() < 11 * 60_000) return await this.changed(); await this.startShift({project: p.project, others: p.others, topics: p.topics, spread: p.spread, until, max: max && max < until ? max : null}).catch(async error => { this.log('error', `Geplanter Dauerlauf: ${error.message}`); await this.notify(`Der geplante Dauerlauf ist nicht gestartet: ${error.message}`); });
  },
  shiftOf(task) { const s = this.state.shift; return task.shift && s?.id === task.shift && !s.ended ? s : null; },
  /** Immer nur ein Claude-Konto: bis zur gewählten Zeit Pro, danach Max. */
  shiftClaude() { const s = this.state.shift; return s.max && this.now().getTime() >= s.max ? 'claude-max' : 'claude-pro'; },
  shiftCrew() { return ['codex', this.shiftClaude()].map(id => ({id, label: ENGINES[id].label, ready: this.engines[id].ready, until: this.shiftSpent(id)})); },
  /** Bis wann eine KI geschont wird. `null` heisst: sie darf arbeiten. */
  shiftSpent(id) {
    const now = this.now().getTime(), {usage: u, blockedUntil} = this.engines[id]; if (blockedUntil > now) return blockedUntil;
    // Sitzung und Woche zählen beide. Es geht erst weiter, wenn überall wieder Platz ist.
    const {quota} = this.engines[id], back = [u, ...(quota?.list ?? []).map(w => ({...w, at: quota.at}))].filter(w => typeof w?.utilization === 'number' && w.utilization >= 1 - RESERVE).map(w => w.resetsAt ?? (w.at ?? 0) + HOUR / 2).filter(t => t > now); return back.length ? Math.max(...back) : null;
  },
  /** Beim Verteilen darf eine KI nur so weit sein, wie die Zeit schon um ist. Sagt, wann sie wieder an der Reihe ist. */
  shiftAhead(id) {
    const s = this.state.shift, u = this.engines[id].usage, now = this.now().getTime(); if (!s?.spread || typeof u?.utilization !== 'number' || !(u.resetsAt > now)) return null;
    let p = (s.pace ??= {})[id]; if (!p || p.resetsAt !== u.resetsAt) p = s.pace[id] = {at: now, use: u.utilization, resetsAt: u.resetsAt}; const end = Math.min(u.resetsAt, s.until), room = 1 - RESERVE - p.use, spent = u.utilization - p.use - .08; if (room <= 0 || spent <= 0) return null;
    const back = p.at + (end - p.at) * Math.min(1, spent / room); return back > now ? back : null;
  },
  shiftEngine(task, role) {
    if (this.config.roles[role] === 'aus') return 'aus'; const claude = this.shiftClaude(), first = CONTROL.includes(role) && ENGINES[task.builder]?.kind !== 'claude' || role === 'designer' ? [claude, 'codex'] : ['codex', claude];
    const able = first.filter(e => this.engines[e].ready !== false); return able.find(e => !this.shiftSpent(e) && !this.shiftAhead(e)) ?? able.find(e => !this.shiftSpent(e)) ?? able.sort((a, b) => this.shiftSpent(a) - this.shiftSpent(b))[0] ?? first[0];
  },
  /** Wann es weitergeht, wenn beide geschont werden: beim nächsten Zurücksetzen oder wenn Max an der Reihe ist. */
  shiftResume() { const s = this.state.shift, now = this.now().getTime(); return Math.min(...this.shiftCrew().filter(e => e.ready !== false && e.until).map(e => e.until), ...(s.max > now ? [s.max] : []), s.until); },
  shiftText(task) { const s = this.shiftOf(task); return s && task.order ? `AUFTRAGSDATEI «${s.file}»:\n${s.text}` : null; },

  /** Läuft alle paar Sekunden: ist ein Auftrag fertig, kommt der nächste. */
  async shiftStep() {
    const s = this.state.shift; if (!s || s.ended || this.shifting) return; this.shifting = true; s.bases ??= {[s.project]: s.base}; // begonnen vor dem Update
    try {
      const now = this.now().getTime(); if (now >= s.until) return await this.stopShift('Endzeit erreicht');
      if (!this.state.projects.some(p => p.id === s.project)) { s.ended = now; s.why = 'Das Projekt wurde entfernt'; return await this.changed(); }
      if (this.state.paused) return;
      const seen = await codexUsage(this.codexHome); if (seen && seen.seen > (this.engines.codex.usage?.at ?? 0)) { this.noteUsage('codex', seen); this.engines.codex.usage.at = seen.seen; }
      const task = s.task && this.state.tasks.find(t => t.id === s.task); if (task && BUSY.includes(task.status)) return;
      if (s.task) {
        const good = task && GOOD.includes(task.status); s.done.push(s.task); s.task = null;
        if (good) { s.fails = 0; s.tries = 0; if (task.commit) s.bases[task.project] = task.commit; if (task.order) s.next++; }
        else { s.fails++; if (s.fails >= 3) return await this.stopShift('Drei Aufträge hintereinander sind gescheitert'); if (task?.order && ++s.tries >= 2) { s.held = true; s.notes.push(`«${task.title}» ist zweimal gescheitert, darum ruht die Auftragsdatei`); } }
      }
      const crew = s.spread ? this.shiftCrew().filter(e => e.ready !== false) : [], waits = crew.map(e => e.until ?? this.shiftAhead(e.id)); s.rest = crew.length && waits.every(Boolean) ? Math.min(...waits, s.until) : null; if (s.rest) return await this.changed();
      const more = s.stages.length > s.stop + 1, last = s.stop + (more ? 1 : 0), order = !s.held && s.stages.length > 0 && s.next <= last; let kind = 'build', {project} = s, text;
      if (order) text = s.next > s.stop ? stopText(s) : stageText(s, s.next);
      else { const {topic, project: at} = this.shiftIdea(s.round); s.round++; kind = topic.kind; project = at; const {past, taste} = this.shiftPast(at); text = ideaText(s, topic, past, taste); }
      const before = s.done.findLast(id => { const t = this.state.tasks.find(x => x.id === id); return t && t.project === project && GOOD.includes(t.status) && t.commit; }) ?? null;
      const made = await this.addTask({project, kind, text, after: before, extra: {shift: s.id, order, noSplit: true, start: s.bases[project]}}); s.task = made.id; await this.changed();
    } catch (error) { this.log('error', `Dauerlauf: ${error.message}`); await this.stopShift(error.message); }
    finally { this.shifting = false; }
  },
};
