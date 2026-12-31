/** Alle Apps auf einen Blick: Stand und Starten, gemeinsames Design, die drei wichtigsten Aufgaben der Woche und Videos im RED Atlas Studio. */
import {readFile, readdir, stat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {openApp} from './apps.mjs';
import {ENGINES} from './engines.mjs';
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

// ---- Dokumentation erstellen: RED Loop plant und steuert, RED Atlas Studio hält Film, Szenen, Fassungen und Prüfungen.
// Die Felder der Werkzeuge liest RED Loop beim Verbinden aus dem Schema. Was das Studio nicht kennt, geht nicht mit.
export const SPRACHEN = ['de', 'en', 'es', 'fr', 'it', 'pt', 'nl', 'pl', 'tr', 'ar', 'hi', 'id', 'ja', 'ko', 'ru', 'da', 'sv', 'no'];
export const FORMATE = ['16:9', '9:16', '1:1'];
export const STIMMEN = {dateien: {wo: 'lokal'}, supertonic: {wo: 'lokal'}, 'gemini-charon': {wo: 'cloud', google: true}};
export const PROFILE = {standard: {}, lokal: {}, gemini: {google: true}};
const DOKU_MUST = ['uebersicht', 'auftrag_nehmen', 'arbeit_melden', 'doku_anlegen', 'szenen_setzen', 'sprachfassung_abgeben', 'doku_stand'];
const DOKU = [...DOKU_MUST, 'kanaele_zeigen', 'beleg_dazu', 'nachricht_schreiben'];
/** Diese Sprachen sind noch zu machen. Alles andere ist abgegeben und bleibt, wie es ist. */
const LEER = ['fehlt', 'neu_machen'];
const STATUS = {fehlt: 'fehlt noch', neu_machen: 'neu machen', technik_fehler: 'technische Fehler', technisch_fertig: 'technisch fertig', inhaltlich_geprueft: 'inhaltlich geprüft', rechte_geklaert: 'Rechte geklärt', wartet_auf_red: 'wartet auf RED', freigegeben: 'von RED freigegeben', abgegeben: 'abgegeben'};

/** Prüft das Formular. Wirft bei allem, was nicht passt. */
export function readDoku(b = {}) {
  const text = (v, max) => typeof v === 'string' ? v.trim().slice(0, max) : '';
  const kanal = text(b.kanal, 80); if (!kanal) throw new Error('Bitte einen Kanal wählen');
  const film = text(b.film, 40); if (film && !/^[A-Za-z0-9]{1,40}$/.test(film)) throw new Error('Die Film-ID hat nur Buchstaben und Ziffern');
  const titel = text(b.titel, 90), thema = text(b.thema, 400); if (!film && !titel) throw new Error('Bitte einen Titel oder einen vorhandenen Film angeben');
  const laenge = Number(b.laenge ?? 60); if (!Number.isFinite(laenge) || laenge < 5 || laenge > 7200) throw new Error('Die Länge muss zwischen 5 Sekunden und 2 Stunden liegen');
  const format = b.format ?? '16:9'; if (!FORMATE.includes(format)) throw new Error('Format: 16:9, 9:16 oder 1:1');
  const basis = b.basis ?? 'de'; if (!SPRACHEN.includes(basis)) throw new Error('Diese Hauptsprache gibt es nicht');
  const list = Array.isArray(b.weitere) ? b.weitere : []; if (list.some(l => !SPRACHEN.includes(l))) throw new Error('Eine der weiteren Sprachen gibt es nicht');
  const weitere = SPRACHEN.filter(l => l !== basis && list.includes(l));
  const stimme = b.stimme ?? 'dateien'; if (!Object.hasOwn(STIMMEN, stimme)) throw new Error('Diese Stimme gibt es nicht');
  const profil = b.profil ?? 'standard'; if (!Object.hasOwn(PROFILE, profil)) throw new Error('Dieses Modellprofil gibt es nicht');
  const budget = b.budget === '' || b.budget == null ? null : Number(b.budget); if (budget !== null && (!Number.isFinite(budget) || budget < 0 || budget > 10_000)) throw new Error('Budget: 0 bis 10 000 Franken');
  const medien = text(b.medien, 500); if (medien && !path.isAbsolute(medien)) throw new Error('Den Ordner mit den Testdateien bitte mit ganzem Pfad angeben');
  return {kanal, film, titel, thema, laenge: Math.round(laenge), format, basis, weitere, stimme, profil, budget, medien};
}
/** Freie Startzeit aus dem Formular, zum Beispiel «2027-01-02T06:30», in Ortszeit. Leer heisst: keine. */
export function readStart(v, now) {
  if (v == null || v === '') return null;
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(v)) throw new Error('Startzeit: Bitte Datum und Uhrzeit wählen');
  const at = new Date(v).getTime(); if (!Number.isFinite(at)) throw new Error('Startzeit: Bitte Datum und Uhrzeit wählen');
  if (at < now - 60_000) throw new Error('Die Startzeit liegt in der Vergangenheit'); if (at > now + 31 * DAY) throw new Error('Die Startzeit darf höchstens 31 Tage entfernt sein');
  return at;
}
const dokuKey = d =>createHash('sha256').update(JSON.stringify([d.kanal, d.film, d.titel, d.thema, d.basis, d.weitere, d.medien])).digest('hex').slice(0, 16);
/** Kanäle aus «kanaele_zeigen» oder, wenn es das nicht gibt, aus der Übersicht. */
export function channelsOf(x) {
  const list = Array.isArray(x) ? x : Array.isArray(x?.kanaele) ? x.kanaele : null;
  if (list) return [...new Set(list.flatMap(k => typeof k === 'string' ? [k] : [k?.id, k?.name, k?.kanal]).filter(k => typeof k === 'string' && k))];
  const seen = Array.isArray(x?.alle_videos) ? [...new Set(x.alle_videos.map(v => v?.kanal).filter(k => typeof k === 'string' && k))] : []; return seen.length ? seen : null;
}
/** Nur Felder, die das Werkzeug laut Schema kennt. Verlangt es etwas Unbekanntes, passen die Versionen nicht. */
export function fitArgs(tool, args) {
  const props = tool?.inputSchema?.properties; if (!props || typeof props !== 'object') return args;
  const out = Object.fromEntries(Object.entries(args).filter(([k, v]) => Object.hasOwn(props, k) && v !== undefined && v !== null && v !== ''));
  const lack = (tool.inputSchema.required ?? []).filter(k => !Object.hasOwn(out, k)); if (lack.length) throw new Error(`Das Werkzeug ${tool.name} verlangt ${lack.join(', ')}. Diese Version von RED Atlas Studio passt nicht zu RED Loop`);
  return out;
}
async function callTool(line, name, args) {
  const tool = line.tools?.find(t => t.name === name); if (!tool) throw new Error(`RED Atlas Studio hat das Werkzeug ${name} nicht. Diese Version ist zu alt`);
  const r = await line.ask('tools/call', {name, arguments: fitArgs(tool, args)}), text = (r.content ?? []).map(x => x.text ?? '').join('');
  if (r.isError) throw new Error(`RED Atlas Studio: ${text.slice(0, 300) || 'Fehler'}`);
  try { return JSON.parse(text); } catch { return {text}; }
}
/** Name, unter dem RED Loop im Studio arbeitet. Kennt das Studio nur feste Namen, nimmt RED Loop den passendsten. */
const who = (line, name) => { const e = line.tools?.find(t => t.name === name)?.inputSchema?.properties?.wer?.enum; return Array.isArray(e) && e.length ? e.find(x => /loop/i.test(x)) ?? e.find(x => /claude/i.test(x)) ?? e[0] : 'RED Loop'; };
const filmOf = r => r?.id ?? r?.video?.id ?? (typeof r?.video === 'string' ? r.video : null);
const secs = s => { const m = /(?:(\d+):)?(\d{1,2}):(\d{2})[,.](\d{1,3})/.exec(s ?? ''); return m ? Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, '0')) / 1000 : NaN; };
/** Liest SRT oder VTT, gerade genug für Testszenen. Genau prüft das Studio. */
export function readCues(text) {
  const out = []; for (const block of String(text).replace(/\r/g, '').replaceAll(String.fromCharCode(0xfeff), '').split(/\n\s*\n/)) {
    const lines = block.split('\n'), i = lines.findIndex(l => l.includes('-->')); if (i < 0) continue; const [a, b] = lines[i].split('-->').map(secs);
    if (b > a) out.push({a, b, t: lines.slice(i + 1).join(' ').trim()});
  } return out;
}
/** Testdateien je Sprache: de.mp4, de.m4a oder de.wav, de.srt oder de.vtt. Auch de-probe.mp4 geht. */
export async function findMedia(folder, langs) {
  const names = await readdir(folder).catch(() => null); if (!names) return null;
  const pick = (l, ext) => { const n = names.filter(x => new RegExp(`^${l}(?:[-_. ][^\\\\/]*)?\\.(?:${ext})$`, 'i').test(x)).sort()[0]; return n ? path.join(folder, n) : null; };
  return Object.fromEntries(langs.map(l => [l, {bild: pick(l, 'mp4'), ton: pick(l, 'm4a|wav'), untertitel: pick(l, 'srt|vtt')}]));
}
/** Szenen aus den Untertiteln der Hauptsprache, mit dem Text jeder Sprache. Deutlich als simuliert markiert. */
async function testScenes(m, sprachen, d) {
  const cues = {}; for (const l of sprachen) cues[l] = m[l]?.untertitel ? readCues(await readFile(m[l].untertitel, 'utf8').catch(() => '')) : [];
  const hinweis = 'Simuliert: Testszene aus den Probedateien, kein echtes Ergebnis', base = cues[d.basis];
  if (!base.length) return [{id: 's1', start: 0, ende: d.laenge, herkunft: 'illustration', hinweis, text: Object.fromEntries(sprachen.map(l => [l, `Simulierte Testszene (${l})`]))}];
  return base.slice(0, 400).map((c, i) => ({id: `s${i + 1}`, start: c.a, ende: c.b, herkunft: 'illustration', hinweis, text: Object.fromEntries(sprachen.map(l => [l, cues[l][i]?.t ?? '']))}));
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
    const app = this.atlasApp(); return {apps, top: await this.weekTop(), testing: Boolean(this.state.weekRun), look: this.config.look ?? LOOK, pale: pale(this.config.look ?? LOOK), css: lookCss(this.config.look ?? LOOK), atlas: app && {id: app.id, missing: MUST.filter(t => !app.tools?.includes(t)), task: tasks.findLast(t => t.kind === 'atlas' && OPEN.includes(t.status))?.id ?? null}, doku: app && this.dokuInfo(app)};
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

  // ---- Dokumentation erstellen
  atlasLine(app, timeout) { return (this.openAtlas ?? openApp)(app, {timeout}); },
  /** Für «Meine Apps»: was fehlt, was neu erlaubt würde und die letzten Doku-Aufträge mit dem Stand je Sprache. */
  dokuInfo(app) {
    const has = t => app.list?.some(x => x.name === t), jobs = this.state.tasks.filter(t => t.kind === 'doku' && !t.archived).slice(-5).reverse();
    return {missing: DOKU_MUST.filter(t => !app.tools?.includes(t)), neu: DOKU.filter(t => has(t) && !app.tools?.includes(t)), alt: DOKU_MUST.filter(t => !has(t)), kanaele: this.dokuKanaele?.list ?? [], task: jobs.find(t => OPEN.includes(t.status))?.id ?? null,
      jobs: jobs.map(t => ({id: t.id, title: t.title, status: t.status, error: t.error, night: t.night, start: t.status === 'wartet' && t.startAt > this.now().getTime() ? t.startAt : null, kanal: t.doku?.kanal ?? '', film: t.out?.doku?.film ?? t.doku?.film ?? null, sprachen: [t.doku?.basis, ...(t.doku?.weitere ?? [])].filter(Boolean).map(l => ({sprache: l, ...(t.out?.doku?.sprachen?.[l] ?? {status: 'fehlt'})})), simuliert: Boolean(t.out?.doku?.simuliert ?? t.doku?.medien), naechster: t.out?.doku?.naechster ?? ''}))};
  },
  /** Erlaubt genau die Werkzeuge, die eine Dokumentation braucht. Freigeben und Prüfen gibt es im Studio gar nicht als Werkzeug. */
  async dokuAllow() { const a = this.atlasApp(); if (!a) throw new Error('Verbinde zuerst RED Atlas Studio unter «Verbindungen»'); await this.allowTools(a.id, [...new Set([...(a.tools ?? []), ...DOKU])]); return {id: a.id}; },
  async dokuCall(line, app, name, args) { if (!app.tools?.includes(name)) throw new Error(`Das Werkzeug ${name} ist nicht erlaubt. Erlaube es unter «Meine Apps»`); return callTool(line, name, args); },
  async dokuChannels(line, app) {
    const use = ['kanaele_zeigen', 'uebersicht'].find(n => app.tools?.includes(n) && line.tools?.some(t => t.name === n)); if (!use) return null;
    const list = channelsOf(await callTool(line, use, {})); if (list) this.dokuKanaele = {at: Date.now(), list}; return list;
  },
  /** Die Schemas kommen beim Verbinden frisch. Eine alte Version ohne Auftrags-ID oder Sprache wird abgewiesen. */
  dokuSchema(line) {
    const tool = n => line.tools?.find(x => x.name === n), off = DOKU_MUST.filter(n => !tool(n)); if (off.length) throw new Error(`Diese Version von RED Atlas Studio ist zu alt. Es fehlt: ${off.join(', ')}`);
    const knows = (n, k) => { const p = tool(n).inputSchema?.properties; return !p || Object.hasOwn(p, k); };
    if (!knows('doku_anlegen', 'auftrag') || !knows('sprachfassung_abgeben', 'sprache')) throw new Error('Diese Version von RED Atlas Studio ist zu alt: Ihre Werkzeuge kennen keine Auftrags-ID oder keine Sprache');
  },
  /** Liest den Stand im Studio und schreibt ihn je Sprache in den Auftrag. */
  async dokuRead(line, app, out) {
    const s = await this.dokuCall(line, app, 'doku_stand', {id: out.film, video: out.film}); if (!Array.isArray(s.fassungen)) throw new Error('doku_stand liefert keine Sprachfassungen. Passt die Version von RED Atlas Studio?');
    for (const f of s.fassungen) if (typeof f?.sprache === 'string') out.sprachen[f.sprache] = {...out.sprachen[f.sprache], status: String(f.status ?? 'fehlt'), text: String(f.text ?? '').slice(0, 300), simuliert: f.simuliert === true};
    out.rev = s.video?.rev ?? s.rev ?? out.rev ?? null; out.naechster = String(s.naechster_schritt ?? '').slice(0, 400); out.gesamt = String(s.gesamt ?? '');
    return {kanal: s.video?.kanal ?? null, szenen: Array.isArray(s.szenen) ? s.szenen.length : Number(s.szenen) || 0};
  },
  /** Fortschritt mit der neuesten Version. Lehnt das Studio ab, liest RED Loop neu und versucht es einmal. Melden hält den Auftrag nie auf. */
  async dokuMelden(task, line, app, out, auftrag, wer, text) {
    for (let i = 0; i < 2; i++) {
      try { await this.dokuRead(line, app, out); await this.dokuCall(line, app, 'arbeit_melden', {id: out.film, video: out.film, auftrag, version: out.rev, text, schritt: text, wer}); return true; }
      catch (error) { if (i || !/veraltet|version|rev/i.test(error.message)) { const note = `Fortschritt nicht gemeldet: ${error.message.slice(0, 200)}`; if (!task.notes.includes(note)) task.notes.push(note); return false; } }
    } return false;
  },
  /** Die Vorschau. Sie rechnet nichts und legt nichts an, sie liest höchstens die Kanäle im Studio. */
  async dokuPlan(body) {
    const d = readDoku(body), app = this.atlasApp(), stop = [], fehlt = [], hinweise = [], zugriffe = [], probe = Boolean(d.medien), sprachen = [d.basis, ...d.weitere];
    if (!app) stop.push('Verbinde zuerst RED Atlas Studio unter «Verbindungen»');
    else {
      const off = DOKU_MUST.filter(t => !app.list?.some(x => x.name === t)), no = DOKU_MUST.filter(t => !off.includes(t) && !app.tools?.includes(t));
      if (off.length) stop.push(`Diese Version von RED Atlas Studio ist zu alt. Es fehlt: ${off.join(', ')}`);
      if (no.length) stop.push(`Erlaube zuerst die Werkzeuge für Dokumentationen. Neu dazu: ${no.join(', ')}`);
      let list = this.dokuKanaele && Date.now() - this.dokuKanaele.at < 120_000 ? this.dokuKanaele.list : null;
      if (!list && !off.length) try { const line = await this.atlasLine(app, 60_000); try { list = await this.dokuChannels(line, app); } finally { await line.end(); } } catch (error) { fehlt.push(`RED Atlas Studio antwortet nicht: ${error.message}`); }
      if (list && !list.includes(d.kanal)) stop.push(`Den Kanal «${d.kanal}» gibt es im Studio nicht. Da sind: ${list.join(', ') || 'keine'}`); else if (!list) hinweise.push('Die Kanäle liessen sich nicht lesen. Das Studio prüft den Kanal beim Start');
      zugriffe.push({was: 'RED Atlas Studio', wo: 'lokal', text: probe ? 'Film anlegen, Szenen setzen, Sprachfassungen ablegen' : 'Film anlegen. Die KI setzt Szenen und legt Fassungen ab'});
    }
    if (probe) {
      const m = await findMedia(d.medien, sprachen); if (!m) stop.push(`Den Ordner gibt es nicht: ${d.medien}`);
      else for (const l of sprachen) { const lack = [['bild', 'MP4'], ['ton', 'Ton (M4A oder WAV)'], ['untertitel', 'SRT oder VTT']].filter(([k]) => !m[l][k]).map(([, n]) => n); if (lack.length) fehlt.push(`${l}: ${lack.join(', ')} fehlt im Ordner. Diese Sprache bleibt offen`); }
      zugriffe.push({was: 'Testdateien aus deinem Ordner', wo: 'lokal', text: 'Werden ins Studio kopiert und als simuliert markiert. Nichts verlässt den PC'});
      if (d.stimme !== 'dateien') hinweise.push('Mit Testdateien entsteht keine Stimme. Der Ton kommt aus den Dateien');
    } else {
      if (d.profil === 'lokal') stop.push('Die KI auf deinem Rechner ist für Dokumentationen noch nicht getestet. Nimm Testdateien oder ein anderes Modellprofil');
      else if (d.profil === 'gemini') { if (!this.engines.gemini?.ready) stop.push('Gemini CLI: Einrichtung nötig. Unter Agenten siehst du, was fehlt'); zugriffe.push({was: 'Gemini CLI', wo: 'cloud', text: 'Thema, Titel und Szenentexte gehen zu Google'}); }
      else { const e = ENGINES[this.config.roles.research]; zugriffe.push({was: e?.label ?? 'KI für Recherche', wo: e?.readOnly ? 'lokal' : 'cloud', text: 'Szenen und Texte schreiben. Thema, Titel und Szenentexte verlassen den PC'}); }
      if (STIMMEN[d.stimme].google) { stop.push('Gemini TTS: Einrichtung nötig. Eine Ersatzstimme gibt es nicht'); zugriffe.push({was: 'Gemini TTS', wo: 'cloud', text: 'Sprechertext geht zu Google'}); }
      else if (d.stimme === 'supertonic') zugriffe.push({was: 'Supertonic in der Werkstatt', wo: 'lokal', text: 'Sprechertext je Sprache'});
      else hinweise.push('Ohne Stimme braucht die KI fertige Tondateien. Fehlen sie, bleibt die Sprache offen');
    }
    const kosten = probe ? 'keine, alles lokal' : 'unbekannt';
    if (d.budget !== null && kosten === 'unbekannt') hinweise.push('Die Kosten sind unbekannt. Das Budget lässt sich vorher nicht prüfen. Kostenpflichtige Dienste bleiben aus');
    return {ok: !stop.length, auftrag: d, ziel: {kanal: d.kanal, film: d.film || null, titel: d.titel, thema: d.thema}, sprachen, modus: probe ? 'probe' : 'ki', simuliert: probe, zugriffe, stop, fehlt, hinweise, aufwand: `${sprachen.length} ${sprachen.length === 1 ? 'Sprache' : 'Sprachen'}, je Bild, Ton und Untertitel`, kosten, budget: d.budget};
  },
  /** Jetzt, heute Nacht oder zu einer Startzeit. Zwei Klicks hintereinander ergeben einen einzigen Auftrag.
   *  Gab es denselben Auftrag schon (gleiches Formular), entsteht nie ein zweiter Film:
   *  Ist er abgebrochen, macht er selbst weiter. Ist er fertig, nimmt der neue Auftrag denselben Film und dieselbe Auftrags-ID. */
  async dokuStart(body, {night = false, start = null} = {}) {
    const d = readDoku(body), key = dokuKey(d), startAt = readStart(start, this.now().getTime()), wait = this.dokuStarting ??= new Map(); if (wait.has(key)) return wait.get(key);
    const job = (async () => {
      const plan = await this.dokuPlan(body); if (!plan.ok) throw new Error(plan.stop[0]);
      const docs = this.state.tasks.filter(t => t.kind === 'doku');
      const old = docs.find(t => OPEN.includes(t.status) && (t.doku?.key === key || d.film && (t.doku?.film === d.film || t.out?.doku?.film === d.film))); if (old) return {id: old.id, schon: true};
      const done = docs.findLast(t => t.doku?.key === key);
      if (done && !done.archived && ['fehler', 'gestoppt'].includes(done.status)) { Object.assign(done, {night, startAt}); await this.resume(done.id); return {id: done.id, schon: false, weiter: true}; }
      const film = d.film || done?.out?.doku?.film || done?.doku?.film || '', auftrag = done ? done.out?.doku?.auftrag ?? done.doku?.auftrag ?? `loop-${done.id}` : null;
      const project = typeof body.project === 'string' && this.state.projects.some(p => p.id === body.project) ? body.project : this.state.projects[0]?.id; if (!project) throw new Error('Lege zuerst ein Projekt an');
      const name = d.titel || `Film ${d.film}`, t = await this.addTask({project, kind: 'doku', night, text: `Dokumentation: ${name}\n\nKanal: ${d.kanal}\nSprachen: ${plan.sprachen.join(', ')}\nLänge: ${d.laenge} Sekunden, ${d.format}${d.thema ? `\nThema: ${d.thema}` : ''}${d.medien ? '\nTestdateien, simuliert' : ''}${done ? `\nWeiter mit ${film ? `Film ${film}` : 'demselben Film'} aus dem früheren Auftrag` : ''}`, engines: !d.medien && d.profil === 'gemini' ? {research: 'gemini'} : null, extra: {doku: {...d, film, key, ...(auftrag ? {auftrag, vorher: done.id} : {})}, ...(startAt ? {startAt} : {})}});
      return {id: t.id, schon: false, ...(done ? {film: film || null} : {})};
    })().finally(() => wait.delete(key));
    wait.set(key, job); return job;
  },
  /** Ein Auftrag, ein Film, ein Lauf. Nach einem Abbruch geht es bei der offenen Sprache weiter, fertige Sprachen bleiben. */
  async do_doku(task, project, signal) {
    const app = this.atlasApp(); if (!app) throw new Error('Verbinde zuerst RED Atlas Studio unter «Verbindungen»');
    const d = task.doku; if (!d) throw new Error('Dokumentationen legst du unter «Meine Apps» an');
    const missing = DOKU_MUST.filter(t => !app.tools?.includes(t)); if (missing.length) throw new Error(`Erlaube zuerst die Werkzeuge für Dokumentationen, unter «Meine Apps». Es fehlt: ${missing.join(', ')}`);
    if (!task.apps.includes(app.id)) task.apps = [...task.apps, app.id];
    // Ein Folgeauftrag zum selben Formular arbeitet mit der Auftrags-ID des früheren weiter. So bleibt es ein Film und ein Lauf.
    const auftrag = d.auftrag || `loop-${task.id}`, sprachen = [d.basis, ...d.weitere], out = task.out.doku ??= {auftrag, film: d.film || null, simuliert: Boolean(d.medien), sprachen: {}, naechster: ''}, save = () => { task.updated = Date.now(); return this.changed(); };
    const open = () => sprachen.filter(l => LEER.includes(out.sprachen[l]?.status ?? 'fehlt'));
    let line = await this.atlasLine(app, 30 * 60_000), wer = 'RED Loop';
    try {
      this.dokuSchema(line); wer = who(line, 'auftrag_nehmen');
      const list = await this.dokuChannels(line, app); if (list && !list.includes(d.kanal)) throw new Error(`Den Kanal «${d.kanal}» gibt es im Studio nicht`);
      // Mit derselben Auftrags-ID gibt das Studio denselben Film zurück, auch wenn RED Loop mittendrin neu startet.
      if (!out.film) { const r = await this.dokuCall(line, app, 'doku_anlegen', {kanal: d.kanal, titel: d.titel, thema: d.thema || d.titel, laenge: d.laenge, format: d.format, basissprache: d.basis, sprachen: d.weitere, auftrag, wer: who(line, 'doku_anlegen')}); out.film = filmOf(r); if (!out.film) throw new Error('RED Atlas Studio hat keine Film-ID zurückgegeben'); await save(); }
      let seen = await this.dokuRead(line, app, out); if (seen.kanal && seen.kanal !== d.kanal) throw new Error(`Der Film ${out.film} gehört zum Kanal «${seen.kanal}», nicht zu «${d.kanal}»`); await save();
      if (signal.aborted) return {status: 'gestoppt'};
      if (!open().length) { for (const l of sprachen) out.sprachen[l] = {...out.sprachen[l], schon: true}; }
      else if (d.medien) {
        const m = await findMedia(d.medien, sprachen); if (!m) throw new Error(`Den Ordner mit den Testdateien gibt es nicht mehr: ${d.medien}`);
        // Läuft schon ein anderer Auftrag oder arbeitet Hermes schon daran, sagt das Studio nein. Dann gibt es keinen zweiten Lauf.
        await this.dokuCall(line, app, 'auftrag_nehmen', {id: out.film, video: out.film, auftrag, wer});
        if (!seen.szenen) { await this.dokuCall(line, app, 'szenen_setzen', {id: out.film, video: out.film, szenen: await testScenes(m, sprachen, d), wer}); seen = await this.dokuRead(line, app, out); }
        for (const l of open()) {
          if (signal.aborted) return {status: 'gestoppt'};
          const f = m[l]; if (!f.bild || !f.ton || !f.untertitel) { out.sprachen[l] = {...out.sprachen[l], status: 'fehlt', text: 'Keine Testdateien für diese Sprache im Ordner'}; await save(); continue; }
          const r = await this.dokuCall(line, app, 'sprachfassung_abgeben', {id: out.film, video: out.film, sprache: l, bild: f.bild, ton: f.ton, untertitel: f.untertitel, simuliert: true, stimme: 'aus den Testdateien', modell: 'keins, Testdateien', wer, auftrag, version: out.rev});
          out.sprachen[l] = {status: String(r.zustand?.status ?? 'abgegeben'), text: String(r.zustand?.text ?? '').slice(0, 300), simuliert: true, schon: r.schon_da === true}; await save();
          await this.dokuMelden(task, line, app, out, auftrag, wer, `Sprachfassung ${l} abgegeben (simuliert, Testdateien)`);
        }
      } else {
        await line.end(); line = null;
        const a = await this.ask(task, 'research', `Stelle im RED Atlas Studio eine Dokumentation fertig, ganz ohne Rückfragen. Am Projekt in diesem Ordner änderst du nichts.\n\nFILM: ${out.film} im Kanal «${d.kanal}»\nTitel: ${d.titel || '-'}\nThema: ${d.thema || '-'}\nLänge: ${d.laenge} Sekunden, Format ${d.format}\nSprachen: ${sprachen.join(', ')}, Hauptsprache ${d.basis}\nStimme: ${d.stimme}\nAUFTRAGS-ID: ${auftrag}. Gib sie bei auftrag_nehmen und arbeit_melden immer mit, bei arbeit_melden mit der neuesten rev aus doku_stand als version.\nOFFEN: ${open().join(', ')}. Fertige Sprachen lässt du, wie sie sind.\n\nSo gehst du vor:\n1. Lies doku_stand.\n2. Nimm den Auftrag mit auftrag_nehmen. Sagt das Studio, dass schon jemand daran arbeitet, hörst du sofort auf.\n3. Fehlen Szenen, setze sie mit szenen_setzen: Text je Sprache und die Herkunft jedes Bildes. Ein erzeugtes Bild ist nie «historisch».\n4. Belege Aussagen mit beleg_dazu. Erfundene Personen und Sätze sind «fiktiv».\n5. Gib je offene Sprache sprachfassung_abgeben mit Bild, Sprecherton und Untertitel ab. Sind es Testdaten, setze simuliert.\n6. Melde jeden Schritt mit arbeit_melden.\n\nPrüfen, freigeben, posten und kostenpflichtige Dienste darfst du nie. Fehlt die Stimme für eine Sprache, bleibt sie offen. Keine Ersatzstimme in einer anderen Sprache.\n\nSag am Schluss in höchstens sechs kurzen Sätzen, welche Sprachen fertig sind und was fehlt.\n\nAUFTRAG:\n${task.text}`, signal);
        if (a.end) return a.end; if (a.skipped) throw new Error('Dafür braucht es eine KI, die verbundene Apps benutzen kann'); task.out.ai = a.text;
        line = await this.atlasLine(app, 120_000);
      }
      await this.dokuRead(line, app, out); await save();
    } finally { await line?.end(); }
    const rest = open(), bad = sprachen.filter(l => out.sprachen[l]?.status === 'technik_fehler'), say = l => { const s = out.sprachen[l] ?? {status: 'fehlt'}; return `${l.toUpperCase()}: ${STATUS[s.status] ?? s.status}${s.schon ? ', war schon da' : ''}${s.simuliert ? ', simuliert' : ''}`; };
    task.out.research = `${out.simuliert ? 'SIMULIERT: Testdaten, kein echtes Ergebnis. ' : ''}Film ${out.film} im Kanal «${d.kanal}», Auftrag ${auftrag}.\n${sprachen.map(say).join('\n')}${out.naechster ? `\n\nNächster Schritt: ${out.naechster}` : ''}\nPrüfen und freigeben kannst nur du, im RED Atlas Studio.${task.out.ai ? `\n\n${task.out.ai}` : ''}`;
    if (rest.length) return {status: 'fehler', error: `Noch offen: ${rest.join(', ')}. «Nochmals versuchen» macht dort weiter`};
    if (bad.length) return {status: 'fehler', error: `Technische Fehler in: ${bad.join(', ')}. Die Dateien im Studio ansehen`};
    return null;
  },
};
