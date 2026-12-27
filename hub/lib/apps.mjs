import {spawn} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import path from 'node:path';
import {killTree, launch, plainCommand} from './windows.mjs';

const VERSION = '2025-06-18', NAME = /^[\w.-]{1,100}$/;
/** Teilt einen Befehl in Programm und Angaben. Es läuft keine Shell. */
export function splitCommand(text) {
  const parts = [...text.matchAll(/(?:[^\s"']+|"([^"]*)"|'([^']*)')+/g)].map(m => m[0].replace(/"([^"]*)"|'([^']*)'/g, (_, a, b) => a ?? b));
  return {command: parts[0], args: parts.slice(1)};
}
const plain = text => { const {command, args} = splitCommand(text); return plainCommand(command, args); };
const privateHost = host => /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+|[\w-]+\.local|[\w.-]+\.ts\.net)$/i.test(host);
export function cleanApp(b, old = null) {
  const text = (v, max) => typeof v === 'string' ? v.trim().slice(0, max) : '', type = b.type === 'command' ? 'command' : 'url', app = {name: text(b.name, 40), type, tools: old?.tools ?? null};
  if (!app.name) throw new Error('Bitte einen Namen eingeben');
  if (type === 'url') {
    app.url = text(b.url, 500); const url = URL.canParse(app.url) ? new URL(app.url) : null;
    if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Bitte eine Adresse eingeben, zum Beispiel https://server.ts.net/mcp');
    if (url.protocol === 'http:' && !privateHost(url.hostname)) throw new Error('Im Internet geht nur https. Ohne s nur im eigenen Netz');
    app.token = b.removeKey ? '' : text(b.token, 4000) || (old?.url === app.url ? old.token : '') || ''; if (/[\r\n]/.test(app.token)) throw new Error('Der Schlüssel darf keine Zeilen enthalten');
  } else {
    app.command = text(b.command, 1000); if (!splitCommand(app.command).command) throw new Error('Bitte den Startbefehl eingeben');
    const lines = text(b.env, 8000).split('\n').map(l => l.trim()).filter(Boolean); if (lines.some(l => !/^[A-Za-z_]\w*=/.test(l))) throw new Error('Schlüssel bitte so eingeben: NAME=Wert, einer pro Zeile');
    app.env = b.removeKey ? {} : lines.length ? Object.fromEntries(lines.map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)])) : old?.command === app.command ? old.env : {};
  }
  return app;
}

/** Startbefehl von RED Atlas Studio, falls Claude Code es auf diesem Rechner schon kennt. Der Ort steht nirgends fest im Programm. */
export async function atlasCommand(home = homedir()) {
  const known = await readFile(path.join(home, '.claude.json'), 'utf8').then(JSON.parse).catch(() => null), app = known?.mcpServers?.['red-atlas-studio']; if (typeof app?.command !== 'string' || !Array.isArray(app.args ?? []) || app.command.includes('"')) return null;
  return [app.command, ...(app.args ?? [])].map(x => /^[\w./:-]+$/.test(x) ? x : `"${String(x).replaceAll('"', '')}"`).join(' ');
}
/** Verbinden und die Werkzeuge auflisten. Es wird keines benutzt. */
export async function listTools(app, options) {
  const line = await openApp(app, options);
  try { return line.tools.map(t => ({name: t.name, label: String(t.title ?? t.annotations?.title ?? t.name).slice(0, 100), does: String(t.description ?? '').replace(/\s+/g, ' ').slice(0, 200), reads: t.annotations?.readOnlyHint === true})); } finally { await line.end(); }
}
/** Offene Verbindung, für KIs ohne eigenes MCP. `timeout` gilt für die ganze Verbindung. */
export async function openApp(app, {timeout = 25_000} = {}) {
  const line = app.type === 'url' ? overHttp(app, AbortSignal.timeout(timeout)) : overStdio(app, timeout);
  try {
    const hello = await line.ask('initialize', {protocolVersion: VERSION, capabilities: {}, clientInfo: {name: 'red-loop', version: '1'}}); line.version = hello.protocolVersion;
    await line.tell('notifications/initialized');
    const tools = []; let cursor;
    if (hello.capabilities?.tools) do { const page = await line.ask('tools/list', cursor ? {cursor} : {}); tools.push(...(page.tools ?? [])); cursor = page.nextCursor; } while (cursor && tools.length < 500);
    line.tools = tools.filter(t => NAME.test(t?.name)).slice(0, 500); return line;
  } catch (error) { await line.end(); throw error; }
}
const unwrap = m => { if (m.error) throw new Error(`Die App meldet: ${String(m.error.message ?? 'Fehler').slice(0, 200)}`); return m.result ?? {}; };

function overHttp(app, signal) {
  let id = 0, session = null; const self = {version: null};
  const post = async message => {
    const response = await fetch(app.url, {method: 'POST', redirect: 'error', signal, body: JSON.stringify(message), headers: {'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(app.token ? {authorization: `Bearer ${app.token}`} : {}), ...(session ? {'mcp-session-id': session} : {}), ...(self.version ? {'mcp-protocol-version': self.version} : {})}})
      .catch(error => { throw new Error(error.name === 'TimeoutError' ? 'Keine Antwort' : 'Nicht erreichbar'); });
    if ([401, 403].includes(response.status)) { await response.body?.cancel(); throw new Error(app.token ? 'Der Schlüssel wird abgelehnt' : 'Diese App verlangt einen Schlüssel'); }
    if (!response.ok) { await response.body?.cancel(); throw new Error(`Die App antwortet mit ${response.status}`); }
    session = response.headers.get('mcp-session-id') ?? session; return response;
  };
  self.ask = async (method, params) => {
    const want = ++id, response = await post({jsonrpc: '2.0', id: want, method, params});
    if (!/event-stream/.test(response.headers.get('content-type') ?? '')) return unwrap(await response.json().catch(() => { throw new Error('Unter dieser Adresse antwortet keine MCP-App'); }));
    let rest = '', size = 0;
    for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
      if ((size += chunk.length) > 5_000_000) break; const events = (rest + chunk).split(/\r?\n\r?\n/); rest = events.pop();
      for (const event of events) { const data = event.split(/\r?\n/).filter(l => l.startsWith('data:')).map(l => l.slice(5)).join('\n'); if (!data.trim()) continue; const m = JSON.parse(data); if (m.id === want) return unwrap(m); }
    }
    throw new Error('Keine Antwort');
  };
  self.tell = async method => { await (await post({jsonrpc: '2.0', method})).body?.cancel(); };
  self.end = async () => { if (session) await fetch(app.url, {method: 'DELETE', redirect: 'error', signal: AbortSignal.timeout(2000), headers: {'mcp-session-id': session, ...(app.token ? {authorization: `Bearer ${app.token}`} : {})}}).then(r => r.body?.cancel(), () => {}); };
  return self;
}
function overStdio(app, timeout) {
  const {command, args} = splitCommand(app.command), open = new Map(); let id = 0, rest = '', dead = null;
  const env = {...process.env, ...app.env}, start = launch(command, args, env); if (!start) throw new Error(`«${command}» lässt sich nicht starten`);
  const child = spawn(start.command, start.args, {env, ...start.options, stdio: ['pipe', 'pipe', 'ignore']}), stop = signal => killTree(child, signal);
  const fail = text => { dead ??= new Error(text); for (const {no} of open.values()) no(dead); open.clear(); };
  const timer = setTimeout(() => { fail('Keine Antwort'); stop('SIGKILL'); }, timeout);
  child.once('error', () => fail(`«${command}» lässt sich nicht starten`)); child.once('close', () => fail('Das Programm hat sich beendet')); child.stdin.on('error', () => {});
  child.stdout.setEncoding('utf8').on('data', chunk => {
    const lines = (rest + chunk).split('\n'); rest = lines.pop().slice(-5_000_000);
    for (const l of lines) { let m; try { m = JSON.parse(l); } catch { continue; } const wait = open.get(m?.id); if (wait && !m.method) { open.delete(m.id); try { wait.yes(unwrap(m)); } catch (error) { wait.no(error); } } }
  });
  const send = message => child.stdin.write(`${JSON.stringify(message)}\n`);
  return {ask: (method, params) => new Promise((yes, no) => { if (dead) return no(dead); open.set(++id, {yes, no}); send({jsonrpc: '2.0', id, method, params}); }), tell: async method => { send({jsonrpc: '2.0', method}); },
    end: async () => { clearTimeout(timer); child.stdin.end(); stop('SIGTERM'); setTimeout(() => stop('SIGKILL'), 1500).unref(); }};
}

/** Kennt Codex dasselbe Programm schon selbst, nähme es oft diesen Eintrag. Der ist ohne Fenster gesperrt, und die Wahl der Werkzeuge gälte nicht. Nur für diesen Lauf aus. */
export async function codexDoubles(list, home = process.env.CODEX_HOME || path.join(homedir(), '.codex')) {
  const text = await readFile(path.join(home, 'config.toml'), 'utf8').catch(() => ''), mine = new Set(list.map(({app}) => app.type === 'url' ? app.url : splitCommand(app.command).command)), args = [];
  for (const [, name, body] of text.matchAll(/^\[mcp_servers\.([\w-]+)\][^\n]*\n((?:(?!\[).*(?:\n|$))*)/gm)) {
    const value = body.match(/^\s*(?:command|url)\s*=\s*(?:'([^'\n]*)'|("(?:[^"\\\n]|\\.)*"))/m); let what = value?.[1]; if (value?.[2]) try { what = JSON.parse(value[2]); } catch { continue; }
    if (what && mine.has(what)) args.push('-c', `mcp_servers.${name}.enabled=false`);
  }
  return args;
}
/** Dieselben Apps für Codex. Schlüssel gehen als Umgebungsvariable hinein, denn Befehlszeilen kann jedes Programm lesen. */
export function codexApps(list) {
  const args = [], env = {}, skipped = [], put = (key, name, value) => args.push('-c', `mcp_servers.${key}.${name}=${JSON.stringify(value)}`);
  for (const [i, {key, app, tools}] of list.entries()) {
    if (app.type === 'url') { put(key, 'url', app.url); if (app.token) { env[`RED_LOOP_APP_${i}`] = app.token; put(key, 'bearer_token_env_var', `RED_LOOP_APP_${i}`); } }
    else { const own = Object.entries(app.env ?? {}); if (own.some(([k, v]) => /^(PATH|HOME|CODEX_|OPENAI_|DYLD_|LD_)/.test(k) || k in env && env[k] !== v)) { skipped.push(app.name); continue; } const {command, args: rest} = plain(app.command); Object.assign(env, Object.fromEntries(own)); put(key, 'command', command); put(key, 'args', rest); if (own.length) put(key, 'env_vars', own.map(([k]) => k)); }
    // Erlaubt hat der Besitzer jedes Werkzeug schon einzeln. Ohne Fenster könnte Codex sonst niemanden fragen.
    put(key, 'enabled_tools', tools); put(key, 'default_tools_approval_mode', 'approve');
    // Ein Video zu rechnen dauert Minuten. Codex gäbe sonst nach einer Minute auf.
    put(key, 'tool_timeout_sec', 1200);
  }
  return {args, env, skipped};
}
/** Konfiguration für Claude Code. Benutzt werden dürfen nur Werkzeuge, die einzeln erlaubt sind. */
export function appAccess(apps, readOnly = false) {
  const servers = {}, tools = [], list = [];
  for (const app of apps) {
    const allowed = (app.tools ?? []).filter(t => !readOnly || app.reads?.includes(t)); if (!allowed.length) continue;
    const key = `${app.name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'app'}-${app.id.slice(0, 4)}`;
    servers[key] = app.type === 'url' ? {type: 'http', url: app.url, ...(app.token ? {headers: {Authorization: `Bearer ${app.token}`}} : {})} : {type: 'stdio', ...plain(app.command), env: app.env ?? {}};
    list.push({key, app, tools: allowed}); tools.push(...allowed.map(t => `mcp__${key}__${t}`));
  }
  return tools.length ? {config: {mcpServers: servers}, tools, list} : null;
}
