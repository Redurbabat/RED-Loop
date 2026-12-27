/** «Alles echt testen»: probiert jede eingerichtete Verbindung wirklich aus. Jede KI bekommt eine winzige Frage, Telegram und Handy eine Nachricht. */
import {mkdir} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {ENGINES} from './engines.mjs';
import {run} from './exec.mjs';
import {homeStatus} from './home.mjs';

class Off extends Error {}
const off = text => { throw new Off(text); };

export const trial = {
  /** `send` kommt vom Server: Telegram und Handy kennt nur er. */
  async trialRun(send = {}) {
    if (this.trying) return this.trying;
    const one = async (label, view, work) => { const from = Date.now(); try { return {label, view, state: 'ok', note: await work(), ms: Date.now() - from}; } catch (error) { return {label, view, state: error instanceof Off ? 'aus' : 'rot', note: this.hide(String(error.message)).slice(0, 240), ms: Date.now() - from}; } };
    const ask = async id => {
      const e = this.engines[id]; Object.assign(e, await this.probeEngine(id, this.config)); if (!e.ready) off(e.note || 'Nicht eingerichtet'); if (this.blocked(id)) off('Das Limit ist gerade erreicht, darum nicht gefragt');
      const cwd = path.join(this.store.home, 'chat'); await mkdir(cwd, {recursive: true, mode: 0o700});
      const a = await this.runEngine(id, {config: this.config, cwd, prompt: 'Das ist ein Verbindungstest. Antworte nur mit dem Wort OK.', signal: AbortSignal.timeout(90_000), onActivity() {}}); if (a.usage) this.noteUsage(id, a.usage);
      if (a.limit) { e.blockedUntil = a.limit.resetsAt ?? null; off('Verbunden, aber das Limit ist erreicht'); } if (!a.ok) throw new Error(a.stopped ? 'Keine Antwort innert 90 Sekunden' : a.error); if (!a.text?.trim()) throw new Error('Die Antwort war leer'); return 'Hat geantwortet';
    };
    this.trying = (async () => {
      const {partner, house, homeServer} = this.config;
      const list = await Promise.all([
        ...Object.keys(ENGINES).map(id => one(ENGINES[id].label, 'agenten', () => ask(id))),
        one('GitHub', 'verbindungen', async () => { const r = await run('gh', ['api', 'user', '--jq', '.id'], {timeout: 20_000}); if (r.reason === 'start') off('Die GitHub CLI ist nicht installiert'); if (r.code !== 0) throw new Error('Nicht angemeldet oder keine Verbindung'); return 'Angemeldet'; }),
        one('Telegram', 'einstellungen', async () => { if (!send.telegram) off('Nicht eingerichtet'); if (!await send.telegram()) throw new Error('Nachricht konnte nicht gesendet werden. Schlüssel und Chat-Nummer prüfen'); return 'Nachricht geschickt. Ist sie angekommen?'; }),
        one('Handy-Mitteilung', 'einstellungen', async () => { if (!send.phone) off('Noch kein Gerät eingerichtet'); if (!await send.phone()) throw new Error('Die Mitteilung kam nicht durch'); return 'Mitteilung geschickt. Ist sie angekommen?'; }),
        one('Von unterwegs', 'einstellungen', async () => { const host = this.awayHost(); if (!host) off('Der Zugang ist gerade zu'); const r = await fetch(`https://${host}/`, {signal: AbortSignal.timeout(15_000)}).catch(() => { throw new Error('Die Adresse antwortet von aussen nicht'); }); if (r.status >= 500) throw new Error(`Cloudflare meldet ${r.status}`); return 'Von aussen erreichbar'; }),
        one('Zweiter Rechner', 'einstellungen', async () => { if (!partner?.url) off('Nicht eingerichtet'); await this.partnerCall('stand'); return 'Antwortet'; }),
        one('Home Assistant', 'verbindungen', async () => { if (!house?.token) off('Nicht eingerichtet'); await this.houseAsk('/api/'); if (!house.lamp) return 'Antwortet, noch keine Lampe gewählt'; await this.houseLamp(true); return 'Antwortet. Die Lampe zeigt jetzt den Stand'; }),
        one('Red Home', 'verbindungen', async () => { if (!homeServer?.url || !homeServer?.token) off('Nicht eingerichtet'); await homeStatus(homeServer); return 'Antwortet'; }),
      ]);
      this.state.trial = {at: this.now().getTime(), list, system: `${{win32: 'Windows', darwin: 'macOS', linux: 'Linux'}[process.platform] ?? process.platform} ${os.release()}, Node ${process.versions.node}`}; await this.changed(); const bad = list.filter(x => x.state === 'rot'); this.log(bad.length ? 'warn' : 'info', bad.length ? `Echter Test: ${bad.map(x => x.label).join(', ')} geht nicht` : 'Echter Test: alles Eingerichtete geht'); return this.state.trial;
    })().finally(() => { this.trying = null; });
    return this.trying;
  },
};
