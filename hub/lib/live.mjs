/** Live-Anzeige auf dem Sperrbildschirm des iPhones. Apple stellt sie zu, darum braucht es einen Push-Schlüssel aus deinem Entwicklerkonto. */
import {createHash, sign} from 'node:crypto';
import http2 from 'node:http2';
import {brief} from './shortcut.mjs';

const b = o => Buffer.from(JSON.stringify(o)).toString('base64url');
export const BUNDLE = 'com.bbtred.redloop.hub';
export const liveState = hub => { const s = brief(hub), t = s.auftraege[0]; return {titel: s.pause ? 'Pause' : t?.titel?.slice(0, 80) ?? 'Nichts zu tun', projekt: t?.projekt?.slice(0, 40) ?? '', prozent: t?.prozent ?? 0, laufen: s.laufen, warten: s.warten, pause: s.pause}; };
export class Live {
  constructor(hub, {hosts = ['https://api.push.apple.com', 'https://api.sandbox.push.apple.com'], gap = 5000} = {}) { Object.assign(this, {hub, hosts, gap, last: '', timer: null, pass: null}); hub.on?.('change', () => this.soon()); }
  get config() { return this.hub.config.apple; }
  get ready() { return Boolean(this.config?.pushKey && this.config.pushKeyId && this.config.team); }
  /** Höchstens fünf Geräte. Ein neuer Schein ersetzt den alten desselben Geräts. */
  async add({schein, geraet}) { if (!/^[0-9a-f]{40,400}$/i.test(schein ?? '')) throw new Error('Ungültige Anmeldung'); const name = String(geraet ?? 'iPhone').slice(0, 60), list = (this.hub.state.livePhones ?? []).filter(d => d.name !== name && d.token !== schein); this.hub.state.livePhones = [...list, {token: schein, name, at: Date.now()}].slice(-5); this.last = ''; await this.hub.store.saveState(); this.soon(); return {bereit: this.ready}; }
  async remove(schein) { this.hub.state.livePhones = (this.hub.state.livePhones ?? []).filter(d => d.token !== schein); await this.hub.store.saveState(); }
  soon() { if (this.timer || !this.ready || !this.hub.state.livePhones?.length) return; this.timer = setTimeout(() => { this.timer = null; this.send().catch(error => this.hub.log('warn', `Live-Anzeige: ${error.message}`)); }, this.gap); this.timer.unref(); }
  /** Apple verlangt, denselben Ausweis 20 bis 60 Minuten zu benutzen. */
  ticket(now = Date.now()) { const c = this.config, who = createHash('sha256').update(c.pushKey + c.pushKeyId + c.team).digest('hex'); if (!this.pass || this.pass.who !== who || now - this.pass.at > 45 * 60_000) { const text = `${b({alg: 'ES256', kid: c.pushKeyId})}.${b({iss: c.team, iat: Math.floor(now / 1000)})}`; this.pass = {who, at: now, text: `${text}.${sign('sha256', Buffer.from(text), {key: c.pushKey, dsaEncoding: 'ieee-p1363'}).toString('base64url')}`}; } return this.pass.text; }
  async send() {
    const state = liveState(this.hub), key = JSON.stringify(state); if (key === this.last || !this.ready) return 0; const urgent = !this.last || JSON.parse(this.last).warten !== state.warten; this.last = key; let done = 0;
    const now = Math.floor(Date.now() / 1000), body = JSON.stringify({aps: {timestamp: now, event: 'update', 'content-state': state, 'stale-date': now + 3600, ...(urgent && state.warten ? {alert: {title: 'RED Loop', body: state.warten === 1 ? 'Ein Auftrag wartet auf dich' : `${state.warten} Aufträge warten auf dich`}} : {})}});
    for (const d of [...this.hub.state.livePhones ?? []]) { let r; for (const host of d.test ? [this.hosts[1]] : this.hosts) { r = await this.post(host, d.token, body, urgent ? '10' : '5'); if (r.status !== 400 || !/BadDeviceToken/.test(r.text)) { if (host === this.hosts[1] && r.status === 200) d.test = true; break; } }
      if (r.status === 200) done++; else if (r.status === 410 || /BadDeviceToken|Unregistered|ExpiredToken/.test(r.text)) await this.remove(d.token); else throw new Error(`Apple antwortet mit ${r.status} ${r.text.slice(0, 80)}`); }
    return done;
  }
  post(host, token, body, priority) { return new Promise((yes, no) => { const line = http2.connect(host), end = f => v => { line.close(); f(v); }; line.setTimeout(20_000, () => { line.destroy(); no(new Error('Apple antwortet nicht')); }); line.on('error', () => no(new Error('Apple ist nicht erreichbar'))); const q = line.request({':method': 'POST', ':path': `/3/device/${token}`, authorization: `bearer ${this.ticket()}`, 'apns-topic': `${BUNDLE}.push-type.liveactivity`, 'apns-push-type': 'liveactivity', 'apns-priority': priority, 'apns-expiration': '0'}); let status = 0, text = ''; q.setEncoding('utf8'); q.on('response', h => { status = h[':status']; }); q.on('data', d => { text += d; }); q.on('end', () => end(yes)({status, text})); q.on('error', () => end(no)(new Error('Apple ist nicht erreichbar'))); q.end(body); }); }
}
