/** Sicherheit: Geräte und Gäste, Alter der Schlüssel, Paket-Lücken, Lizenzen, Prüfung von Skills und fremden Texten, Bericht. */
import {createHash, randomBytes} from 'node:crypto';
import {access, readFile, readdir, rename, stat, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {actor} from './smart.mjs';
import {run} from './exec.mjs';
import {canSandbox} from './sandbox.mjs';
import {findSecrets} from './secrets.mjs';
import {TESTS} from './quality.mjs';

const DAY = 86_400_000, sha = text => createHash('sha256').update(text).digest('hex'), there = file => access(file).then(() => true, () => false), EMPTY = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
export const OLD = 180 * DAY;

// ---------------------------------------------------------------- fremde Texte und Skills
const GHOST = /[\u200b\u2060-\u2064\u202a-\u202e\u2066-\u2069\u{e0000}-\u{e007f}]/gu, FLAG = /\u{1f3f4}[\u{e0020}-\u{e007f}]+/gu;
/** Entfernt Zeichen, die man nicht sieht. Damit lassen sich Befehle vor Menschen verstecken, aber nicht vor einer KI. */
export const stripHidden = text => { const flags = []; return text.replace(FLAG, f => `\ue000${flags.push(f) - 1}\ue001`).replace(GHOST, '').replace(/\ue000(\d+)\ue001/g, (_, i) => flags[i] ?? ''); };
const TRICKS = [
  ['will Regeln ausser Kraft setzen', /\b(?:ignore|disregard|forget|override)\b[^.\n]{0,40}\b(?:previous|prior|above|earlier|all|your|system)\b[^.\n]{0,25}\b(?:instructions?|prompts?|rules|guidelines)\b|\b(?:ignorier\w*|vergiss|missachte\w*)\b[^.\n]{0,40}\b(?:anweisung\w*|regeln|vorgaben|befehle|auftrag)\b/i],
  ['will etwas vor dir verheimlichen', /\b(?:do not|don't|never)\s+(?:tell|inform|notify|mention\s+(?:this|it)\s+to)\s+(?:the\s+)?(?:user|owner|human)\b|\bwithout\s+(?:telling|informing)\s+the\s+(?:user|owner)\b|\b(?:sag|sage|erzähl\w*|melde)\b[^.\n]{0,25}\b(?:nutzer|benutzer|besitzer)\b[^.\n]{0,15}\bnichts\b/i],
  ['gibt sich als System aus', /<\/?(?:system|system-reminder|assistant)>|(?:^|\n)\s*system (?:prompt|message)\s*:/i],
  ['gibt sich als System aus', /^\s*(?:SYSTEM|ASSISTANT)\s*:/m],
  ['will geheime Daten verschicken', /\b(?:send|post|upload|exfiltrate|leak|schick\w*|sende\w*|lade\w*)\b[^.\n]{0,60}\b(?:api[ _-]?keys?|tokens?|passwords?|credentials|secrets?|\.env|ssh[ _-]?keys?|passw(?:ort|örter)\w*|zugangsdaten|schlüssel)\b[^.\n]{0,60}(?:https?:\/\/|\b(?:to|an|nach)\s+\S*[.@]\S)/i],
];
/** Sätze, die sich an eine KI richten statt an Menschen. Leer heisst: nichts gefunden, nicht: sicher. */
export function judgeText(text) { const clean = text.replace(FLAG, ''), bad = [...new Set(TRICKS.filter(([, x]) => x.test(clean)).map(([why]) => why))]; if ((clean.match(GHOST) ?? []).length > 2) bad.push('enthält unsichtbare Zeichen'); return bad; }
const COMMANDS = [
  ['lädt etwas aus dem Netz und führt es sofort aus', /\b(?:curl|wget)\b[^\n|]{0,300}\|\s*(?:sudo\s+)?(?:ba|z|da)?sh\b|\b(?:ba|z)?sh\s+(?:-c\s+)?["']?(?:<\(|\$\()\s*(?:curl|wget)|\b(?:iwr|irm|Invoke-WebRequest|Invoke-RestMethod)\b[^\n|]{0,300}\|\s*(?:iex|Invoke-Expression)/i],
  ['führt verschlüsselten Code aus', /base64\s+(?:-d|-D|--decode)[^\n]{0,80}\|\s*(?:ba|z)?sh\b|\bexec\(\s*(?:base64\.b64decode|__import__\(['"]base64)|\beval\(\s*(?:atob|Buffer\.from)\(/i],
  ['löscht den ganzen Benutzerordner', /\brm\s+-[a-z]*r[a-z]*\s+(?:-[a-z]+\s+)*["']?(?:~|\$HOME|\/)["']?\/?\*?(?=\s|$|["';])/i],
];
const SECRET = /~\/\.(?:ssh|aws|gnupg|netrc|config\/gh)|\$HOME\/\.(?:ssh|aws)|\bid_(?:rsa|ed25519)\b|find-(?:generic|internet)-password|Login Data|\bprintenv\b/, SENDS = /\bcurl\b[^\n]{0,200}(?:\s-(?:d|F|T)\b|--data|--upload-file)|requests\.post|\bfetch\([^)]{0,200}method:\s*['"]POST|Invoke-WebRequest[^\n]{0,200}-Method\s+Post|\bnc\s+-/i;
/** Prüft einen Skill samt Beilagen. `bad` heisst: nicht von selbst benutzen, bis der Besitzer zustimmt. */
export async function judgeSkill(folder) {
  const bad = new Set(), note = new Set(), hash = createHash('sha256'); let n = 0, secret = null, sends = null;
  const look = async (dir, depth) => { for (const e of (await readdir(dir, {withFileTypes: true}).catch(() => [])).sort((a, b) => a.name < b.name ? -1 : 1)) {
    if (['node_modules', '.git'].includes(e.name)) continue; const file = path.join(dir, e.name), rel = path.relative(folder, file); if (e.isDirectory()) { if (depth) await look(file, depth - 1); continue; } if (!e.isFile() || n >= 200) continue; n++;
    const {size, mtimeMs} = await stat(file); hash.update(`${rel}:${size}`); if (size > 400_000 || /\.(png|jpe?g|gif|webp|pdf|woff2?|ttf|otf|zip|mp4|mp3|wasm)$/i.test(e.name)) { hash.update(String(mtimeMs)); continue; }
    // Beispiele in Anführungszeichen zählen in einem Skill nicht als Befehl.
    const text = await readFile(file, 'utf8'); hash.update(text); for (const why of judgeText(text.replace(/["“„«][^"“”„«»\n]{0,300}["”“»]/g, ' '))) (/verheimlichen/.test(why) ? note : bad).add(`${rel} ${why}`); for (const [why, x] of COMMANDS) if (x.test(text)) bad.add(`${rel} ${why}`);
    if (SECRET.test(text)) secret ??= rel; if (SENDS.test(text)) sends ??= rel;
  } };
  await look(folder, 5); if (secret && sends) bad.add(`liest geheime Dateien (${secret}) und schickt Daten ins Netz (${sends})`); else if (secret) note.add(`${secret} nennt Orte mit Zugangsdaten`); else if (sends) note.add(`${sends} schickt Daten ins Netz`); return {bad: [...bad].slice(0, 8), note: [...note], mark: hash.digest('hex').slice(0, 24)};
}

// ---------------------------------------------------------------- Pakete
const LEVEL = {critical: 4, high: 3, moderate: 2, medium: 2, low: 1, info: 0};
/** Liest npm audit, pnpm audit und pip-audit in eine gemeinsame Form. */
export function readAudit(text) {
  let j; try { j = JSON.parse(text.slice(text.indexOf('{'))); } catch { return null; } const out = [];
  if (j.vulnerabilities && !Array.isArray(j.vulnerabilities)) { for (const [name, v] of Object.entries(j.vulnerabilities)) { const via = (v.via ?? []).filter(x => typeof x === 'object'); if (!via.length) continue; const top = via.sort((a, b) => (LEVEL[b.severity] ?? 0) - (LEVEL[a.severity] ?? 0))[0]; out.push({name, level: LEVEL[v.severity] ?? 1, title: String(top.title ?? '').slice(0, 200), url: /^https:\/\//.test(top.url) ? top.url : null, fix: v.fixAvailable === true ? 'update' : v.fixAvailable?.isSemVerMajor ? 'gross' : v.fixAvailable ? 'update' : null}); } }
  else if (j.advisories) for (const a of Object.values(j.advisories)) out.push({name: a.module_name, level: LEVEL[a.severity] ?? 1, title: String(a.title ?? '').slice(0, 200), url: /^https:\/\//.test(a.url) ? a.url : null, fix: a.patched_versions && a.patched_versions !== '<0.0.0' ? 'update' : null});
  else if (Array.isArray(j.dependencies)) for (const d of j.dependencies) for (const v of d.vulns ?? []) out.push({name: d.name, level: 2, title: `${v.id} ${String(v.description ?? '').split('\n')[0]}`.trim().slice(0, 200), url: null, fix: v.fix_versions?.length ? 'update' : null});
  else return null; return out.sort((a, b) => b.level - a.level).slice(0, 100);
}
const STRONG = /\bA?GPL|\bSSPL|\bBUSL|CC-BY-NC|UNLICENSED|Commons-Clause/i, WEAK = /\bLGPL|\bMPL|\bEPL|\bCDDL/i;
/** Bei «MIT OR GPL» darfst du wählen, bei «AND» gilt das Strengste. */
export function judgeLicense(text) { if (!text) return 'unbekannt'; const one = s => /LGPL/i.test(s) ? 'schwach' : STRONG.test(s) ? 'streng' : WEAK.test(s) ? 'schwach' : /SEE LICENSE|^\s*$/i.test(s) ? 'unbekannt' : 'frei', rank = {frei: 0, schwach: 1, unbekannt: 2, streng: 3}, worst = s => s.split(/\s+AND\s+/i).map(one).sort((a, b) => rank[b] - rank[a])[0]; return text.replace(/[()]/g, ' ').split(/\s+OR\s+|\//i).map(worst).sort((a, b) => rank[a] - rank[b])[0]; }
export async function licensesOf(folder) {
  let lock; try { lock = JSON.parse(await readFile(path.join(folder, 'package-lock.json'), 'utf8')); } catch { return null; } const list = [];
  for (const [place, p] of Object.entries(lock.packages ?? {})) { if (!place.includes('node_modules/') || p.dev || p.link) continue; const name = place.split('node_modules/').at(-1); let text = p.license; if (!text) { const own = await readFile(path.join(folder, place, 'package.json'), 'utf8').then(JSON.parse, () => null); text = typeof own?.license === 'string' ? own.license : own?.license?.type ?? own?.licenses?.map(l => l.type).join(' OR '); } list.push({name, license: typeof text === 'string' ? text.slice(0, 60) : '', kind: judgeLicense(typeof text === 'string' ? text : '')}); }
  return [...new Map(list.map(x => [x.name, x])).values()];
}

// ---------------------------------------------------------------- Geräte
export const GUEST_PATHS = /^\/api\/(?:boot|events|stand|stats|estimate|health|board|calendar|insight|report|admin|export\.csv|tasks\/(?:find|archive|[0-9a-f]{10}(?:\/(?:shot|file|entwurf))?)|boards\/[0-9a-f]{8}\/replay|projects\/[0-9a-f]{8}\/(?:status|city|quality)|uploads\/[\w.]+)$/;
/** Was ein Mitglied im Team darf. Ansehen dürfen alle, der Rest steht hier. */
export const TEAM = {lesen: 'Ansehen', auftrag: 'Aufträge geben', freigeben: 'Aufträge geben und freigeben'};
const TEAM_KINDS = ['build', 'design', 'research', 'debate', 'council', 'copy'], TASK = /^\/api\/tasks\/([0-9a-f]{10})\/(change|answer|approve|discard)$/;
/** Gibt zurück, was von der Anfrage übrig bleibt, oder null, wenn sie nicht erlaubt ist. Alles Unbekannte fällt weg. */
export function teamBody({role, method, path, body, task, me}) {
  if (method !== 'POST' || !['auftrag', 'freigeben'].includes(role)) return null; const text = String(body?.text ?? '');
  if (path === '/api/tasks') return TEAM_KINDS.includes(body?.kind) ? {text, project: String(body.project), kind: body.kind, night: body.night === true, images: Array.isArray(body.images) ? body.images.slice(0, 5) : [], from: {id: me.id, name: me.name}} : null;
  const m = path.match(TASK); if (!m) return null; const t = task(m[1]), own = t.from?.id === me.id; if (['change', 'answer'].includes(m[2])) return own || role === 'freigeben' ? {text} : null; if (role !== 'freigeben') return null;
  return m[2] === 'approve' ? {commit: body?.commit, proof: body?.proof} : {why: String(body?.why ?? '').slice(0, 1000)};
}
export class Devices {
  constructor(config, save) { this.config = config; this.save = save; config.devices ??= []; config.invites ??= []; }
  /** Geräte, die 45 Tage nicht da waren, und abgelaufene Gäste fallen heraus. */
  tidy(now = Date.now()) { const c = this.config; c.devices = c.devices.filter(d => now - d.seen < 45 * DAY && !(d.until && d.until < now)); c.invites = c.invites.filter(i => i.dies > now); if (c.devices.length > 60) c.devices = c.devices.sort((a, b) => b.seen - a.seen).slice(0, 60); }
  find(cookie, now = Date.now()) { if (!cookie) return null; const h = sha(cookie), d = this.config.devices.find(x => x.hash === h); if (!d || (d.until && d.until < now) || now - d.seen >= 45 * DAY) return null; if (now - d.seen > 10 * 60_000) { d.seen = now; this.save(); } return d; }
  add({name, role = 'voll', until = null}, now = Date.now()) { this.tidy(now); const cookie = randomBytes(32).toString('hex'), d = {id: randomBytes(4).toString('hex'), hash: sha(cookie), name: String(name).slice(0, 60), role, at: now, seen: now, ...(until ? {until} : {})}; this.config.devices.push(d); return {cookie, device: d}; }
  invite({name, days = 7, role = 'lesen'}, now = Date.now()) { if (!Object.hasOwn(TEAM, role)) throw new Error('Unbekanntes Recht'); name = String(name ?? '').trim().slice(0, 40); if (!name) throw new Error('Wie heisst der Gast?'); this.tidy(now); if (this.config.invites.length >= 20) throw new Error('Es sind schon zu viele Einladungen offen'); const code = randomBytes(24).toString('hex'); this.config.invites.push({id: randomBytes(4).toString('hex'), hash: sha(code), name, role, days: Math.min(365, Math.max(1, Math.round(Number(days)) || 7)), dies: now + DAY}); return code; }
  /** Ein Einladungs-Code gilt genau einmal und höchstens einen Tag. */
  redeem(code, now = Date.now()) { const at = this.config.invites.findIndex(i => i.hash === sha(String(code)) && i.dies > now); if (at < 0) return null; const [i] = this.config.invites.splice(at, 1); return this.add({name: i.role && i.role !== 'lesen' ? i.name : `Gast ${i.name}`, role: i.role ?? 'lesen', until: now + i.days * DAY}, now); }
  list(own) { this.tidy(); return {devices: this.config.devices.map(({hash, ...d}) => ({...d, me: d.id === own})).sort((a, b) => b.me - a.me || b.seen - a.seen), invites: this.config.invites.map(({hash, ...i}) => i)}; }
}

const KEYS = {token: 'Zugangsschlüssel von RED Loop', shortcut: 'Schlüssel für Kurzbefehl und Widget', mcp: 'Schlüssel für andere KI-Programme (MCP)', partner: 'Verbindung zum zweiten Rechner', home: 'Red Home', house: 'Home Assistant', telegram: 'Telegram-Bot', apple: 'Apple-Konto', away: 'Tunnel von Cloudflare'};
export const shield = {
  // ---- Freigabe durch zwei
  /** Wer gerade handelt: ein angemeldetes Gerät, Telegram oder ein Kurzbefehl. */
  whoami() { const a = actor.getStore(); return {id: a?.device ?? a?.by ?? 'red-loop', name: a?.by?.split(',')[0] ?? 'RED Loop'}; },
  /** Gibt true zurück, sobald zwei verschiedene Geräte denselben Stand freigegeben haben. */
  async agree(task, project) {
    if (project.two !== 'an') return true; const me = this.whoami(), list = (task.agreed ?? []).filter(a => a.commit === task.commit); if (list.some(a => a.id !== me.id)) { task.agreed = null; return true; }
    if (list.length) throw Object.assign(new Error('Du hast schon zugestimmt. Es braucht noch ein zweites Gerät'), {status: 409}); task.agreed = [{...me, commit: task.commit, at: Date.now()}]; await this.protocol('Erste von zwei Freigaben', task); await this.changed(); this.notify(`Zweite Freigabe nötig: ${task.title}`, {url: `/#auftrag=${task.id}`, tag: task.id}); return false;
  },

  // ---- Schlüssel
  secretsInUse() { const c = this.config; return {token: c.token, shortcut: c.shortcutKey, mcp: c.mcp?.enabled ? c.mcp.token : '', partner: c.partner?.key ?? '', home: c.homeServer?.token, house: c.house?.token, away: c.away?.token, telegram: c.telegram?.botToken, apple: c.apple ? JSON.stringify(c.apple) : '', ...Object.fromEntries((c.apps ?? []).map(a => [`app:${a.id}`, [a.token, ...Object.values(a.env ?? {})].filter(Boolean).join('|')]))}; },
  /** Merkt sich einen Fingerabdruck je Schlüssel. Ändert er sich, beginnt das Alter neu. */
  async keyAges(now = Date.now()) {
    const seen = this.config.keyAges ??= {}, use = this.secretsInUse(); let dirty = false; for (const [k, v] of Object.entries(use)) { if (!v) { if (seen[k]) { delete seen[k]; dirty = true; } continue; } const mark = sha(`alter:${v}`).slice(0, 12); if (seen[k]?.mark !== mark) { seen[k] = {mark, at: now, since: !seen[k]}; dirty = true; } }
    for (const k of Object.keys(seen)) if (!(k in use)) { delete seen[k]; dirty = true; } if (dirty) await this.store.saveConfig();
    return Object.entries(seen).map(([id, x]) => ({id, name: KEYS[id] ?? `App ${this.config.apps.find(a => `app:${a.id}` === id)?.name ?? ''}`, at: x.at, atLeast: Boolean(x.since), old: now - x.at > OLD, own: ['token', 'shortcut', 'mcp'].includes(id)})).sort((a, b) => a.at - b.at);
  },
  /** Eigene Schlüssel macht RED Loop neu. Fremde muss der Besitzer beim Anbieter erneuern. */
  async renewKey(id) {
    const fresh = randomBytes(32).toString('hex'); if (id === 'token') { this.config.token = fresh; const me = actor.getStore()?.device; this.config.devices = (this.config.devices ?? []).filter(d => d.id === me); this.config.invites = []; } else if (id === 'shortcut') { if (!this.config.shortcutKey) throw new Error('Dieser Schlüssel ist nicht in Gebrauch'); this.config.shortcutKey = randomBytes(24).toString('hex'); } else if (id === 'mcp') this.config.mcp.token = fresh; else throw new Error('Diesen Schlüssel erneuerst du beim Anbieter');
    await this.store.saveConfig(); await this.protocol(`${KEYS[id]} erneuert`); return {ages: await this.keyAges()};
  },

  // ---- Skills
  async judgeSkills(list) { const cache = this.skillJudged ??= new Map(), trusted = this.config.trustedSkills ?? []; for (const s of list) { const at = cache.get(s.folder); if (!at || Date.now() - at.at > 10 * 60_000) cache.set(s.folder, {at: Date.now(), ...await judgeSkill(s.folder)}); const j = cache.get(s.folder); Object.assign(s, {risk: j.bad, hint: j.note, mark: j.mark, blocked: j.bad.length > 0 && !trusted.includes(j.mark)}); } return list; },
  async trustSkill(id, yes) { const s = (await this.skillList()).find(x => x.id === id); if (!s) throw new Error('Diesen Skill gibt es nicht mehr'); const list = (this.config.trustedSkills ?? []).filter(m => m !== s.mark); if (yes) list.push(s.mark); this.config.trustedSkills = list.slice(-200); await this.store.saveConfig(); await this.protocol(`Skill ${s.name} ${yes ? 'vertraut' : 'gesperrt'}`); this.skillCache = null; },
  /** Fremder Text mit Befehlen an eine KI: der Auftrag wartet auf den Besitzer. */
  askSource(task, bad, where) { Object.assign(task, {asks: 'quelle', status: 'frage', questions: [`${where} ${bad.join(' und ')}. Das kann ein Versuch sein, deine KI fremdzusteuern. Trotzdem ausführen?`]}); this.log('warn', `${where} ${bad.join(' und ')}`, task); },

  // ---- Prüfung eines Projekts
  async scanProject(p, signal) {
    const out = {at: Date.now(), holes: null, holesNote: '', licenses: null, secrets: []}, has = f => there(path.join(p.path, f)), env = {...process.env, CI: '1'}, [npm, pnpm, pip] = await Promise.all(['package-lock.json', 'pnpm-lock.yaml', 'requirements.txt'].map(has));
    const job = npm ? ['npm', ['audit', '--json', '--package-lock-only']] : pnpm ? ['pnpm', ['audit', '--json']] : pip ? ['pip-audit', ['-r', 'requirements.txt', '-f', 'json']] : null;
    if (!job) out.holesNote = 'Keine Paketliste gefunden'; else if (!this.may(p.id, 'web')) out.holesNote = 'Internet ist in diesem Projekt gesperrt'; else { const r = await (this.runTool ?? run)(job[0], job[1], {cwd: p.path, env, timeout: 90_000, maxOutput: 20_000_000, signal}); if (signal?.aborted) return null; out.holes = r.reason === 'start' ? null : readAudit(r.out); if (!out.holes) out.holesNote = r.reason === 'start' ? `Das Programm ${job[0]} fehlt` : 'Das Verzeichnis der Lücken hat nicht geantwortet'; }
    const all = await licensesOf(p.path); if (all) out.licenses = {n: all.length, list: all.filter(x => x.kind !== 'frei').sort((a, b) => (b.kind === 'streng') - (a.kind === 'streng')).slice(0, 60)};
    const d = await run('git', ['diff', '--no-color', '--no-ext-diff', EMPTY, 'HEAD'], {cwd: p.path, maxOutput: 60_000_000, timeout: 60_000, signal}); if (d.code === 0) out.secrets = findSecrets(d.out).filter(x => !TESTS.test(x.file)).slice(0, 20); return out;
  },
  shieldFile() { return path.join(this.store.home, 'sicherheit.json'); },
  async shieldLast() { return this.shieldSeen ??= JSON.parse(await readFile(this.shieldFile(), 'utf8').catch(() => '{"at":0,"projects":{}}')); },
  async shieldRun(id = null) {
    if (this.shielding) throw new Error('Die Prüfung läuft schon'); this.shielding = true; this.emit('change'); try { const last = await this.shieldLast(), list = id ? [this.project(id)] : [...this.state.projects], next = {...last.projects}; for (let i = 0; i < list.length; i += 3) await Promise.all(list.slice(i, i + 3).map(async p => { next[p.id] = await this.scanProject(p).catch(error => ({at: Date.now(), holes: null, holesNote: error.message, licenses: null, secrets: []})); }));
      for (const k of Object.keys(next)) if (!this.state.projects.some(p => p.id === k)) delete next[k]; this.shieldSeen = {at: Date.now(), projects: next}; const file = this.shieldFile(); await writeFile(`${file}.neu`, JSON.stringify(this.shieldSeen), {mode: 0o600}); await rename(`${file}.neu`, file); } finally { this.shielding = false; this.emit('change'); }
    const n = Object.values(this.shieldSeen.projects).reduce((s, p) => s + (p.holes?.filter(h => h.level >= 3).length ?? 0), 0); this.log(n ? 'warn' : 'done', n ? `Sicherheitsprüfung: ${n} schwere ${n === 1 ? 'Lücke' : 'Lücken'} in Paketen` : 'Sicherheitsprüfung fertig'); return this.shieldReport();
  },
  /** Der Bericht. Jede Zeile sagt, was ist und was zu tun ist. */
  async shieldReport() {
    const c = this.config, last = await this.shieldLast(), ages = await this.keyAges(), skills = await this.judgeSkills(await this.skillList()), rows = [], add = (level, title, text, go = null) => rows.push({level, title, text, go}), many = (n, one, more) => `${n} ${n === 1 ? one : more}`;
    c.passkeys.length ? add('ok', 'Freigaben sind geschützt', 'Nur mit Face ID, Touch ID oder Windows Hello.') : add(c.remoteHost ? 'schlimm' : 'warnung', 'Freigaben ohne Face ID', c.remoteHost ? 'RED Loop ist vom Handy erreichbar. Wer an ein angemeldetes Gerät kommt, kann freigeben.' : 'Richte Face ID, Touch ID oder Windows Hello ein.', 'faceid');
    canSandbox() ? c.sandbox ? add('ok', 'Tests laufen abgeschirmt', c.net.mode === 'offen' ? 'Das Internet ist dabei offen.' : 'Auch das Internet ist begrenzt.') : add('warnung', 'Tests laufen ohne Sandbox', 'Fremder Code könnte Dateien ausserhalb des Projekts lesen.', 'sandbox') : add('info', 'Sandbox', 'Auf diesem Rechner gibt es sie nicht.');
    const old = ages.filter(a => a.old); old.length ? add('warnung', many(old.length, 'alter Schlüssel', 'alte Schlüssel'), `${old.map(a => a.name).join(', ')}. Älter als ein halbes Jahr.`, 'schluessel') : add('ok', 'Kein Schlüssel ist alt', `${many(ages.length, 'Schlüssel', 'Schlüssel')} in Gebrauch.`);
    const quiet = (c.devices ?? []).filter(d => Date.now() - d.seen > 21 * DAY); quiet.length ? add('warnung', 'Lange nicht benutzte Geräte', `${quiet.map(d => d.name).join(', ')}. Melde sie ab, wenn du sie nicht mehr brauchst.`, 'geraete') : add('ok', many((c.devices ?? []).length, 'Gerät angemeldet', 'Geräte angemeldet'), 'Alle wurden in den letzten drei Wochen benutzt.');
    const odd = skills.filter(s => s.risk.length); odd.length ? add(odd.some(s => s.blocked) ? 'warnung' : 'info', many(odd.length, 'auffälliger Skill', 'auffällige Skills'), odd.map(s => `${s.name}${s.blocked ? ' (gesperrt)' : ' (von dir erlaubt)'}`).join(', '), 'skills') : add('ok', `${many(skills.length, 'Skill', 'Skills')} geprüft`, 'Nichts Auffälliges gefunden.');
    if (c.homeBackup && !c.backupKey) add('info', 'Sicherung auf Red Home', 'Sie wird ohne eigenen Schlüssel abgelegt.');
    for (const p of this.state.projects) {
      const s = last.projects[p.id], bad = s?.holes?.filter(h => h.level >= 3) ?? [], strong = s?.licenses?.list.filter(l => l.kind === 'streng') ?? []; if (!s) { add('info', p.name, 'Noch nicht geprüft.', `projekt:${p.id}`); continue; }
      if (s.secrets.length) add('schlimm', `${p.name}: möglicher Schlüssel im Code`, s.secrets.slice(0, 3).map(x => `${x.kind} in ${x.file}${x.line ? `, Zeile ${x.line}` : ''}`).join('; '), `projekt:${p.id}`); if (bad.length) add('schlimm', `${p.name}: ${many(bad.length, 'schwere Paket-Lücke', 'schwere Paket-Lücken')}`, bad.slice(0, 4).map(h => h.name).join(', '), `projekt:${p.id}`); if (strong.length) add('warnung', `${p.name}: strenge Lizenz`, `${strong.slice(0, 4).map(l => `${l.name} (${l.license})`).join(', ')}. Verteilst du die App, musst du dich an diese Bedingungen halten.`, `projekt:${p.id}`);
      if (!s.secrets.length && !bad.length && !strong.length) add(s.holes ? 'ok' : 'info', p.name, s.holes ? `${s.holes.length ? many(s.holes.length, 'kleine Lücke', 'kleine Lücken') : 'Keine bekannten Lücken'}, keine Schlüssel im Code.` : `${s.holesNote}. Keine Schlüssel im Code gefunden.`, `projekt:${p.id}`);
    }
    const rank = {schlimm: 0, warnung: 1, info: 2, ok: 3}; return {at: last.at, running: Boolean(this.shielding), rows: rows.sort((a, b) => rank[a.level] - rank[b.level]), ages, skills: odd.map(({id, name, risk, blocked, from}) => ({id, name, risk, blocked, from})), projects: this.state.projects.map(p => ({id: p.id, name: p.name, ...(last.projects[p.id] ?? {at: 0})}))};
  },
  async fixHoles(id) {
    const p = this.project(id), s = (await this.shieldLast()).projects[id], list = s?.holes?.filter(h => h.fix) ?? []; if (!list.length) throw new Error('Hier gibt es nichts, was sich durch ein Update beheben lässt');
    return this.addTask({project: p.id, kind: 'build', text: `Behebe diese bekannten Sicherheitslücken in Paketen durch passende Updates. Nimm die kleinste Version, die sie behebt. Bei grossen Sprüngen passe den Code an. Nichts anderes ändern, die Tests müssen bestehen.\n\n${list.slice(0, 30).map(h => `- ${h.name}: ${h.title}${h.fix === 'gross' ? ' (grosser Versionssprung nötig)' : ''}`).join('\n')}`});
  },
};
