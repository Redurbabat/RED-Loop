/** Papierkorb für kleine Dinge: Zeitpläne, Vorlagen, Rollen, Tafeln, Projekt-Einträge, Erinnerungen und der Chat. Schlüssel und Verbindungen kommen nie hinein. */
import {randomBytes} from 'node:crypto';
import {readFile, rename, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {registerRole} from './craft.mjs';

const DAYS = 30, MOST = 40, SIZE = 4_000_000, copy = x => structuredClone(x), line = text => { const l = String(text ?? '').split('\n')[0].trim(); return l.length > 80 ? `${l.slice(0, 79)}…` : l; };
const missing = (list, id) => { if (list.some(x => x.id === id)) throw new Error('Das gibt es schon wieder'); };
const room = (list, most, what) => { if (list.length >= most) throw new Error(`Höchstens ${most} ${what}`); };
/** take: was gelöscht wird, bevor es weg ist. back: bringt es zurück. */
const KINDS = {
  schedule: {label: 'Zeitplan', take: (hub, id) => hub.schedules.find(s => s.id === id), name: x => line(x.text), back: async (hub, x) => { missing(hub.schedules, x.id); hub.project(x.project); hub.schedules.push(x); await hub.changed(); }},
  own: {label: 'Vorlage', take: (hub, id) => hub.ownTemplates().find(t => t.id === id), name: x => x.name, back: async (hub, x) => { missing(hub.ownTemplates(), x.id); room(hub.ownTemplates(), 60, 'eigene Vorlagen'); hub.ownTemplates().push(x); await hub.changed(); }},
  flow: {label: 'Whiteboard-Vorlage', take: (hub, id) => hub.store.board.saved.find(t => t.id === id), name: x => x.name, back: async (hub, x) => { missing(hub.store.board.saved, x.id); hub.store.board.saved.push(x); await hub.store.saveBoard(); hub.emit('change'); }},
  board: {label: 'Tafel', take: (hub, id) => hub.store.board.boards.find(b => b.id === id), name: x => x.name, back: async (hub, x) => { const {boards} = hub.store.board; missing(boards, x.id); room(boards, 60, 'Tafeln'); if (x.project && !hub.state.projects.some(p => p.id === x.project)) x.project = null; for (const n of x.nodes) if (n.type === 'clock') n.on = false; boards.push(x); await hub.store.saveBoard(); hub.emit('change'); }},
  role: {label: 'Rolle', take: (hub, id) => hub.config.ownRoles?.find(r => r.id === id && !r.gone), name: x => x.label, back: async (hub, x) => { const r = hub.config.ownRoles?.find(o => o.id === x.id); if (r && !r.gone) throw new Error('Das gibt es schon wieder'); room((hub.config.ownRoles ?? []).filter(o => !o.gone), 12, 'eigene Rollen'); if (r) { Object.assign(r, x); delete r.gone; } else (hub.config.ownRoles ??= []).push(x); hub.config.roles[x.id] = x.engine; registerRole(r ?? x); await hub.store.saveConfig(); await hub.changed(); }},
  project: {label: 'Projekt', take: (hub, id) => { const p = hub.state.projects.find(x => x.id === id); return p && {id, project: p, schedules: hub.schedules.filter(s => s.project === id)}; }, name: x => x.project.name, back: async (hub, x) => { missing(hub.state.projects, x.id); if (hub.state.projects.some(p => p.path === x.project.path)) throw new Error('Dieser Ordner ist schon als Projekt eingetragen'); hub.state.projects.push(x.project); hub.schedules.push(...x.schedules); await hub.changed(); }},
  reminder: {label: 'Erinnerung', take: (hub, id) => hub.reminderList().find(r => r.id === id), name: x => line(x.text), back: async (hub, x) => { if (x.at <= hub.now().getTime()) throw new Error('Der Zeitpunkt ist schon vorbei'); const list = hub.state.reminders ??= []; missing(list, x.id); room(list, 100, 'Erinnerungen'); list.push(x); await hub.changed(); }},
  chat: {label: 'Chat', take: hub => hub.state.chat?.length ? {id: 'chat', list: hub.state.chat} : null, name: x => `${x.list.length} ${x.list.length === 1 ? 'Nachricht' : 'Nachrichten'}`, back: async (hub, x) => { if (hub.thinking) throw new Error('Die letzte Frage wird noch beantwortet'); hub.state.chat = [...x.list, ...hub.state.chat ?? []]; await hub.changed(); }}
};

export const bin = {
  binFile() { return path.join(this.store.home, 'papierkorb.json'); },
  async binRead() { let list; try { list = JSON.parse(await readFile(this.binFile(), 'utf8')); } catch { list = []; } return (Array.isArray(list) ? list : []).filter(x => KINDS[x.kind] && Date.now() - x.at < DAYS * 86_400_000); },
  async binWrite(list) { while (list.length > 1 && (list.length > MOST || JSON.stringify(list).length > SIZE)) list.shift(); const file = this.binFile(); await writeFile(`${file}.neu`, JSON.stringify(list), {mode: 0o600}); await rename(`${file}.neu`, file); },
  /** Eins nach dem anderen, damit nichts verloren geht. */
  binTurn(fn) { const next = (this.binning ?? Promise.resolve()).then(fn); this.binning = next.catch(() => {}); return next; },
  /** Merkt sich etwas, löscht es dann und sagt, womit man es zurückholt. */
  async binned(kind, id, remove) {
    const found = KINDS[kind].take(this, id), data = found && copy(found), result = await remove(); if (!data) return result;
    const entry = {id: randomBytes(4).toString('hex'), at: Date.now(), kind, name: KINDS[kind].name(data), data};
    try { await this.binTurn(async () => this.binWrite([...await this.binRead(), entry])); } catch (error) { this.log('warn', `Papierkorb: ${error.message}`); return result; }
    return {...result, papierkorb: {id: entry.id, name: entry.name}};
  },
  async binList() { return (await this.binRead()).reverse().map(({id, at, kind, name}) => ({id, at, name, label: KINDS[kind].label})); },
  binBack(id) { return this.binTurn(async () => { const list = await this.binRead(), entry = list.find(x => x.id === id); if (!entry) throw new Error('Das liegt nicht mehr im Papierkorb'); await KINDS[entry.kind].back(this, copy(entry.data)); await this.binWrite(list.filter(x => x !== entry)); this.log('info', `Zurückgeholt: ${entry.name}`); return {kind: entry.kind, name: entry.name}; }); }
};
