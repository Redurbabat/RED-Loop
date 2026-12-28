/** Dem Agenten etwas sagen, Bilder von jeder Seite, Bericht zum Dauerlauf und der heutige Tag auf einen Blick. */
import {randomBytes} from 'node:crypto';
import {existsSync} from 'node:fs';
import {appendFile, mkdir, readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {readRuns} from './trace.mjs';
import {plainError} from './plain.mjs';
import {loadTime} from './besser.mjs';

const names = list => (list ?? []).map(x => x.name), cut = (text, n) => { const s = String(text ?? '').trim(); return s.length > n ? `${s.slice(0, n)} …` : s; };
const DONE = ['freigabe', 'fertig'], SIZES = [['Computer', 1280, 800, false], ['Tablet', 820, 1180, true], ['Handy', 390, 844, true]], PAGES = 5;
/** Links derselben App, auch mit Raute. Abmelden und Dateien bleiben weg. */
const LINKS = `[...new Set([...document.querySelectorAll('a[href]')].filter(a => a.origin === location.origin && !a.download && !/\\.(?:pdf|zip|png|jpe?g|svg|xml|json|csv|txt)$/i.test(a.pathname) && !/log-?out|abmelden|sign-?out|delete|l(?:oe|ö)schen/i.test(a.href + a.textContent)).map(a => a.href))].slice(0, 60)`;
const placeName = url => { const u = new URL(url), p = decodeURIComponent(`${u.pathname}${u.hash}`).replace(/^\/|\/$|index\.html?$/g, '').replace(/^#\/?/, ''); return cut(p || 'Start', 50); };

export const today = {
  /** Was du sagst, bekommen alle Agenten, die danach noch arbeiten. `now` bricht den laufenden Schritt ab und beginnt ihn mit deinem Hinweis neu. */
  async tell(id, text, now = false, images = []) {
    const task = this.task(id); text = String(text ?? '').trim(); if (!text || text.length > 5000) throw new Error('Bitte schreib etwas, höchstens 5000 Zeichen');
    if (!Array.isArray(images) || images.length > 1) throw new Error('Ein Bild pro Nachricht'); for (const name of images) { if (/\.(pdf|txt)$/.test(name)) throw new Error('Bitte ein Bild'); await this.upload(name); }
    // Eine Zeichnung geht als Vorlage mit. Bei einem fertigen Auftrag gehört sie zum neuen.
    if (images.length && !['fertig', 'ausgelassen'].includes(task.status)) { task.images ??= []; if (task.images.length >= 5) throw new Error('Höchstens 5 Anhänge pro Auftrag'); task.images.push(...images); text += `\n(Die Stelle ist auf dem Bild «vorlage-${task.images.length}» rot markiert.)`; } else if (images.length) text += '\n(Die Stelle ist auf dem Bild «vorlage-1» rot markiert.)';
    const said = async () => { const dir = this.talkDir(id), r = `ich${Date.now().toString(36)}${randomBytes(2).toString('hex')}`; await mkdir(dir, {recursive: true, mode: 0o700}); await appendFile(path.join(dir, 'text.jsonl'), `${JSON.stringify({r, t: 'me', at: Date.now(), text})}\n`, {mode: 0o600}); };
    if (task.status === 'freigabe') { await this.change(id, text); await said(); return {how: 'aendern'}; }
    if (task.status === 'frage') { await this.answer(id, text); await said(); return {how: 'antwort'}; }
    if (['fertig', 'ausgelassen'].includes(task.status)) { const next = await this.addTask({project: task.project, kind: task.kind === 'design' ? 'design' : 'build', text: `${text}\n\nDas gehört zum fertigen Auftrag «${task.title}».`, images, after: task.commit && !task.undone ? id : null}); return {how: 'neu', task: next.id}; }
    (task.said ??= []).push({at: Date.now(), text}); task.said.splice(0, task.said.length - 20); await said(); this.log('info', 'Dein Hinweis ist beim Agenten', task);
    if (now && this.running.has(id)) await this.stop(id);
    if (['gestoppt', 'fehler'].includes(task.status)) await this.resume(id); else await this.changed(); return {how: now ? 'sofort' : 'spaeter'};
  },
  // ---- Suchen und merken
  /** Sucht in dem, was die Agenten gesagt haben. Titel und Berichte findet schon findTasks. */
  async findTalks(query, skip = []) {
    const words = String(query ?? '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8), hits = []; if (!words.length) return hits; const tasks = this.state.tasks.filter(t => !skip.includes(t.id)).sort((a, b) => b.updated - a.updated).slice(0, 300);
    for (const t of tasks) { if (hits.length >= 30) break; const raw = await readFile(path.join(this.talkDir(t.id), 'text.jsonl'), 'utf8').catch(() => ''); if (!raw || !words.every(w => raw.toLowerCase().includes(w))) continue;
      const said = readRuns(raw).flatMap(r => r.items.filter(x => x.t === 'say').map(x => ({who: r.label, text: x.text}))), hit = said.find(x => words.every(w => x.text.toLowerCase().includes(w))); if (!hit) continue; const flat = hit.text.replace(/\s+/g, ' '), at = Math.max(0, flat.toLowerCase().indexOf(words[0]) - 60);
      hits.push({id: t.id, title: t.title, project: t.project, status: t.status, updated: t.updated, archived: Boolean(t.archived), talk: true, text: `${hit.who}: ${at ? '… ' : ''}${cut(flat.slice(at), 220)}`}); }
    return hits;
  },
  async star(id, run, on) { const task = this.task(id); if (!/^[a-z0-9]{1,40}$/.test(run)) throw new Error('Unbekannte Stelle'); const list = (task.stars ?? []).filter(x => x !== run); if (on) list.push(run); task.stars = list.slice(-50); await this.changed(); return {stars: task.stars}; },
  saidText(task) { return task.said?.length ? `HINWEISE DES BESITZERS WÄHREND DER ARBEIT (gelten vor Auftrag und Plan, der neueste zuletzt):\n${task.said.map(s => `- ${s.text}`).join('\n')}` : null; },

  // ---- Bilder von jeder Seite, ohne eigenen Befehl
  seesPages(project) { return (Boolean(project.serve) || ['', 'dist', 'public', 'docs'].some(f => existsSync(path.join(project.path, f, 'index.html')))) && project.pages !== 'aus' && !project.shot && !project.iosScheme && this.hasChrome(); },
  async shootPages(task, project, signal, stem) {
    let site, browser; const made = [];
    try {
      browser = await this.openChrome({signal}); site = await this.openSite(task, project, signal); const page = await browser.page({width: 1280, height: 800}); await page.looks('light', [{name: 'prefers-reduced-motion', value: 'reduce'}]).catch(() => {});
      const ms = await loadTime(page, site.url); if (!ms) await page.go(site.url); this.notePace(task, path.basename(stem), ms); const start = await page.run('location.href'), seen = new Set(), urls = []; for (const u of [start, ...await page.run(LINKS)]) { const key = u.replace(/\/?#?$/, ''); if (!seen.has(key) && !(key.includes('#') && !/#[!/]/.test(key))) { seen.add(key); urls.push(u); } }
      for (const [i, url] of urls.slice(0, PAGES).entries()) for (const [device, width, height, phone] of SIZES) {
        if (signal.aborted) return made; await page.size(width, height, 1, phone); await page.go(url); const file = `${stem}-${i}-${device.toLowerCase()}.png`; await writeFile(file, await page.photo(), {mode: 0o600}); made.push({name: `${placeName(url)}, ${device}`, file});
      }
      if (urls.length > PAGES) this.log('info', `${urls.length} Seiten gefunden, die ersten ${PAGES} sind fotografiert`, task);
    } catch (error) { if (!signal.aborted) { const note = `Keine Bilder der Seiten: ${error.message}`; if (!task.notes.includes(note)) task.notes.push(note); this.log('warn', note, task); } }
    finally { await browser?.close(); await site?.stop(); }
    return made;
  },

  // ---- Bericht und Tag
  resultOf(t) { return {id: t.id, title: t.title, project: t.project, status: t.status, tested: t.tested, error: t.error ? cut(t.error, 300) : null, plain: plainError(t.error), what: cut(t.out.develop ?? t.out.research ?? t.simple?.text, 900), v: t.updated, idea: Boolean(t.shift && !t.order), liked: t.liked ?? null, before: names(t.before), after: names(t.photos), ms: (t.history ?? []).reduce((n, x) => n + x.ms, 0)}; },
  shiftResult() { const s = this.state.shift; if (!s) return null; return {project: s.project, from: s.from, ended: s.ended, until: s.until, why: s.why, notes: s.notes, tasks: s.done.map(id => this.state.tasks.find(t => t.id === id)).filter(Boolean).map(t => this.resultOf(t))}; },
  /** Ein Tag: was fertig wurde, was dich braucht, was schiefging und wer wie lange gearbeitet hat. */
  day(back = 0) {
    const d = this.now(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - Math.max(0, Math.min(60, Math.floor(Number(back)) || 0))); const from = d.getTime(); d.setDate(d.getDate() + 1); const to = d.getTime(), here = at => at >= from && at < to;
    const tasks = this.state.tasks.filter(t => here(t.updated) && !['check', 'undo'].includes(t.kind)).sort((a, b) => b.updated - a.updated), pick = states => tasks.filter(t => states.includes(t.status)).slice(0, 60).map(t => this.resultOf(t)), steps = this.store.stats.steps.filter(x => here(x.at)), work = {};
    for (const x of steps) if (x.engine) work[x.engine] = (work[x.engine] ?? 0) + x.ms; const tests = steps.filter(x => x.step === 'test' && ['ok', 'rot'].includes(x.result));
    return {from, back: Number(back) || 0, done: pick(['fertig']), waits: pick(['freigabe', 'frage']), bad: pick(['fehler']), open: tasks.filter(t => ['wartet', 'laeuft', 'pausiert', 'limit', 'gestoppt'].includes(t.status)).length, work: Object.entries(work).map(([engine, ms]) => ({engine, ms})).sort((a, b) => b.ms - a.ms), tests: {all: tests.length, good: tests.filter(x => x.result === 'ok').length}, line: this.dayLine(from, to), next: back > 0 ? [] : this.nextSteps(), weeks: back > 0 ? null : this.weeks(), back: this.undoable().map(t => ({id: t.id, title: t.title, project: t.project})), reminders: back > 0 ? [] : this.reminderList()};
  },
};
