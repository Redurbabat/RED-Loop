/** Kalender, Erinnerungen und Notizen vom Mac als MCP-App. Start: node mac-apps.mjs kalender|erinnerungen|notizen. Nichts wird gelöscht. */
import {execFile} from 'node:child_process';
import {createInterface} from 'node:readline';
import {pathToFileURL} from 'node:url';

// JavaScript für macOS. Angaben kommen als JSON-Argument und werden nie als Programm gelesen.
const JXA = {
  termine: `const app = Application('Calendar'), a = new Date(q.von), b = new Date(q.bis), out = []; for (const c of app.calendars()) { if (q.kalender && c.name() !== q.kalender) continue; for (const e of c.events.whose({_and: [{startDate: {_lessThan: b}}, {endDate: {_greaterThan: a}}]})()) out.push({titel: e.summary(), von: e.startDate(), bis: e.endDate(), kalender: c.name(), ort: e.location() || '', ganztags: e.alldayEvent()}); } return out.sort((x, y) => x.von - y.von).slice(0, 200);`,
  kalender: `return Application('Calendar').calendars().map(c => ({name: c.name(), schreibbar: c.writable()}));`,
  termin_eintragen: `const app = Application('Calendar'), c = app.calendars().find(c => q.kalender ? c.name() === q.kalender : c.writable()); if (!c) throw new Error('Kalender nicht gefunden'); c.events.push(app.Event({summary: q.titel, startDate: new Date(q.von), endDate: new Date(q.bis), location: q.ort || '', description: q.notiz || ''})); return 'Eingetragen in ' + c.name();`,
  erinnerungen: `const app = Application('Reminders'), out = []; for (const l of app.lists()) { if (q.liste && l.name() !== q.liste) continue; for (const r of l.reminders.whose({completed: false})()) out.push({titel: r.name(), liste: l.name(), faellig: r.dueDate(), notiz: (r.body() || '').slice(0, 500)}); } return out.slice(0, 200);`,
  erinnerung_anlegen: `const app = Application('Reminders'), l = q.liste ? app.lists().find(l => l.name() === q.liste) : app.defaultList(); if (!l) throw new Error('Liste nicht gefunden'); const p = {name: q.titel, body: q.notiz || ''}; if (q.faellig) p.dueDate = new Date(q.faellig); l.reminders.push(app.Reminder(p)); return 'Angelegt in ' + l.name();`,
  notizen_suchen: `const app = Application('Notes'), s = q.text.toLowerCase(); return app.notes().filter(n => !n.passwordProtected() && (n.name().toLowerCase().includes(s) || n.plaintext().toLowerCase().includes(s))).slice(0, 30).map(n => ({id: n.id(), titel: n.name(), geaendert: n.modificationDate()}));`,
  notiz_lesen: `const n = Application('Notes').notes.byId(q.id); if (n.passwordProtected()) throw new Error('Diese Notiz ist gesperrt'); return {titel: n.name(), text: n.plaintext().slice(0, 40000)};`,
  notiz_anlegen: `const app = Application('Notes'), e = t => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); app.defaultAccount().defaultFolder().notes.push(app.Note({body: '<h1>' + e(q.titel) + '</h1>' + e(q.text).split('\\n').map(z => '<div>' + (z || '<br>') + '</div>').join('')})); return 'Notiz angelegt';`,
};
const s = description => ({type: 'string', description}), tool = (title, description, properties, required = [], write = false) => ({title, description, write, inputSchema: {type: 'object', properties, required, additionalProperties: false}}), when = 'Datum mit Uhrzeit, zum Beispiel 2026-03-05T14:00';
export const SETS = {
  kalender: {kalender: tool('Kalender auflisten', 'Nennt alle Kalender auf diesem Mac', {}), termine: tool('Termine lesen', 'Liest Termine in einem Zeitraum', {von: s(when), bis: s(when), kalender: s('Nur dieser Kalender')}, ['von', 'bis']), termin_eintragen: tool('Termin eintragen', 'Trägt einen neuen Termin ein. Ändert und löscht keine anderen', {titel: s('Titel'), von: s(when), bis: s(when), kalender: s('Name des Kalenders'), ort: s('Ort'), notiz: s('Notiz')}, ['titel', 'von', 'bis'], true)},
  erinnerungen: {erinnerungen: tool('Erinnerungen lesen', 'Liest offene Erinnerungen', {liste: s('Nur diese Liste')}), erinnerung_anlegen: tool('Erinnerung anlegen', 'Legt eine neue Erinnerung an', {titel: s('Titel'), liste: s('Name der Liste'), faellig: s(when), notiz: s('Notiz')}, ['titel'], true)},
  notizen: {notizen_suchen: tool('Notizen suchen', 'Sucht in Titel und Text. Gesperrte Notizen bleiben draussen', {text: s('Suchwort')}, ['text']), notiz_lesen: tool('Notiz lesen', 'Liest eine Notiz', {id: s('Kennung aus der Suche')}, ['id']), notiz_anlegen: tool('Notiz anlegen', 'Legt eine neue Notiz an', {titel: s('Titel'), text: s('Text')}, ['titel', 'text'], true)},
};
export function check(def, args) {
  const p = def.inputSchema.properties; for (const [k, v] of Object.entries(args)) { if (!Object.hasOwn(p, k)) throw new Error(`Unbekannte Angabe: ${k}`); if (typeof v !== 'string' || v.length > 20_000) throw new Error(`${k} muss ein Text sein`); } for (const k of def.inputSchema.required) if (!args[k]?.trim()) throw new Error(`${k} fehlt`);
  for (const k of ['von', 'bis', 'faellig']) if (args[k] && Number.isNaN(Date.parse(args[k]))) throw new Error(`${k} ist kein Datum`); if (args.von && args.bis && !(Date.parse(args.von) < Date.parse(args.bis))) throw new Error('bis muss nach von liegen'); return args;
}
const osa = (name, args) => new Promise((yes, no) => execFile(process.env.RED_LOOP_OSASCRIPT || 'osascript', ['-l', 'JavaScript', '-e', `function run(argv) { const q = JSON.parse(argv[0]); return JSON.stringify((() => { ${JXA[name]} })()); }`, JSON.stringify(args)], {timeout: 55_000, maxBuffer: 5_000_000}, (error, out, bad) => { if (!error) return yes(out.trim()); no(new Error(error.code === 'ENOENT' ? 'Das geht nur auf einem Mac' : /-1743|not authori|nicht berechtigt/i.test(bad) ? 'macOS erlaubt das noch nicht. Bitte unter Systemeinstellungen, Datenschutz, Automation einschalten' : bad.trim().slice(-300) || 'Keine Antwort')); }));
export function start(set, input = process.stdin, output = process.stdout) {
  const tools = SETS[set], send = m => output.write(`${JSON.stringify({jsonrpc: '2.0', ...m})}\n`);
  createInterface({input}).on('line', async line => {
    let m; try { m = JSON.parse(line); } catch { return; } if (m.id === undefined) return; const {id, method, params = {}} = m;
    if (method === 'initialize') return send({id, result: {protocolVersion: params.protocolVersion ?? '2025-06-18', capabilities: {tools: {}}, serverInfo: {name: `mac-${set}`, version: '1'}}}); if (method === 'ping') return send({id, result: {}});
    if (method === 'tools/list') return send({id, result: {tools: Object.entries(tools).map(([name, {write, ...t}]) => ({name, ...t, annotations: {readOnlyHint: !write, destructiveHint: false}}))}});
    if (method !== 'tools/call') return send({id, error: {code: -32601, message: 'Unbekannt'}});
    try { if (!Object.hasOwn(tools, params.name)) throw new Error('Dieses Werkzeug gibt es nicht'); send({id, result: {content: [{type: 'text', text: await osa(params.name, check(tools[params.name], params.arguments ?? {}))}]}}); } catch (error) { send({id, result: {isError: true, content: [{type: 'text', text: error.message}]}}); }
  });
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) { if (!Object.hasOwn(SETS, process.argv[2])) { console.error('Bitte kalender, erinnerungen oder notizen angeben'); process.exit(1); } start(process.argv[2]); }
