/** Home Assistant: Eine Lampe zeigt den Stand, ein Zähler den Stromverbrauch. RED Loop spricht nur mit der eingetragenen Adresse. */
import {isIP} from 'node:net';
import {brief, order} from './shortcut.mjs';
const ORDER = 'input_text.red_loop_befehl', STAND = 'input_text.red_loop_stand', FRESH = 10 * 60_000;
/** Das kommt in Home Assistant hinein. RED Loop holt den Befehl dort ab, es braucht keinen offenen Eingang. */
export const VOICE = `input_text:
  red_loop_befehl:
    name: RED Loop Befehl
    max: 255
  red_loop_stand:
    name: RED Loop Stand
    max: 255

automation red_loop:
  - alias: RED Loop Befehl
    mode: queued
    trigger:
      - platform: conversation
        command:
          - "Sag RED Loop {befehl}"
          - "Auftrag für RED Loop {befehl}"
    action:
      - service: input_text.set_value
        target:
          entity_id: input_text.red_loop_befehl
        data:
          value: "{{ trigger.slots.befehl[:255] }}"
      - set_conversation_response: "Gebe ich weiter."
  - alias: RED Loop Stand
    trigger:
      - platform: conversation
        command: "Was macht RED Loop"
    action:
      - set_conversation_response: "{{ states('input_text.red_loop_stand') }}"
`;
const LIGHT = /^light\.[a-z0-9_]{1,100}$/, METER = /^sensor\.[a-z0-9_]{1,100}$/;
/** Offen ohne https nur im eigenen Netz, sonst ginge der Schlüssel lesbar durchs Internet. */
export function houseUrl(text) {
  const u = URL.canParse(text) ? new URL(text) : null, host = u?.hostname ?? '', near = /^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+)$/.test(host) && (host === 'localhost' || isIP(host)) || /^[\w-]+(\.local)?$/.test(host);
  if (!u || u.username || !(u.protocol === 'https:' || (u.protocol === 'http:' && near))) throw new Error('Bitte die Adresse von Home Assistant eingeben, zum Beispiel http://homeassistant.local:8123'); return u.origin;
}
export const COLORS = {warten: [255, 90, 0], fehler: [255, 0, 20], laufen: [0, 90, 255], ruhe: [0, 190, 80]};
export const house = {
  async houseAsk(route, body) {
    const {url, token} = this.config.house ?? {}; if (!url || !token) throw new Error('Verbinde zuerst Home Assistant');
    const r = await fetch(new URL(route, url), {method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(8000), headers: {authorization: `Bearer ${token}`, ...(body ? {'content-type': 'application/json'} : {})}, body: body && JSON.stringify(body)}).catch(() => { throw new Error('Home Assistant ist nicht erreichbar'); });
    if (!r.ok) throw new Error(r.status === 401 ? 'Home Assistant nimmt den Schlüssel nicht an' : `Home Assistant antwortet mit ${r.status}`); return r.json();
  },
  async houseSet(b) {
    const old = this.config.house, c = {...old}; if (b.remove) { this.config.house = null; await this.store.saveConfig(); this.protocol('Home Assistant getrennt'); return; }
    if (typeof b.url === 'string' && b.url) c.url = houseUrl(b.url.trim()); if (typeof b.token === 'string' && b.token.trim()) c.token = b.token.trim().slice(0, 1000);
    for (const [k, x] of [['lamp', LIGHT], ['meter', METER]]) if (typeof b[k] === 'string') { if (b[k] && !x.test(b[k])) throw new Error('Unbekanntes Gerät'); c[k] = b[k]; }
    if (typeof b.blink === 'boolean') c.blink = b.blink; if (typeof b.voice === 'boolean') { c.voice = b.voice; this.houseSaid = null; } if (b.price !== undefined) { const p = Number(String(b.price).replace(',', '.')); if (!(p >= 0 && p < 10)) throw new Error('Bitte den Preis pro Kilowattstunde eingeben, zum Beispiel 0.27'); c.price = p; }
    this.config.house = c; try { await this.houseAsk('/api/'); } catch (error) { this.config.house = old; throw error; } await this.store.saveConfig(); if (!old?.token) this.protocol('Home Assistant verbunden'); this.houseColor = null;
  },
  async houseView() {
    const c = this.config.house; if (!c?.token) return {connected: false}; const base = {connected: true, url: c.url, lamp: c.lamp ?? '', meter: c.meter ?? '', blink: c.blink !== false, voice: c.voice === true, voiceNote: c.voice ? this.voiceNote ?? null : null, voiceText: VOICE, price: c.price ?? null, days: this.state.power ?? {}};
    try { const list = await this.houseAsk('/api/states'), item = x => ({id: x.entity_id, name: String(x.attributes?.friendly_name ?? x.entity_id).slice(0, 80)}); return {...base, lamps: list.filter(x => LIGHT.test(x.entity_id)).map(item).slice(0, 300), meters: list.filter(x => METER.test(x.entity_id) && ['W', 'kW'].includes(x.attributes?.unit_of_measurement)).map(item).slice(0, 300), watts: this.housePower ?? null}; } catch (error) { return {...base, note: error.message}; }
  },
  houseMood() { const t = this.state.tasks; return t.some(x => ['freigabe', 'frage'].includes(x.status)) ? 'warten' : this.running.size ? 'laufen' : t.some(x => x.status === 'fehler' && Date.now() - x.updated < 86_400_000) ? 'fehler' : 'ruhe'; },
  /** Schaltet nur bei einem Wechsel. Hast du die Lampe selbst ausgemacht, bleibt sie aus. */
  async houseLamp(force = false) {
    const lamp = this.config.house?.lamp; if (!lamp) return; const mood = this.houseMood(); if (!force && mood === this.houseColor) return; const now = await this.houseAsk(`/api/states/${lamp}`); if (!force && now.state !== 'on') { this.houseColor = mood; return; }
    await this.houseAsk('/api/services/light/turn_on', {entity_id: lamp, rgb_color: COLORS[mood], brightness_pct: mood === 'ruhe' ? 20 : 60}); const fresh = mood !== this.houseColor; this.houseColor = mood;
    // Kommt etwas zum Freigeben dazu, blinkt sie kurz. Manche Lampen können das nicht, dann bleibt es bei der Farbe.
    if (fresh && mood === 'warten' && this.config.house.blink !== false && !this.quietNow()) await this.houseAsk('/api/services/light/turn_on', {entity_id: lamp, flash: 'long'}).catch(() => {});
  },
  /** Rechnet Watt über die Zeit in Kilowattstunden pro Tag um. */
  async houseMeter() {
    const meter = this.config.house?.meter; if (!meter) return; const now = Date.now(), last = this.houseAt; if (last && now - last.at < 55_000) return; const s = await this.houseAsk(`/api/states/${meter}`), raw = Number(s.state); if (!Number.isFinite(raw)) return; const watts = raw * (s.attributes?.unit_of_measurement === 'kW' ? 1000 : 1);
    if (last && now - last.at < 600_000) { const d = this.now(), key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, days = this.state.power ??= {}, day = days[key] ??= {kwh: 0, work: 0}, kwh = (watts + last.watts) / 2 * (now - last.at) / 3.6e9; day.kwh += kwh; if (this.running.size) day.work += kwh; for (const k of Object.keys(days).sort().slice(0, -60)) delete days[k]; }
    this.houseAt = {at: now, watts}; this.housePower = Math.round(watts);
  },
  /** Führt einen gesprochenen Satz aus und gibt die Antwort zurück. Freigeben geht per Stimme nie. */
  async voiceDo(text) {
    const t = text.trim().replace(/[.!?]+$/, ''); if (/^(mach(e)? )?(eine )?pause$/i.test(t)) { await this.pauseAll(true); return 'Pause nach dem laufenden Schritt.'; } if (/^((mach(e)?|arbeite) )?weiter$/i.test(t)) { await this.pauseAll(false); return 'Es geht weiter.'; }
    if (/^(not-?)?stopp?$/i.test(t)) { const {stopped} = await this.stopAll(); return stopped ? 'Alles angehalten.' : 'Es lief nichts. Alles ist pausiert.'; } return (await order(this, {text: t}, 'haus')).text;
  },
  /** Holt den Befehl ab und leert das Feld zuerst, damit nichts zweimal läuft. Altes verfällt. */
  async houseVoice() {
    if (!this.config.house?.voice) return; const say = value => this.houseAsk('/api/services/input_text/set_value', {entity_id: STAND, value: value.slice(0, 255)});
    let s; try { s = await this.houseAsk(`/api/states/${ORDER}`); } catch (error) { this.voiceNote = /404/.test(error.message) ? 'Das Feld für den Befehl fehlt noch in Home Assistant' : error.message; return; } this.voiceNote = null;
    const text = String(s.state ?? '').trim(), stand = brief(this).text;
    if (text && !['unknown', 'unavailable'].includes(text)) {
      await this.houseAsk('/api/services/input_text/set_value', {entity_id: ORDER, value: ''}); const old = Date.now() - Date.parse(s.last_changed) > FRESH; let answer;
      try { answer = old ? 'Der letzte Befehl war zu alt und wurde nicht ausgeführt.' : await this.voiceDo(text); } catch (error) { answer = `Das ging nicht: ${error.message}`; await this.notify(`Sprachbefehl: ${answer}`); }
      if (!old) this.protocol(`Sprachbefehl von Home Assistant: ${text.slice(0, 80)}`); this.houseSaid = brief(this).text; await say(answer); return;
    }
    if (stand !== this.houseSaid) { await say(stand); this.houseSaid = stand; }
  },
  async houseTick() { if (this.housing || !this.config.house?.token) return; this.housing = true; try { await this.houseLamp(); await this.houseMeter(); await this.houseVoice(); this.houseError = null; } catch (error) { if (this.houseError !== error.message) this.log('warn', error.message); this.houseError = error.message; } finally { this.housing = false; } },
};
