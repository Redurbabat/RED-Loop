import {browse} from './files.mjs';
import {LABEL, testLine} from './hub.mjs';

/** RED Loop als MCP-Server: andere KIs lesen Projekte und stellen Aufträge. Freigeben, löschen und Einstellungen gibt es hier bewusst nicht. */
const text = description => ({type: 'string', description}), schema = (properties = {}, required = Object.keys(properties)) => ({type: 'object', properties, required, additionalProperties: false});
const brief = (hub, t) => ({id: t.id, titel: t.title, projekt: hub.state.projects.find(p => p.id === t.project)?.name ?? null, status: LABEL[t.status], ...(t.error ? {fehler: t.error} : {})});
const TOOLS = {
  liste_projekte: {does: 'Alle Projekte in RED Loop mit Kennung, Name und Stand der Tests', input: schema(), run: hub => hub.state.projects.map(p => ({id: p.id, name: p.name, tests: p.health ? p.health.ok ? 'grün' : 'rot' : 'unbekannt'}))},
  liste_auftraege: {does: 'Die letzten 30 Aufträge mit Status', input: schema(), run: hub => hub.state.tasks.slice(-30).reverse().map(t => brief(hub, t))},
  lies_auftrag: {does: 'Ein Auftrag mit Bericht und Testergebnis', input: schema({id: text('Kennung des Auftrags')}), run: (hub, {id}) => { const t = hub.task(id); return {...brief(hub, t), auftrag: t.text.slice(0, 4000), tests: testLine(t), bericht: (t.out.research ?? t.out.develop ?? '').slice(0, 12_000), hinweise: t.notes}; }},
  lies_datei: {does: 'Eine Datei oder ein Ordner eines Projekts, nur lesend. Schlüssel sind gesperrt', input: schema({projekt: text('Kennung des Projekts'), pfad: text('Pfad im Projekt, leer für den Hauptordner')}, ['projekt']), run: async (hub, {projekt, pfad = ''}) => { const x = await browse(hub.project(projekt).path, pfad); return x.type === 'dir' ? x.entries.map(e => `${e.name}${e.dir ? '/' : ''}`) : x.type === 'file' ? x.text.slice(0, 60_000) : 'Keine Textdatei'; }},
  starte_auftrag: {does: 'Stellt einen Auftrag. RED Loop baut und testet auf einem eigenen Branch, der Besitzer gibt frei', write: true, input: schema({projekt: text('Kennung des Projekts'), text: text('Der vollständige Auftrag'), art: {type: 'string', enum: ['build', 'design', 'research', 'local'], description: 'build baut, design gestaltet, research beantwortet, local lässt die lokale KI schreiben'}}, ['projekt', 'text']), run: async (hub, a) => { if (!['build', 'design', 'research', 'local', undefined].includes(a.art)) throw new Error('Unbekannte Art'); return brief(hub, await hub.addTask({project: a.projekt, text: a.text, kind: a.art ?? 'build', source: 'mcp'})); }},
  starte_tests: {does: 'Startet die Tests eines Projekts', write: true, input: schema({projekt: text('Kennung des Projekts')}), run: async (hub, {projekt}) => brief(hub, await hub.addTask({project: projekt, kind: 'check', source: 'mcp'}))},
};
export async function answerMcp(hub, message) {
  const {id, method, params} = message ?? {}, write = hub.config.mcp.write, open = Object.entries(TOOLS).filter(([, t]) => write || !t.write);
  if (message?.jsonrpc !== '2.0' || typeof method !== 'string') return {jsonrpc: '2.0', id: null, error: {code: -32600, message: 'Ungültige Anfrage'}};
  if (id === undefined) return null;
  const reply = result => ({jsonrpc: '2.0', id, result});
  if (method === 'initialize') return reply({protocolVersion: ['2025-11-25', '2025-06-18', '2025-03-26'].includes(params?.protocolVersion) ? params.protocolVersion : '2025-06-18', capabilities: {tools: {}}, serverInfo: {name: 'red-loop', version: '1'}, instructions: 'RED Loop verwaltet Programmier-Aufträge. Jeder Auftrag endet mit der Freigabe durch den Besitzer.'});
  if (method === 'ping') return reply({});
  if (method === 'tools/list') return reply({tools: open.map(([name, t]) => ({name, description: t.does, inputSchema: t.input, annotations: {readOnlyHint: !t.write, destructiveHint: false, openWorldHint: false}}))});
  if (method !== 'tools/call') return {jsonrpc: '2.0', id, error: {code: -32601, message: 'Unbekannte Methode'}};
  const tool = open.find(([name]) => name === params?.name)?.[1], args = params?.arguments ?? {}; if (!tool) return {jsonrpc: '2.0', id, error: {code: -32602, message: 'Unbekanntes oder nicht erlaubtes Werkzeug'}};
  try {
    if (Object.entries(args).some(([k, v]) => !Object.hasOwn(tool.input.properties, k) || typeof v !== 'string') || tool.input.required.some(k => !Object.hasOwn(args, k))) throw new Error('Falsche Angaben');
    if (tool.write && hub.state.tasks.filter(t => t.source === 'mcp' && ['wartet', 'laeuft', 'limit', 'freigabe'].includes(t.status)).length >= 10) throw new Error('Es sind schon 10 Aufträge von anderen KIs offen');
    return reply({content: [{type: 'text', text: JSON.stringify(await tool.run(hub, args), null, 1)}]});
  } catch (error) { return reply({isError: true, content: [{type: 'text', text: error.message}]}); }
}
