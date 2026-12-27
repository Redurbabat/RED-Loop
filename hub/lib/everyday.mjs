/** Alltag: Ruhezeiten, Erinnerungen, alte Bilder und der nächtliche Selbsttest. */
import {randomBytes} from 'node:crypto';
import {readFile, rm, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {dayName, due, minutes} from './clock.mjs';
import {run} from './exec.mjs';

const DAY = 86_400_000, ALL = [0, 1, 2, 3, 4, 5, 6], REPEAT = {'': null, tag: 1, woche: 7};

export const everyday = {
  // ---- Ruhezeit
  quietNow() { const q = this.config.quiet; if (!q?.enabled) return false; const now = this.now(), m = now.getHours() * 60 + now.getMinutes(), a = minutes(q.start), b = minutes(q.end); return a < b ? m >= a && m < b : m >= a || m < b; },
  /** In der Ruhezeit wartet eine Meldung. `loud` geht immer: selbst gestellte Erinnerungen und neue Geräte. */
  async quietly(text, options, send) {
    if (options?.loud || !this.quietNow()) return send(text, options);
    const list = this.state.held ??= []; list.push({at: this.now().getTime(), text: String(text).slice(0, 600)}); list.splice(0, list.length - 50); await this.changed();
  },
  async releaseHeld() {
    const list = this.state.held; if (!list?.length || this.quietNow()) return; this.state.held = []; await this.changed(); if (list.length === 1) return this.notify(list[0].text);
    await this.notify(`Während der Ruhezeit: ${list.length} Meldungen\n${list.slice(-12).map(x => `- ${x.text.split('\n')[0].slice(0, 160)}`).join('\n')}${list.length > 12 ? '\nDie älteren stehen im Protokoll.' : ''}`);
  },

  // ---- Erinnerungen
  reminderList() { return [...this.state.reminders ?? []].sort((a, b) => a.at - b.at); },
  async addReminder({text, at, every = ''}) {
    text = String(text ?? '').trim(); if (!text || text.length > 300) throw new Error('Woran soll ich dich erinnern? Höchstens 300 Zeichen'); at = Number(at); if (!Number.isFinite(at) || at <= this.now().getTime()) throw new Error('Bitte einen Zeitpunkt in der Zukunft wählen'); if (!Object.hasOwn(REPEAT, every)) throw new Error('Unbekannte Wiederholung');
    const list = this.state.reminders ??= []; if (list.length >= 100) throw new Error('Höchstens 100 Erinnerungen'); const r = {id: randomBytes(4).toString('hex'), text, at, every}; list.push(r); await this.changed(); return r;
  },
  async dropReminder(id) { const list = this.state.reminders ?? [], rest = list.filter(r => r.id !== id); if (rest.length === list.length) throw new Error('Diese Erinnerung gibt es nicht mehr'); this.state.reminders = rest; await this.changed(); },
  /** Zuerst weiterstellen und speichern, dann melden. So kommt nach einem Absturz nichts doppelt. */
  async remindClock() {
    const now = this.now().getTime(), ready = this.reminderList().filter(r => r.at <= now); if (!ready.length) return;
    for (const r of ready) { const step = REPEAT[r.every]; if (!step) { this.state.reminders = this.state.reminders.filter(x => x !== r); continue; } const d = new Date(r.at); while (d.getTime() <= now) d.setDate(d.getDate() + step); r.at = d.getTime(); }
    await this.changed(); for (const r of ready) { this.log('info', `Erinnerung: ${r.text}`); await this.notify(`Erinnerung: ${r.text}`, {loud: true, url: '/#auftraege', tag: `erinnerung-${r.id}`}); }
  },

  // ---- Alte Bilder
  /** Nur Bilder von abgeschlossenen Aufträgen, und nur wenn es eingeschaltet ist. Bericht, Änderungen und Gespräch bleiben. */
  async dropOldShots() {
    const days = this.config.shotDays; if (!(days > 0)) return 0; const before = this.now().getTime() - days * DAY; let n = 0;
    for (const t of this.state.tasks) if (['fertig', 'ausgelassen'].includes(t.status) && t.updated < before && (t.photo || t.photos?.length || t.before?.length) && !this.running.has(t.id)) { await rm(path.join(this.store.home, 'shots', t.id), {recursive: true, force: true}); Object.assign(t, {photo: null, photos: null, before: null, diffs: null}); n++; }
    if (n) { this.log('info', `Bilder von ${n} alten ${n === 1 ? 'Auftrag' : 'Aufträgen'} gelöscht`); await this.changed(); } return n;
  },

  // ---- Selbsttest
  async selfTest() {
    if (this.testing) return this.testing;
    const one = async (label, work) => { try { return {label, ok: true, note: await work()}; } catch (error) { return {label, ok: false, note: this.hide(String(error.message)).slice(0, 200)}; } }, need = (ok, text) => { if (!ok) throw new Error(text); };
    this.testing = (async () => {
      const list = await Promise.all([
        one('Speichern', async () => { const file = path.join(this.store.home, `probe-${process.pid}.tmp`), text = randomBytes(16).toString('hex'); try { await writeFile(file, text, {mode: 0o600}); need(await readFile(file, 'utf8') === text, 'Geschriebenes kommt anders zurück'); } finally { await rm(file, {force: true}); } return 'Schreiben und Lesen geht'; }),
        one('Sicherung', async () => { const name = (await this.store.listBackups()).find(n => /\d$/.test(n)); need(name, 'Es gibt noch keine Sicherung'); const old = await this.store.readBackup(name); need(Array.isArray(old?.state?.tasks) && old.config, 'Die Sicherung ist nicht lesbar'); return `Vom ${name.split('-').reverse().map(Number).join('.')} lässt sich lesen, ${old.state.tasks.length} ${old.state.tasks.length === 1 ? 'Auftrag' : 'Aufträge'}`; }),
        one('Protokoll', async () => { need((await this.audit.read()).whole, 'Eine Zeile wurde nachträglich geändert'); return 'Unverändert'; }),
        one('Git', async () => { const r = await run('git', ['--version'], {timeout: 10_000}); need(r.code === 0, 'Git antwortet nicht'); return 'Bereit'; }),
        one('Speicherplatz', async () => { const {free} = await this.space(); need(!(free < 5 * 2 ** 30), 'Weniger als 5 GB frei'); return Number.isFinite(free) ? `${Math.round(free / 2 ** 30)} GB frei` : 'Unbekannt'; }),
        one('KI', async () => { if (!Object.values(this.engines).some(e => e.ready)) await this.refreshEngines(); const ready = Object.values(this.engines).filter(e => e.ready).length; need(ready, 'Keine KI ist bereit'); return `${ready} bereit`; }),
        ...(this.selfUrl ? [one('Dashboard', async () => { for (const f of ['/', '/app.js', '/style.css']) { const r = await fetch(this.selfUrl + f, {signal: AbortSignal.timeout(10_000)}); need(r.ok && (await r.text()).length > 100, `${f} fehlt`); } return 'Antwortet'; })] : []),
      ]);
      const was = new Set((this.state.selfTest?.list ?? []).filter(x => !x.ok).map(x => x.label)), fresh = list.filter(x => !x.ok && !was.has(x.label)); this.state.selfTest = {at: this.now().getTime(), day: dayName(this.now()), list}; await this.changed();
      if (fresh.length) { this.log('warn', `Selbsttest: ${fresh.map(x => `${x.label}: ${x.note}`).join(', ')}`); await this.notify(`Selbsttest von RED Loop: ${fresh.length === 1 ? 'Ein Punkt stimmt' : `${fresh.length} Punkte stimmen`} nicht.\n${fresh.map(x => `- ${x.label}: ${x.note}`).join('\n')}`, {url: '/#einstellungen', tag: 'selbsttest'}); } else this.log('info', 'Selbsttest: alles in Ordnung');
      return this.state.selfTest;
    })().finally(() => { this.testing = null; });
    return this.testing;
  },
  async everydayClock() {
    await this.remindClock(); await this.releaseHeld(); const now = this.now(), today = dayName(now); if (this.shotsDay !== today) { this.shotsDay = today; await this.dropOldShots(); }
    if (this.config.selfTest !== false && due({days: ALL, time: '04:00', last: this.state.selfTest?.day}, now)) await this.selfTest();
  },
};
