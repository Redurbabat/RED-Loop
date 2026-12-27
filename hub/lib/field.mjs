/** Apps prüfen, zweiter Teil: Härtetest, kaputte Links, Klick-Tests, Android und die Überwachung der Live-Seite. */
import {randomBytes} from 'node:crypto';
import path from 'node:path';
import {findAdb, findApk, walkAndroid} from './android.mjs';
import {run} from './exec.mjs';
import {asPlaywright, record, replay, stepText} from './flows.mjs';
import * as repo from './git.mjs';
import {certDays, crawl, linkReport, probeLive} from './links.mjs';
import {PARTS, tough, toughReport} from './tough.mjs';
import {readFile, rm} from 'node:fs/promises';

const EVERY = 5 * 60_000, DAY = 86_400_000, one = (n, a, b) => `${n} ${n === 1 ? a : b}`;
export const liveUrl = text => { text = String(text ?? '').trim(); if (!text) return ''; if (!URL.canParse(text) || !/^https?:$/.test(new URL(text).protocol)) throw new Error('Die Live-Adresse muss mit https:// beginnen'); return new URL(text).href; };
export const field = {
  async inBrowser(task, project, signal, work, options = {}) { let site, browser; try { browser = await this.openChrome({signal, ...options}); site = await this.openSite(task, project, signal); return await work(browser, site.url); } catch (error) { if (signal.aborted) return {status: 'gestoppt'}; throw error; } finally { await browser?.close(); await site?.stop(); await repo.cleanup(task.worktree).catch(() => {}); } },
  async do_tough(task, project, signal) {
    const want = Object.keys(PARTS).filter(k => task.text.includes(PARTS[k])), parts = want.length ? want : Object.keys(PARTS);
    return this.inBrowser(task, project, signal, async (browser, url) => { const r = await tough(browser, url, {signal, parts, log: text => this.log('out', text, task)}); if (signal.aborted) return {status: 'gestoppt'}; if (!r.done.length) throw new Error(r.notes[0] ?? 'Es liess sich nichts prüfen'); task.photos = await this.keepShots(task, r.photos.slice(0, 14)); task.photo = task.photos[0]?.file ?? null; task.out.research = toughReport(r, parts); this.log(r.found.length ? 'warn' : 'done', task.out.research.split('\n')[0], task); return null; });
  },
  /** Ist eine Live-Adresse eingetragen, wird sie geprüft, sonst die App auf diesem Rechner. */
  async do_links(task, project, signal) {
    const outside = this.may(project.id, 'web'), live = project.liveUrl && outside, go = async url => { const r = await crawl(url, {signal, outside, log: text => this.log('out', text, task)}); if (signal.aborted) return {status: 'gestoppt'}; if (!r.pages) throw new Error(`${url} ${r.wrong[0]?.why ?? 'antwortet nicht'}`); task.out.research = `${linkReport(r, url)}${outside ? '' : '\n\nFremde Seiten wurden nicht geprüft, das Internet ist in diesem Projekt gesperrt.'}`; this.log(r.wrong.length ? 'warn' : 'done', task.out.research.split('\n')[0].replaceAll('*', ''), task); return null; };
    if (live) return go(project.liveUrl); let site; try { site = await this.openSite(task, project, signal); return await go(site.url); } catch (error) { if (signal.aborted) return {status: 'gestoppt'}; throw error; } finally { await site?.stop(); await repo.cleanup(task.worktree).catch(() => {}); }
  },

  // ---- Klick-Tests
  flowsOf(id) { return (this.state.flows ??= []).filter(f => f.project === id); },
  async do_record(task, project, signal) {
    if (process.platform === 'linux' && !process.env.DISPLAY && !this.fakeRecord) throw new Error('Zum Vorklicken braucht es einen Bildschirm'); task.recording = true; await this.changed(); this.finishing ??= new Set(); this.finishing.delete(task.id);
    try { return await this.inBrowser(task, project, signal, async (browser, url) => {
      const {steps} = await (this.fakeRecord ?? record)(browser, url, {signal, done: () => this.finishing.has(task.id), log: text => this.log('out', text, task)}); if (signal.aborted) return {status: 'gestoppt'}; if (!steps.some(s => s.do !== 'see')) throw new Error('Es wurde nichts geklickt'); if (this.flowsOf(project.id).length >= 50) throw new Error('Höchstens 50 Klick-Tests pro Projekt');
      const name = task.text.split('\n')[0].slice(0, 80), flow = {id: randomBytes(4).toString('hex'), project: project.id, name: name === 'Klick-Test aufnehmen' ? `Klick-Test ${this.flowsOf(project.id).length + 1}` : name, steps, at: Date.now(), last: null}; this.state.flows.push(flow); task.out.research = `«${flow.name}» ist gespeichert:\n\n${steps.map((s, i) => `${i + 1}. ${stepText(s)}`).join('\n')}${steps.some(s => s.do === 'geheim') ? '\n\nEin Passwort nimmt RED Loop nie auf. An dieser Stelle hält der Test an.' : ''}`; return null;
    }, {show: !this.fakeRecord}); } finally { task.recording = false; this.finishing.delete(task.id); }
  },
  finishRecording(id) { const task = this.task(id); if (!task.recording) throw new Error('Hier wird nichts aufgenommen'); (this.finishing ??= new Set()).add(id); },
  async do_flows(task, project, signal) {
    const all = this.flowsOf(project.id); if (!all.length) throw new Error('Es gibt noch keinen Klick-Test. Nimm zuerst einen auf');
    return this.inBrowser(task, project, signal, async (browser, url) => { const lines = [], photos = []; let bad = 0; for (const f of all) { if (signal.aborted) return {status: 'gestoppt'}; this.log('out', f.name, task); const r = await replay(browser, url, f, {signal}); if (!r) return {status: 'gestoppt'}; f.last = {ok: r.ok, at: Date.now(), why: r.why}; if (!r.ok) { bad++; photos.push({name: `${f.name}, hier klemmt es`, data: r.photo}); } lines.push(`- ${r.ok ? 'Geht' : '**Geht nicht**'}: ${f.name}${r.ok ? '' : `. Schritt ${Math.min(r.at + 1, f.steps.length)} von ${f.steps.length}: ${r.why}`}`); }
      task.photos = await this.keepShots(task, photos.slice(0, 12)); task.photo = task.photos[0]?.file ?? null; task.out.research = `${bad ? `**${one(bad, 'Klick-Test geht', 'Klick-Tests gehen')} nicht**, ${all.length - bad} von ${all.length} gehen.` : `${all.length === 1 ? 'Der Klick-Test geht' : `Alle ${all.length} Klick-Tests gehen`}.`}\n\n${lines.join('\n')}`; this.log(bad ? 'warn' : 'done', task.out.research.split('\n')[0].replaceAll('*', ''), task); return null; });
  },
  async changeFlow(id, {name, remove} = {}) { const list = this.state.flows ?? [], f = list.find(x => x.id === id); if (!f) throw new Error('Diesen Klick-Test gibt es nicht mehr'); if (remove) this.state.flows = list.filter(x => x !== f); else if (String(name ?? '').trim()) f.name = String(name).trim().slice(0, 80); await this.changed(); return {list: this.flowsOf(f.project)}; },
  flowFile(id) { const f = (this.state.flows ?? []).find(x => x.id === id); if (!f) throw new Error('Diesen Klick-Test gibt es nicht mehr'); return {name: `${f.name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'klick-test'}.spec.ts`, text: asPlaywright(f, this.project(f.project).serveUrl?.replace(/\$\{?PORT\}?/g, '3000') || 'http://localhost:3000/')}; },

  // ---- Android
  async walkDroid(task, project, signal) {
    const file = await (this.findAdb ?? findAdb)(), adb = async args => { const r = await run(file, args, {signal, timeout: 120_000, maxOutput: 20_000_000}); if (r.reason === 'start') throw new Error('Das Programm adb fehlt. Es kommt mit Android Studio'); if (r.code !== 0 && !signal.aborted && !/^(logcat|exec-out)$/.test(args[0])) throw new Error(`Android: ${r.out.trim().slice(-300)}`); return r.out; };
    const list = (await adb(['devices'])).split('\n').slice(1).map(l => l.trim().split(/\s+/)).filter(l => l[1] === 'device'); if (!list.length) throw new Error('Kein Android-Gerät gefunden. Starte einen Emulator oder schliess ein Handy an und erlaube USB-Debugging'); const serial = (list.find(l => l[0].startsWith('emulator')) ?? list[0])[0], on = args => adb(['-s', serial, ...args]);
    const r = await this.shell(process.platform === 'win32' ? '.\\gradlew.bat assembleDebug' : 'sh ./gradlew assembleDebug', task, signal, {}, 30 * 60_000); if (signal.aborted) return {status: 'gestoppt'}; if (r.code !== 0) throw new Error(`Die App baut nicht: ${r.out.trim().slice(-400)}`); const app = await findApk(task.worktree); if (!app) throw new Error('Nach dem Bauen gibt es keine App-Datei'); await on(['install', '-r', '-t', app.file]);
    const temp = path.join(task.worktree, repo.ATTACHED, 'bild.png'), {mkdir} = await import('node:fs/promises'); await mkdir(path.dirname(temp), {recursive: true}); const shot = async () => { await on(['shell', 'screencap', '-p', '/sdcard/red-loop.png']); await on(['pull', '/sdcard/red-loop.png', temp]); const data = await readFile(temp); await rm(temp, {force: true}); return data; };
    const d = await walkAndroid({adb: on, pkg: app.pkg, shot, signal, log: text => this.log('out', text, task), ...this.droidPace}); if (signal.aborted) return {status: 'gestoppt'}; await on(['shell', 'rm', '-f', '/sdcard/red-loop.png']).catch(() => {}); task.photos = await this.keepShots(task, d.photos.slice(0, 18)); task.photo = task.photos[0]?.file ?? null; await repo.cleanup(task.worktree).catch(() => {});
    task.out.walk = task.out.research = [`Auf ${serial}: ${one(d.clicks, 'Knopf', 'Knöpfe')} gedrückt, ${one(d.screens, 'Ansicht', 'Ansichten')} gesehen, ${d.found.length ? one(d.found.length, 'Fund', 'Funde') : 'nichts gefunden'}.`, ...(d.found.length ? ['', ...d.found.slice(0, 40).map(f => `- **${f.level}**: ${f.what}. Ort: ${f.where.slice(0, 3).join('; ')}`)] : []), '', `Nicht geprüft: Wischen, Eingabefelder${d.risky.length ? `, Knöpfe mit Folgen (${d.risky.slice(0, 8).map(x => `«${x}»`).join(', ')})` : ''}${d.late || d.rest ? ', weitere Knöpfe' : ''}.`].join('\n'); this.log(d.found.length ? 'warn' : 'done', task.out.walk.split('\n')[0], task); return null;
  },

  // ---- Live-Seite
  liveOf(id) { return (this.state.live ??= {})[id] ?? null; },
  /** Alle fünf Minuten. Gemeldet wird erst beim zweiten Fehler, damit ein Schluckauf niemanden weckt. */
  async watchLive({now = this.now().getTime(), force = null} = {}) {
    const all = this.state.live ??= {}; for (const k of Object.keys(all)) if (!this.state.projects.some(p => p.id === k && p.liveUrl)) delete all[k]; const due = this.state.projects.filter(p => p.liveUrl && (force === p.id || force === null && now - (all[p.id]?.at ?? 0) >= EVERY)); if (!due.length || this.probing) return; this.probing = true;
    try { await Promise.all(due.map(async p => {
      const old = all[p.id]?.url === p.liveUrl ? all[p.id] : {url: p.liveUrl, list: [], fails: 0, down: null, cert: null, certAt: 0}, r = await (this.probeLive ?? probeLive)(p.liveUrl, p.liveText ?? ''), s = all[p.id] = {...old, at: now, ok: r.ok, ms: r.ms, why: r.why ?? null, fails: r.ok ? 0 : old.fails + 1}; s.list = [...old.list, [now, r.ok ? r.ms : -1]].slice(-288);
      if (!r.ok && s.fails === 2) { s.down = now; this.log('error', `${p.name}: Die Live-Seite ${r.why}`); this.notify(`Live-Seite gestört: ${p.name}. Sie ${r.why}.`, {url: '/#projekte', tag: `live-${p.id}`}); } else if (r.ok && old.down) { s.down = null; const min = Math.max(1, Math.round((now - old.down) / 60_000)); this.log('done', `${p.name}: Die Live-Seite geht wieder`); this.notify(`Die Live-Seite von ${p.name} geht wieder. Sie war etwa ${one(min, 'Minute', 'Minuten')} gestört.`, {url: '/#projekte', tag: `live-${p.id}`}); }
      if (now - s.certAt > DAY && r.ok) { s.certAt = now; s.cert = await (this.certDays ?? certDays)(p.liveUrl, now); if (s.cert !== null && s.cert <= 14) this.notify(`Das Zertifikat der Live-Seite von ${p.name} läuft in ${one(Math.max(0, s.cert), 'Tag', 'Tagen')} ab.`, {url: '/#projekte', tag: `cert-${p.id}`}); }
    })); } finally { this.probing = false; } await this.changed();
  },
};
