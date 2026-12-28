/** Verlässlich: Sicherung wirklich proben, vorhersagen, wann der Speicher voll ist, und den automatischen Start im Auge behalten. */
import {randomBytes} from 'node:crypto';
import {rm} from 'node:fs/promises';
import path from 'node:path';
import {dayName} from './clock.mjs';
import {autostartOn, healAutostart} from './mac.mjs';
import {openStore} from './store.mjs';

const DAY = 86_400_000, GB = 2 ** 30, TIGHT = 5 * GB;
/** In wie vielen Tagen bleiben nur noch 5 GB? Null, wenn der Platz nicht schwindet oder zu wenig gemessen ist. `list`: [{at, free}] */
export function daysLeft(list, now) {
  const seen = list.filter(x => now - x.at < 15 * DAY); if (seen.length < 4) return null; const last = seen.at(-1), t = x => (x.at - seen[0].at) / DAY; if (t(last) < 3) return null;
  const n = seen.length, mt = seen.reduce((a, x) => a + t(x), 0) / n, mf = seen.reduce((a, x) => a + x.free, 0) / n, slope = seen.reduce((a, x) => a + (t(x) - mt) * (x.free - mf), 0) / seen.reduce((a, x) => a + (t(x) - mt) ** 2, 0);
  // Weniger als 100 MB pro Tag ist normales Auf und Ab.
  return slope > -GB / 10 ? null : last.free <= TIGHT ? 0 : Math.ceil((last.free - TIGHT) / -slope);
}

export const steady = {
  /** Spielt eine Sicherung in einem Wegwerf-Ordner ganz zurück, öffnet sie nochmals frisch und zählt nach. Der echte Stand wird dabei nie berührt. Zugänge kommen nicht in den Ordner. */
  async proveBackup(name) {
    name ??= (await this.store.listBackups())[0]; if (!name) throw new Error('Es gibt noch keine Sicherung'); const old = await this.store.readBackup(name); if (typeof old.config?.token !== 'string' || !old.config.token) throw new Error('In der Sicherung fehlen die Einstellungen');
    const home = path.join(this.store.home, `probe-${randomBytes(6).toString('hex')}`), ring = {read: async () => null, write: async () => { throw new Error('Die Probe benutzt keinen Schlüsselbund'); }}, data = {...old, config: {token: 'probe', roles: old.config.roles ?? {}, night: old.config.night ?? {}}};
    try {
      const store = await openStore(home, {ring}); await store.putBackup(name, data); const hub = new this.constructor(store, {engine: async () => ({ok: false, error: 'Probe'}), probeEngine: async () => ({ready: false, note: 'Probe'})}); await hub.restore(name); await store.saveStats();
      const back = await openStore(home, {ring}), have = [back.state.projects.length, back.state.tasks.length], want = [old.state.projects?.length ?? 0, old.state.tasks?.length ?? 0]; if (back.healed.length || have.join() !== want.join()) throw new Error(`Aus der Sicherung kamen ${have[1]} von ${want[1]} Aufträgen zurück`);
      this.state.backupProbe = {at: this.now().getTime(), name, ok: true, projects: want[0], tasks: want[1]};
    } catch (error) { this.state.backupProbe = {at: this.now().getTime(), name, ok: false, why: String(error.message).slice(0, 300)}; }
    finally { await rm(home, {recursive: true, force: true, maxRetries: 5, retryDelay: 100}).catch(() => {}); }
    await this.changed(); this.log(this.state.backupProbe.ok ? 'done' : 'error', this.state.backupProbe.ok ? 'Die Sicherung lässt sich zurückspielen' : `Die Sicherung lässt sich nicht zurückspielen: ${this.state.backupProbe.why}`); return this.state.backupProbe;
  },

  /** Einmal am Tag messen. Reicht der Platz beim jetzigen Tempo keine Woche mehr, kommt die Warnung, bevor es eng wird. */
  async diskForecast() {
    const now = this.now(), list = this.store.stats.disk ??= [], today = dayName(now); if (list.length && dayName(new Date(list.at(-1).at)) === today) return null; const {free} = await this.space(); if (!Number.isFinite(free)) return null;
    list.push({at: now.getTime(), free}); list.splice(0, list.length - 60); await this.store.saveStats(); const days = this.diskDays(); if (!days || days > 7 || now.getTime() - (this.state.diskTold ?? 0) < 7 * DAY) return days;
    this.state.diskTold = now.getTime(); const text = `Der Speicher wird beim jetzigen Tempo in etwa ${days} ${days === 1 ? 'Tag' : 'Tagen'} knapp`; this.log('warn', text); await this.notify(`${text}. Unter Einstellungen kannst du aufräumen.`, {url: '/#einstellungen', tag: 'speicher'}); await this.changed(); return days;
  },
  diskDays() { return daysLeft(this.store.stats.disk ?? [], this.now().getTime()); },

  async autostartCheck({port}) { if (await healAutostart({home: this.store.home, port})) this.log('info', 'Automatischer Start erneuert, der alte Ort stimmte nicht mehr'); this.autostart = process.platform === 'linux' ? null : await autostartOn(); this.emit('change'); },
};
