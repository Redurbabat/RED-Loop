/** Zwei Rechner, ein Gespann: Stand sehen, Aufträge schicken, Angaben abgleichen, iPhone-Bilder vom Mac holen, Ollama teilen. */
import {createHash, randomBytes} from 'node:crypto';
import {readFile, rm, writeFile} from 'node:fs/promises';
import {createSocket} from 'node:dgram';
import {hostname, networkInterfaces} from 'node:os';
import path from 'node:path';
import {ENGINES} from './engines.mjs';
import {run} from './exec.mjs';
import {git, headOf} from './git.mjs';
import {homeUrl} from './home.mjs';
import {LABEL, OPEN} from './hub.mjs';
import {KINDS, ROLES} from './roles.mjs';

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', secret = () => randomBytes(32).toString('hex'), digest = v => createHash('sha256').update(JSON.stringify(v ?? null)).digest('hex').slice(0, 16), MOST = 60_000_000, POLL = 15_000, SEND = ['build', 'design', 'research', 'debate', 'goal', 'local', 'video', 'check', 'walk', 'cover', 'learn', 'image'];
const str = (v, n) => typeof v === 'string' ? v.slice(0, n) : '', no = (status, text) => Object.assign(new Error(text), {status}), flag = v => typeof v === 'boolean';
const FLOW = {fallback: flag, questions: flag, autoSplit: flag, autoSkills: flag, maxFixes: v => Number.isInteger(v) && v >= 0 && v <= 10, night: v => /^\d\d:\d\d$/.test(v?.start) && /^\d\d:\d\d$/.test(v?.end) && flag(v.enabled) && flag(v.importIssues), weekly: v => flag(v?.enabled) && Number.isInteger(v.day) && /^\d\d:\d\d$/.test(v.time)};
/** Zwei Kopien desselben Projekts haben denselben ersten Commit, egal wo sie liegen. */
const roots = new Map(); export async function rootOf(folder) { if (!roots.has(folder)) { const r = await run('git', ['rev-list', '--max-parents=0', 'HEAD'], {cwd: folder}); const id = r.out.trim().split('\n').at(-1); if (r.code !== 0 || !/^[0-9a-f]{40,64}$/.test(id)) return null; roots.set(folder, id); } return roots.get(folder); }

/** Die Netzwerkkarten dieses Rechners im eigenen Netz: Kennung und Adresse für alle. Damit weckt ihn der andere auf. */
export function cards(all = networkInterfaces()) { return Object.values(all).flat().filter(x => x && x.family === 'IPv4' && !x.internal && /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(x.mac) && !/^(00:){5}00$/.test(x.mac)).map(x => { const m = x.netmask.split('.').map(Number); return {mac: x.mac.toLowerCase(), all: x.address.split('.').map((n, i) => (Number(n) & m[i]) | (~m[i] & 255)).join('.')}; }).slice(0, 6); }
export const magic = mac => { const m = Buffer.from(mac.replaceAll(':', ''), 'hex'); return Buffer.concat([Buffer.alloc(6, 255), ...Array(16).fill(m)]); };
const sendAll = (packets, to) => new Promise((yes, not) => { const s = createSocket('udp4'); s.once('error', error => { s.close(); not(error); }); s.bind(0, () => { s.setBroadcast(true); let sent = 0; Promise.all(packets.flatMap(p => to.map(a => new Promise(done => s.send(p, 9, a, error => { if (!error) sent++; done(); }))))).then(() => { s.close(); sent ? yes(sent) : not(new Error('Das Aufwecken ging nicht ins Netz')); }); }); });

export const partner = {
  /** Weckt den schlafenden oder ausgeschalteten zweiten Rechner. Ob er darauf hört, steht in seinem BIOS. */
  async partnerWake() { const p = this.config.partner; if (!p) throw new Error('Kein zweiter Rechner verbunden'); if (!p.macs?.length) throw new Error(`${p.name} muss einmal verbunden gewesen sein, damit das Aufwecken geht`); await (this.sendWake ?? sendAll)(p.macs.map(magic), [...new Set(['255.255.255.255', ...cards().map(c => c.all)])]); this.log('info', `${p.name} wird aufgeweckt`); return {ok: true}; },
  partnerView() { const p = this.config.partner, l = this.link ?? {}; return p ? {name: p.name, url: p.url, sync: p.sync, ollama: p.ollama, wake: Boolean(p.macs?.length), mac: p.platform === 'darwin', online: l.online === true, at: l.at ?? null, error: l.error ?? null, stand: l.stand ?? null, synced: l.synced ?? null} : null; },
  async partnerCall(route, body, {timeout = 20_000} = {}) {
    const p = this.config.partner; if (!p?.url) throw new Error('Der zweite Rechner hat keine private Adresse eingetragen');
    const r = await fetch(new URL(`/partner/${route}`, p.url), {method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(timeout), headers: {authorization: `Bearer ${p.key}`, ...(body ? {'content-type': 'application/json'} : {})}, body: body && JSON.stringify(body)}).catch(() => { throw new Error(`${p.name} ist nicht erreichbar`); });
    const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(r.status === 401 ? `${p.name} kennt diesen Rechner nicht mehr. Bitte neu verbinden` : d.error ?? `${p.name} antwortet mit ${r.status}`); return d;
  },

  // Verbinden
  partnerCode() { const code = Array.from(randomBytes(8), b => LETTERS[b % 32]).join(''); this.pairing = {code, until: Date.now() + 10 * 60_000, left: 5}; return {code: `${code.slice(0, 4)}-${code.slice(4)}`, until: this.pairing.until, url: this.config.remoteHost ? `https://${this.config.remoteHost}` : null}; },
  /** Der andere Rechner hat den Code eingegeben. */
  async partnerAccept(body) {
    const w = this.pairing; if (!w || w.until < Date.now()) throw no(403, 'Kein offener Code. Bitte am anderen Rechner einen neuen anzeigen'); if (String(body.code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '') !== w.code) { if (--w.left < 1) this.pairing = null; throw no(403, 'Der Code stimmt nicht'); }
    if (!/^[0-9a-f]{64}$/.test(body.key)) throw no(400, 'Ungültige Anfrage'); this.pairing = null; const accept = secret(); let url = ''; try { url = body.url ? homeUrl(body.url) : ''; } catch { /* dann sieht nur der andere hierher */ }
    this.config.partner = {name: str(body.name, 60) || 'Zweiter Rechner', url, key: body.key, accept, sync: true, ollama: false, platform: str(body.platform, 20)}; this.link = {}; this.state.sync = {}; await this.store.saveConfig(); await this.protocol(`Mit ${this.config.partner.name} verbunden`); this.emit('change'); return {name: hostname(), platform: process.platform, key: accept};
  },
  async partnerJoin({url, code}) {
    url = homeUrl(String(url ?? '').trim().replace(/^(?!https?:)/, 'https://')); const accept = secret(), own = this.config.remoteHost ? `https://${this.config.remoteHost}` : this.ownUrl ?? '';
    const r = await fetch(new URL('/partner/koppeln', url), {method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15_000), headers: {'content-type': 'application/json'}, body: JSON.stringify({code, name: hostname(), platform: process.platform, url: own, key: accept})}).catch(() => { throw new Error('Unter dieser Adresse antwortet kein RED Loop. Läuft es dort, und sind beide Rechner im gleichen privaten Netz?'); }), d = await r.json().catch(() => ({}));
    if (!r.ok || !/^[0-9a-f]{64}$/.test(d.key)) throw new Error(d.error ?? 'Der andere Rechner hat nicht verstanden. Ist RED Loop dort aktuell?');
    this.config.partner = {name: str(d.name, 60) || 'Zweiter Rechner', url, key: d.key, accept, sync: true, ollama: false, platform: str(d.platform, 20)}; this.link = {}; this.state.sync = {}; this.syncFirst = 2; await this.store.saveConfig(); await this.protocol(`Mit ${this.config.partner.name} verbunden`); await this.watchPartner(true); return this.partnerView();
  },
  async partnerSet({sync, ollama}) { const p = this.config.partner; if (!p) throw new Error('Kein zweiter Rechner verbunden'); if (flag(sync)) p.sync = sync; if (flag(ollama)) { if (ollama && !p.url) throw new Error('Der zweite Rechner hat keine private Adresse eingetragen'); p.ollama = ollama; } await this.store.saveConfig(); this.refreshEngines(); this.emit('change'); return this.partnerView(); },
  async partnerDrop() { const p = this.config.partner; if (!p) return; this.config.partner = null; this.link = {}; await this.store.saveConfig(); await this.protocol(`Von ${p.name} getrennt`); this.refreshEngines(); this.emit('change'); },

  // Was der andere Rechner hier darf. Freigeben, Löschen und Einstellungen von Zugängen gehören nicht dazu.
  async partnerStand() {
    const t = this.state.tasks, live = t.filter(x => x.status === 'laeuft').length, waiting = t.filter(x => x.status === 'wartet' && !x.night).length, brief = x => ({id: x.id, title: x.title, project: this.state.projects.find(p => p.id === x.project)?.name ?? '', status: x.status, label: LABEL[x.status], kind: KINDS[x.kind]?.label ?? '', percent: Math.round(100 * Math.min(x.step, x.steps.length) / Math.max(1, x.steps.length)), updated: x.updated});
    return {name: hostname(), platform: process.platform, macs: cards().map(c => c.mac), paused: this.state.paused, running: live, waiting, free: !this.state.paused && live + waiting < this.config.parallel, ready: Object.entries(this.engines).filter(([, e]) => e.ready).map(([id]) => ENGINES[id].label), builds: ['claude-max', 'claude-pro', 'codex'].some(e => this.engines[e]?.ready && !this.blocked(e)), models: this.config.partner?.ollama ? [] : this.engines.ollama?.models ?? [],
      tasks: [...t.filter(x => [...OPEN, 'freigabe', 'fehler'].includes(x.status)), ...t.filter(x => x.status === 'fertig').slice(-4)].slice(-25).reverse().map(brief), projects: (await Promise.all(this.state.projects.map(async p => ({name: p.name, root: await rootOf(p.path)})))).filter(p => p.root)};
  },
  async partnerProject(root) { for (const p of this.state.projects) if (root && await rootOf(p.path) === root) return p; throw no(404, `Dieses Projekt gibt es auf ${hostname()} noch nicht. Bitte dort zuerst eintragen`); },
  async partnerHas({root, commits}) { const p = await this.partnerProject(root), has = []; for (const c of (Array.isArray(commits) ? commits : []).slice(0, 60)) if (/^[0-9a-f]{40,64}$/.test(c) && (await run('git', ['cat-file', '-e', `${c}^{commit}`], {cwd: p.path})).code === 0) has.push(c); return {has}; },
  async partnerTask(b) {
    const p = await this.partnerProject(b.root), kind = b.kind === 'phone' ? 'phone' : SEND.includes(b.kind) ? b.kind : null; if (!kind) throw no(400, 'Unbekannte Art'); if (!/^[0-9a-f]{40,64}$/.test(b.commit)) throw no(400, 'Der Stand fehlt');
    if (this.state.tasks.filter(t => t.source === 'partner' && OPEN.includes(t.status)).length >= 20) throw no(429, 'Hier sind schon 20 Aufträge vom anderen Rechner offen'); const ref = `refs/red-loop/partner/${randomBytes(5).toString('hex')}`; let kept = null;
    if (b.bundle) { const file = path.join(this.store.home, `partner-${randomBytes(4).toString('hex')}.bundle`); await writeFile(file, Buffer.from(b.bundle, 'base64'), {mode: 0o600}); try { await git(p.path, ['fetch', '--no-tags', '--quiet', file, `refs/red-loop/raus:${ref}`]); kept = ref; } finally { await rm(file, {force: true}); } }
    if ((await run('git', ['cat-file', '-e', `${b.commit}^{commit}`], {cwd: p.path})).code !== 0) throw no(409, 'Der Stand ist nicht vollständig angekommen');
    const t = await this.addTask({project: p.id, kind, text: str(b.text, 20_000), night: b.night === true, high: b.high === true || kind === 'phone', source: 'partner', ...(kind === 'phone' ? {skills: []} : {}), extra: {start: b.commit, from: this.config.partner.name, ...(kept ? {partnerRef: kept} : {}), ...(b.scheme ? {scheme: str(b.scheme, 120), devices: str(b.devices, 300)} : {})}}); return {id: t.id};
  },
  async partnerResult(id) {
    const t = this.state.tasks.find(x => x.id === id && x.source === 'partner'); if (!t) throw no(404, 'Diesen Auftrag gibt es nicht'); const over = !OPEN.includes(t.status); let left = MOST; const take = async (file, name) => { const d = await readFile(file).catch(() => null); if (!d || d.length > left) return null; left -= d.length; return {name, data: d.toString('base64')}; }, all = async list => { const out = []; for (const [f, n] of list) { const x = await take(f, n); if (x) out.push(x); } return out; };
    return {status: t.status, label: LABEL[t.status], error: t.error, notes: t.notes, report: over ? t.out.research ?? null : null, step: t.steps[t.step] ?? null, photos: over ? await all((t.photos ?? []).map(p => [p.file, p.name])) : [], files: over ? await all((t.files ?? []).map(f => [path.join(this.store.home, 'ergebnisse', t.id, path.basename(f.name)), f.name])) : []};
  },

  // Schicken
  async partnerSend(b) {
    if (!this.may(b.project, 'cloud')) throw new Error('Dieses Projekt ist privat und bleibt auf diesem Rechner'); const p = this.project(b.project), root = await rootOf(p.path), them = this.config.partner; if (!them) throw new Error('Kein zweiter Rechner verbunden'); if (!root) throw new Error('Dieses Projekt hat noch keinen Commit'); if (b.images?.length) throw new Error('Aufträge mit Bildern laufen nur auf diesem Rechner'); if (b.compare) throw new Error('Zwei Lösungen vergleichen geht nur auf diesem Rechner');
    const from = b.folder ?? p.path, commit = b.commit ?? await headOf(from), mine = (await git(from, ['rev-list', '-n', '60', commit])).trim().split('\n'), {has} = await this.partnerCall('hat', {root, commits: mine}); let bundle = null;
    if (!has.includes(commit)) { const file = path.join(this.store.home, `partner-${randomBytes(4).toString('hex')}.bundle`), ref = 'refs/red-loop/raus'; await git(from, ['update-ref', ref, commit]); try { await git(from, ['bundle', 'create', file, ref, ...has.slice(0, 5).map(c => `^${c}`)], {timeout: 300_000}); const d = await readFile(file); if (d.length > MOST) throw new Error('Der Stand ist zu gross zum Schicken. Bitte zuerst auf GitHub hochladen'); bundle = d.toString('base64'); } finally { await rm(file, {force: true}); await run('git', ['update-ref', '-d', ref], {cwd: from}); } }
    const r = await this.partnerCall('auftrag', {root, commit, bundle, kind: b.kind ?? 'build', text: b.text, night: b.night, high: b.high, scheme: b.scheme, devices: b.devices}, {timeout: 300_000}); this.log('info', `An ${them.name} geschickt: ${str(b.text, 80).split('\n')[0]}`); this.watchPartner(true).catch(() => {}); return {id: r.id, partner: them.name};
  },
  /** «Wer frei ist»: hier, ausser hier ist voll und drüben ist frei und kann es auch. */
  async partnerBetter(project) { const s = this.link?.online ? this.link.stand : null; if (!s?.free || !s.builds) return false; const t = this.state.tasks, root = await rootOf(this.project(project).path); if (!s.projects.some(x => x.root === root)) return false; const busy = t.filter(x => x.status === 'laeuft' || (x.status === 'wartet' && !x.night)); return (this.state.paused || busy.length >= this.config.parallel || busy.some(x => x.project === project)); },
  /** iPhone-Arbeit vom Windows-PC: Der Mac baut genau diesen Stand und schickt Bilder und Funde zurück. */
  async partnerPhone(task, project, signal, kind) {
    if (this.config.partner?.platform !== 'darwin') throw new Error('Dafür braucht es einen Mac mit Xcode. Verbinde ihn unter Einstellungen, Zweiter Rechner'); const {id, partner: name} = await this.partnerSend({project: project.id, folder: task.worktree, commit: await headOf(task.worktree), kind, text: `${kind === 'phone' ? 'Bilder' : 'Durchklicken'} für «${task.title}»`, scheme: project.iosScheme, devices: project.iosDevices});
    this.log('info', `${name} baut die iPhone-App`, task); for (let i = 0, lost = 0; i < 900; i++) { await new Promise(r => { const t = setTimeout(r, this.partnerWait ?? 4000); signal.addEventListener('abort', () => { clearTimeout(t); r(); }, {once: true}); }); if (signal.aborted) return null; let r; try { r = await this.partnerCall(`auftrag?id=${id}`, null, {timeout: 120_000}); lost = 0; } catch (error) { if (++lost > 10) throw error; continue; } if (['freigabe', 'fertig'].includes(r.status)) return r; if (r.status === 'frage' || !OPEN.includes(r.status)) throw new Error(`${name}: ${r.error ?? r.label}`); } throw new Error(`${name} braucht zu lange`);
  },

  // Abgleichen
  /** Regeln, Wissen und Stil je Projekt, Rollen und Ablauf. Befehle, Rechte, Zugänge und Internet-Regeln bleiben auf jedem Rechner für sich. */
  async syncItems() {
    const c = this.config, items = {rollen: c.roles, ablauf: Object.fromEntries(Object.keys(FLOW).map(k => [k, c[k]])), eigene: c.ownRoles ?? []}; for (const p of this.state.projects) { const r = await rootOf(p.path); if (r) items[`projekt:${r}`] = {rules: p.rules ?? '', knowledge: p.knowledge ?? '', learnt: p.learnt ?? null, style: p.style ?? null}; }
    const s = this.state.sync ??= {}, now = Date.now(), out = {}; for (const [k, value] of Object.entries(items)) { const hash = digest(value), empty = k.startsWith('projekt:') ? !value.rules && !value.knowledge && !value.style : k === 'eigene' && !value.length; if (!s[k]) s[k] = {hash, at: empty ? 0 : this.syncFirst ?? 1}; else if (s[k].hash !== hash) s[k] = {hash, at: now}; out[k] = {at: s[k].at, hash, value}; } return out;
  },
  async syncApply(theirs) {
    const mine = await this.syncItems(), done = []; for (const [k, x] of Object.entries(theirs ?? {})) { const own = mine[k]; if (!own || !x || !Number.isFinite(x.at) || x.at <= own.at || x.at > Date.now() + 5 * 60_000 || digest(x.value) === own.hash) continue; const v = x.value;
      if (k === 'rollen') { for (const [r, e] of Object.entries(v ?? {})) if (Object.hasOwn(ROLES, r) && (Object.hasOwn(ENGINES, e) || (e === 'aus' && ROLES[r].optional) || (e === 'auto' && ROLES[r].auto)) && !(ROLES[r].writes && ENGINES[e]?.readOnly)) this.config.roles[r] = e; }
      else if (k === 'ablauf') { for (const [f, ok] of Object.entries(FLOW)) if (v?.[f] !== undefined && ok(v[f])) this.config[f] = f === 'night' ? {enabled: v.night.enabled, start: v.night.start, end: v.night.end, importIssues: v.night.importIssues} : f === 'weekly' ? {enabled: v.weekly.enabled, day: v.weekly.day, time: v.weekly.time} : v[f]; }
      else if (k === 'eigene') { if (!Array.isArray(v) || v.length > 40 || !v.every(r => /^own_[0-9a-f]{8}$/.test(r?.id) && typeof r.label === 'string' && typeof r.prompt === 'string' && Array.isArray(r.kinds))) continue; for (const r of this.config.ownRoles) if (!v.some(n => n.id === r.id)) Object.assign(r, {gone: true}); this.config.ownRoles = [...v.map(r => ({id: r.id, label: r.label.slice(0, 40), prompt: r.prompt.slice(0, 4000), engine: Object.hasOwn(ENGINES, r.engine) ? r.engine : 'claude-max', kinds: r.kinds.filter(n => Object.hasOwn(KINDS, n)), ...(r.gone ? {gone: true} : {})})), ...this.config.ownRoles.filter(r => r.gone && !v.some(n => n.id === r.id))]; this.loadRoles(); }
      else { const p = await this.partnerProject(k.slice(8)).catch(() => null); if (!p) continue; Object.assign(p, {rules: str(v?.rules, 6000), knowledge: str(v?.knowledge, 14_000), learnt: v?.learnt && Number.isFinite(v.learnt.at) ? {at: v.learnt.at, commit: str(v.learnt.commit, 64)} : null, style: typeof v?.style?.text === 'string' ? {text: v.style.text.slice(0, 5000), at: Number(v.style.at) || Date.now()} : null}); }
      this.state.sync[k] = {hash: digest((await this.freshItem(k)) ?? v), at: x.at}; done.push(k); }
    if (done.length) { await this.store.saveConfig(); await this.changed(); this.log('info', `Vom zweiten Rechner übernommen: ${done.length === 1 ? 'eine Angabe' : `${done.length} Angaben`}`); } return done;
  },
  async freshItem(k) { const keep = structuredClone(this.state.sync), items = await this.syncItems(); this.state.sync = keep; return items[k]?.value; },
  async partnerSync(theirs) { if (!this.config.partner?.sync) return {items: {}}; await this.syncApply(theirs); const mine = await this.syncItems(); return {items: Object.fromEntries(Object.entries(mine).filter(([k, x]) => x.at > (theirs?.[k]?.at ?? -1)).map(([k, {at, value}]) => [k, {at, value}]))}; },

  /** Alle paar Sekunden: Stand holen und abgleichen. */
  async watchPartner(now = false) {
    const p = this.config.partner; if (!p?.url || this.linking || (!now && Date.now() - (this.link?.tried ?? 0) < POLL)) return; this.linking = true; const l = this.link ??= {}; l.tried = Date.now(); const before = JSON.stringify([l.online, l.stand, l.error]);
    try { l.stand = await this.partnerCall('stand'); Object.assign(l, {online: true, at: Date.now(), error: null}); p.platform = l.stand.platform; const macs = (Array.isArray(l.stand.macs) ? l.stand.macs : []).filter(m => /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(m)).slice(0, 6); delete l.stand.macs; if (macs.length && macs.join() !== p.macs?.join()) { p.macs = macs; await this.store.saveConfig(); } for (const x of this.state.projects) await rootOf(x.path);
      if (p.sync) { const {items} = await this.partnerCall('abgleich', {items: Object.fromEntries(Object.entries(await this.syncItems()).map(([k, {at, value}]) => [k, {at, value}]))}); await this.syncApply(items); this.syncFirst = undefined; l.synced = Date.now(); } }
    catch (error) { Object.assign(l, {online: false, error: error.message}); } finally { this.linking = false; } if (JSON.stringify([l.online, l.stand, l.error]) !== before) this.emit('change');
  },
};

/** Anfragen vom anderen Rechner. Eigener Schlüssel, nie das Cookie. */
export async function answerPartner(hub, {method, url, request, response, readBody, send, same, headers}) {
  const what = `${method} ${url.pathname.slice(9)}`; if (request.headers.origin) throw no(401, 'Kein Zugang'); if (what === 'POST koppeln') return send(200, await hub.partnerAccept(await readBody(request)));
  const p = hub.config.partner; if (!p || !same(request.headers.authorization ?? '', `Bearer ${p.accept}`)) throw no(401, 'Kein Zugang');
  if (what === 'GET stand') return send(200, await hub.partnerStand()); if (what === 'GET auftrag') return send(200, await hub.partnerResult(url.searchParams.get('id')));
  if (what === 'POST hat') return send(200, await hub.partnerHas(await readBody(request))); if (what === 'POST auftrag') return send(200, await hub.partnerTask(await readBody(request, 90_000_000))); if (what === 'POST abgleich') return send(200, await hub.partnerSync((await readBody(request, 6_000_000)).items));
  if (what === 'POST pause') { const {an} = await readBody(request); await hub.pauseAll(an !== false); return send(200, {}); } if (what === 'POST stopp') return send(200, await hub.stopAll());
  const o = url.pathname.match(/^\/partner\/ollama\/api\/(tags|generate|chat|embed)$/)?.[1];
  if (o && !p.ollama) { // Wer selbst dort rechnen lässt, reicht nicht weiter. Sonst ginge es im Kreis.
    const stop = new AbortController(); response.on('close', () => stop.abort()); const r = await fetch(`${process.env.RED_LOOP_OLLAMA || 'http://127.0.0.1:11434'}/api/${o}`, {method, redirect: 'error', signal: stop.signal, ...(method === 'POST' ? {headers: {'content-type': 'application/json'}, body: JSON.stringify(await readBody(request, 6_000_000))} : {})}).catch(() => { throw no(502, 'Ollama läuft dort nicht'); });
    response.writeHead(r.status, {...headers, 'content-type': r.headers.get('content-type') ?? 'application/json'}); for await (const c of r.body) if (!response.write(c)) await new Promise(y => { response.once('drain', y); response.once('close', y); }); return response.end();
  }
  throw no(404, 'Nicht gefunden');
}
