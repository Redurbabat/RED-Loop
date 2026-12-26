#!/usr/bin/env node
import http from 'node:http';
import {createHmac, timingSafeEqual} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {openStore} from './lib/store.mjs';
import {Hub, testLine, LABEL} from './lib/hub.mjs';
import {ENGINES} from './lib/engines.mjs';
import {BUILTIN, KINDS, ROLES, SKILLS, STEPS} from './lib/roles.mjs';
import {createTelegram} from './lib/telegram.mjs';
import {browse, findRepos, readImage} from './lib/files.mjs';
import {diffOf, repoStatus} from './lib/git.mjs';
import {killAll, run} from './lib/exec.mjs';
import {keepAwake, measure} from './lib/system.mjs';

const UI = path.join(path.dirname(fileURLToPath(import.meta.url)), 'ui');
const ASSETS = {'/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/robot.js': ['robot.js', 'text/javascript'], '/charts.js': ['charts.js', 'text/javascript'], '/live.js': ['live.js', 'text/javascript'], '/style.css': ['style.css', 'text/css'], '/icon.svg': ['icon.svg', 'image/svg+xml'], '/icon.png': ['icon.png', 'image/png'], '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json']};
const HEADERS = {'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; manifest-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'", 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cache-control': 'no-store'};
const fail = (status, message) => Object.assign(new Error(message), {status});

export function createServer({hub, telegram, port}) {
  const {config} = hub, session = createHmac('sha256', config.token).update('red-loop-session').digest('hex');
  const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };
  const streams = new Set();
  const push = (event, data) => { const text = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`; for (const s of streams) s.write(text); };
  let pending = null, system = null;
  hub.on('log', entry => push('log', entry));
  hub.on('change', () => { pending ??= setTimeout(() => { pending = null; push('state', hub.snapshot()); }, 120); });
  // Alle fünf Minuten ein Mittelwert für die Auswertung, auch wenn das Dashboard zu ist.
  let samples = [], sampled = 0;
  const meter = setInterval(async () => {
    const due = Date.now() - sampled >= 300_000; if (!streams.size && !due) return; if (due) sampled = Date.now();
    samples.push(system = await measure()); if (streams.size) push('system', system);
    if (due) { const mean = key => Math.round(samples.reduce((n, x) => n + x[key], 0) / samples.length); hub.record('system', {cpu: mean('cpu'), ram: mean('ram')}); samples = []; }
  }, 2500); meter.unref();

  const settings = () => ({night: config.night, roles: config.roles, claudeProDir: config.claudeProDir, ollamaModel: config.ollamaModel, maxFixes: config.maxFixes, remoteHost: config.remoteHost, telegram: {ready: telegram.ready(), chatId: config.telegram.chatId}});
  async function saveSettings(b) {
    const time = v => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
    if (b.night) { if (!time(b.night.start) || !time(b.night.end) || b.night.start === b.night.end) throw fail(400, 'Bitte gültige, verschiedene Uhrzeiten eingeben'); }
    if (b.roles) for (const [role, engine] of Object.entries(b.roles)) {
      if (!Object.hasOwn(ROLES, role) || !(Object.hasOwn(ENGINES, engine) || (engine === 'aus' && ROLES[role].optional))) throw fail(400, 'Ungültige Zuteilung');
      if (ROLES[role].writes && ENGINES[engine].readOnly) throw fail(400, `${ENGINES[engine].label} kann keine Dateien ändern`);
    }
    if (b.remoteHost && !/^[a-z0-9.-]+$/i.test(b.remoteHost)) throw fail(400, 'Bitte nur den Namen eingeben, ohne https://');
    if (b.maxFixes !== undefined && !(Number.isInteger(b.maxFixes) && b.maxFixes >= 0 && b.maxFixes <= 10)) throw fail(400, 'Korrekturen: 0 bis 10');
    if (b.night) Object.assign(config.night, {enabled: Boolean(b.night.enabled), start: b.night.start, end: b.night.end, importIssues: Boolean(b.night.importIssues)});
    if (b.roles) Object.assign(config.roles, b.roles);
    for (const key of ['claudeProDir', 'ollamaModel', 'remoteHost']) if (typeof b[key] === 'string') config[key] = b[key].trim().slice(0, 300);
    if (b.maxFixes !== undefined) config.maxFixes = b.maxFixes;
    if (b.telegram) {
      if (typeof b.telegram.chatId === 'string') config.telegram.chatId = b.telegram.chatId.trim();
      if (b.telegram.botToken) { if (!/^\d+:[\w-]+$/.test(b.telegram.botToken)) throw fail(400, 'Das ist kein gültiger Bot-Schlüssel'); config.telegram.botToken = b.telegram.botToken; }
      if (b.telegram.remove) config.telegram.botToken = '';
      telegram.restart();
    }
    await hub.store.saveConfig(); hub.refreshEngines(); hub.tick(); return settings();
  }

  const routes = {
    'GET /api/boot': async () => ({state: hub.snapshot(), logs: hub.logs, system: system ??= await measure(), settings: settings(), roles: ROLES, builtin: BUILTIN, kinds: KINDS, skills: SKILLS, steps: STEPS, engines: ENGINES}),
    'GET /api/stats': () => hub.store.stats,
    'PUT /api/settings': ({body}) => saveSettings(body),
    'POST /api/chat': ({body}) => { hub.chat(body.text, body.project).catch(error => hub.log('error', error.message)); },
    'DELETE /api/chat': () => hub.clearChat(),
    'POST /api/pause': ({body}) => hub.pauseAll(Boolean(body.paused)),
    'POST /api/engines/refresh': () => hub.refreshEngines(),
    'POST /api/telegram/test': async () => { if (!await telegram.send('RED Loop ist verbunden.')) throw fail(400, 'Nachricht konnte nicht gesendet werden. Schlüssel und Chat-Nummer prüfen'); },
    'GET /api/repos/find': async () => ({found: (await findRepos()).filter(f => !hub.state.projects.some(p => p.path === f))}),
    'POST /api/projects': ({body}) => { if (typeof body.path !== 'string' || !path.isAbsolute(body.path)) throw fail(400, 'Bitte den ganzen Pfad angeben, zum Beispiel /Users/name/Developer/Redion'); return hub.addProject(body); },
    'PUT /api/projects/:id': ({id, body}) => hub.updateProject(id, body),
    'DELETE /api/projects/:id': ({id}) => hub.removeProject(id),
    'GET /api/projects/:id/status': ({id}) => repoStatus(hub.project(id).path),
    'GET /api/projects/:id/files': ({id, url}) => browse(hub.project(id).path, url.searchParams.get('path') ?? ''),
    'POST /api/projects/:id/issues': async ({id}) => ({added: await hub.importIssues(id)}),
    'POST /api/tasks': async ({body}) => ({id: (await hub.addTask(body)).id}),
    'GET /api/tasks/:id': async ({id}) => {
      const task = hub.task(id), {worktree, ...rest} = task;
      const diff = worktree && task.base ? await diffOf(worktree, task.base).catch(() => '') : '';
      return {...rest, photo: Boolean(task.photo), testLine: testLine(task), diff: diff.slice(0, 400_000), diffCut: diff.length > 400_000};
    },
    'POST /api/tasks/:id/stop': ({id}) => hub.stop(id),
    'POST /api/tasks/:id/resume': ({id}) => hub.resume(id),
    'POST /api/tasks/:id/change': ({id, body}) => hub.change(id, body.text),
    'POST /api/tasks/:id/approve': ({id, body}) => hub.approve(id, body.commit),
    'DELETE /api/tasks/:id': ({id}) => hub.discard(id),
  };
  const match = (method, pathname) => {
    const parts = pathname.split('/');
    if (parts.length > 3 && /^[0-9a-f]{8,10}$/.test(parts[3])) { const id = parts[3]; parts[3] = ':id'; return [routes[`${method} ${parts.join('/')}`], id]; }
    return [routes[`${method} ${pathname}`], null];
  };
  async function readBody(request) {
    let text = ''; request.setEncoding('utf8');
    for await (const chunk of request) { text += chunk; if (text.length > 100_000) throw fail(413, 'Anfrage zu gross'); }
    let body; try { body = text ? JSON.parse(text) : {}; } catch { throw fail(400, 'Ungültige Anfrage'); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw fail(400, 'Ungültige Anfrage');
    return body;
  }

  const server = http.createServer(async (request, response) => {
    const send = (status, body, type = 'application/json', extra = {}) => { response.writeHead(status, {...HEADERS, 'content-type': type.startsWith('image/png') ? type : `${type}; charset=utf-8`, ...extra}); response.end(type === 'application/json' ? JSON.stringify(body ?? {}) : body); };
    try {
      // Schutz gegen fremde Webseiten: Host und Herkunft müssen stimmen (DNS-Rebinding, CSRF).
      const host = request.headers.host ?? '', actual = port || server.address().port;
      if (![`127.0.0.1:${actual}`, `localhost:${actual}`, ...(config.remoteHost ? [config.remoteHost.toLowerCase()] : [])].includes(host.toLowerCase())) throw fail(421, 'Unbekannte Adresse');
      const url = new URL(request.url, 'http://hub'), {method} = request;
      if (!['GET', 'HEAD'].includes(method)) {
        const origin = request.headers.origin;
        if (!origin || !URL.canParse(origin) || new URL(origin).host.toLowerCase() !== host.toLowerCase()) throw fail(403, 'Fremde Herkunft');
      }
      if (method === 'GET' && ASSETS[url.pathname]) { const [file, type] = ASSETS[url.pathname]; return send(200, await readFile(path.join(UI, file)), type); }
      if (method === 'POST' && url.pathname === '/api/login') {
        if (!same((await readBody(request)).token, config.token)) throw fail(401, 'Falscher Zugangsschlüssel');
        const secure = host.toLowerCase() === config.remoteHost?.toLowerCase() ? '; Secure' : '';
        return send(200, {}, 'application/json', {'set-cookie': `red_loop=${session}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000${secure}`});
      }
      const cookie = request.headers.cookie?.match(/(?:^|;\s*)red_loop=([0-9a-f]+)/)?.[1] ?? '';
      if (!same(cookie, session)) throw fail(401, 'Bitte anmelden');
      if (method === 'GET' && url.pathname === '/api/events') {
        response.writeHead(200, {...HEADERS, 'content-type': 'text/event-stream'});
        response.write(`retry: 2000\nevent: state\ndata: ${JSON.stringify(hub.snapshot())}\n\n`);
        streams.add(response); request.on('close', () => streams.delete(response)); return;
      }
      const shot = method === 'GET' && url.pathname.match(/^\/api\/tasks\/([0-9a-f]{10})\/shot$/);
      if (shot) { const {photo} = hub.task(shot[1]); if (!photo) throw fail(404, 'Kein Bild'); response.writeHead(200, {...HEADERS, 'content-type': 'image/png'}); return response.end(await readFile(photo)); }
      const image = method === 'GET' && url.pathname.match(/^\/api\/projects\/([0-9a-f]{8})\/image$/);
      if (image) { const {type, data} = await readImage(hub.project(image[1]).path, url.searchParams.get('path') ?? ''); response.writeHead(200, {...HEADERS, 'content-type': type}); return response.end(data); }
      const [route, id] = match(method, url.pathname);
      if (!route) throw fail(404, 'Nicht gefunden');
      send(200, await route({id, url, body: ['POST', 'PUT'].includes(method) ? await readBody(request) : {}}));
    } catch (error) { if (!response.headersSent) send(error.status ?? 400, {error: error.message}); else response.destroy(); }
  });
  server.on('close', () => { clearInterval(meter); clearTimeout(pending); for (const s of streams) s.end(); });
  return server;
}

async function main() {
  const port = Number(process.env.RED_LOOP_PORT || 7878), home = process.env.RED_LOOP_HOME || path.join(homedir(), '.red-loop');
  const store = await openStore(home), hub = new Hub(store);
  const telegram = createTelegram({config: store.config, api: process.env.RED_LOOP_TELEGRAM_API, log: (level, text) => hub.log(level, text), onApprove: (id, commit) => hub.approve(id, commit), onCommand: async text => {
    if (text === '/pause') { await hub.pauseAll(true); return 'Pause nach dem laufenden Schritt.'; }
    if (text === '/weiter') { await hub.pauseAll(false); return 'Es geht weiter.'; }
    if (text === '/status') return hub.state.tasks.slice(-10).map(t => `${LABEL[t.status]}: ${t.title}`).join('\n') || 'Keine Aufträge.';
    return 'Befehle: /status, /pause, /weiter';
  }});
  hub.notify = (text, options) => telegram.send(text, options);
  const server = createServer({hub, telegram, port});
  server.on('error', error => { console.error(error.code === 'EADDRINUSE' ? `Port ${port} ist belegt. Läuft RED Loop schon?` : error.message); process.exit(1); });
  // Nur dieser Rechner. Das iPhone kommt über einen privaten Tunnel, siehe docs/mac-hub.md.
  server.listen(port, '127.0.0.1', () => {
    const link = `http://127.0.0.1:${port}/#token=${store.config.token}`;
    console.log(`\nRED Loop läuft. Diesen Link nur selbst benutzen:\n\n  ${link}\n\nBeenden mit Ctrl+C.\n`);
    if (process.env.RED_LOOP_OPEN && process.platform === 'darwin') run('open', [link]);
    telegram.restart(); hub.refreshEngines().then(() => hub.tick()); setInterval(() => hub.tick(), 5000);
  });
  const quit = async () => { keepAwake(false); telegram.stop(); await store.saveState().catch(() => {});
    // Ohne Pause dazwischen, sonst würde der abgebrochene Schritt noch als Fehler gespeichert.
    killAll(); process.exit(0); };
  process.on('SIGINT', quit); process.on('SIGTERM', quit);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
