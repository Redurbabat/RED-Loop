/** Alle Apps auf einen Blick: Stand und Starten, gemeinsames Design, die drei wichtigsten Aufgaben der Woche und Videos im RED Atlas Studio. */
import {stat} from 'node:fs/promises';
import {openApp} from './apps.mjs';
import * as repo from './git.mjs';
import {staticFolder} from './walk.mjs';

const DAY = 86_400_000, OPEN = ['wartet', 'laeuft', 'pausiert', 'limit'], n_ = (n, a, b) => `${n} ${n === 1 ? a : b}`;

// ---- 48: Gemeinsames Design. Die Werte sind geprüft, darum darf der Text später in jede KI-Anfrage.
export const LOOK = {
  hell: {grund: '#f3eee2', karte: '#fffaf0', text: '#23222a', leise: '#5c5a66', farbe: '#b81f40', aufFarbe: '#ffffff'},
  dunkel: {grund: '#0a0b13', karte: '#151824', text: '#eceef4', leise: '#a3a9ba', farbe: '#d42a4c', aufFarbe: '#ffffff'},
  ecken: 14, abstand: 8, schrift: 'system-ui, sans-serif', regeln: '',
};
const NAMES = {grund: 'Hintergrund', karte: 'Karten', text: 'Text', leise: 'Leiser Text', farbe: 'Hauptfarbe', aufFarbe: 'Text auf der Hauptfarbe'}, CSS = {grund: 'bg', karte: 'card', text: 'text', leise: 'muted', farbe: 'accent', aufFarbe: 'on-accent'};
const light = hex => { const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; };
export const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
export function readLook(b) {
  const out = {}; for (const m of ['hell', 'dunkel']) { out[m] = {}; for (const k of Object.keys(NAMES)) { const v = String(b?.[m]?.[k] ?? '').toLowerCase(); if (!/^#[0-9a-f]{6}$/.test(v)) throw new Error(`${NAMES[k]}: Bitte eine Farbe wählen`); out[m][k] = v; } }
  const whole = (v, min, max, name) => { const n = Number(v); if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${name}: ${min} bis ${max}`); return n; };
  out.ecken = whole(b.ecken, 0, 40, 'Ecken'); out.abstand = whole(b.abstand, 2, 16, 'Abstand');
  out.schrift = String(b.schrift ?? '').trim(); if (!/^[\p{L}\d ,"'-]{2,120}$/u.test(out.schrift)) throw new Error('Schrift: nur Namen, mit Komma getrennt'); out.regeln = String(b.regeln ?? '').trim().slice(0, 3000); return out;
}
/** Paare, die man lesen können muss. Unter 4,5 zu 1 ist es für viele zu blass. */
export function pale(look) { return ['hell', 'dunkel'].flatMap(m => [['text', 'grund'], ['text', 'karte'], ['leise', 'grund'], ['leise', 'karte'], ['aufFarbe', 'farbe']].map(([a, b]) => ({mode: m, what: `${NAMES[a]} auf ${NAMES[b]}`, value: Math.round(contrast(look[m][a], look[m][b]) * 10) / 10})).filter(x => x.value < 4.5)); }
export function lookCss(l) {
  const vars = m => Object.entries(CSS).map(([k, v]) => `--${v}: ${l[m][k]};`).join(' ');
  return `:root { color-scheme: light dark; ${vars('hell')} --radius: ${l.ecken}px; --space: ${l.abstand}px; --font: ${l.schrift}; }\n@media (prefers-color-scheme: dark) { :root { ${vars('dunkel')} } }`;
}

// ---- 46: RED Atlas Studio. Freigeben und Posten kann nur der Besitzer, dafür gibt es dort gar kein Werkzeug.
const MUST = ['uebersicht', 'auftrag_nehmen', 'arbeit_melden', 'szene_rechnen', 'studio_einstellen', 'video_schneiden'];
const FILM = [...MUST, 'idee_vorschlagen', 'drehbuch_schreiben', 'auftrag_zurueckgeben', 'nachricht_schreiben', 'szene_zeichnen', 'schnitt_oeffnen', 'schnitt_werkzeuge', 'schnitt_tun', 'schnitt_bild', 'schnitt_zurueck', 'schnitt_fertig'];
/** Was sich im Studio geändert hat: Videos, die vorher offen waren oder fehlten und jetzt fertig zur Freigabe liegen. */
export function newFilms(before, after) {
  const old = new Map((before?.alle_videos ?? []).map(v => [v.id, v.status])), busy = new Set((after?.offene_auftraege ?? []).map(v => v.id));
  return (after?.alle_videos ?? []).filter(v => v.status !== old.get(v.id) && v.status === 'freigabe' && !busy.has(v.id));
}

export const familie = {
  // ---- 47
  /** Startet die App aus deinem eigenen Ordner, so wie du es selbst tun würdest. */
  async appStart(id) {
    const p = this.project(id), all = this.homes ??= new Map(), old = all.get(id); if (old) { if (!old.url) throw new Error('Die App startet gerade'); return {url: old.url}; }
    if (p.rights?.run === false) throw new Error('Dieses Projekt darf nichts ausführen. Das änderst du unter Projekte'); if (all.size >= 6) throw new Error('Es laufen schon sechs Apps. Bitte zuerst eine beenden');
    const ctrl = new AbortController(), entry = {ctrl, url: null}; all.set(id, entry); this.emit('change');
    try { entry.site = await this.openSite({id: `app-${id}`, title: p.name, project: id, worktree: p.path, own: true}, p, ctrl.signal); if (ctrl.signal.aborted) { await entry.site.stop(); throw new Error('Gestoppt'); } entry.url = entry.site.url; }
    catch (error) { if (all.get(id) === entry) all.delete(id); this.emit('change'); throw error; }
    this.log('info', `${p.name} läuft`); this.emit('change'); return {url: entry.url};
  },
  async appStop(id) { const x = this.homes?.get(id); if (!x) return; this.homes.delete(id); x.ctrl.abort(); await x.site?.stop(); this.emit('change'); },
  async appStopAll() { await Promise.all([...(this.homes?.keys() ?? [])].map(id => this.appStop(id))); },
  async family() {
    const tasks = this.state.tasks, apps = await Promise.all(this.state.projects.map(async p => {
      const mine = tasks.filter(t => t.project === p.id), count = (...s) => mine.filter(t => s.includes(t.status) && !t.archived).length, live = this.liveOf(p.id), run = this.homes?.get(p.id), there = await stat(p.path).then(s => s.isDirectory(), () => false);
      const seen = mine.filter(t => t.photos?.length && ['walk', 'build', 'design', 'local', 'copy'].includes(t.kind) && ['fertig', 'freigabe'].includes(t.status)).sort((a, b) => b.updated - a.updated)[0], at = there ? await repo.lastCommit(p.path).catch(() => null) : null;
      return {id: p.id, there, look: p.look === 'an', web: there && Boolean(p.serve || await staticFolder(p.path)), may: p.rights?.run !== false, run: run ? run.url ?? '' : null, live: p.liveUrl ? {url: p.liveUrl, ok: live ? live.down ? false : live.ok || live.fails < 2 : null} : null, waits: count('freigabe', 'frage'), busy: count(...OPEN), shot: seen ? {task: seen.id} : null, at};
    }));
    const app = this.atlasApp(); return {apps, top: await this.weekTop(), testing: Boolean(this.state.weekRun), look: this.config.look ?? LOOK, pale: pale(this.config.look ?? LOOK), css: lookCss(this.config.look ?? LOOK), atlas: app && {id: app.id, missing: MUST.filter(t => !app.tools?.includes(t)), task: tasks.findLast(t => t.kind === 'atlas' && OPEN.includes(t.status))?.id ?? null}};
  },

  // ---- 48
  async saveLook(b) { this.config.look = readLook(b); await this.store.saveConfig(); return {pale: pale(this.config.look), css: lookCss(this.config.look)}; },
  lookText(project) {
    if (project.look !== 'an') return null; const l = this.config.look ?? LOOK;
    return `GEMEINSAMES DESIGN ALLER APPS DES BESITZERS (Farben, Ecken, Abstände und Schrift kommen von hier, nicht neu erfinden. Benutze die Technik, die das Projekt schon hat, und keine zweite Farbtabelle daneben):\n${lookCss(l)}${l.regeln ? `\n${l.regeln}` : ''}`;
  },
  lookTask(id) {
    if (this.project(id).look !== 'an') throw new Error('Schalte das gemeinsame Design für diese App zuerst ein');
    return this.addTask({project: id, kind: 'design', text: 'Gemeinsames Design übernehmen\n\nGleiche die Oberfläche dieser App an das gemeinsame Design an: Farben für hell und dunkel, Ecken, Abstände und Schrift. Ersetze feste Werte durch die gemeinsamen an einer einzigen Stelle. Aufbau, Texte und Funktionen bleiben, wie sie sind. Jeder Text bleibt gut lesbar.'}).then(t => ({id: t.id}));
  },

  // ---- 50
  /** Die drei wichtigsten Aufgaben, das Dringendste zuerst. Nur aus dem, was RED Loop selbst gemessen hat. */
  async weekTop(now = this.now().getTime()) {
    const out = [], add = (rank, p, kind, title, why, task = null) => out.push({rank, project: p.id, kind, title: `${p.name}: ${title}`, why, task}), shield = (await this.shieldLast().catch(() => null))?.projects ?? {};
    for (const p of this.state.projects) {
      const mine = this.state.tasks.filter(t => t.project === p.id && !t.archived), waits = mine.filter(t => t.status === 'freigabe').sort((a, b) => a.updated - b.updated), asks = mine.find(t => t.status === 'frage'), failed = mine.filter(t => t.status === 'fehler' && t.kind !== 'check' && now - t.updated < 7 * DAY), s = shield[p.id], holes = s?.holes?.filter(x => x.level >= 3).length ?? 0, finds = (this.store.local.finds ?? []).filter(f => f.project === p.id && f.view === 'sicherheit' && !f.task && !f.hidden).length;
      if (this.liveOf(p.id)?.down) add(100, p, 'live', 'Live-Seite reparieren', 'Sie antwortet nicht richtig.');
      if (s?.secrets?.length) add(95, p, 'projekt', 'Möglichen Schlüssel aus dem Code nehmen', `In ${s.secrets[0].file}.`);
      if (p.test && p.health && !p.health.ok && !mine.some(t => t.repair && OPEN.concat('freigabe', 'frage').includes(t.status))) add(90, p, 'tests', 'Rote Tests reparieren', 'Solange sie rot sind, merkst du neue Fehler nicht.');
      if (holes) add(80, p, 'projekt', 'Pakete mit Lücken aktualisieren', `${n_(holes, 'schwere Lücke ist', 'schwere Lücken sind')} bekannt.`);
      if (asks) add(75, p, 'auftrag', 'Frage beantworten', `«${asks.title}» wartet auf dich.`, asks.id);
      if (waits.length) { const days = Math.floor((now - waits[0].updated) / DAY); add(60 + Math.min(14, days), p, 'auftrag', waits.length === 1 ? 'Freigabe entscheiden' : `${waits.length} Freigaben entscheiden`, `«${waits[0].title}» wartet ${days ? `seit ${n_(days, 'Tag', 'Tagen')}` : 'seit heute'}.`, waits[0].id); }
      if (finds) add(58, p, 'agenten', 'Sicherheitsfunde ansehen', `Die lokale KI hat ${n_(finds, 'Stelle', 'Stellen')} gemeldet.`);
      if (failed.length) add(50, p, 'auftrag', 'Gescheiterten Auftrag ansehen', `«${failed.at(-1).title}» ging nicht.`, failed.at(-1).id);
      if (!p.test) add(20, p, 'projekt', 'Testbefehl eintragen', 'Ohne Tests kann RED Loop nicht sagen, ob die App noch geht.');
    }
    return out.sort((a, b) => b.rank - a.rank).slice(0, 3);
  },
  /** Repariert die roten Tests eines Projekts. Zweimal gedrückt entsteht nur ein Auftrag. */
  async repairTests(id) {
    const p = this.project(id); if (!p.health || p.health.ok) throw new Error('Hier sind keine Tests rot'); const old = this.state.tasks.find(t => t.project === id && t.repair && OPEN.concat('freigabe', 'frage').includes(t.status)); if (old) return {id: old.id};
    const t = await this.addTask({project: id, kind: 'build', text: 'Rote Tests reparieren\n\nFühre die Tests aus und behebe die Ursache jedes roten Tests im Code. Schalte keinen Test ab und mach keinen weicher. Ist ein Test selbst falsch, sag genau warum.', extra: {repair: true}}); return {id: t.id};
  },
  /** Testet jedes Projekt, das in den letzten 24 Stunden nicht getestet wurde. Danach kommt der Bericht. */
  async weekStart({force = false} = {}) {
    const now = this.now().getTime(), ids = []; if (force || this.config.weekly.check !== false) for (const p of this.state.projects) {
      if (!p.test || p.rights?.run === false || !force && now - (p.health?.at ?? 0) < DAY) continue; const old = this.state.tasks.find(t => t.kind === 'check' && t.project === p.id && OPEN.includes(t.status));
      if (old) ids.push(old.id); else await this.addTask({project: p.id, kind: 'check'}).then(t => ids.push(t.id), error => this.log('warn', `${p.name}: ${error.message}`));
    } return ids;
  },
  /** Der Bericht wartet auf die Tests, höchstens drei Stunden. */
  async weekEnd() {
    const run = this.state.weekRun; if (!run) return; const now = this.now().getTime(); if (now - run.at < 3 * 3_600_000 && run.ids.some(id => OPEN.includes(this.state.tasks.find(t => t.id === id)?.status))) return;
    this.state.weekRun = null; const text = this.weeklyReport(await this.weekTop()); if (text) { (this.state.reports ??= []).push({at: now, text}); this.state.reports.splice(0, this.state.reports.length - 24); this.log('info', 'Wochenbericht ist bereit'); await this.notify(text); } await this.changed();
  },

  // ---- 46
  atlasApp() { return this.config.apps.find(a => ['uebersicht', 'auftrag_nehmen', 'video_schneiden'].every(t => a.list?.some(x => x.name === t))) ?? null; },
  /** Erlaubt genau die Werkzeuge, die ein Video braucht. */
  async atlasAllow() { const a = this.atlasApp(); if (!a) throw new Error('Verbinde zuerst RED Atlas Studio unter «Verbindungen»'); await this.allowTools(a.id, [...new Set([...(a.tools ?? []), ...FILM])]); return {id: a.id}; },
  async atlasLook(app) { const line = await (this.openAtlas ?? openApp)(app, {timeout: 60_000}); try { const r = await line.ask('tools/call', {name: 'uebersicht', arguments: {}}); return JSON.parse((r.content ?? []).map(x => x.text ?? '').join('')); } finally { await line.end(); } },
  async do_atlas(task, project, signal) {
    const app = this.atlasApp(); if (!app) throw new Error('Verbinde zuerst RED Atlas Studio unter «Verbindungen»'); const missing = MUST.filter(t => !app.tools?.includes(t)); if (missing.length) throw new Error(`Erlaube zuerst die Werkzeuge für Videos, unter «Meine Apps». Es fehlt: ${missing.join(', ')}`);
    if (!task.apps.includes(app.id)) task.apps = [...task.apps, app.id]; const before = await this.atlasLook(app); task.films ??= Object.fromEntries((before.alle_videos ?? []).map(v => [v.id, v.status]));
    const a = await this.ask(task, 'research', `Baue ein fertiges Kurzvideo im RED Atlas Studio, ganz ohne Rückfragen. Der Besitzer schläft. Am Projekt in diesem Ordner änderst du nichts.\n\nSo gehst du vor:\n1. Lies die Übersicht und die Stilregeln des Besitzers. Sie gelten.\n2. Steht im Auftrag unten eine Idee, leg sie als Idee an und schreib das Drehbuch, wenn das Studio daraus schon ein Video gemacht hat. Sonst nimm den offenen Auftrag mit dem nächsten Datum, den noch niemand reserviert hat. Hast du früher selbst einen reserviert und nicht fertig gebaut, mach dort weiter.\n3. Reserviere ihn und melde deinen Stand bei jedem Schritt.\n4. Rechne jede Szene einzeln. Geht eine Szene zweimal schief, nimm eine einfachere Vorlage.\n5. Stell Stimme, Musik und Übergänge ein und lass das Video schneiden.\n6. Schau dir Bilder daraus an, wenn du das Werkzeug dafür hast, und behebe, was man nicht erkennt.\n\nFreigeben und posten darfst du nie. Kommst du nicht bis zum Schluss, gib den Auftrag zurück und schreib dazu, wie weit du bist.\n\nSag am Schluss in höchstens sechs kurzen Sätzen: welches Video, was gut ist, was nicht gelungen ist.\n\nAUFTRAG:\n${task.text}`, signal);
    if (a.end) return a.end; if (a.skipped) throw new Error('Dafür braucht es eine KI, die verbundene Apps benutzen kann'); task.out.research = a.text;
    const after = await this.atlasLook(app), made = newFilms({alle_videos: Object.entries(task.films).map(([id, status]) => ({id, status}))}, after); if (!made.length) return {status: 'fehler', error: 'Im Studio liegt kein neues fertiges Video. Der Bericht sagt, wie weit es kam'};
    task.out.research = `Fertig im Studio: ${made.map(v => `«${v.titel}»`).join(', ')}. Ansehen, freigeben und posten kannst nur du, im RED Atlas Studio.\n\n${a.text}`; return null;
  },
};
