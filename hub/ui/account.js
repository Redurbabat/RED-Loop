/** Anmeldung bei Claude in RED Loop selbst, ohne Terminal-Fenster. */
const LOGINS = ['claude-pro', 'claude-max', 'codex'];
export function createAccount({h, api, act, toast, now}) {
  const box = document.querySelector('#account-box'); let poll = 0, id = null, seen = '';
  const label = () => now().state.engines.find(e => e.id === id).label, other = () => id === 'claude-pro' ? 'Claude Max' : 'Claude Pro';
  const begin = mail => api('POST', 'signin', {id, mail}).then(s => { seen = ''; paint(s); tick(); });
  function tick() { clearTimeout(poll); poll = setTimeout(async () => { if (!box.open) return; try { paint(await api('GET', 'signin')); } catch { /* gleich nochmals */ } tick(); }, 1300); }
  function frame(...inside) { box.replaceChildren(h('div', {className: 'head'}, h('h1', {id: 'account-title'}, `Bei ${label()} anmelden`), h('button', {type: 'button', onclick: () => box.close()}, 'Schliessen')), h('div', {className: 'stack'}, ...inside.filter(Boolean))); }
  function first(note) {
    frame(note, h('form', {className: 'stack', onsubmit: act(f => begin(f.mail.value))}, h('label', {}, `E-Mail deines Kontos für ${label()}`, h('input', {name: 'mail', type: 'email', autocomplete: 'email', placeholder: 'freiwillig, hilft beim richtigen Konto', maxLength: 200})), h('p', {className: 'hint'}, `Benutze hier ein anderes Konto als für ${other()}. Dein Passwort gibst du nur auf der Seite von Claude ein.`), h('div', {className: 'row end'}, h('button', {className: 'primary'}, 'Anmelden'))));
  }
  function paint(s) {
    const key = JSON.stringify(s); if (key === seen) return; seen = key; if (!s || s.id !== id) return first();
    const again = text => h('div', {className: 'row end'}, h('button', {type: 'button', className: 'primary', onclick: () => first()}, text));
    if (s.step === 'start' || s.step === 'check') return frame(h('p', {className: 'lamp', 'data-t': 'work', role: 'status'}, s.step === 'start' ? 'Die Anmeldung wird vorbereitet' : 'Das Konto wird geprüft'));
    if (s.step === 'error') return frame(h('p', {className: 'lamp', 'data-t': 'bad', role: 'alert'}, s.error), again('Nochmals versuchen'));
    if (s.step === 'done') return frame(h('p', {className: 'lamp', 'data-t': 'ok', role: 'status'}, `${s.label} ist angemeldet`), s.mail && h('p', {}, `Konto: ${s.mail}${s.plan ? ` (${s.plan})` : ''}`), h('div', {className: 'row end'}, h('button', {type: 'button', onclick: () => first()}, 'Anderes Konto'), h('button', {type: 'button', className: 'primary', onclick: () => box.close()}, 'Fertig')));
    if (s.step === 'same') return frame(h('p', {className: 'lamp', 'data-t': 'bad', role: 'alert'}, `Das ist dasselbe Konto wie bei ${s.other}: ${s.mail}`), h('p', {}, 'Melde dich auf claude.ai ab oder benutze ein privates Fenster. Dann nochmals starten.'), again('Mit anderem Konto anmelden'));
    frame(h('p', {}, 'Auf dem Rechner mit RED Loop geht der Browser auf. Bestätige dort die Anmeldung, der Rest geht von selbst.'),
      h('p', {className: 'hint'}, `Erscheint dort dein Konto von ${other()}? Dann nicht bestätigen. Kopiere den Link und öffne ihn in einem privaten Fenster.`),
      h('div', {className: 'row'}, h('a', {className: 'button', href: s.url, target: '_blank', rel: 'noreferrer'}, 'Seite öffnen'), h('button', {type: 'button', onclick: act(async () => { await navigator.clipboard.writeText(s.url); toast('Link kopiert'); })}, 'Link kopieren')),
      h('form', {className: 'stack', onsubmit: act(async f => { paint(await api('POST', 'signin/code', {code: f.code.value})); })}, h('label', {}, 'Code von der Seite', h('input', {name: 'code', required: true, autocomplete: 'off', spellcheck: false, autocapitalize: 'none', maxLength: 3000, placeholder: 'nur wenn die Seite einen zeigt'})), h('div', {className: 'row end'}, h('button', {className: 'primary'}, 'Code bestätigen'))));
  }
  box.addEventListener('close', () => { clearTimeout(poll); api('POST', 'signin/stop', {}).catch(() => {}); });
  async function open(which) { if (which === 'codex') { await api('POST', 'setup/login', {id: which}); return toast('Ein Fenster hat sich auf dem Rechner geöffnet. Melde dich dort an.'); } id = which; seen = ''; first(); if (!box.open) box.showModal();
    const who = await api('GET', 'signin/who'), spot = box.querySelector('[name=mail]')?.form, me = who[id]; if (!me?.mail || id !== which || !spot) return; const same = Object.entries(who).some(([k, x]) => k !== id && x?.mail === me.mail);
    spot.before(h('p', {className: 'lamp', 'data-t': same ? 'bad' : 'ok', role: 'status'}, same ? `Pro und Max benutzen dasselbe Konto: ${me.mail}` : `Jetzt angemeldet: ${me.mail}`)); }
  /** Die drei Konten mit Stand und Knopf, für «Agenten» und den Dauerlauf. */
  function list(ids = LOGINS) {
    return h('ul', {className: 'setup-list accounts'}, ids.map(x => now().state.engines.find(e => e.id === x)).map(e => h('li', {'data-s': e.ready ? 'ok' : 'opt'}, h('div', {}, h('strong', {}, e.label), h('span', {}, e.note)), e.note === 'Nicht installiert' ? h('a', {className: 'button', href: '#einstellungen'}, 'Einrichten') : h('button', {type: 'button', 'data-key': `konto-${e.id}`, className: e.ready ? '' : 'primary', 'aria-label': `Bei ${e.label} anmelden`, onclick: act(() => open(e.id))}, e.ready ? 'Konto wechseln' : 'Anmelden'))));
  }
  return {open, list, draw() { const part = document.querySelector('#accounts'); if (now().boot.guest) return; const key = part.contains(document.activeElement) && document.activeElement.dataset.key; part.hidden = false; part.replaceChildren(h('h2', {}, 'Konten'), list()); if (key) part.querySelector(`[data-key="${key}"]`)?.focus(); }};
}
