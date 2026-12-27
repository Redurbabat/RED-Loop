import {homedir} from 'node:os';
import {engineEnv, ENGINES} from './engines.mjs';
import {run} from './exec.mjs';

const LINK = /https:\/\/(?:[\w-]+\.)*(?:claude\.ai|claude\.com|anthropic\.com)\/\S+/, plain = text => text.replace(/\x1b\][^\x07]*\x07|\x1b\[[0-9;?]*[A-Za-z]/g, '');
const OTHER = {'claude-pro': 'claude-max', 'claude-max': 'claude-pro'};
/** Welches Konto ist angemeldet? Adresse und Abo, soweit Claude Code sie nennt. */
export async function whoIs(id, config) {
  const r = await run('claude', ['auth', 'status'], {env: engineEnv(id, config), cwd: homedir(), timeout: 20_000}); if (r.code !== 0) return null;
  try { const x = JSON.parse(r.out.slice(r.out.indexOf('{'), r.out.lastIndexOf('}') + 1)); return x.loggedIn ? {mail: typeof x.email === 'string' ? x.email : null, plan: typeof x.subscriptionType === 'string' ? x.subscriptionType : null} : null; } catch { return null; }
}
/** Anmeldung bei Claude ohne Terminal-Fenster. Das Passwort sieht nur die Seite von Claude, die Anmeldung speichert Claude Code. */
export const account = {
  signView() { if (!this.signing) return null; const {stop, write, ...rest} = this.signing; return rest; },
  signIn(id, mail = '') {
    if (ENGINES[id]?.kind !== 'claude') throw new Error('Diese Anmeldung gibt es hier nicht'); mail = String(mail ?? '').trim(); if (mail && !/^[^\s@<>"'-][^\s@<>"']*@[\w.-]+$/.test(mail)) throw new Error('Bitte eine gültige E-Mail-Adresse eingeben');
    this.signing?.stop?.(); const abort = new AbortController(), s = this.signing = {id, label: ENGINES[id].label, step: 'start', url: null, error: null, mail: null, plan: null, stop: () => abort.abort(), write: null}, mine = () => this.signing === s;
    const go = args => run('claude', ['auth', 'login', ...args], {env: engineEnv(id, this.config), cwd: homedir(), timeout: 15 * 60_000, signal: abort.signal, onInput: write => { s.write = write; }, onLine: line => { const url = plain(line).match(LINK)?.[0]; if (url && !s.url) { s.url = url; s.step = 'open'; this.emit('change'); } }});
    s.done = undefined; const work = (async () => {
      let r = await go(mail ? ['--email', mail] : []); if (mail && !s.url && r.code !== 0 && /unknown option/i.test(r.out)) r = await go([]); if (!mine() || r.reason === 'stopped') return; s.write = null;
      if (r.reason === 'start') throw new Error('Claude Code ist noch nicht installiert'); if (r.reason === 'timeout') throw new Error('Die Anmeldung hat zu lange gedauert. Bitte nochmals starten');
      if (r.code !== 0) { const why = plain(r.out).match(/(?:Couldn't log in|Login failed|Error): *(.+)/i)?.[1]?.replace(/https?:\S+/g, '').trim().slice(0, 160); throw new Error(why ? `Claude hat abgelehnt: ${why}` : 'Claude hat die Anmeldung nicht angenommen. Bitte nochmals starten'); }
      s.step = 'check'; this.emit('change'); const [me, other] = await Promise.all([whoIs(id, this.config), whoIs(OTHER[id], this.config)]); if (!mine()) return;
      if (!me) throw new Error('Claude meldet: nicht angemeldet. Bitte nochmals starten'); Object.assign(s, me); s.step = me.mail && me.mail === other?.mail ? 'same' : 'done'; s.other = ENGINES[OTHER[id]].label; await this.refreshEngines(); this.log(s.step === 'done' ? 'done' : 'warn', s.step === 'done' ? `${s.label} ist angemeldet` : `${s.label} und ${s.other} benutzen dasselbe Konto`);
    })().catch(error => { if (mine()) { s.step = 'error'; s.error = error.message; } }).finally(() => { s.stop = s.write = null; this.emit('change'); });
    this.signed = work; return this.signView();
  },
  signCode(code) {
    code = String(code ?? '').trim(); if (!/^[\w#~.+/=-]{6,3000}$/.test(code)) throw new Error('Das ist kein gültiger Code. Kopiere ihn ganz von der Seite von Claude'); if (!this.signing?.write) throw new Error('Die Anmeldung läuft nicht mehr. Bitte nochmals starten');
    this.signing.write(`${code}\n`); this.signing.step = 'check'; return this.signView();
  },
  async signWho() { const ids = Object.keys(OTHER), all = await Promise.all(ids.map(id => whoIs(id, this.config))); return Object.fromEntries(ids.map((id, i) => [id, all[i]])); },
  signStop() { this.signing?.stop?.(); this.signing = null; },
};
