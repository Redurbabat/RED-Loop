#!/usr/bin/env node
import {plainError} from './lib/plain.mjs';
import {createServer as createProbe} from 'node:net';
import http from 'node:http';
import {createHash, randomBytes, timingSafeEqual} from 'node:crypto';
import {createReadStream, readFileSync} from 'node:fs';
import {gzip as squeeze} from 'node:zlib';
import {promisify} from 'node:util';
import {readFile, readdir, rm, stat, writeFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {expandHome, openStore} from './lib/store.mjs';
import {GitHub} from './lib/github.mjs';
import {pickSkills} from './lib/skills.mjs';
import {answerMcp} from './lib/mcp-server.mjs';
import {askCode, homeMore, homeStatus, homeUrl, takeCode} from './lib/home.mjs';
import {crashTask, findCrashes, parseCrash} from './lib/crash.mjs';
import {canSandbox} from './lib/sandbox.mjs';
import {Hub, testLine, LABEL} from './lib/hub.mjs';
import {ENGINES} from './lib/engines.mjs';
import {BUILTIN, KINDS, ROLES, SKILLS, STEPS} from './lib/roles.mjs';
import {Push} from './lib/push.mjs';
import {brief, order} from './lib/shortcut.mjs';
import {createTelegram} from './lib/telegram.mjs';
import {browse, findRepos, readImage} from './lib/files.mjs';
import {diffOf, repoStatus} from './lib/git.mjs';
import {staticFolder} from './lib/walk.mjs';
import {MOCK_CSP} from './lib/besser.mjs';
import {decide, detail, stand} from './lib/handy.mjs';
import {killAll, run} from './lib/exec.mjs';
import {keepAwake, measure} from './lib/system.mjs';
import {actor} from './lib/smart.mjs';
import {RIGHTS} from './lib/guard.mjs';
import {answerPartner} from './lib/partner.mjs';
import {createTray} from './lib/tray.mjs';
import {Live} from './lib/live.mjs';
import {appleToken} from './lib/content.mjs';
import {listedRoles} from './lib/craft.mjs';
import {cleanHosts} from './lib/gate.mjs';
import {Passkeys} from './lib/passkey.mjs';
import {autostartOn, checkSetup, notifyDesktop, openDashboard, setAutostart} from './lib/mac.mjs';
import {atlasCommand} from './lib/apps.mjs';
import {isWin} from './lib/windows.mjs';

const UI = path.join(path.dirname(fileURLToPath(import.meta.url)), 'ui');
const ASSETS = {'/dauer.js': ['dauer.js', 'text/javascript'], '/glasdrache.webp': ['glasdrache.webp', 'image/webp'], '/schleife.webp': ['schleife.webp', 'image/webp'], '/livetafel.js': ['livetafel.js', 'text/javascript'], '/falten.js': ['falten.js', 'text/javascript'], '/robot.webp': ['robot.webp', 'image/webp'], '/familie.js': ['familie.js', 'text/javascript'], '/hut.js': ['hut.js', 'text/javascript'], '/besser.js': ['besser.js', 'text/javascript'], '/leicht.js': ['leicht.js', 'text/javascript'], '/duo.js': ['duo.js', 'text/javascript'], '/demo.js': ['demo.js', 'text/javascript'], '/everyday.js': ['everyday.js', 'text/javascript'], '/away.js': ['away.js', 'text/javascript'], '/qr.js': ['qr.js', 'text/javascript'], '/today.js': ['today.js', 'text/javascript'], '/neues.json': ['../neues.json', 'text/plain'], '/chat.js': ['chat.js', 'text/javascript'], '/account.js': ['account.js', 'text/javascript'], '/shift.js': ['shift.js', 'text/javascript'], '/english.js': ['english.js', 'text/javascript'], '/en.json': ['../sprachen/en.json', 'text/plain'], '/tr.json': ['../sprachen/tr.json', 'text/plain'], '/fr.json': ['../sprachen/fr.json', 'text/plain'], '/fresh.js': ['fresh.js', 'text/javascript'], '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/robot.js': ['robot.js', 'text/javascript'], '/charts.js': ['charts.js', 'text/javascript'], '/board.js': ['board.js', 'text/javascript'], '/phone.js': ['phone.js', 'text/javascript'], '/sw.js': ['sw.js', 'text/javascript'], '/look.js': ['look.js', 'text/javascript'], '/probe.js': ['probe.js', 'text/javascript'], '/shield.js': ['shield.js', 'text/javascript'], '/boardplus.js': ['boardplus.js', 'text/javascript'], '/quality.js': ['quality.js', 'text/javascript'], '/insight.js': ['insight.js', 'text/javascript'], '/house.js': ['house.js', 'text/javascript'], '/tasks.js': ['tasks.js', 'text/javascript'], '/dash.js': ['dash.js', 'text/javascript'], '/admin.js': ['admin.js', 'text/javascript'], '/connect.js': ['connect.js', 'text/javascript'], '/setup.js': ['setup.js', 'text/javascript'], '/safety.js': ['safety.js', 'text/javascript'], '/apple.js': ['apple.js', 'text/javascript'], '/talk.js': ['talk.js', 'text/javascript'], '/partner.js': ['partner.js', 'text/javascript'], '/live.js': ['live.js', 'text/javascript'], '/style.css': ['style.css', 'text/css'], '/icon.svg': ['icon.svg', 'image/svg+xml'], '/icon.png': ['icon.png', 'image/png'], '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json']};
const BIO = isWin ? 'Windows Hello oder Face ID' : 'Face ID oder Touch ID';
const HEADERS = {'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob:; connect-src 'self'; worker-src 'self'; media-src 'self'; frame-src 'self'; manifest-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'", 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cache-control': 'no-store'};
import {readOrder} from './lib/shift.mjs';
import {Devices, GUEST_PATHS, TEAM, teamBody} from './lib/shield.mjs';
const gzip = promisify(squeeze), ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'); let VERSION = 'unbekannt'; try { VERSION = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version; } catch { /* ohne Paketdatei kopiert */ }
/** Zweck der Bestätigung für mehrere Freigaben: hängt an genau diesen Ständen. */
export const manyKey = items => `viele:${createHash('sha256').update(items.map(x => `${x.id}:${x.commit}`).join()).digest('hex').slice(0, 40)}`;
const fail = (status, message) => Object.assign(new Error(message), {status});

const MEDIA = {txt: 'text/plain; charset=utf-8', mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', pdf: 'application/pdf'};
export function createServer({hub, telegram, port, github = new GitHub(hub.config), push: phone = new Push(hub.store, {log: (level, text) => hub.log(level, text)})}) {
  let homeCode = null, homeLast = null; const passkeys = new Passkeys(hub.config.passkeys);
  const hostName = host => host.replace(/:\d+$/, '').toLowerCase(), device = agent => /iPhone/.test(agent) ? 'iPhone' : /iPad/.test(agent) ? 'iPad' : /Mac/.test(agent) ? 'Mac' : /Windows/.test(agent) ? 'Windows' : 'Browser';
  /** Ist Face ID oder Touch ID eingerichtet, geht ohne Bestätigung nichts nach aussen. */
  const confirmed = (purpose, proof, {host, origin}) => { if (!passkeys.list.length) return; if (!passkeys.host(hostName(host)).length) throw fail(403, `Unter dieser Adresse ist ${BIO} nicht eingerichtet. Bitte in den Einstellungen nachholen`); if (!proof) throw fail(403, `Bitte mit ${BIO} bestätigen`); const key = passkeys.check(proof, purpose, {host: hostName(host), origin}); actor.getStore().by += `, bestätigt mit ${key.name}`; hub.store.saveConfig(); };
  const {config} = hub, devices = new Devices(config, () => hub.store.saveConfig());
  const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };
  /** Zugang öffnen und Geräte verbinden geht nur an diesem Rechner, nie von aussen. */
  const atHome = host => { if (!['127.0.0.1', 'localhost'].includes(hostName(host))) throw fail(403, 'Das geht nur am Rechner selbst'); }; let warned = 0;
  const streams = new Set();
  /** An offene Dashboards geht nur, was sich geändert hat. Bei tausend Aufträgen wäre sonst jeder Schritt ein halbes Megabyte. */
  let known = new Map(); const patch = () => {
    const {tasks, ...rest} = hub.snapshot(), next = new Map(tasks.map(t => [t.id, JSON.stringify(t)])), changed = tasks.filter(t => known.get(t.id) !== next.get(t.id)), gone = [...known.keys()].filter(id => !next.has(id)); known = next; push('patch', {...rest, changed, gone});
  };
  const push = (event, data) => { const text = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`; for (const s of streams) s.write(text); };
  let pending = null, system = null, polled = 0;
  hub.on('log', entry => push('log', entry));
  hub.on('change', () => { pending ??= setTimeout(() => { pending = null; if (streams.size) patch(); }, 120); });
  // Alle fünf Minuten ein Mittelwert für die Auswertung, auch wenn das Dashboard zu ist.
  let samples = [], sampled = 0;
  const meter = setInterval(async () => {
    const due = Date.now() - sampled >= 300_000; if (!streams.size && !due) return; if (due) sampled = Date.now();
    samples.push(system = await measure()); if (streams.size) push('system', system);
    if (due) { const mean = key => Math.round(samples.reduce((n, x) => n + x[key], 0) / samples.length); hub.record('system', {cpu: mean('cpu'), ram: mean('ram')}); samples = []; }
  }, 2500); meter.unref();

  const settings = () => ({night: config.night, roles: config.roles, claudeProDir: config.claudeProDir, ollamaModel: config.ollamaModel, maxFixes: config.maxFixes, parallel: config.parallel, saver: config.saver !== false, sharePackages: config.sharePackages, archiveDays: config.archiveDays, shotDays: config.shotDays, quiet: config.quiet, selfTest: config.selfTest, fallback: config.fallback, models: config.models ?? {}, reports: config.reports ?? 'normal', lmModel: config.lmModel ?? '', lmUrl: config.lmUrl ?? '', autoSkills: config.autoSkills, skillFolders: config.skillFolders, reposDir: config.reposDir, sandbox: config.sandbox, canSandbox: canSandbox(), net: config.net, questions: config.questions, autoSplit: config.autoSplit, keychain: config.keychain, homeBackup: config.homeBackup, passkeys: config.passkeys.length, desktop: config.desktop, weekly: config.weekly, monthly: config.monthly, paintUrl: config.paintUrl, mask: config.mask !== false, maskWords: config.maskWords ?? [], guardMail: config.guardMail !== false, mac: process.platform === 'darwin', win: isWin, notes: Boolean(config.notes.read && config.homeServer.token), remoteHost: config.remoteHost, telegram: {ready: telegram.ready(), chatId: config.telegram.chatId}});
  async function saveSettings(b) {
    const time = v => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
    if (b.night) { if (!time(b.night.start) || !time(b.night.end) || b.night.start === b.night.end) throw fail(400, 'Bitte gültige, verschiedene Uhrzeiten eingeben'); }
    if (b.roles) for (const [role, engine] of Object.entries(b.roles)) {
      if (!Object.hasOwn(ROLES, role) || !(Object.hasOwn(ENGINES, engine) || (engine === 'aus' && ROLES[role].optional) || (engine === 'auto' && ROLES[role].auto))) throw fail(400, 'Ungültige Zuteilung');
      if (ROLES[role].writes && ENGINES[engine]?.readOnly) throw fail(400, `${ENGINES[engine].label} kann keine Dateien ändern`);
    }
    if (b.quiet && (!time(b.quiet.start) || !time(b.quiet.end) || b.quiet.start === b.quiet.end)) throw fail(400, 'Bitte gültige, verschiedene Uhrzeiten für die Ruhezeit eingeben'); if (b.shotDays !== undefined && ![0, 30, 90].includes(b.shotDays)) throw fail(400, 'Bilder: nie, 30 oder 90 Tage');
    if (b.remoteHost && !/^[a-z0-9.-]+$/i.test(b.remoteHost)) throw fail(400, 'Bitte nur den Namen eingeben, ohne https://');
    if (b.maxFixes !== undefined && !(Number.isInteger(b.maxFixes) && b.maxFixes >= 0 && b.maxFixes <= 10)) throw fail(400, 'Korrekturen: 0 bis 10');
    if (b.parallel !== undefined && ![1, 2, 3].includes(b.parallel)) throw fail(400, 'Gleichzeitig: 1 bis 3');
    if (b.archiveDays !== undefined && ![0, 7, 30, 90].includes(b.archiveDays)) throw fail(400, 'Archiv: aus, 7, 30 oder 90 Tage');
    if (b.weekly && !(time(b.weekly.time) && Number.isInteger(b.weekly.day) && b.weekly.day >= 0 && b.weekly.day <= 6)) throw fail(400, 'Bitte Tag und Uhrzeit für den Wochenbericht prüfen');
    if (b.skillFolders !== undefined && !(Array.isArray(b.skillFolders) && b.skillFolders.length <= 10 && b.skillFolders.every(f => typeof f === 'string' && path.isAbsolute(expandHome(f))))) throw fail(400, 'Skill-Ordner bitte mit ganzem Pfad angeben');
    if (b.maskWords !== undefined && !(Array.isArray(b.maskWords) && b.maskWords.length <= 200 && b.maskWords.every(w => typeof w === 'string' && w.trim().length > 2 && w.length <= 80))) throw fail(400, 'Bitte höchstens 200 Namen mit je 3 bis 80 Zeichen');
    if (b.reposDir !== undefined && !(typeof b.reposDir === 'string' && path.isAbsolute(expandHome(b.reposDir.trim())))) throw fail(400, 'Ordner für GitHub bitte mit ganzem Pfad angeben');
    if (b.paintUrl && !(URL.canParse(b.paintUrl) && /^https?:$/.test(new URL(b.paintUrl).protocol) && ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(b.paintUrl).hostname))) throw fail(400, 'Das Malprogramm muss auf diesem Rechner laufen, zum Beispiel http://127.0.0.1:7860');
    if (b.lmUrl && !(URL.canParse(b.lmUrl) && new URL(b.lmUrl).protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(b.lmUrl).hostname))) throw fail(400, 'LM Studio muss auf diesem Rechner laufen, zum Beispiel http://127.0.0.1:1234'); if (b.reports !== undefined && !['kurz', 'normal', 'lang'].includes(b.reports)) throw fail(400, 'Berichte: kurz, normal oder lang');
    const hosts = b.net && cleanHosts(b.net.hosts); if (b.net && !['offen', 'liste', 'zu'].includes(b.net.mode)) throw fail(400, 'Unbekannte Wahl fürs Internet');
    if (typeof b.keychain === 'boolean' && b.keychain !== config.keychain) { if (b.keychain && process.platform !== 'darwin' && !isWin) throw fail(400, 'Das gibt es nur auf Mac und Windows'); await hub.store.useKeychain(b.keychain); }
    if (b.net) config.net = {mode: b.net.mode, hosts};
    if (b.skillFolders) { config.skillFolders = b.skillFolders.map(expandHome); hub.skillCache = null; } if (b.reposDir) config.reposDir = b.reposDir.trim();
    if (b.night) Object.assign(config.night, {enabled: Boolean(b.night.enabled), start: b.night.start, end: b.night.end, importIssues: Boolean(b.night.importIssues)});
    if (b.roles) Object.assign(config.roles, b.roles);
    for (const key of ['claudeProDir', 'ollamaModel', 'remoteHost', 'paintUrl']) if (typeof b[key] === 'string') config[key] = b[key].trim().slice(0, 300);
    if (typeof b.lmUrl === 'string') config.lmUrl = b.lmUrl.trim().replace(/\/+$/, ''); if (typeof b.lmModel === 'string') config.lmModel = b.lmModel.trim().slice(0, 200); if (b.reports) config.reports = b.reports;
    if (b.maxFixes !== undefined) config.maxFixes = b.maxFixes; if (b.archiveDays !== undefined) config.archiveDays = b.archiveDays; if (b.parallel !== undefined) config.parallel = b.parallel; if (b.shotDays !== undefined) config.shotDays = b.shotDays; if (b.quiet) config.quiet = {enabled: Boolean(b.quiet.enabled), start: b.quiet.start, end: b.quiet.end};
    for (const key of ['fallback', 'desktop', 'autoSkills', 'sandbox', 'questions', 'autoSplit', 'monthly', 'sharePackages', 'saver', 'selfTest', 'mask', 'guardMail']) if (typeof b[key] === 'boolean') config[key] = b[key];
    if (b.maskWords) config.maskWords = [...new Set(b.maskWords.map(w => w.trim()).filter(Boolean))];
    if (b.weekly) config.weekly = {enabled: Boolean(b.weekly.enabled), day: b.weekly.day, time: b.weekly.time, check: b.weekly.check !== false};
    if (b.telegram) {
      if (typeof b.telegram.chatId === 'string') config.telegram.chatId = b.telegram.chatId.trim();
      if (b.telegram.botToken) { if (!/^\d+:[\w-]+$/.test(b.telegram.botToken)) throw fail(400, 'Das ist kein gültiger Bot-Schlüssel'); config.telegram.botToken = b.telegram.botToken; }
      if (b.telegram.remove) config.telegram.botToken = '';
      telegram.restart();
    }
    await hub.store.saveConfig(); await hub.protocol(`Einstellungen geändert: ${Object.keys(b).slice(0, 20).join(', ')}`); hub.refreshEngines(); hub.tick(); return settings();
  }

  const live = hub.live = new Live(hub);
  const routes = {
    'GET /api/devices': ({me}) => devices.list(me.id),
    'POST /api/devices': async ({body, me}) => { const d = config.devices.find(x => x.id === body.id); if (!d) throw fail(404, 'Dieses Gerät ist nicht mehr angemeldet'); if (body.remove) { config.devices = config.devices.filter(x => x !== d); hub.protocol(`${d.name} abgemeldet`); } else { if (typeof body.name === 'string' && body.name.trim()) d.name = body.name.trim().slice(0, 60); if (['voll', 'lesen'].includes(body.role) && body.role !== d.role) { if (d.id === me.id) throw fail(400, 'Dem eigenen Gerät kannst du das Recht nicht nehmen'); if (d.until) throw fail(400, 'Ein Gast bleibt Gast. Gib ihm den Zugangsschlüssel, wenn er alles dürfen soll'); d.role = body.role; hub.protocol(`${d.name}: ${body.role === 'voll' ? 'darf alles' : 'darf nur ansehen'}`); } } for (const s of streams) if (s.device === d.id && (body.remove || d.role !== 'voll')) s.end(); await hub.store.saveConfig(); return devices.list(me.id); },
    'POST /api/guests': async ({body, me, host}) => { const code = devices.invite(body); await hub.store.saveConfig(); hub.protocol(`Eingeladen: ${String(body.name).trim().slice(0, 40)}, ${TEAM[body.role ?? 'lesen']}`); const out = config.remoteHost || hub.awayHost(); return {link: `${out ? `https://${out}` : `http://${host}`}/#gast=${code}`, far: Boolean(out), ...devices.list(me.id)}; },
    'POST /api/guests/remove': async ({body, me}) => { config.invites = config.invites.filter(i => i.id !== body.id); await hub.store.saveConfig(); return devices.list(me.id); },
    'GET /api/projects/:id/probe': ({id}) => { hub.project(id); return {list: hub.flowsOf(id), live: hub.liveOf(id)}; },
    'POST /api/projects/:id/live': async ({id}) => { hub.project(id); await hub.watchLive({force: id}); return hub.liveOf(id); },
    'GET /api/flows/:id': ({id}) => hub.flowFile(id),
    'POST /api/flows/:id': ({id, body}) => hub.changeFlow(id, body),
    'POST /api/tasks/:id/reply': ({id, body}) => hub.sendReply(id, body),
    'POST /api/tasks/:id/recorded': ({id}) => hub.finishRecording(id),
    'GET /api/duos': () => hub.duoList(),
    'GET /api/duos/chats': () => hub.duoChats(),
    'GET /api/duos/kopien': () => hub.duoCopies(),
    'POST /api/duos/kopien/loeschen': ({body}) => hub.duoTidy(body.chats),
    'GET /api/gruende': ({url}) => ({list: hub.findReasons(url.searchParams.get('q') ?? '', url.searchParams.get('project') || null)}),
    'POST /api/gruende/loeschen': ({body}) => hub.dropReason(Number(body.at), String(body.what)),
    'POST /api/duos': ({body}) => hub.duoStart({text: body.text, project: body.project || null, claude: body.claude || null, codex: body.codex || null, max: body.max, auto: body.auto, roles: body.roles, third: body.third, tele: body.tele, images: body.images, blind: body.blind, deep: body.deep, agents: body.agents}),
    'POST /api/dauer': ({body}) => hub.dauerStart(body),
    'POST /api/dauer/pause': () => hub.dauerPause(),
    'POST /api/dauer/weiter': () => hub.dauerGoOn(),
    'POST /api/dauer/stop': () => hub.dauerStop(),
    'POST /api/dauer/set': ({body}) => hub.dauerSet(body),
    'GET /api/duos/live': () => hub.duoLive(),
    'GET /api/gehirn': ({url}) => hub.brainList(url.searchParams.get('q') ?? '', url.searchParams.get('project') || null),
    'POST /api/gehirn': ({body}) => hub.brainAdd({text: body.text, project: body.project || null, good: body.good !== false}),
    'POST /api/gehirn/:id': ({id, body}) => hub.brainSet(id, {all: body.all === true}),
    'DELETE /api/gehirn/:id': ({id}) => hub.brainDrop(id),
    'GET /api/duos/:id': ({id}) => hub.duoView(id),
    'POST /api/duos/:id': ({id, body}) => hub.duoSet(id, body),
    'POST /api/duos/:id/say': ({id, body}) => hub.duoSay(id, body.text, body.images),
    'POST /api/duos/:id/decide': ({id, body}) => hub.duoDecide(id, body.picks),
    'POST /api/duos/:id/stop': ({id}) => hub.duoStop(id),
    'POST /api/duos/:id/resume': ({id}) => hub.duoResume(id),
    'POST /api/duos/:id/work': ({id}) => hub.duoWork(id),
    'POST /api/duos/:id/home': ({id, body, host, origin}) => { const items = (Array.isArray(body.items) ? body.items : []).slice(0, 50).map(x => ({id: String(x.id), commit: String(x.commit)})); if (items.length) confirmed(manyKey(items), body.proof, {host, origin}); return hub.duoHome(id, items, {force: body.force === true}); },
    'DELETE /api/duos/:id': ({id}) => hub.duoDrop(id),
    'GET /api/shield': () => hub.shieldReport(),
    'POST /api/shield': ({body}) => hub.shieldRun(body.project ?? null),
    'POST /api/shield/fix': ({body}) => hub.fixHoles(String(body.project)),
    'POST /api/shield/skill': async ({body}) => { await hub.trustSkill(String(body.id), body.trust === true); return hub.shieldReport(); },
    'POST /api/shield/renew': async ({body, host, origin}) => { confirmed(`schluessel:${body.id}`, body.proof, {host, origin}); const r = await hub.renewKey(String(body.id)); if (body.id === 'token') for (const s of streams) if (!config.devices.some(d => d.id === s.device)) s.end(); return r; },
    'GET /api/boot': async ({guest, me}) => ({guest, role: me.role, state: hub.snapshot(), logs: hub.logs, system: system ??= await measure(), settings: guest ? {...settings(), maskWords: [], remoteHost: '', claudeProDir: '', skillFolders: [], reposDir: '', lmUrl: '', paintUrl: '', telegram: {ready: false, chatId: ''}} : settings(), roles: listedRoles(), builtin: BUILTIN, kinds: KINDS, skills: SKILLS, steps: STEPS, engines: ENGINES, rights: RIGHTS}),
    'GET /api/stats': () => ({...hub.store.stats, marks: undefined, usage: undefined, faults: hub.faultList(), grades: hub.grades()}),
    'GET /api/estimate': ({url}) => { const kind = url.searchParams.get('kind'), project = url.searchParams.get('project'); if (!Object.hasOwn(KINDS, kind ?? '')) throw fail(400, 'Unbekannte Art'); return hub.estimate({kind, project}); },
    'GET /api/protocol': () => hub.audit.read(),
    'POST /api/skills': ({body}) => hub.saveSkill(body.text),
    'POST /api/skills/remove': ({body}) => hub.removeSkill(String(body.name)),
    'GET /api/passkeys': ({host}) => ({host: hostName(host), list: config.passkeys.map(({id, name, host: h, at}) => ({id, name, host: h, at})), here: passkeys.host(hostName(host)).map(k => k.id), link: !config.passkeys.length && hostName(host) === '127.0.0.1' ? `http://localhost:${port || server.address().port}/#token=${config.token}` : null}),
    'POST /api/passkeys/challenge': ({body, host}) => ({challenge: passkeys.challenge(String(body.purpose).slice(0, 80), hostName(host)), host: hostName(host), ids: passkeys.host(hostName(host)).map(k => k.id)}),
    'POST /api/passkeys': async ({body, host, origin}) => { if (config.passkeys.length && !same(String(body.token ?? ''), config.token)) throw fail(403, 'Für ein weiteres Gerät braucht es den Zugangsschlüssel aus dem Terminal-Fenster'); const key = passkeys.add(body, {host: hostName(host), origin}); await hub.store.saveConfig(); await hub.protocol(`Gerät für Freigaben hinzugefügt: ${key.name}`); },
    'POST /api/passkeys/remove': async ({body}) => { if (!same(String(body.token ?? ''), config.token)) throw fail(403, 'Zum Entfernen braucht es den Zugangsschlüssel aus dem Terminal-Fenster'); const at = config.passkeys.findIndex(k => k.id === body.id); if (at < 0) throw fail(404, 'Gerät nicht gefunden'); const [key] = config.passkeys.splice(at, 1); await hub.store.saveConfig(); await hub.protocol(`Gerät für Freigaben entfernt: ${key.name}`); },
    'GET /api/home/backups': async () => ({on: config.homeBackup, last: hub.state.homeSaved ?? null, probe: hub.state.homeProbe ?? null, list: await hub.homeList()}),
    'POST /api/home/backups': async ({body}) => { if (body.on === false) { config.homeBackup = false; await hub.store.saveConfig(); return {on: false}; } const fresh = !config.backupKey; if (fresh) config.backupKey = randomBytes(32).toString('hex'); await hub.homeSave(); config.homeBackup = true; await hub.store.saveConfig(); await hub.protocol('Sicherung auf Red Home'); return {on: true, last: hub.state.homeSaved, key: fresh || body.show === true ? config.backupKey.match(/.{8}/g).join('-') : null}; },
    'POST /api/home/backups/load': ({body}) => hub.homeLoad(body.day, body.key),
    'PUT /api/settings': ({body}) => saveSettings(body),
    'POST /api/chat': ({body}) => { hub.chat(body.text, body.project).catch(error => hub.log('error', error.message)); },
    'DELETE /api/chat': () => hub.binned('chat', null, () => hub.clearChat()),
    'GET /api/papierkorb': async () => ({list: await hub.binList()}),
    'POST /api/papierkorb/:id': async ({id}) => ({...await hub.binBack(id), roles: listedRoles(), settings: settings()}),
    'GET /api/check': async () => ({list: await checkSetup({hub, telegram, projects: hub.state.projects}), at: Date.now()}),
    'GET /api/health': async () => ({projects: await Promise.all(hub.state.projects.map(async p => ({id: p.id, ...await repoStatus(p.path)})))}),
    'GET /api/desktop': async () => ({entries: await hub.systemEntries().catch(() => ({there: false, on: false})), linux: await hub.linuxState()}),
    'POST /api/desktop/entries': ({body}) => hub.systemEntries(body.on === true),
    'POST /api/desktop/find': ({body}) => hub.findPlace(body.path),
    'GET /api/autostart': async () => ({on: hub.autostart = await autostartOn()}),
    'GET /api/away': async () => ({...hub.awayView(), ready: (await run('cloudflared', ['--version'], {timeout: 10_000})).code === 0}),
    'POST /api/away/open': ({body, host}) => { atHome(host); return hub.awayOpen({hours: Number(body.hours ?? 4), port: port || server.address().port}); },
    'POST /api/away/code': ({host}) => { atHome(host); return hub.awayCode(); },
    'POST /api/away/own': ({body, host}) => { atHome(host); return hub.awayOwn(body); },
    'POST /api/away/close': ({host}) => { const far = host.toLowerCase() === hub.awayHost(); if (far) { setTimeout(() => hub.awayClose(), 300); return {}; } return hub.awayClose(); },
    'GET /api/setup': () => ({job: hub.setupView()}),
    'POST /api/setup/install': ({body}) => hub.startInstall(String(body.id)),
    'POST /api/setup/stop': () => hub.stopInstall?.(),
    'POST /api/setup/login': ({body}) => hub.openLogin(String(body.id)),
    'GET /api/signin': () => hub.signView(),
    'GET /api/signin/who': () => hub.signWho(),
    'POST /api/signin': ({body}) => hub.signIn(String(body.id), body.mail),
    'POST /api/signin/code': ({body}) => hub.signCode(body.code),
    'POST /api/signin/stop': () => hub.signStop(),
    'POST /api/setup/git': ({body}) => hub.nameGit(body.name, body.mail),
    'POST /api/autostart': async ({body}) => { await setAutostart(Boolean(body.on), {home: hub.store.home, port: port || server.address().port}); return {on: hub.autostart = await autostartOn()}; },
    'GET /api/backups': async () => ({list: await hub.store.listBackups(), probe: hub.state.backupProbe ?? null}),
    'POST /api/backups': async () => { const d = new Date(), name = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; await hub.store.backup(name); return {list: await hub.store.listBackups()}; },
    'POST /api/backups/probe': () => hub.proveBackup(),
    'POST /api/backups/restore': async ({body}) => { await hub.restore(String(body.name)); telegram.restart(); return {settings: settings()}; },
    'POST /api/schedules': ({body}) => { if (KINDS[body.kind]?.hidden) throw fail(400, 'Unbekannte Art'); return hub.addSchedule(body); },
    'POST /api/shift/read': ({body}) => readOrder(body.text),
    'POST /api/shift': ({body}) => hub.startShift(body),
    'POST /api/shift/stop': () => hub.stopShift(),
    'DELETE /api/schedules/:id': ({id}) => hub.binned('schedule', id, () => hub.removeSchedule(id)),
    'GET /api/skills': async ({url}) => ({list: (await hub.skillList(url.searchParams.has('neu'))).map(({id, name, does, from, project, folder}) => ({id, name, does: does.slice(0, 300), from, project, own: path.dirname(folder) === hub.skillHome(), marks: hub.skillMarks()[name] ?? null}))}),
    'POST /api/skills/match': async ({body}) => ({list: pickSkills(await hub.skillList(), {text: String(body.text ?? '').slice(0, 20_000), kind: body.kind, project: hub.state.projects.find(p => p.id === body.project) ?? null, marks: hub.skillMarks(), without: Array.isArray(body.without) ? body.without : []})}),
    'GET /api/apps': async () => ({list: hub.publicApps(), atlas: await atlasCommand(), helper: path.join(path.dirname(UI), 'mac-apps.mjs')}),
    'POST /api/apps': ({body}) => hub.saveApp(null, body),
    'PUT /api/apps/:id': ({id, body}) => hub.saveApp(id, body),
    'DELETE /api/apps/:id': ({id}) => hub.removeApp(id),
    'POST /api/apps/:id/check': ({id}) => hub.checkApp(id),
    'PUT /api/apps/:id/tools': ({id, body}) => hub.allowTools(id, body.tools),
    'GET /api/github': () => github.status(),
    'POST /api/github/login': () => github.signIn(),
    'DELETE /api/github/login': () => github.cancel(),
    'GET /api/github/repos': async () => ({list: await github.repos()}),
    'POST /api/github/repos': async ({body}) => {
      const folder = await github.fetch(body.name), known = hub.state.projects.find(p => p.path === folder); if (known) return known;
      const p = await hub.addProject({path: folder}).catch(error => { const again = hub.state.projects.find(x => x.path.endsWith(`/${path.basename(folder)}`)); if (again && /schon eingetragen/.test(error.message)) return again; throw error; }); p.managed = true; await hub.changed(); return p;
    },
    'GET /api/board': ({url}) => hub.readBoard(url.searchParams.get('id')),
    'PUT /api/board': ({body}) => hub.saveBoard(body),
    'POST /api/board/run': ({body}) => hub.runBoard(typeof body.start === 'string' ? body.start : null, body.id),
    'POST /api/board/probe': ({body}) => hub.probeBoard(body.id),
    'GET /api/board/file': ({url}) => hub.exportBoard(url.searchParams.get('id')),
    'POST /api/board/file': ({body}) => hub.importBoard(body),
    'POST /api/board/draft': ({body}) => hub.draftBoard(body),
    'POST /api/boards': ({body}) => hub.addBoard(body),
    'GET /api/boards/:id/history': async ({id, url}) => url.searchParams.has('at') ? hub.boardVersion(id, url.searchParams.get('at')) : {list: await hub.boardVersions(id)},
    'GET /api/boards/:id/replay': ({id}) => hub.replay(id),
    'PUT /api/boards/:id': ({id, body}) => hub.changeBoard(id, body),
    'DELETE /api/boards/:id': ({id}) => hub.binned('board', id, () => hub.removeBoard(id)),
    'POST /api/templates': ({body}) => hub.saveTemplate(body),
    'DELETE /api/templates/:id': ({id}) => hub.binned('flow', id, () => hub.removeTemplate(id)),
    'GET /api/local': () => ({...hub.localView(), bench: hub.benchView()}),
    'POST /api/local/bench': ({body}) => body.stop ? hub.benchStop?.() : hub.startBench(),
    'POST /api/local/model': ({body}) => hub.pickModel(String(body.model)),
    'POST /api/sandbox/test': () => hub.testSandbox(),
    'PUT /api/local': async ({body}) => {
      const l = config.local; for (const key of ['enabled', 'auto', 'plugged', 'games', 'cool']) if (typeof body[key] === 'boolean') l[key] = body[key]; if ([1, 2, 3, 5, 10].includes(body.open)) l.open = body.open;
      if (Array.isArray(body.projects)) l.projects = hub.state.projects.map(p => p.id).filter(p => body.projects.includes(p)); hub.restUntil = 0; await hub.store.saveConfig(); hub.tick(); hub.emit('change'); return hub.localView();
    },
    'POST /api/finds/:id': ({id, body}) => body.action === 'weg' ? hub.hideFind(id) : hub.useFind(id, body.action === 'claude' ? 'build' : 'local'),
    'GET /api/mcp': () => ({...config.mcp, port: port || server.address().port}),
    'PUT /api/mcp': async ({body}) => { for (const key of ['enabled', 'write']) if (typeof body[key] === 'boolean') config.mcp[key] = body[key]; if (!config.mcp.token || body.renew === true) config.mcp.token = randomBytes(32).toString('hex'); await hub.store.saveConfig(); return routes['GET /api/mcp'](); },
    'GET /api/home': async () => { const {url, token} = config.homeServer; if (homeCode) return {url: homeCode.url, code: homeCode.code}; if (!token) return {url, connected: false}; try { { const [status, more] = await Promise.all([homeStatus(config.homeServer), homeMore(config.homeServer)]); homeLast = {at: Date.now(), ...status, ...more}; } return {url, connected: true, ok: true, status: homeLast}; } catch (error) { return {url, connected: true, ok: false, note: error.message, status: homeLast}; } },
    'POST /api/home': async ({body}) => { const url = homeUrl(String(body.url ?? '').trim()); homeCode = {url, code: await askCode(url)}; return {url, code: homeCode.code}; },
    'POST /api/home/claim': async () => { if (!homeCode) throw fail(400, 'Bitte zuerst einen Code holen'); let token; try { token = await takeCode(homeCode.url, homeCode.code); } catch (error) { homeCode = null; throw error; } if (!token) return {waiting: true}; config.homeServer = {url: homeCode.url, token}; homeCode = null; await hub.store.saveConfig(); return {waiting: false}; },
    'GET /api/server': ({url}) => hub.serverView(url.searchParams.has('neu')),
    'PUT /api/server': async ({body}) => { await hub.serverSet(body); return hub.serverView(); },
    'POST /api/server/restart': ({body}) => hub.serverRestart(String(body.name)),
    'POST /api/server/logs': ({body}) => body.explain ? hub.serverExplain(String(body.name)) : hub.serverLogs(String(body.name)),
    'POST /api/server/updates': ({body}) => body.name ? hub.serverUpdate(String(body.name)) : hub.serverUpdates(),
    'POST /api/home/probe': () => hub.homeProbe(),
    'GET /api/house': () => hub.houseView(),
    'PUT /api/house': async ({body}) => { await hub.houseSet(body); return hub.houseView(); },
    'POST /api/house/lamp': async () => { await hub.houseLamp(true); return {}; },
    'GET /api/notes': ({url}) => hub.notesView(String(url.searchParams.get('q') ?? '').slice(0, 200)),
    'PUT /api/notes': async ({body}) => { await hub.notesSet(body); return hub.notesView(); },
    'POST /api/notes/ideas': async ({body}) => ({list: await hub.notesIdeas(Array.isArray(body.pages) ? body.pages.map(String) : [], String(body.project))}),
    'DELETE /api/home': async () => { homeCode = homeLast = null; Object.assign(config.notes, {read: false, write: false}); await hub.notesDrop(); config.homeServer = {url: '', token: ''}; await hub.store.saveConfig(); },
    'GET /api/projects/:id/crashes': async ({id}) => ({list: await findCrashes(hub.project(id))}),
    'POST /api/projects/:id/crashes': async ({id, body}) => { hub.project(id); const crash = body.text ? parseCrash(String(body.text)) : body.crash; if (!crash?.frames?.length) throw fail(400, 'Das ist kein lesbarer Absturzbericht von Apple (.ips oder .crash)'); return {id: (await hub.addTask({project: id, kind: 'build', text: crashTask({...crash, app: String(crash.app), version: String(crash.version), system: String(crash.system), reason: String(crash.reason), frames: crash.frames.slice(0, 25)}).slice(0, 20_000)})).id}; },
    'GET /api/admin': async () => { let size = 0; for (const f of ['config', 'state', 'stats', 'board', 'local']) size += (await stat(path.join(hub.store.home, `${f}.json`)).catch(() => ({size: 0}))).size; return {uptime: process.uptime() * 1000, memory: process.memoryUsage().rss, data: size, node: process.versions.node, backup: (await hub.store.listBackups()).find(n => /\d$/.test(n)) ?? null, worktrees: (await readdir(path.join(hub.store.home, 'worktrees')).catch(() => [])).length, telegram: telegram.ready(), mcp: config.mcp.enabled, sandbox: config.sandbox && canSandbox(), problems: hub.logs.filter(l => ['error', 'warn'].includes(l.level)).slice(-30).reverse()}; },
    'GET /api/phone': async ({host, url}) => ({key: await phone.key(), devices: phone.list(), shortcut: config.shortcutKey, approve: Boolean(config.shortcutApprove), remote: config.remoteHost ? `https://${config.remoteHost}` : '', widget: url.searchParams.has('widget') && config.shortcutKey ? (await readFile(path.join(UI, 'widget.js.txt'), 'utf8')).replace('__ADRESSE__', config.remoteHost ? `https://${config.remoteHost}` : `http://${host}`).replace('__SCHLUESSEL__', config.shortcutKey) : null}),
    'POST /api/phone/push': async ({body}) => { const added = await phone.add(body, actor.getStore().by.split(',')[0]); hub.protocol('Gerät für Mitteilungen hinzugefügt'); return added; },
    'POST /api/phone/test': async () => { if (!phone.list().length) throw fail(400, 'Noch kein Gerät eingerichtet'); if (!await phone.send('RED Loop ist verbunden\nSo sehen deine Mitteilungen aus.')) throw fail(400, 'Die Mitteilung kam nicht durch. Der Grund steht im Protokoll auf der Übersicht'); },
    'DELETE /api/phone/:id': ({id}) => phone.remove(id),
    'POST /api/phone/approve': async ({body}) => { config.shortcutApprove = body.on === true; await hub.store.saveConfig(); hub.protocol(config.shortcutApprove ? 'Freigeben vom Handy eingeschaltet' : 'Freigeben vom Handy ausgeschaltet'); },
    'POST /api/phone/key': async ({body}) => { config.shortcutKey = body.on === false ? '' : randomBytes(24).toString('hex'); await hub.store.saveConfig(); hub.protocol(config.shortcutKey ? 'Schlüssel für Kurzbefehle neu gemacht' : 'Zugang für Kurzbefehle ausgeschaltet'); },
    'GET /api/apple': () => { const a = config.apple ?? {}; return {store: Boolean(a.key), issuer: a.issuer ?? '', keyId: a.keyId ?? '', push: Boolean(a.pushKey), team: a.team ?? '', pushKeyId: a.pushKeyId ?? '', live: (hub.state.livePhones ?? []).map(d => d.name)}; },
    'PUT /api/apple': async ({body}) => {
      const a = {...config.apple}, id = (v, re, text) => { v = String(v ?? '').trim(); if (v && !re.test(v)) throw fail(400, text); return v; }, pem = v => { v = String(v ?? '').trim(); if (!v) return ''; try { appleToken({issuer: 'x', keyId: 'x', key: v}); } catch { throw fail(400, 'Das ist kein gültiger Schlüssel. Kopiere den ganzen Inhalt der .p8-Datei'); } return v; };
      const next = {issuer: id(body.issuer, /^[0-9a-f-]{36}$/i, 'Die Aussteller-ID sieht so aus: 12345678-abcd-…'), keyId: id(body.keyId, /^[A-Z0-9]{8,12}$/, 'Die Schlüssel-ID hat 10 Zeichen'), key: pem(body.key) || a.key || '', team: id(body.team, /^[A-Z0-9]{10}$/, 'Die Team-ID hat 10 Zeichen'), pushKeyId: id(body.pushKeyId, /^[A-Z0-9]{8,12}$/, 'Die Schlüssel-ID hat 10 Zeichen'), pushKey: pem(body.pushKey) || a.pushKey || ''};
      if (next.key && !(next.issuer && next.keyId)) throw fail(400, 'Zum Schlüssel gehören Aussteller-ID und Schlüssel-ID'); if (next.pushKey && !(next.team && next.pushKeyId)) throw fail(400, 'Zum Push-Schlüssel gehören Team-ID und Schlüssel-ID'); config.apple = next; await hub.store.saveConfig(); await hub.protocol('Apple-Schlüssel geändert');
    },
    'DELETE /api/apple': async () => { config.apple = null; await hub.store.saveConfig(); await hub.protocol('Apple-Schlüssel entfernt'); },
    'POST /api/notstopp': () => hub.stopAll(),
    'POST /api/roles': async ({body}) => ({...await hub.saveRole(body), roles: listedRoles(), steps: STEPS, settings: settings()}),
    'DELETE /api/roles/:id': async ({id}) => ({...await hub.binned('role', id, () => hub.dropRole(id)), roles: listedRoles(), settings: settings()}),
    'GET /api/projects/:id/search': ({id, url}) => hub.searchCode(id, url.searchParams.get('q')),
    'GET /api/update': () => hub.updateView(), 'POST /api/update/check': () => hub.updateCheck(), 'POST /api/update': () => hub.updateNow(), 'POST /api/update/soon': () => hub.updateSoon(),
    'GET /api/tray': () => ({on: hub.config.tray, can: Boolean(hub.tray)}), 'POST /api/tray': async ({body}) => { hub.config.tray = body.on === true; await hub.store.saveConfig(); hub.tray?.set(hub.config.tray); return {on: hub.config.tray, can: Boolean(hub.tray)}; },
    'GET /api/partner': () => hub.partnerView() ?? {}, 'POST /api/partner/wecken': () => hub.partnerWake(), 'POST /api/partner/code': () => hub.partnerCode(), 'POST /api/partner/koppeln': ({body}) => hub.partnerJoin(body), 'PUT /api/partner': ({body}) => hub.partnerSet(body), 'DELETE /api/partner': () => hub.partnerDrop(),
    'POST /api/partner/pause': async ({body}) => { await hub.partnerCall('pause', {an: body.an !== false}); await hub.watchPartner(true); }, 'POST /api/partner/stopp': async () => { const r = await hub.partnerCall('stopp', {}); await hub.watchPartner(true); return r; },
    'POST /api/pause': ({body}) => hub.pauseAll(Boolean(body.paused)),
    'POST /api/engines/refresh': () => hub.refreshEngines(),
    'POST /api/telegram/test': async () => { if (!await telegram.send('RED Loop ist verbunden.')) throw fail(400, 'Nachricht konnte nicht gesendet werden. Schlüssel und Chat-Nummer prüfen'); },
    'GET /api/repos/find': async () => ({found: (await findRepos()).filter(f => !hub.state.projects.some(p => p.path === f))}),
    'POST /api/projects': ({body}) => { if (typeof body.path !== 'string' || !path.isAbsolute(body.path)) throw fail(400, `Bitte den ganzen Pfad angeben, zum Beispiel ${isWin ? 'C:\\Users\\name\\Developer\\Redion' : '/Users/name/Developer/Redion'}`); return hub.addProject(body); },
    'PUT /api/projects/:id': ({id, body}) => hub.updateProject(id, body),
    'DELETE /api/projects/:id': ({id}) => hub.binned('project', id, () => hub.removeProject(id)),
    'GET /api/projects/:id/status': ({id}) => repoStatus(hub.project(id).path),
    'GET /api/projects/:id/files': ({id, url}) => browse(hub.project(id).path, url.searchParams.get('path') ?? ''),
    'POST /api/projects/:id/issues': async ({id}) => ({added: await hub.importIssues(id)}),
    'POST /api/tasks': async ({body, guest}) => { if (KINDS[body.kind]?.hidden) throw fail(400, 'Unbekannte Art'); if (body.where === 'partner' || (body.where === 'auto' && await hub.partnerBetter(body.project) && !body.images?.length && !body.compare)) return hub.partnerSend(body); const t = await hub.order(body); if (guest) { t.from = body.from; await hub.protocol('Auftrag aus dem Team', t); await hub.changed(); } return {id: t.id}; },
    'GET /api/tasks/find': async ({url, guest}) => { const q = url.searchParams.get('q'), hits = hub.findTasks(q); return {hits: guest ? hits : [...hits, ...await hub.findTalks(q, hits.map(x => x.id))].slice(0, 60)}; },
    'GET /api/suche': async ({url}) => ({hits: await hub.findAll(url.searchParams.get('q'))}),
    'GET /api/weg': ({url}) => hub.since(url.searchParams.get('seit')),
    'POST /api/gemeint': ({body}) => hub.meantFor(body.text, body.project),
    'GET /api/tasks/wichtig': () => ({list: hub.ranked()}),
    'POST /api/tasks/:id/ausprobieren': ({id, body}) => body.on === false ? hub.tryEnd(id) : hub.tryOut(id),
    'GET /api/tasks/archive': ({url}) => hub.archiveList(Math.max(0, Number(url.searchParams.get('page')) || 0)),
    'POST /api/tasks/archive': ({body}) => hub.archive(body.ids, body.on !== false),
    'POST /api/tasks/reorder': ({body}) => hub.reorder(body.ids),
    'POST /api/tasks/approve': ({body, host, origin}) => { const items = (Array.isArray(body.items) ? body.items : []).slice(0, 50).map(x => ({id: String(x.id), commit: String(x.commit)})); if (!items.length) throw fail(400, 'Nichts ausgewählt'); confirmed(manyKey(items), body.proof, {host, origin}); return hub.approveMany(items); },
    'POST /api/tasks/:id/arrange': ({id, body}) => hub.arrange(id, body),
    'POST /api/own-templates': ({body}) => hub.saveOwn(body),
    'DELETE /api/own-templates/:id': ({id}) => hub.binned('own', id, () => hub.removeOwn(id)),
    'POST /api/tasks/:id/lesson': ({id}) => hub.teach(id),
    'POST /api/tasks/:id/lesson/done': ({id, body}) => hub.lessonDone(id, body.right),
    'POST /api/new-app': ({body}) => hub.newApp(body),
    'GET /api/market': () => hub.market(),
    'POST /api/market': ({body}) => hub.marketAdd(body),
    'GET /api/extensions': () => hub.extensions(),
    'POST /api/extensions': ({body}) => hub.extensionSet(body),
    'POST /api/extensions/run': async ({body}) => ({id: (await hub.extensionRun(body)).id}),
    'GET /api/game': () => ({game: hub.gameView(), scores: hub.state.games ?? {}}),
    'POST /api/game': ({body}) => hub.gameStart(body),
    'POST /api/game/play': ({body}) => hub.gamePlay(body),
    'POST /api/tasks/:id/explain': ({id}) => hub.explain(id),
    'POST /api/tasks/:id/zweite': ({id}) => hub.secondLook(id),
    'POST /api/tasks/:id/kurz': ({id}) => hub.shortTalk(id),
    'POST /api/tasks/:id/replies': ({id}) => hub.sendReplies(id),
    'POST /api/tasks/:id/labels': ({id}) => hub.setLabels(id),
    'POST /api/compare-prompts': ({body}) => hub.comparePrompts(body),
    'PUT /api/models': async ({body}) => ({models: await hub.setModel(String(body.role), body.model)}),
    'GET /api/docs': () => hub.docList(),
    'POST /api/docs/remove': ({body}) => hub.removeDoc(String(body.name)),
    'GET /api/projects/:id/note': ({id}) => hub.projectGrade(id),
    'POST /api/heute/zurueck': ({body}) => hub.undoDay(body.ids),
    'GET /api/projects/:id/quality': ({id}) => hub.codeCheck(id),
    'GET /api/projects/:id/pulls': ({id}) => hub.pulls(id),
    'POST /api/projects/:id/pulls': async ({id, body}) => ({id: (await hub.pullTask(id, body.nr, body.what)).id}),
    'GET /api/projects/:id/release': ({id}) => hub.releasePlan(id),
    'POST /api/projects/:id/release': ({id, body}) => hub.draftRelease(id, body),
    'GET /api/projects/:id/branches': ({id}) => hub.oldBranches(id),
    'POST /api/projects/:id/branches': ({id, body}) => hub.dropBranches(id, body.list),
    'GET /api/calendar': ({url}) => hub.calendar(url.searchParams.get('month')),
    'GET /api/insight': ({url}) => hub.insight([7, 30, 90].includes(Number(url.searchParams.get('days'))) ? Number(url.searchParams.get('days')) : 30),
    'PUT /api/insight': ({body}) => hub.saveInsight(body),
    'GET /api/projects/:id/city': ({id, url}) => hub.city(id, url.searchParams.has('at') ? Number(url.searchParams.get('at')) : null),
    'GET /api/clutter': () => hub.clutterView(),
    'POST /api/clutter': () => hub.tidy(),
    'GET /api/report': async () => ({text: await hub.problemReport(VERSION)}),
    'GET /api/gespraeche': () => hub.talks(),
    'GET /api/heute': ({url}) => hub.day(url.searchParams.get('t')),
    'POST /api/erinnerungen': ({body}) => hub.addReminder(body),
    'DELETE /api/erinnerungen/:id': ({id}) => hub.binned('reminder', id, () => hub.dropReminder(id)),
    'GET /api/selbsttest': () => hub.state.selfTest ?? {},
    'POST /api/selbsttest': () => hub.selfTest(),
    'GET /api/echttest': () => hub.state.trial ?? {},
    'POST /api/echttest': () => hub.trialRun({telegram: telegram.ready() && (() => telegram.send('Test von RED Loop: Telegram geht.')), phone: phone.list().length > 0 && (() => phone.send('Test von RED Loop\nMitteilungen gehen.'))}),
    'GET /api/shift/report': () => hub.shiftResult() ?? {},
    'POST /api/tasks/:id/sagen': ({id, body}) => hub.tell(id, body.text, body.now === true, body.images ?? []),
    'POST /api/tasks/:id/stern': ({id, body}) => hub.star(id, String(body.run), body.on === true),
    'POST /api/tasks/:id/gefaellt': ({id, body}) => hub.likeShift(id, body.how ?? null),
    'POST /api/shift/plan': ({body}) => hub.planShift(body.off ? null : body),
    'GET /api/tasks/:id/gespraech': ({id}) => hub.talk(id),
    'GET /api/familie': () => hub.family(),
    'POST /api/familie/start': ({body}) => body.on === false ? hub.appStop(body.id) : hub.appStart(body.id),
    'POST /api/familie/pruefen': async () => { if (hub.state.weekRun) throw fail(400, 'Die Tests laufen schon'); const ids = await hub.weekStart({force: true}); if (!ids.length) throw fail(400, 'Noch kein Projekt mit Testbefehl'); hub.state.weekRun = {at: hub.now().getTime(), ids}; await hub.changed(); return {n: ids.length}; },
    'PUT /api/familie/design': ({body}) => hub.saveLook(body),
    'POST /api/familie/angleichen': ({body}) => hub.lookTask(body.id),
    'POST /api/familie/tests': ({body}) => hub.repairTests(body.id),
    'POST /api/familie/atlas': () => hub.atlasAllow(),
    'POST /api/familie/doku/erlauben': () => hub.dokuAllow(),
    'POST /api/familie/doku/plan': ({body}) => hub.dokuPlan(body),
    'POST /api/familie/doku': ({body}) => hub.dokuStart(body, {night: body.night === true, start: body.start ?? null}),
    'GET /api/tasks/:id/spur': ({id}) => hub.trail(id),
    'POST /api/tasks/:id/harmlos': ({id, body}) => hub.trickFine(id, String(body.file)),
    'GET /api/projects/:id/koennen': ({id}) => hub.abilities(id),
    'POST /api/tasks/:id/entwurf': ({id, body}) => hub.fromMock(id, {text: body.text, build: body.build === true}),
    'POST /api/tasks/:id/teile': ({id, body}) => hub.keepParts(id, {commit: body.commit, drop: body.drop}),
    'POST /api/tasks/:id/aufraeumen': ({id, body}) => hub.tidyTask(id, body.what),
    'GET /api/tasks/:id': async ({id}) => {
      const task = hub.task(id), {worktree, before, photos, diffs, ...rest} = task, names = list => (list ?? []).map(x => x.name);
      const diff = worktree && task.base ? await diffOf(worktree, task.base).catch(() => '') : '';
      const drafts = task.jobs && task.kind === 'local' ? await Promise.all([...new Set(task.jobs.map(j => j.file))].map(async file => ({file, text: ((await hub.drafts(task).draft(file)) ?? '').slice(0, 40_000)}))) : [];
      return {...rest, canTry: task.status === 'freigabe' && Boolean(worktree) && Boolean(hub.project(task.project).serve || await staticFolder(worktree)), trying: hub.tries?.get(id)?.url ?? null, plain: plainError(task.error), second: task.second?.commit === task.commit ? task.second : null, drafts, photo: Boolean(task.photo), shots: {vorher: names(before), nachher: photos ? names(photos) : task.photo ? [''] : [], anders: (diffs ?? []).map(({file, ...d}) => d)}, testLine: testLine(task), diff: diff.slice(0, 400_000), diffCut: diff.length > 400_000};
    },
    'POST /api/tasks/:id/stop': ({id}) => hub.stop(id),
    'POST /api/tasks/:id/resume': ({id}) => hub.resume(id),
    'POST /api/tasks/:id/change': ({id, body}) => hub.change(id, body.text, body.remember === true),
    'POST /api/tasks/:id/accept': ({id, body}) => hub.acceptGoal(id, body.items, {pace: body.pace}),
    'POST /api/tasks/:id/testflight': ({id, body, host, origin}) => { confirmed(`testflight:${id}`, body.proof, {host, origin}); return hub.release(id); },
    'POST /api/tasks/:id/pr': async ({id, body, host, origin}) => { confirmed(`pr:${id}`, body.proof, {host, origin}); return {url: await hub.pullRequest(id)}; },
    'POST /api/tasks/:id/approve': ({id, body, host, origin}) => { confirmed(`frei:${id}:${body.commit}`, body.proof, {host, origin}); return hub.approve(id, body.commit, {force: body.force === true}); },
    'POST /api/tasks/:id/discard': ({id, body}) => hub.discard(id, {why: String(body.why ?? '').slice(0, 1000), remember: body.remember === true}),
    'POST /api/tasks/:id/answer': ({id, body}) => hub.answer(id, body.text),
    'POST /api/tasks/:id/whole': ({id}) => hub.whole(id),
    'POST /api/tasks/:id/undo': ({id}) => hub.undo(id),
    'POST /api/tasks/:id/rate': ({id, body}) => hub.helped(id, body.good === true),
    'POST /api/tasks/:id/skill': ({id}) => hub.draftSkill(id),
    'POST /api/projects/:id/lesson': ({id, body}) => hub.dropLesson(id, body.id, body.keep === true),
    'DELETE /api/tasks/:id': ({id}) => hub.discard(id),
  };
  const match = (method, pathname) => {
    const parts = pathname.split('/');
    if (parts.length > 3 && /^(own_)?[0-9a-f]{8,10}$/.test(parts[3])) { const id = parts[3]; parts[3] = ':id'; return [routes[`${method} ${parts.join('/')}`], id]; }
    return [routes[`${method} ${pathname}`], null];
  };
  async function readBody(request, most = 1_000_000) {
    let text = ''; request.setEncoding('utf8');
    for await (const chunk of request) { text += chunk; if (text.length > most) throw fail(413, 'Anfrage zu gross'); }
    let body; try { body = text ? JSON.parse(text) : {}; } catch { throw fail(400, 'Ungültige Anfrage'); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw fail(400, 'Ungültige Anfrage');
    return body;
  }

  const server = http.createServer(async (request, response) => {
    const send = async (status, body, type = 'application/json', extra = {}) => {
      let data = type === 'application/json' ? JSON.stringify(body ?? {}) : body; const head = {...HEADERS, 'content-type': type.startsWith('image/png') ? type : `${type}; charset=utf-8`, ...extra};
      if (data?.length > 2000 && !type.startsWith('image/png') && /\bgzip\b/.test(request.headers['accept-encoding'] ?? '')) { data = await gzip(data); head['content-encoding'] = 'gzip'; head.vary = 'accept-encoding'; } // über Funk spürbar
      response.writeHead(status, head); response.end(data);
    };
    try {
      // Schutz gegen fremde Webseiten: Host und Herkunft müssen stimmen (DNS-Rebinding, CSRF).
      const host = request.headers.host ?? '', actual = port || server.address().port;
      if (![`127.0.0.1:${actual}`, `localhost:${actual}`, ...(config.remoteHost ? [config.remoteHost.toLowerCase()] : []), ...(hub.awayHost() ? [hub.awayHost()] : [])].includes(host.toLowerCase())) throw fail(421, 'Unbekannte Adresse');
      const far = host.toLowerCase() === hub.awayHost();
      const url = new URL(request.url, 'http://hub'), {method} = request; if (far && /^\/(?:mcp|partner|kurz)(?:\/|$)/.test(url.pathname)) throw fail(404, 'Nicht gefunden');
      if (!['GET', 'HEAD'].includes(method) && url.pathname !== '/mcp' && !url.pathname.startsWith('/kurz/') && !url.pathname.startsWith('/partner/')) {
        const origin = request.headers.origin;
        if (!origin || !URL.canParse(origin) || new URL(origin).host.toLowerCase() !== host.toLowerCase()) throw fail(403, 'Fremde Herkunft');
      }
      if (method === 'GET' && ASSETS[url.pathname]) { const [file, type] = ASSETS[url.pathname]; const data = await readFile(path.join(UI, file)), tag = `"${createHash('sha1').update(data).digest('hex').slice(0, 16)}"`, keep = {etag: tag, 'cache-control': 'no-cache'}; if (request.headers['if-none-match'] === tag) { response.writeHead(304, {...HEADERS, ...keep}); return response.end(); } return send(200, data, type, keep); }
      const cookie = request.headers.cookie?.match(/(?:^|;\s*)red_loop=([0-9a-f]+)/)?.[1] ?? '';
      if (method === 'POST' && url.pathname === '/api/login') {
        const by = device(request.headers['user-agent'] ?? ''), body = await readBody(request), known = devices.find(cookie); let fresh = null;
        if (body.guest) { if (known?.role === 'voll') throw fail(400, 'Dieses Gerät ist schon angemeldet'); fresh = devices.redeem(body.guest); if (!fresh) { hub.protocol('Ungültige Einladung', null, {by}); throw fail(401, 'Diese Einladung gilt nicht mehr'); } }
        // Von aussen zählt nur der Code vom QR-Bild, nie der Zugangsschlüssel.
        else if (far) { if (!hub.awayPair(body.pair ?? '')) { if (Date.now() - warned > 60_000) { warned = Date.now(); hub.protocol('Falscher Code von unterwegs', null, {by}); } throw fail(401, 'Dieser Code gilt nicht mehr. Hol am Rechner einen neuen'); } if (known?.role !== 'voll') { fresh = devices.add({name: `${by}, unterwegs`}); fresh.device.far = true; hub.notify(`Neues Gerät von unterwegs verbunden: ${by}`, {loud: true}); } }
        else if (!same(body.token ?? '', config.token)) { hub.protocol('Anmeldung mit falschem Schlüssel', null, {by}); throw fail(401, 'Falscher Zugangsschlüssel'); } if (!body.guest && known?.role === 'voll') return send(200, {}); if (!fresh) { const others = config.devices.length > 0; fresh = devices.add({name: by}); if (others && !/^(127\.0\.0\.1|localhost):/i.test(host)) hub.notify(`Neues Gerät angemeldet: ${by}. Warst du das nicht, entferne es unter Einstellungen, Sicherheit.`, {loud: true})?.catch?.(() => {}); } if (far) fresh.device.far = true; await hub.store.saveConfig(); hub.protocol('Angemeldet', null, {by: fresh.device.name});
        const secure = far || host.toLowerCase() === config.remoteHost?.toLowerCase() ? '; Secure' : '';
        return send(200, {}, 'application/json', {'set-cookie': `red_loop=${fresh.cookie}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000${secure}`});
      }
      if (url.pathname === '/mcp') {
        // Eigener Schlüssel, nie das Cookie: eine Webseite im Browser kommt hier nicht herein.
        if (request.headers.origin || !config.mcp.enabled || !config.mcp.token || !same(request.headers.authorization ?? '', `Bearer ${config.mcp.token}`)) throw fail(401, 'Kein Zugang');
        if (method !== 'POST') throw fail(405, 'Nur POST');
        const answer = await answerMcp(hub, await readBody(request)); if (answer) return send(200, answer); response.writeHead(202, HEADERS); return response.end();
      }
      if (url.pathname.startsWith('/partner/')) return await actor.run({by: config.partner?.name ?? 'Zweiter Rechner'}, () => answerPartner(hub, {method, url, request, response, readBody, send, same, headers: HEADERS}));
      if (url.pathname.startsWith('/kurz/')) {
        // Eigener Schlüssel, nie das Cookie. Fremde Webseiten schicken immer eine Herkunft mit und bleiben draussen.
        const auth = request.headers.authorization ?? '', icon = Boolean(hub.tray) && same(auth, `Bearer ${hub.tray.key}`), mac = Boolean(hub.localKey) && same(auth, `Bearer ${hub.localKey}`);
        if (request.headers.origin || (!icon && !mac && (!config.shortcutKey || !same(auth, `Bearer ${config.shortcutKey}`)))) throw fail(401, 'Der Schlüssel stimmt nicht');
        const what = `${method} ${url.pathname.slice(6)}`; if (what === 'GET status') return send(200, icon ? brief(hub) : stand(hub));
        if (mac && !['POST auftrag', 'POST pause', 'POST stopp'].includes(what)) throw fail(404, 'Nicht gefunden');
        if (!icon && what === 'GET auftrag') return send(200, await detail(hub, url.searchParams.get('id') ?? ''));
        if (!icon && ['POST freigeben', 'POST aendern', 'POST antworten', 'POST anhalten', 'POST verwerfen'].includes(what)) { const body = await readBody(request); return send(200, await actor.run({by: 'Handy-App', device: 'handy'}, () => decide(hub, what.slice(5), body))); }
        if (icon && what === 'POST beenden') { send(200, {}); setTimeout(() => hub.quit?.(), 100); return; }
        if (!icon && what === 'POST auftrag') { const body = await readBody(request); return send(200, await actor.run({by: mac ? 'Mac-App' : 'Kurzbefehl'}, () => order(hub, body, mac ? 'mac' : 'kurzbefehl'))); }
        if (what === 'POST pause') { const {an} = await readBody(request); await actor.run({by: icon ? 'Symbol' : 'Kurzbefehl'}, () => hub.pauseAll(an !== false)); return send(200, {text: an !== false ? 'Pause nach dem laufenden Schritt.' : 'Es geht weiter.'}); }
        if (what === 'POST stopp') { const {stopped} = await actor.run({by: icon ? 'Symbol' : 'Kurzbefehl'}, () => hub.stopAll()); return send(200, {text: stopped ? `Gestoppt. ${stopped === 1 ? 'Ein Auftrag wurde' : `${stopped} Aufträge wurden`} angehalten.` : 'Es lief nichts. Alles ist pausiert.'}); }
        if (!icon && what === 'POST bild') {
          // Das iPhone schickt das Bild so, wie es ist. Text und Projekt stehen in der Adresse.
          const chunks = []; let size = 0; for await (const c of request) { size += c.length; if (size > 10 * 2 ** 20) throw fail(413, 'Bilder dürfen höchstens 10 MB gross sein'); chunks.push(c); }
          const q = url.searchParams, {name} = await hub.addUpload(Buffer.concat(chunks)); return send(200, await actor.run({by: 'Geteiltes Bild'}, () => order(hub, {text: q.get('text')?.trim() || 'Schau dir das Bildschirmfoto an. Finde heraus, was darauf falsch oder unschön ist, und behebe es.', projekt: q.get('projekt') ?? '', art: q.get('art') ?? 'design', nachts: q.get('nachts') === '1', bilder: [name]})));
        }
        if (!icon && what === 'POST live') { const body = await readBody(request); return send(200, body.aus ? (await live.remove(body.schein), {}) : await live.add(body)); }
        throw fail(404, 'Nicht gefunden');
      }
      const me = devices.find(cookie); if (!me) throw fail(401, 'Bitte anmelden'); const guest = me.role !== 'voll';
      if (guest && url.pathname === '/api/logout') { config.devices = config.devices.filter(d => d !== me); await hub.store.saveConfig(); return send(200, {}); }
      const mayUpload = method === 'POST' && url.pathname === '/api/uploads' && ['auftrag', 'freigeben'].includes(me.role); if (guest && !mayUpload && (method === 'GET' ? !GUEST_PATHS.test(url.pathname) : me.role === 'lesen')) throw fail(403, method === 'GET' || me.role === 'lesen' ? 'Als Gast kannst du nur ansehen' : 'Das darf hier nur der Besitzer');
      if (method === 'GET' && url.pathname === '/api/stand') {
        // Für Netze ohne Dauerverbindung. Hat sich nichts geändert, ist die Antwort winzig.
        const now = Date.now(), {engines, ...rest} = hub.snapshot(), mark = createHash('sha1').update(JSON.stringify([engines, rest])).digest('hex').slice(0, 16), since = Number(url.searchParams.get('seit')) || now; if (!system || now - polled > 2500) { polled = now; system = await measure(); }
        return send(200, {now, mark, system, logs: hub.logs.filter(l => l.at >= since && l.at < now), ...(mark === url.searchParams.get('marke') ? {} : {state: {...rest, engines}})});
      }
      if (method === 'GET' && url.pathname === '/api/events') {
        response.writeHead(200, {...HEADERS, 'content-type': 'text/event-stream'});
        const now = hub.snapshot(); if (streams.size) patch(); known = new Map(now.tasks.map(t => [t.id, JSON.stringify(t)])); response.write(`retry: 2000\nevent: state\ndata: ${JSON.stringify(now)}\n\n`);
        response.device = me.id; streams.add(response); request.on('close', () => streams.delete(response)); return;
      }
      const shot = method === 'GET' && url.pathname.match(/^\/api\/tasks\/([0-9a-f]{10})\/shot$/);
      if (shot) { const t = hub.task(shot[1]), when = url.searchParams.get('when'), list = when === 'vorher' ? t.before : when === 'anders' ? t.diffs : t.photos, photo = list?.[Number(url.searchParams.get('n') ?? 0)]?.file ?? (['vorher', 'anders'].includes(when) ? null : t.photo); if (!photo) throw fail(404, 'Kein Bild'); response.writeHead(200, {...HEADERS, 'content-type': 'image/png'}); return response.end(await readFile(photo)); }
      const seen = method === 'GET' && url.pathname.match(/^\/api\/tasks\/([0-9a-f]{10})\/bild$/);
      if (seen) { const {data, type} = await hub.talkPic(seen[1], url.searchParams.get('n') ?? '').catch(() => { throw fail(404, 'Kein Bild'); }); response.writeHead(200, {...HEADERS, 'content-type': type}); return response.end(data); }
      if (method === 'POST' && url.pathname === '/api/docs') { const parts = []; let size = 0; for await (const c of request) { size += c.length; if (size > 30_000_000) throw fail(413, 'Höchstens 30 MB pro Dokument'); parts.push(c); } return send(200, await hub.addDoc(url.searchParams.get('name'), Buffer.concat(parts))); }
      if (method === 'POST' && url.pathname === '/api/uploads') {
        const chunks = []; let size = 0; for await (const c of request) { size += c.length; if (size > 10 * 2 ** 20) throw fail(413, 'Dateien dürfen höchstens 10 MB gross sein'); chunks.push(c); }
        return send(200, await hub.addUpload(Buffer.concat(chunks), url.searchParams.get('name') ?? ''));
      }
      const upload = method === 'GET' && url.pathname.match(/^\/api\/uploads\/([\w.]+)$/);
      if (upload) { const {file, type} = await hub.upload(upload[1]); response.writeHead(200, {...HEADERS, 'content-type': type}); return response.end(await readFile(file)); }
      const image = method === 'GET' && url.pathname.match(/^\/api\/projects\/([0-9a-f]{8})\/image$/);
      if (image) { const {type, data} = await readImage(hub.project(image[1]).path, url.searchParams.get('path') ?? ''); response.writeHead(200, {...HEADERS, 'content-type': type}); return response.end(data); }
      if (method === 'GET' && url.pathname === '/api/export.csv') { const what = url.searchParams.get('was') === 'schritte' ? 'schritte' : 'auftraege'; return send(200, hub.tableOf(what), 'text/csv', {'content-disposition': `attachment; filename="red-loop-${what}.csv"`}); }
      // Der Entwurf stammt von einer KI. Er läuft ohne Netz und ohne Zugriff auf RED Loop.
      const mock = method === 'GET' && url.pathname.match(/^\/api\/tasks\/([0-9a-f]{10})\/entwurf$/); if (mock) { const html = await readFile(hub.mockFile(mock[1])); response.writeHead(200, {...HEADERS, 'content-security-policy': MOCK_CSP, 'content-type': 'text/html; charset=utf-8'}); return response.end(html); }
      const made = method === 'GET' && url.pathname.match(/^\/api\/tasks\/([0-9a-f]{10})\/file$/);
      if (made) {
        const item = hub.task(made[1]).files?.[Number(url.searchParams.get('n'))]; if (!item) throw fail(404, 'Keine Datei'); const file = path.join(hub.store.home, 'ergebnisse', made[1], path.basename(item.name)), {size} = await stat(file), type = MEDIA[path.extname(file).slice(1).toLowerCase()] ?? 'application/octet-stream';
        const range = request.headers.range?.match(/^bytes=(\d*)-(\d*)$/); let from = 0, to = size - 1; if (range && (range[1] || range[2])) { if (range[1]) { from = +range[1]; if (range[2]) to = Math.min(to, +range[2]); } else from = Math.max(0, size - +range[2]); if (from > to) { response.writeHead(416, {...HEADERS, 'content-range': `bytes */${size}`}); return response.end(); } }
        response.writeHead(range ? 206 : 200, {...HEADERS, 'content-type': type, 'content-length': to - from + 1, 'accept-ranges': 'bytes', ...(range ? {'content-range': `bytes ${from}-${to}/${size}`} : {}), ...(url.searchParams.has('laden') || type === 'application/octet-stream' ? {'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(item.name)}`} : {})});
        return createReadStream(file, {start: from, end: to}).on('error', () => response.destroy()).pipe(response);
      }
      const [route, id] = match(method, url.pathname);
      if (!route) throw fail(404, 'Nicht gefunden');
      let body = ['POST', 'PUT'].includes(method) ? await readBody(request, /market$|board$|templates$|crashes$/.test(url.pathname) ? 6_000_000 : undefined) : {}; if (guest && method !== 'GET') { body = teamBody({role: me.role, method, path: url.pathname, body, me, task: id => hub.task(id)}); if (!body) throw fail(403, 'Das darf hier nur der Besitzer'); }
      send(200, await actor.run({by: me.name, device: me.id}, () => route({id, url, body, host, origin: request.headers.origin, guest, me})));
    } catch (error) { if (!response.headersSent) send(error.status ?? 400, {error: error.message, ...(error.secrets ? {secrets: error.secrets} : {})}); else response.destroy(); }
  });
  server.on('close', () => { hub.awayClose(); clearInterval(meter); clearTimeout(pending); for (const s of streams) s.end(); });
  return server;
}

async function main() {
  const port = Number(process.env.RED_LOOP_PORT || 7878), home = process.env.RED_LOOP_HOME || path.join(homedir(), '.red-loop');
  // Nach einem Update schreibt der alte Prozess noch seinen Stand. Erst danach lesen.
  if (process.env.RED_LOOP_AGAIN) for (let i = 0; i < 60 && await new Promise(yes => { const probe = createProbe().once('error', () => yes(true)).once('listening', () => probe.close(() => yes(false))); probe.listen(port, '127.0.0.1'); }); i++) await new Promise(r => setTimeout(r, 500));
  const store = await openStore(home), hub = new Hub(store);
  if (process.env.RED_LOOP_PROBE) { const s = createServer({hub, telegram: {ready: () => false, restart() {}}, port: 0}); await new Promise((yes, no) => { s.once('error', no); s.listen(0, '127.0.0.1', yes); }); const r = await fetch(`http://127.0.0.1:${s.address().port}/`); console.log(r.ok ? 'RED Loop ist bereit' : 'Kein Dashboard'); process.exit(r.ok ? 0 : 1); }
  // Die Mac-App holt sich so den Link für ihr Fenster. Gestartet wird dabei nichts.
  if (process.env.RED_LOOP_LINK) { console.log(`http://127.0.0.1:${port}/#token=${store.config.token}`); process.exit(0); }
  await rm(path.join(home, 'mcp'), {recursive: true, force: true}); // Reste nach einem Absturz: darin stehen Schlüssel von Apps
  const telegram = createTelegram({config: store.config, api: process.env.RED_LOOP_TELEGRAM_API, log: (level, text) => hub.log(level, text), onApprove: (id, commit) => { if (store.config.passkeys.length) throw new Error(`Freigaben gehen nur im Dashboard, mit ${BIO}`); return actor.run({by: 'Telegram'}, () => hub.approve(id, commit)); }, onCommand: async text => {
    if (/^\/(?:sag|zusammen)\b/.test(text)) { const said = await actor.run({by: 'Telegram'}, () => hub.duoTelegram(text)).catch(error => error.message); if (said) return said; }
    if (text === '/pause') { await hub.pauseAll(true); return 'Pause nach dem laufenden Schritt.'; }
    if (text === '/stopp') { const {stopped} = await actor.run({by: 'Telegram'}, () => hub.stopAll()); return stopped ? `Gestoppt: ${stopped}. Alles ist pausiert.` : 'Es lief nichts. Alles ist pausiert.'; }
    if (text === '/weiter') { await hub.pauseAll(false); return 'Es geht weiter.'; }
    if (text === '/status') return hub.state.tasks.slice(-10).map(t => `${LABEL[t.status]}: ${t.title}`).join('\n') || 'Keine Aufträge.';
    return 'Befehle: /status, /pause, /weiter, /stopp, /zusammen, /sag Text';
  }, onPick: (id, i, who) => actor.run({by: 'Telegram'}, () => hub.duoPick(id, i, who))});
  hub.tellPhone = (text, buttons) => telegram.send(text, buttons ? {buttons} : {});
  const phone = new Push(store, {log: (level, text) => hub.log(level, text)});
  hub.selfUrl = `http://127.0.0.1:${port}`; hub.notify = (text, options) => hub.quietly(text, options, (text, options) => { if (store.config.desktop) notifyDesktop(text); if (store.config.push.devices.length) phone.send(text, options).catch(error => hub.log('warn', `Mitteilungen: ${error.message}`)); return telegram.send(text, options); });
  const server = createServer({hub, telegram, port});
  let tries = 0; server.on('error', async error => {
    // Nach einem Update braucht der alte Prozess noch einen Augenblick.
    if (error.code === 'EADDRINUSE' && process.env.RED_LOOP_AGAIN && tries++ < 60) { setTimeout(() => server.listen(port, '127.0.0.1'), 500); return; }
    // Läuft RED Loop schon im Hintergrund, öffnet der Doppelklick einfach das Dashboard.
    if (error.code === 'EADDRINUSE' && process.env.RED_LOOP_OPEN && await fetch(`http://127.0.0.1:${port}/api/boot`).then(async r => r.status === 401 && (await r.json()).error === 'Bitte anmelden', () => false)) { console.log('RED Loop läuft schon, das Dashboard wird geöffnet.'); await openDashboard(`http://127.0.0.1:${port}/#token=${store.config.token}`); process.exit(0); }
     console.error(error.code === 'EADDRINUSE' ? `Port ${port} ist belegt. Läuft RED Loop schon?` : error.message); process.exit(1); });
  // Nur dieser Rechner. Das iPhone kommt über einen privaten Tunnel, siehe docs/mac-hub.md.
  server.once('listening', () => {
    const ready = performance.now(), link = `http://127.0.0.1:${port}/#token=${store.config.token}`;
    if (!process.env.RED_LOOP_QUIET) console.log(`\nRED Loop läuft. Diesen Link nur selbst benutzen:\n\n  ${link}\n\nBeenden mit Ctrl+C.\n`);
    if (process.env.RED_LOOP_OPEN) openDashboard(link);
    if (isWin || process.platform === 'darwin') { hub.tray = createTray(`http://127.0.0.1:${port}`, {log: text => hub.log('warn', text)}); hub.tray.set(store.config.tray); }
    // Für die Mac-App: ein Schlüssel nur für diesen Lauf. Er darf Stand, Auftrag, Pause und Stopp.
    if (process.platform === 'darwin') { hub.localKey = randomBytes(32).toString('hex'); writeFile(path.join(home, 'lokal.json'), JSON.stringify({url: `http://127.0.0.1:${port}`, key: hub.localKey}), {mode: 0o600}).catch(error => hub.log('warn', `Mac-App: ${error.message}`)); }
    run('git', ['rev-parse', '--short', 'HEAD'], {cwd: ROOT, timeout: 5000}).then(r => { if (r.code === 0) VERSION += ` (${r.out.trim()})`; hub.noteStart(ready, VERSION); }); if (store.healed.length) hub.notify(`RED Loop hat sich repariert.\n${store.healed.join('\n')}${store.state.paused ? '\nAlles ist pausiert, schau kurz nach.' : ''}`);
    hub.config.devices = hub.config.devices.filter(d => !d.far || hub.config.away?.host); if (hub.config.away?.auto) hub.awayOpen({port}).catch(error => hub.log('warn', `Zugang von unterwegs: ${error.message}`));
    telegram.restart(); hub.skillList().catch(error => hub.log('warn', `Skills: ${error.message}`)); for (const a of hub.config.apps) hub.checkApp(a.id); hub.refreshEngines().then(() => hub.tick()); setInterval(() => hub.tick(), 5000);
    hub.updateStand(); hub.updateBoot().catch(error => hub.log('warn', `Update: ${error.message}`)); hub.autostartCheck({port}).catch(() => {}); setTimeout(() => hub.updateWatch(), 15_000); setInterval(() => hub.updateWatch(), 20 * 60_000);
    hub.pulse(); setInterval(() => hub.pulse(), 20_000); let busy = false; const clock = async () => { if (busy) return; busy = true; try { await hub.clockwork(); } catch (error) { hub.log('error', error.message); } finally { busy = false; } }; clock(); setInterval(clock, 20_000);
  });
  server.listen(port, '127.0.0.1');
  hub.leaving = () => { keepAwake(false); telegram.stop(); hub.tray?.stop(); };
  const quit = hub.quit = async () => { hub.leaving(); if (hub.localKey) await rm(path.join(home, 'lokal.json'), {force: true}).catch(() => {}); await store.saveState().catch(() => {});
    // Ohne Pause dazwischen, sonst würde der abgebrochene Schritt noch als Fehler gespeichert.
    killAll(); process.exit(0); };
  // SIGHUP kommt, wenn jemand das Fenster schliesst. Sonst liefen angefangene Programme weiter.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', ...(isWin ? ['SIGBREAK'] : [])]) process.on(signal, quit);
}
const started = process.argv[1] ? pathToFileURL(process.argv[1]).href : '';
if (isWin ? import.meta.url.toLowerCase() === started.toLowerCase() : import.meta.url === started) await main();
