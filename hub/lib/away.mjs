/** Von unterwegs: ein Tunnel über Cloudflare, nur auf Knopfdruck. Hinein kommt nur, wer den QR-Code von diesem Rechner hat. */
import {createHash, randomBytes} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import path from 'node:path';
import {run} from './exec.mjs';
import {findProgram, isWin} from './windows.mjs';

const sha = text => createHash('sha256').update(text).digest('hex'), CODE = 10 * 60_000, QUICK = /https:\/\/([a-z0-9]+(?:-[a-z0-9]+)+\.trycloudflare\.com)\b/, READY = /Registered tunnel connection|Connection [0-9a-f-]{8,} registered/i;
/** Nach so vielen Stunden schliesst sich der Zugang von selbst, wenn die Adresse zufällig ist. */
export const HOURS = [1, 4, 12, 24];

export const away = {
  awayView() { const a = this.away, own = this.config.away; return {state: a?.state ?? 'zu', url: a?.host && a.state === 'offen' ? `https://${a.host}` : null, until: a?.until ?? null, error: a?.error ?? null, own: own?.host ? {host: own.host, auto: own.auto === true} : null}; },
  /** Die Adresse, unter der gerade jemand von aussen kommen darf. */
  awayHost() { return this.away?.state === 'offen' ? this.away.host : null; },
  async awayOpen({hours = 4, port}, exec = run) {
    if (this.away && ['startet', 'offen'].includes(this.away.state)) throw new Error('Der Zugang ist schon offen'); if (!HOURS.includes(hours)) throw new Error('Wie lange soll der Zugang offen bleiben?');
    if (exec === run && isWin && !findProgram('cloudflared')) throw new Error('Zuerst Cloudflare Tunnel installieren');
    const own = this.config.away?.host ? this.config.away : null, stop = new AbortController(), a = this.away = {state: 'startet', host: own?.host ?? null, until: own ? null : Date.now() + hours * 3_600_000, error: null, code: null, stop}; let last = '';
    // Eine eigene Einstellungsdatei von cloudflared würde die zufällige Adresse verhindern. Darum bekommt es eine leere.
    const empty = path.join(this.store.home, 'tunnel.yml'); if (!own) await writeFile(empty, '', {mode: 0o600}); if (stop.signal.aborted) return this.awayView();
    const args = own ? ['tunnel', '--no-autoupdate', 'run'] : ['tunnel', '--config', empty, '--no-autoupdate', '--url', `http://127.0.0.1:${port}`], env = {...process.env, ...(own ? {TUNNEL_TOKEN: own.token} : {})};
    let found, seen = false; const opened = new Promise(yes => { found = yes; }), timer = setTimeout(() => { a.error = 'Cloudflare hat nicht geantwortet. Prüfe das Internet'; stop.abort(); }, 60_000);
    const onLine = line => { const m = own ? null : line.match(QUICK); if (m && m[1] !== 'api.trycloudflare.com') a.host = m[1]; if (/\bERR\b|error|failed/i.test(line)) last = line.replace(/^\S+\s+(?:ERR|INF|WRN)\s+/, '').slice(0, 200); if (READY.test(line)) seen = true; if (a.state === 'startet' && a.host && seen) { a.state = 'offen'; clearTimeout(timer); found(); } };
    a.done = exec('cloudflared', args, {env, signal: stop.signal, timeout: 2_147_000_000, onLine, maxOutput: 100_000}).then(async r => {
      clearTimeout(timer); clearTimeout(a.end); const was = a.state; if (this.away !== a) return; a.state = 'zu'; a.code = null;
      if (!stop.signal.aborted) a.error = r.reason === 'start' ? 'Cloudflare Tunnel ist nicht installiert' : was === 'offen' ? 'Die Verbindung zu Cloudflare ist abgebrochen' : last || 'Cloudflare Tunnel ist nicht gestartet';
      // Zu ist der Zugang schon. Klemmt nur das Speichern, darf RED Loop deswegen nicht abstürzen.
      await this.awayForget().catch(error => this.log('warn', `Geräte von unterwegs nicht gespeichert: ${error.message}`)); if (was === 'offen') await this.protocol('Zugang von unterwegs geschlossen'); found(); this.emit('change');
    });
    this.emit('change'); await opened; if (a.state !== 'offen') throw new Error(a.error ?? 'Abgebrochen');
    if (a.until) { a.end = setTimeout(() => this.awayClose(), a.until - Date.now()); a.end.unref?.(); } await this.protocol('Zugang von unterwegs geöffnet'); this.emit('change'); return this.awayView();
  },
  async awayClose() { const a = this.away; if (!a) return this.awayView(); a.error = null; a.stop.abort(); await a.done; return this.awayView(); },
  /** Zufällige Adressen kommen nie wieder. Geräte, die darüber kamen, werden darum abgemeldet. */
  async awayForget() { if (this.config.away?.host) return; const n = this.config.devices?.length ?? 0; this.config.devices = (this.config.devices ?? []).filter(d => !d.far); if (this.config.devices.length !== n) await this.store.saveConfig(); },
  /** Gilt zehn Minuten und genau einmal. Ein neuer Code macht den alten ungültig. */
  awayCode() { const a = this.away; if (a?.state !== 'offen') throw new Error('Der Zugang ist nicht offen'); const code = randomBytes(16).toString('hex'); a.code = {hash: sha(code), until: Date.now() + CODE}; return {link: `https://${a.host}/#koppeln=${code}`, until: a.code.until}; },
  awayPair(code, now = Date.now()) { const c = this.away?.code; if (!c || c.until < now || c.hash !== sha(String(code))) return false; this.away.code = null; return true; },
  /** Eigene Domain mit festem Tunnel. Der Schlüssel kommt aus dem Cloudflare-Konto und verlässt diesen Rechner nur dorthin. */
  async awayOwn({host, token, auto = false}) {
    if (this.away && this.away.state !== 'zu') throw new Error('Zuerst den Zugang schliessen'); host = String(host ?? '').trim().toLowerCase().replace(/^https:\/\//, '').replace(/\/$/, ''); if (!host) { this.config.away = null; await this.store.saveConfig(); await this.awayForget(); return this.awayView(); }
    if (!/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(host)) throw new Error('Bitte nur den Namen eingeben, zum Beispiel loop.beispiel.ch'); if (host.endsWith('.trycloudflare.com')) throw new Error('Diese Adresse ist zufällig und bleibt nicht. Es braucht eine eigene Domain');
    token = String(token ?? '').trim().replace(/^.*\s/, '') || (this.config.away?.host === host ? this.config.away.token : ''); if (!/^[\w+/=-]{40,2000}$/.test(token)) throw new Error('Der Schlüssel des Tunnels stimmt nicht'); this.config.away = {host, token, auto: auto === true}; await this.store.saveConfig(); await this.protocol('Eigene Adresse für unterwegs gespeichert'); return this.awayView();
  },
};
