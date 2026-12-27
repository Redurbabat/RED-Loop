/** Ordnung in den Aufträgen: Reihenfolge, Abhängigkeit, Etiketten, Termin, Checkliste, Vorlagen, Suche und Archiv. */
import {randomBytes} from 'node:crypto';
import {KINDS} from './roles.mjs';

const CLOSED = ['fertig', 'fehler', 'gestoppt', 'ausgelassen'], WAITS = ['wartet', 'laeuft', 'pausiert', 'limit', 'frage'], DAY = 86_400_000;
const name = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const list = (value, most, size) => [...new Set((Array.isArray(value) ? value : []).filter(x => typeof x === 'string').map(x => x.replace(/\s+/g, ' ').trim().slice(0, size)).filter(Boolean))].slice(0, most);
/** Nur diese Angaben darf man an einem Auftrag nachträglich ändern. Der Text gehört nicht dazu, die KI arbeitet schon damit. */
export function readExtras(b) {
  const out = {};
  if (b.labels !== undefined) out.labels = list(b.labels, 5, 24);
  if (b.checklist !== undefined) out.checklist = (Array.isArray(b.checklist) ? b.checklist : []).map(x => typeof x === 'string' ? {text: x, done: false} : {text: x?.text, done: x?.done === true}).filter(x => typeof x.text === 'string' && x.text.trim()).slice(0, 20).map(x => ({text: x.text.trim().slice(0, 300), done: x.done}));
  if (b.due !== undefined) { if (b.due && !(/^\d{4}-\d\d-\d\d$/.test(b.due) && !Number.isNaN(Date.parse(b.due)))) throw new Error('Bitte einen gültigen Termin wählen'); out.due = b.due || null; out.reminded = null; }
  for (const key of ['high', 'night']) if (typeof b[key] === 'boolean') out[key] = b[key];
  return out;
}
/** Findet alle Wörter und zeigt die Stelle rund um das erste. */
export function excerpt(text, words) {
  const low = text.toLowerCase(), at = low.indexOf(words[0]); if (at < 0) return text.replace(/\s+/g, ' ').slice(0, 160); const from = Math.max(0, at - 60);
  return `${from ? '…' : ''}${text.slice(from, at + 110).replace(/\s+/g, ' ').trim()}${at + 110 < text.length ? '…' : ''}`;
}
export const order = {
  sortKey: t => t.order ?? t.created,
  /** Neue Reihenfolge für wartende Aufträge. Sie teilen sich die Plätze, die sie schon hatten, darum bleibt alles andere, wo es ist. */
  async reorder(ids) {
    if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length) throw new Error('Ungültige Reihenfolge');
    const tasks = ids.map(id => this.task(id)); if (tasks.some(t => t.status !== 'wartet')) throw new Error('Inzwischen läuft einer davon. Bitte neu ansehen');
    const places = tasks.map(t => this.sortKey(t)).sort((a, b) => a - b); for (let i = 1; i < places.length; i++) if (places[i] <= places[i - 1]) places[i] = places[i - 1] + .001;
    let still = true; tasks.forEach((t, i) => { t.order = places[i]; if (!t.high) still = false; else if (!still) t.high = false; }); // wer von Hand weiter hinten steht, ist nicht mehr dringend
    await this.changed(); this.tick();
  },
  async arrange(id, body) {
    const task = this.task(id), extras = readExtras(body);
    if (body.after !== undefined) this.follow(task, body.after || null);
    Object.assign(task, extras, {updated: Date.now()}); await this.changed(); this.tick();
  },
  /** Baut auf dem Stand davor auf, wenn beide im gleichen Projekt Code ändern. Sonst wartet er nur und bekommt den Bericht mit. */
  linkTo(before, project) { const first = this.task(before); return first.project === project && KINDS[first.kind].steps.includes('develop') ? {after: before, waitsFor: before} : {inputs: [before], waitsFor: before}; },
  follow(task, before) {
    if (task.status !== 'wartet' || task.worktree || task.board) throw new Error('Das geht nur, bevor der Auftrag begonnen hat');
    if (before) for (const open = [before], seen = new Set(); open.length;) { const next = open.pop(), x = this.state.tasks.find(t => t.id === next); if (!x || seen.has(x.id)) continue; if (x.id === task.id) throw new Error('Die beiden würden aufeinander warten'); seen.add(x.id); open.push(...[x.after, ...(x.inputs ?? [])].filter(Boolean)); }
    const link = before ? this.linkTo(before, task.project) : null;
    if (task.waitsFor) { task.inputs = task.inputs.filter(x => x !== task.waitsFor); if (task.after === task.waitsFor) task.after = null; }
    task.waitsFor = before; if (link?.after) task.after = link.after; if (link?.inputs) task.inputs = [...new Set([...task.inputs, ...link.inputs])];
  },
  /** Vom Dashboard: mit Etiketten, Checkliste, Termin, Vorgänger und zweitem Projekt. */
  async order(b) {
    const {labels = [], checklist = [], due = null} = readExtras(b), base = {text: b.text, project: b.project, kind: b.kind, night: b.night, high: b.high, images: b.images, compare: b.compare === 3 ? 3 : b.compare === true, extra: {labels, checklist, due, ...(Array.isArray(b.notePages) ? {notePages: b.notePages.filter(x => typeof x === 'string' && x.length <= 128).slice(0, 8)} : {})}};
    if (b.second) return (await this.addPair(base, b.second))[0]; if (!b.after) return this.addTask(base);
    const {waitsFor, ...link} = this.linkTo(b.after, b.project); return this.addTask({...base, ...link, extra: {...base.extra, waitsFor}});
  },
  /** Ein Auftrag für zwei Projekte: Das zweite beginnt nach dem ersten und bekommt dessen Bericht und Änderungen. */
  async addPair(body, second) {
    this.project(second); if (second === body.project) throw new Error('Bitte zwei verschiedene Projekte wählen'); if (!['build', 'design'].includes(body.kind ?? 'build') || body.compare) throw new Error('Zwei Projekte gehen nur bei Bauen und Design');
    this.checkRights(second, body.kind ?? 'build'); const names = [body.project, second].map(id => this.project(id).name), note = (mine, other) => `\n\nDieser Auftrag betrifft zwei Projekte. Hier geht es nur um «${mine}». Um «${other}» kümmert sich ein eigener Auftrag.`;
    const a = await this.addTask({...body, text: `${body.text}${note(names[0], names[1])}`, extra: {...body.extra, pair: names[1]}}), b = await this.addTask({...body, project: second, text: `${body.text}${note(names[1], names[0])}\nDer Teil in «${names[0]}» ist schon gebaut, Bericht und Änderungen liegen bei. Halte dich an die Schnittstellen dort.`, inputs: [a.id], extra: {...body.extra, pair: names[0], waitsFor: a.id}});
    return [a, b];
  },
  /** Gibt mehrere auf einmal frei. Nur, was getestet ist und keine Warnung hat, alles andere braucht deinen Blick. */
  async approveMany(items) {
    const done = [], open = []; for (const {id, commit} of items) { const t = this.task(id); try { if (t.tested !== true) throw new Error('Nicht getestet'); if (t.deleted || t.secrets?.length) throw new Error('Mit Warnung, bitte einzeln ansehen'); (await this.approve(id, commit))?.waiting ? open.push({id, title: t.title, why: 'Ein zweites Gerät muss noch zustimmen'}) : done.push(id); } catch (error) { open.push({id, title: t.title, why: error.message}); } } return {done, open};
  },
  checklistText: task => task.checklist?.length ? `CHECKLISTE DES BESITZERS (jeder Punkt muss am Schluss stimmen, sag bei jedem, ob er erfüllt ist):\n${task.checklist.map(x => `- ${x.text}`).join('\n')}` : null,

  ownTemplates() { return this.state.templates ??= []; },
  async saveOwn(b) {
    const title = String(b.name ?? '').trim().slice(0, 60), text = String(b.text ?? '').trim(); if (!title) throw new Error('Bitte einen Namen eingeben'); if (!text || text.length > 20_000) throw new Error('Die Vorlage braucht einen Text'); if (!KINDS[b.kind] || KINDS[b.kind].hidden) throw new Error('Unbekannte Art');
    const {labels = [], checklist = []} = readExtras({labels: b.labels ?? [], checklist: (b.checklist ?? []).map(x => x.text ?? x)}), old = this.ownTemplates().find(t => t.name.toLowerCase() === title.toLowerCase()), entry = {id: old?.id ?? randomBytes(4).toString('hex'), name: title, text, kind: b.kind, labels, checklist: checklist.map(x => x.text)};
    if (old) Object.assign(old, entry); else { if (this.ownTemplates().length >= 60) throw new Error('Höchstens 60 eigene Vorlagen'); this.ownTemplates().push(entry); } await this.changed(); return entry;
  },
  async removeOwn(id) { this.state.templates = this.ownTemplates().filter(t => t.id !== id); await this.changed(); },

  /** Sucht in Titel, Text, Etiketten und Berichten, auch im Archiv. */
  findTasks(query) {
    const words = String(query ?? '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8); if (!words.length) return []; const hits = [];
    for (const t of this.state.tasks) {
      const parts = [t.text, (t.labels ?? []).join(' '), t.out?.develop, t.out?.research, t.out?.plan, ...(t.feedback ?? []), ...(t.notes ?? []), t.error].filter(Boolean), all = `${t.title}\n${parts.join('\n')}`.toLowerCase(); if (!words.every(w => all.includes(w))) continue;
      const inTitle = words.every(w => t.title.toLowerCase().includes(w)), part = parts.find(p => p.toLowerCase().includes(words[0])) ?? t.title; hits.push({id: t.id, title: t.title, project: t.project, status: t.status, updated: t.updated, archived: Boolean(t.archived), text: excerpt(part, words), top: inTitle});
    }
    return hits.sort((a, b) => b.top - a.top || b.updated - a.updated).slice(0, 60);
  },
  /** Fertiges verschwindet aus den Listen, nicht vom Rechner. Es bleibt auffindbar und lässt sich zurückholen. */
  async archive(ids, on = true) {
    const tasks = (Array.isArray(ids) ? ids : []).slice(0, 5000).map(id => this.task(id)); if (on && tasks.some(t => !CLOSED.includes(t.status) || this.running.has(t.id))) throw new Error('Ins Archiv kommt nur, was abgeschlossen ist');
    for (const t of tasks) t.archived = on ? Date.now() : null; await this.changed(); return {n: tasks.length};
  },
  archiveList(page = 0) { const all = this.state.tasks.filter(t => t.archived).sort((a, b) => b.archived - a.archived); return {total: all.length, list: all.slice(page * 50, page * 50 + 50).map(({id, title, project, status, updated, archived, labels}) => ({id, title, project, status, updated, archived, labels}))}; },
  /** Erinnert am Tag davor und am Tag selbst, je einmal. Räumt Altes ins Archiv. */
  async daily() {
    const now = this.now(), today = name(now), tomorrow = name(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)); let moved = 0;
    if (now.getHours() >= 9) for (const t of this.state.tasks) if (t.due && t.due <= tomorrow && [...WAITS, 'freigabe', 'fehler', 'gestoppt'].includes(t.status) && !t.archived) {
      const key = t.due < today ? 'vorbei' : t.due === today ? 'heute' : 'morgen'; if (t.reminded === key) continue; t.reminded = key;
      this.log('warn', `Termin ${key === 'vorbei' ? 'verpasst' : key}`, t); await this.notify(`${key === 'vorbei' ? 'Termin verpasst' : key === 'heute' ? 'Termin heute' : 'Termin morgen'}: ${t.title}\n${t.status === 'freigabe' ? 'Wartet auf deine Freigabe.' : 'Noch nicht fertig.'}`, {url: `/#auftrag=${t.id}`, tag: t.id}); await this.changed();
    }
    const days = this.config.archiveDays; if (days > 0) { const wanted = new Set(this.state.tasks.filter(t => WAITS.includes(t.status) || t.status === 'freigabe').flatMap(t => [t.after, ...(t.inputs ?? [])])); for (const t of this.state.tasks) if (!t.archived && ['fertig', 'ausgelassen'].includes(t.status) && now.getTime() - t.updated > days * DAY && !wanted.has(t.id)) { t.archived = now.getTime(); moved++; } }
    if (moved) { this.log('info', `${moved} alte ${moved === 1 ? 'Auftrag liegt' : 'Aufträge liegen'} jetzt im Archiv`); await this.changed(); }
  },
};
