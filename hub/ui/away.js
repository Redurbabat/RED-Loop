/** Von unterwegs: Zugang über Cloudflare öffnen, QR-Code zeigen, schliessen. Ohne Dauerverbindung fragt die Seite selbst nach. */
import {state} from './falten.js';
import {qrPicture} from './qr.js';
export const isFar = location.protocol === 'https:' && location.hostname.endsWith('.trycloudflare.com');
/** Ersatz für die Dauerverbindung: Der einfache Tunnel von Cloudflare lässt sie nicht durch. Bei schwachem Netz seltener. */
export function follow({onstate, onsystem, onlog, onopen, onlost}) {
  const net = navigator.connection, slow = () => net?.saveData || ['slow-2g', '2g', '3g'].includes(net?.effectiveType); let mark = '', since = Date.now(), timer, lost = true, busy = false;
  const ask = async () => {
    clearTimeout(timer); if (busy) return; busy = true;
    try { const r = await fetch(`/api/stand?seit=${since}&marke=${mark}`, {signal: AbortSignal.timeout(20_000)}); if (r.status === 401) return location.reload(); if (!r.ok) throw new Error(String(r.status)); const d = await r.json(); if (lost) { lost = false; onopen(); } mark = d.mark; since = d.now; if (d.state) onstate(d.state); if (d.system) onsystem(d.system); for (const x of d.logs) onlog(x); }
    catch { lost = true; onlost(); } finally { busy = false; timer = setTimeout(ask, document.hidden ? 30_000 : slow() ? 15_000 : lost ? 5000 : 3000); }
  };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) ask(); }); ask();
}
export function createAway({settings, card}, {h, api, act, toast, confirmed, now}) {
  const box = document.querySelector('#extra-box'), time = t => new Date(t).toLocaleTimeString('de-CH', {hour: '2-digit', minute: '2-digit'}), here = ['127.0.0.1', 'localhost'].includes(location.hostname); let seen = '', job = null, timer, ready = null;
  const close = act(async () => { if (!here && !await confirmed('Danach kommst du von hier nicht mehr hinein. Öffnen geht nur am Rechner selbst.', 'Schliessen')) return; await api('POST', 'away/close', {}); toast('Zugang ist zu'); });
  async function pair() {
    const c = await api('POST', 'away/code', {}); clearTimeout(timer); timer = setTimeout(() => { if (box.open && box.querySelector('.qr')) box.close(); }, c.until - Date.now());
    box.replaceChildren(h('div', {className: 'head'}, h('h1', {id: 'extra-title'}, 'Handy verbinden'), h('button', {type: 'button', onclick: () => box.close()}, 'Schliessen')), h('div', {className: 'stack pairing'}, h('p', {}, 'Öffne die Kamera am Handy, halte sie auf den Code und tippe auf den Link.'), qrPicture(c.link, 'QR-Code zum Verbinden'), h('p', {className: 'hint'}, `Gilt für ein Gerät und bis ${time(c.until)}. Zeig den Code niemandem: Wer ihn scannt, darf alles.`), h('div', {className: 'row'}, h('button', {onclick: act(async () => { await navigator.clipboard.writeText(c.link); toast('Link kopiert'); })}, 'Link kopieren')))); if (!box.open) box.showModal();
  }
  const open = hours => act(async () => { const r = await api('POST', 'away/open', {hours}); if (r.state === 'offen') await pair(); });
  async function install() { if (!await confirmed('Cloudflare Tunnel auf diesem Rechner installieren? Das Programm ist kostenlos und kommt von Cloudflare.', 'Installieren')) return; await api('POST', 'setup/install', {id: 'cloudflared'}); wait(); }
  function wait() { clearTimeout(timer); timer = setTimeout(async () => { try { ({job} = await api('GET', 'setup')); if (job?.running) wait(); else ready = null; draw(true); } catch { wait(); } }, 1500); }
  function draw(force) {
    const a = now().state.away; if (!a || now().boot.guest) { settings.closest('section').hidden = true; card.hidden = true; return; } const key = JSON.stringify(a); if (!force && key === seen) return; seen = key;
    const until = a.until ? `Schliesst sich um ${time(a.until)} von selbst` : 'Bleibt offen, bis du schliesst'; card.hidden = a.state !== 'offen'; state(settings, a.state === 'offen' ? 'Offen' : 'Zu', a.state === 'offen' ? 'warn' : '');
    if (!card.hidden) card.replaceChildren(h('div', {className: 'bar'}, h('h2', {}, 'Von unterwegs'), h('span', {className: 'live'}, 'offen')), h('p', {className: 'hint'}, until), h('div', {className: 'row'}, here && h('button', {onclick: act(pair)}, 'Handy verbinden'), h('button', {onclick: close}, 'Zugang schliessen')));
    if (!here) return settings.replaceChildren(h('p', {className: 'hint'}, a.state === 'offen' ? `${until}. Öffnen und verbinden geht nur am Rechner selbst.` : 'Öffnen und verbinden geht nur am Rechner selbst.')); const typing = settings.contains(document.activeElement) && document.activeElement.type !== 'submit' && document.activeElement.tagName === 'INPUT'; if (typing && !force) return;
    if (ready === null) { ready = false; api('GET', 'away').then(r => { ready = r.ready; draw(true); }).catch(() => {}); return; }
    const hours = h('select', {'aria-label': 'Wie lange offen'}, [[1, '1 Stunde'], [4, '4 Stunden'], [12, '12 Stunden'], [24, '24 Stunden']].map(([v, t]) => h('option', {value: v, selected: v === 4}, t)));
    const main = a.state === 'offen' ? h('div', {className: 'row'}, h('button', {className: 'primary', onclick: act(pair)}, 'Handy verbinden'), h('button', {onclick: close}, 'Zugang schliessen')) : a.state === 'startet' ? h('div', {className: 'row'}, h('p', {role: 'status'}, 'Verbindung wird aufgebaut'), h('button', {onclick: close}, 'Abbrechen')) : ready ? h('div', {className: 'row'}, !a.own && hours, h('button', {className: 'primary', onclick: () => open(Number(hours.value))()}, 'Von unterwegs öffnen')) : job?.running && job.id === 'cloudflared' ? h('p', {role: 'status'}, `Wird installiert: ${job.line}`) : h('div', {className: 'row'}, h('button', {className: 'primary', onclick: act(install)}, 'Cloudflare Tunnel installieren'));
    settings.replaceChildren(...[main, a.state === 'offen' && h('p', {className: 'hint'}, until), (a.error || (job?.id === 'cloudflared' && job.error)) && h('p', {className: 'problem', role: 'alert'}, a.error || job.error),
      h('ul', {className: 'plain hint'}, ['Der Rechner muss laufen und Internet haben.', 'Hinein kommt nur, wer den Code von diesem Bildschirm scannt.', a.own ? `Feste Adresse: ${a.own.host}` : 'Die Adresse ist jedes Mal neu. Danach verbindest du das Handy wieder.', 'Dein Verkehr läuft über Cloudflare.'].map(x => h('li', {}, x))),
      a.state === 'zu' && h('details', {}, h('summary', {}, 'Feste Adresse mit eigener Domain'), h('form', {className: 'stack', onsubmit: act(async f => { await api('POST', 'away/own', {host: f.elements.host.value, token: f.elements.token.value, auto: f.elements.auto.checked}); document.activeElement.blur(); toast('Gespeichert'); draw(true); })},
        h('p', {className: 'hint'}, 'Bei Cloudflare unter «Zero Trust», «Networks», «Tunnels» einen Tunnel anlegen. Als Ziel http://127.0.0.1 mit dem Port von RED Loop eintragen, dann den Schlüssel hier einfügen.'), h('label', {}, 'Adresse', h('input', {name: 'host', value: a.own?.host ?? '', placeholder: 'loop.beispiel.ch', spellcheck: false, autocapitalize: 'none'})), h('label', {}, 'Schlüssel des Tunnels', h('input', {name: 'token', type: 'password', autocomplete: 'off', placeholder: a.own ? 'Gespeichert' : ''})), h('label', {className: 'check'}, h('input', {type: 'checkbox', name: 'auto', checked: a.own?.auto === true}), h('span', {}, 'Mit RED Loop öffnen')), h('div', {className: 'row'}, h('button', {}, 'Speichern'))))].filter(Boolean));
  }
  return {draw, pair};
}
