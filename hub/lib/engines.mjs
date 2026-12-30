import {codexApps, codexClosed, openApp} from './apps.mjs';
import {access} from 'node:fs/promises';
import {homedir, totalmem} from 'node:os';
import path from 'node:path';
import {run} from './exec.mjs';
import {closeDoors} from './hut.mjs';
import {expandHome} from './store.mjs';

export const ENGINES = {
  'claude-max': {label: 'Claude Max 5x', kind: 'claude'},
  'claude-pro': {label: 'Claude Pro', kind: 'claude'},
  codex:        {label: 'Codex', kind: 'codex'},
  gemini:       {label: 'Gemini', kind: 'gemini', extra: true},
  ollama:       {label: 'Ollama', kind: 'ollama', readOnly: true},
  lmstudio:     {label: 'LM Studio', kind: 'lmstudio', readOnly: true, extra: true},
};
/** Ollama läuft hier oder auf dem zweiten Rechner. */
export const ollamaAt = config => config.partner?.ollama && config.partner.url ? {url: `${config.partner.url}/partner/ollama`, headers: {authorization: `Bearer ${config.partner.key}`}, away: config.partner.name} : {url: process.env.RED_LOOP_OLLAMA || 'http://127.0.0.1:11434', headers: {}, away: null};
const STEP_TIMEOUT = 45 * 60_000;
const LIMIT_TEXT = /usage limit|hit your .{0,30}limit|limit reached|rate.?limit|too many requests/i;

/** API-Schlüssel entfernen: es sollen die Abos laufen, nicht unbemerkt eine Abrechnung pro Token. */
export function engineEnv(id, config, source = process.env) {
  const env = {...source};
  delete env.ANTHROPIC_API_KEY; delete env.ANTHROPIC_AUTH_TOKEN; delete env.OPENAI_API_KEY; delete env.CODEX_API_KEY; delete env.GEMINI_API_KEY; delete env.GOOGLE_API_KEY;
  if (id === 'claude-pro') { delete env.CLAUDE_CODE_OAUTH_TOKEN; env.CLAUDE_CONFIG_DIR = expandHome(config.claudeProDir); }
  return env;
}

const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
/** «Dec 30, 3:30am» in der genannten Zeitzone. Fehlt das Jahr oder der Tag, ist die nächste solche Zeit gemeint. */
function resetAt(text, zone, now) {
  const m = /^(?:([A-Z][a-z]{2}) (\d{1,2})(?:, (\d{4}))?,? (?:at )?)?(\d{1,2})(?::(\d\d))?(am|pm)$/.exec(text.trim()); if (!m) return null;
  try {
    const parts = t => Object.fromEntries(new Intl.DateTimeFormat('en-US', {timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric'}).formatToParts(t).map(p => [p.type, Number(p.value)])), today = parts(now);
    const at = (y, mo, d) => { const wall = Date.UTC(y, mo, d, Number(m[4]) % 12 + (m[6] === 'pm' ? 12 : 0), Number(m[5] ?? 0)); let t = wall; for (let i = 0; i < 2; i++) { const p = parts(t); t += wall - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute); } return t; };
    if (!m[1]) { const t = at(today.year, today.month - 1, today.day); return t > now ? t : at(today.year, today.month - 1, today.day + 1); }
    const month = MONTHS.indexOf(m[1]), t = at(Number(m[3] ?? today.year), month, Number(m[2])); return m[3] || t > now - 86_400_000 ? t : at(today.year + 1, month, Number(m[2]));
  } catch { return null; }
}
/** Liest «/usage» von Claude Code: wie viel von der Sitzung und der Woche schon weg ist. */
export function readUsage(text, now = Date.now()) {
  return [...String(text).matchAll(/^Current (session|week \(all models\)):\s*(\d+)% used(?:\s*·\s*resets (.+?) \(([^)]+)\))?/gm)].map(m => ({type: m[1] === 'session' ? 'five_hour' : 'seven_day', utilization: Number(m[2]) / 100, resetsAt: m[3] ? resetAt(m[3], m[4], now) : null}));
}
/** Fragt Claude Code nach dem eigenen Verbrauch. Das kostet kein Kontingent, denn es geht an kein Modell. Klappt es nicht, bleibt der Stand unbekannt. */
export async function claudeUsage(id, config, cwd) {
  const r = await run('claude', ['-p', '/usage', '--safe-mode', '--strict-mcp-config', '--no-session-persistence', '--output-format', 'json'], {cwd, env: engineEnv(id, config), input: '', timeout: 120_000}).catch(() => null);
  try { const line = r.out.split('\n').findLast(l => l.trim().startsWith('{')), a = JSON.parse(line), list = a.is_error ? [] : readUsage(a.result); return list.length ? list : null; } catch { return null; }
}

const EMBED = /embed|bge|minilm/i;
export const lmUrl = config => config.lmUrl || 'http://127.0.0.1:1234';
/** Das grösste Modell, das bequem in den Speicher passt, zuerst. Was zu gross ist, kommt danach, reine Such-Modelle zuletzt. */
export function bySize(models, ram = totalmem()) { const rank = m => EMBED.test(m.name) ? 2 : (m.size ?? 0) * 1.25 > ram * .65 ? 1 : 0; return [...models].sort((a, b) => rank(a) - rank(b) || (rank(a) === 1 ? (a.size ?? 0) - (b.size ?? 0) : (b.size ?? 0) - (a.size ?? 0))).map(m => m.name); }
export async function probe(id, config) {
  const {kind} = ENGINES[id];
  if (kind === 'ollama') {
    try {
      const {url, headers, away} = ollamaAt(config), response = await fetch(`${url}/api/tags`, {headers, signal: AbortSignal.timeout(away ? 8000 : 2500), redirect: 'error'});
      const models = bySize((await response.json()).models ?? []);
      return models.length ? {ready: true, note: `${config.ollamaModel || models[0]}${away ? ` auf ${away}` : ''}`, models} : {ready: false, note: 'Kein Modell geladen'};
    } catch { return {ready: false, note: 'Läuft nicht'}; }
  }
  if (kind === 'lmstudio') {
    try {
      const response = await fetch(`${lmUrl(config)}/v1/models`, {signal: AbortSignal.timeout(2500), redirect: 'error'}), models = ((await response.json()).data ?? []).map(m => m.id).filter(m => !EMBED.test(m));
      return models.length ? {ready: true, note: config.lmModel || models[0], models} : {ready: false, note: 'Kein Modell geladen'};
    } catch { return {ready: false, note: 'Läuft nicht'}; }
  }
  const env = engineEnv(id, config);
  const version = await run(kind, ['--version'], {env, timeout: 15_000});
  if (version.reason === 'start') return {ready: false, note: 'Nicht installiert'};
  // Gemini hat keinen Befehl für den Stand der Anmeldung. Die Datei entsteht beim Anmelden mit Google.
  if (kind === 'gemini') return await access(path.join(process.env.GEMINI_CLI_HOME || homedir(), '.gemini', 'oauth_creds.json')).then(() => ({ready: true, note: 'Bereit'}), () => ({ready: false, note: 'Nicht angemeldet'}));
  const login = await run(kind, kind === 'claude' ? ['auth', 'status'] : ['login', 'status'], {env, timeout: 15_000});
  if (login.code !== 0 || /"loggedIn":\s*false/.test(login.out)) return {ready: false, note: 'Nicht angemeldet'};
  return {ready: true, note: 'Bereit'};
}

/** Einen Chat weiterführen. `from` macht zuerst eine Kopie, das Original bleibt, wie es ist. */
const claudeChat = chat => chat.id ? ['--resume', chat.id] : chat.from ? ['--resume', chat.from, '--fork-session'] : [];
const codexChat = chat => chat.id ? ['resume', chat.id] : chat.from ? ['fork', chat.from] : [];
export function claudeArgs({write, web, mcp = null, model = null, chat = null, dirs = [], chrome = false}) {
  // Kein Bash: Tests führt der Server aus, die KI darf nur Dateien im Arbeitsordner ändern.
  const tools = write ? 'Read,Glob,Grep,Edit,Write' : web ? 'Read,Glob,Grep,WebSearch' : 'Read,Glob,Grep';
  return ['-p', '--output-format', 'stream-json', '--verbose', '--permission-mode', write ? 'acceptEdits' : 'default',
    ...(chrome ? ['--chrome'] : []), ...(web || mcp || chrome ? ['--allowedTools', [...(chrome ? ['mcp__claude-in-chrome'] : []), ...(web ? ['WebSearch'] : []), ...(mcp?.tools ?? [])].join(',')] : []), ...(mcp ? ['--mcp-config', mcp.file] : []), '--strict-mcp-config', ...(chat ? claudeChat(chat) : ['--no-session-persistence']), ...(model ? ['--model', model] : []), ...dirs.flatMap(d => ['--add-dir', d]), '--tools', tools];
}
/** Ohne Freigabe von Hand lehnt Gemini Befehle ab. `auto_edit` erlaubt nur Änderungen an Dateien. */
export const geminiArgs = ({write, model = null}) => ['--output-format', 'stream-json', '--approval-mode', write ? 'auto_edit' : 'default', ...(model ? ['--model', model] : [])];
export const codexArgs = ({write, images = [], extra = [], model = null, chat = null}) => ['exec', '--json', ...(model ? ['--model', model] : []), ...extra, '--sandbox', write ? 'workspace-write' : 'read-only', ...(write ? [] : ['--skip-git-repo-check']), ...images.map(f => `--image=${f}`), ...(chat ? codexChat(chat) : []), '-'];

const short = value => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, 220);

/** Liest die Ereigniszeilen von Claude Code und Codex. Unbekannte Zeilen werden ignoriert. */
export function createParser(kind, onActivity = () => {}, onEvent = () => {}) {
  const result = {text: '', error: '', done: false, limit: null, usage: null, chat: null, tokens: null};
  const line = raw => {
    let event; try { event = JSON.parse(raw); } catch { return; }
    if (!event || typeof event !== 'object') return; if (event.session_id || event.thread_id) result.chat = event.session_id || event.thread_id;
    if (kind === 'gemini') {
      if (event.type === 'message' && event.role === 'assistant' && typeof event.content === 'string') { result.text = event.delta ? result.text + event.content : event.content; if (!event.delta) onActivity(short(event.content)); }
      if (event.type === 'tool_use') { onEvent({t: 'say', text: result.text}); onEvent({t: 'tool', name: event.tool_name, file: event.parameters?.file_path, what: event.parameters?.pattern ?? event.parameters?.query ?? ''}); result.text = ''; onActivity(`${event.tool_name} ${short(event.parameters?.file_path ?? event.parameters?.pattern ?? '')}`); }
      if (event.type === 'error' && event.severity !== 'warning') result.error = short(event.message);
      if (event.type === 'result') { result.done = event.status === 'success'; if (!result.done) result.error = short(event.error?.message ?? event.status); }
    } else if (kind === 'claude') {
      if (event.type === 'assistant') for (const part of event.message?.content ?? []) {
        if (part.type === 'text') { onActivity(short(part.text)); onEvent({t: 'say', text: part.text}); }
        if (part.type === 'tool_use') { onActivity(`${part.name} ${short(part.input?.file_path ?? part.input?.pattern ?? part.input?.query ?? '')}`); onEvent({t: 'tool', name: part.name, file: part.input?.file_path, what: part.input?.pattern ?? part.input?.query ?? ''}); }
      }
      if (event.type === 'rate_limit_event' && event.rate_limit_info) {
        const info = event.rate_limit_info;
        result.usage = {status: info.status, utilization: info.utilization ?? null, resetsAt: info.resetsAt ? info.resetsAt * 1000 : null, type: info.rateLimitType ?? null};
      }
      if (event.type === 'result') {
        result.done = !event.is_error; result.text = event.result ?? ''; const u = event.usage; if (u) result.tokens = {in: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0), cached: u.cache_read_input_tokens ?? 0, out: u.output_tokens ?? 0};
        if (event.is_error) result.error = short(event.result || event.subtype);
      }
    } else {
      if (event.type === 'item.completed') {
        const item = event.item ?? {};
        if (item.type === 'agent_message') { result.text = item.text ?? ''; onActivity(short(item.text)); onEvent({t: 'say', text: item.text}); }
        else if (item.type === 'command_execution') { onActivity(`$ ${short(item.command)}`); onEvent({t: 'tool', name: 'Befehl', what: item.command}); }
        else if (item.type === 'mcp_tool_call') { onActivity(`App: ${short(item.tool)}`); onEvent({t: 'tool', name: 'App', what: item.tool}); }
        else if (item.type === 'file_change') { onActivity(`Datei geändert: ${short((item.changes ?? []).map(c => c.path).join(', '))}`); for (const c of item.changes ?? []) onEvent({t: 'tool', name: 'Edit', what: c.path}); }
      }
      if (event.type === 'turn.completed') result.done = true;
      if (event.type === 'turn.failed' || event.type === 'error') result.error = short(event.error?.message ?? event.message);
    }
  };
  return {line, result};
}

/** Ein Werkzeug darf bis zu 20 Minuten rechnen, etwa an einem Video. Erst danach gilt eine stille KI als hängend. */
const IDLE = 25 * 60_000;
export async function runEngine(id, {config, prompt, cwd, write = false, web = false, images = [], mcp = null, model = null, chat = null, dirs = [], chrome = false, signal, onActivity, onEvent}) {
  const engine = ENGINES[id];
  if (write && engine.readOnly) return {ok: false, error: `${engine.label} kann keine Dateien ändern. Bitte eine andere KI wählen.`};
  if (engine.kind === 'lmstudio') return runLmStudio({config, prompt, model, signal}); if (engine.kind === 'ollama' && model) config = {...config, ollamaModel: model};
  if (engine.kind === 'ollama') return mcp?.list?.length ? ollamaWithApps({config, prompt, signal, onActivity, list: mcp.list}) : runOllama({config, prompt, signal});
  const parser = createParser(engine.kind, onActivity, onEvent), more = engine.kind === 'codex' ? codexApps(mcp?.list ?? []) : null; if (more) more.args.push(...await codexClosed((mcp?.list ?? []).map(x => x.key))); if (more?.skipped.length) onActivity?.(`Nicht mit Codex benutzbar: ${more.skipped.join(', ')}`);
  const doors = await closeDoors(engine.kind, cwd); if (doors.stop) return {ok: false, error: doors.stop};
  const args = engine.kind === 'claude' ? claudeArgs({write, web, mcp, model, chat, dirs, chrome}) : engine.kind === 'gemini' ? geminiArgs({write, model}) : codexArgs({write, images: images.filter(f => !/\.(pdf|txt)$/.test(f)), extra: more?.args, model, chat}); if (engine.kind === 'codex') args.splice(1, 0, ...doors.args); else args.push(...doors.args);
  const done = await run(engine.kind, args, {cwd, env: {...engineEnv(id, config), ...more?.env, ...(engine.kind === 'gemini' ? {GEMINI_CLI_TRUST_WORKSPACE: 'true'} : {})}, input: prompt, signal, timeout: STEP_TIMEOUT, idle: IDLE, onLine: parser.line});
  const {text, error, usage} = parser.result;
  if (done.reason === 'stopped') return {ok: false, stopped: true, usage};
  if (done.reason === 'idle') return {ok: false, stuck: true, error: `Seit ${IDLE / 60_000} Minuten kam nichts mehr`, usage};
  if (done.reason === 'timeout') return {ok: false, error: 'Zeitlimit von 45 Minuten erreicht', usage};
  if (done.reason === 'start') return {ok: false, error: `${engine.label} ist nicht installiert`};
  if (parser.result.done && done.code === 0) return text.trim() ? {ok: true, text, usage, ...(chat ? {chat: parser.result.chat, tokens: parser.result.tokens} : {})} : {ok: false, error: 'Leere Antwort', usage};
  const message = error || short(done.out.slice(-300)) || `Beendet mit Code ${done.code}`;
  if (usage?.status === 'rejected' || LIMIT_TEXT.test(message)) return {ok: false, limit: {resetsAt: usage?.resetsAt ?? null}, error: message, usage};
  return {ok: false, error: message, usage};
}

/** LM Studio und andere Programme mit derselben Schnittstelle. Nur auf diesem Rechner. */
async function runLmStudio({config, prompt, model, signal}) {
  try {
    model ||= config.lmModel || (await probe('lmstudio', config)).models?.[0]; if (!model) return {ok: false, error: 'LM Studio läuft nicht oder hat kein Modell'};
    const response = await fetch(`${lmUrl(config)}/v1/chat/completions`, {method: 'POST', redirect: 'error', headers: {'content-type': 'application/json'}, body: JSON.stringify({model, stream: true, messages: [{role: 'user', content: prompt}]}), signal: AbortSignal.any([AbortSignal.timeout(STEP_TIMEOUT), ...(signal ? [signal] : [])])}); if (!response.ok) return {ok: false, error: `LM Studio antwortet mit ${response.status}`};
    let text = '', rest = ''; for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) { const lines = (rest + chunk).split('\n'); rest = lines.pop(); for (const line of lines) { const data = line.replace(/^data:\s*/, '').trim(); if (!data || data === '[DONE]' || !line.startsWith('data:')) continue; const part = JSON.parse(data); if (part.error) return {ok: false, error: short(part.error.message ?? part.error)}; text += part.choices?.[0]?.delta?.content ?? ''; } }
    text = text.replace(/<think>[^]*?<\/think>/g, ''); return text.trim() ? {ok: true, text} : {ok: false, error: 'Leere Antwort'};
  } catch (error) { return signal?.aborted ? {ok: false, stopped: true} : {ok: false, error: `LM Studio: ${error.message}`}; }
}

async function runOllama({config, prompt, signal}) {
  try {
    const model = config.ollamaModel || (await probe('ollama', config)).models?.[0];
    if (!model) return {ok: false, error: 'Ollama läuft nicht oder hat kein Modell'};
    const {url, headers} = ollamaAt(config), response = await fetch(`${url}/api/generate`, {method: 'POST', redirect: 'error', headers: {...headers, 'content-type': 'application/json'},
      body: JSON.stringify({model, prompt, stream: true, options: {num_ctx: 16_384}}), signal: AbortSignal.any([AbortSignal.timeout(STEP_TIMEOUT), ...(signal ? [signal] : [])])});
    if (!response.ok) return {ok: false, error: `Ollama antwortet mit ${response.status}`};
    let text = '', rest = '';
    for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
      const lines = (rest + chunk).split('\n'); rest = lines.pop();
      for (const line of lines) if (line) { const part = JSON.parse(line); if (part.error) return {ok: false, error: short(part.error)}; text += part.response ?? ''; }
    }
    return text.trim() ? {ok: true, text} : {ok: false, error: 'Leere Antwort'};
  } catch (error) { return signal?.aborted ? {ok: false, stopped: true} : {ok: false, error: `Ollama: ${error.message}`}; }
}

/** Ollama kennt kein MCP. Darum reicht RED Loop die erlaubten Werkzeuge weiter und führt nur diese aus. */
async function ollamaWithApps({config, prompt, signal, onActivity, list}) {
  const model = config.ollamaModel || (await probe('ollama', config)).models?.[0]; if (!model) return {ok: false, error: 'Ollama läuft nicht oder hat kein Modell'};
  const lines = [], tools = new Map(), all = AbortSignal.any([AbortSignal.timeout(STEP_TIMEOUT), ...(signal ? [signal] : [])]);
  try {
    for (const {key, app, tools: allowed} of list) {
      try { const line = await openApp(app, {timeout: STEP_TIMEOUT}); lines.push(line); for (const t of line.tools) if (allowed.includes(t.name)) tools.set(`${key}__${t.name}`.replace(/[^\w-]/g, '_').slice(-64), {line, t}); }
      catch (error) { onActivity?.(`${app.name} ist nicht erreichbar: ${error.message}`); }
    }
    if (!tools.size) return runOllama({config, prompt, signal});
    const messages = [{role: 'user', content: prompt}], offer = [...tools].map(([name, {t}]) => ({type: 'function', function: {name, description: String(t.description ?? '').slice(0, 500), parameters: t.inputSchema ?? {type: 'object', properties: {}}}}));
    for (let round = 0; round < 12; round++) {
      const response = await fetch(`${ollamaAt(config).url}/api/chat`, {method: 'POST', redirect: 'error', signal: all, headers: {...ollamaAt(config).headers, 'content-type': 'application/json'}, body: JSON.stringify({model, messages, stream: false, options: {num_ctx: 16_384}, ...(round < 11 ? {tools: offer} : {})})}), data = await response.json().catch(() => ({}));
      if (response.status === 400 && /tools/i.test(data.error ?? '')) { onActivity?.(`${model} kann keine Apps benutzen. Mit qwen3 oder llama3.1 geht es`); return runOllama({config, prompt, signal}); }
      if (!response.ok) return {ok: false, error: `Ollama antwortet mit ${response.status}`}; const answer = data.message ?? {}, calls = answer.tool_calls ?? [];
      if (!calls.length) return answer.content?.trim() ? {ok: true, text: answer.content} : {ok: false, error: 'Leere Antwort'}; messages.push(answer);
      for (const call of calls.slice(0, 8)) {
        const name = call.function?.name, hit = tools.get(name); let text;
        if (!hit) text = 'Dieses Werkzeug gibt es nicht'; else { onActivity?.(`App: ${hit.t.name}`); let timer; try { const r = await Promise.race([hit.line.ask('tools/call', {name: hit.t.name, arguments: call.function.arguments ?? {}}), new Promise((_, no) => { timer = setTimeout(() => no(new Error('Keine Antwort')), 60_000); }), new Promise((_, no) => all.addEventListener('abort', () => no(new Error('Gestoppt')), {once: true}))]); text = (r.isError ? 'FEHLER: ' : '') + ((r.content ?? []).filter(c => c.type === 'text').map(c => c.text).join('\n') || 'Erledigt'); } catch (error) { text = `FEHLER: ${error.message}`; } finally { clearTimeout(timer); } }
        if (signal?.aborted) return {ok: false, stopped: true}; messages.push({role: 'tool', tool_name: name, content: text.slice(0, 12_000)});
      }
    }
    return {ok: false, error: 'Ollama kam mit den Apps zu keinem Ende'};
  } catch (error) { return signal?.aborted ? {ok: false, stopped: true} : {ok: false, error: `Ollama: ${error.message}`}; } finally { await Promise.all(lines.map(l => l.end().catch(() => {}))); }
}
