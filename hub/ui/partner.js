/** Zweiter Rechner und Update: Einstellungen und die Karte auf der Übersicht. */
export function createPartner({settings, card, about}, {h, api, act, toast, confirmed, ago, now}) {
  let key = null, code = null, seen = '';
  const said = p => !p.stand ? 'Noch kein Kontakt' : p.stand.paused ? 'Pause' : p.stand.running ? `${p.stand.running === 1 ? 'Ein Auftrag läuft' : `${p.stand.running} Aufträge laufen`}` : p.stand.waiting ? `${p.stand.waiting} ${p.stand.waiting === 1 ? 'wartet' : 'warten'}` : 'Frei';
  const partner = (method, route, body) => api(method, `partner${route}`, body);
  function drawSettings(p) {
    const own = now().boot.settings.remoteHost;
    if (!p) {
      const url = h('input', {name: 'url', required: true, placeholder: 'mein-pc.beispiel.ts.net', spellcheck: false, autocapitalize: 'none', autocomplete: 'off'}), field = h('input', {name: 'code', required: true, placeholder: 'ABCD-EFGH', maxLength: 9, spellcheck: false, autocapitalize: 'characters', autocomplete: 'off'});
      settings.replaceChildren(...[!own && h('p', {className: 'problem'}, 'Trage zuerst oben unter «Privates Netz» die Adresse dieses Rechners ein und speichere. Das braucht es auf beiden Rechnern.'),
        h('div', {className: 'two'}, h('div', {className: 'stack'}, h('h3', {}, 'Hier Code anzeigen'), code && code.until > Date.now() ? h('div', {className: 'stack'}, h('p', {className: 'code-big', role: 'status'}, code.code), h('p', {className: 'hint'}, `Gib ihn in 10 Minuten am anderen Rechner ein${code.url ? `, mit der Adresse ${code.url.slice(8)}` : ''}.`)) : h('p', {className: 'hint'}, 'Der andere Rechner gibt ihn ein. Er gilt 10 Minuten und nur einmal.'), h('div', {className: 'row'}, h('button', {type: 'button', onclick: act(async () => { code = await partner('POST', '/code', {}); draw(true); })}, code ? 'Neuer Code' : 'Code anzeigen'))),
          h('form', {className: 'stack', onsubmit: act(async () => { const r = await partner('POST', '/koppeln', {url: url.value, code: field.value}); toast(`Mit ${r.name} verbunden`); })}, h('h3', {}, 'Code vom anderen Rechner eingeben'), h('label', {}, 'Adresse des anderen Rechners', url), h('label', {}, 'Code', field), h('div', {className: 'row'}, h('button', {}, 'Verbinden'))))].filter(Boolean)); return;
    }
    const box = (name, text, hint) => h('div', {}, h('label', {className: 'check'}, h('input', {type: 'checkbox', checked: p[name], onchange: act(async e => { await partner('PUT', '', {[name]: e.checked}); toast('Gespeichert'); })}), h('span', {}, text)), h('p', {className: 'hint'}, hint));
    settings.replaceChildren(h('p', {}, h('strong', {}, p.name), ` · ${p.online ? 'verbunden' : p.error ?? 'wird gesucht'}`), box('sync', 'Einstellungen abgleichen', `Regeln, Wissen und Stil je Projekt, eigene Rollen, KI-Wahl und Zeiten. Das Neuere gilt. Befehle, Rechte und Zugänge bleiben auf jedem Rechner für sich.${p.synced ? ` Zuletzt ${ago(p.synced)}.` : ''}`), box('ollama', `Lokale KI von ${p.name} benutzen`, 'Ollama rechnet dann dort. Nur auf dem schwächeren Rechner einschalten.'),
      h('div', {className: 'row'}, h('button', {type: 'button', onclick: act(async () => { if (await confirmed(`Verbindung zu ${p.name} trennen? Aufträge und Einstellungen bleiben auf beiden Rechnern.`, 'Trennen')) await partner('DELETE', ''); })}, 'Trennen')));
  }
  function drawCard(p) {
    card.hidden = !p; if (!p) return; const s = p.stand, tasks = (s?.tasks ?? []).slice(0, 5);
    card.replaceChildren(...[h('div', {className: 'bar'}, h('h2', {}, p.name), h('span', {className: 'live', 'data-s': p.online ? null : 'bad'}, p.online ? said(p) : 'Nicht erreichbar')), !p.online && h('p', {className: 'hint'}, p.at ? `Zuletzt gesehen ${ago(p.at)}` : p.error ?? 'Wird gesucht'),
      p.online && (tasks.length ? h('ul', {className: 'their'}, tasks.map(t => h('li', {'data-s': t.status}, h('div', {}, h('strong', {}, t.title), h('span', {}, `${t.project} · ${t.label}`)), t.status === 'laeuft' && h('b', {}, `${t.percent} %`)))) : h('p', {className: 'hint'}, 'Keine Aufträge')),
      h('div', {className: 'row'}, !p.online && p.wake && h('button', {onclick: act(async () => { await partner('POST', '/wecken', {}); toast(`${p.name} wird aufgeweckt. Das dauert etwa eine Minute`); })}, 'Aufwecken'), p.online && h('button', {onclick: act(async () => { await partner('POST', '/pause', {an: !s.paused}); })}, s?.paused ? 'Weiter' : 'Pause'), p.online && s?.running > 0 && h('button', {onclick: act(async () => { if (await confirmed(`Auf ${p.name} sofort alles anhalten?`, 'Anhalten')) { await partner('POST', '/stopp', {}); toast('Angehalten'); } })}, 'Stopp'), p.url && h('a', {className: 'button', href: p.url, target: '_blank', rel: 'noopener'}, 'Dashboard'))].filter(Boolean));
  }
  function drawWhere(p) {
    const box = document.querySelector('#where-box'), select = box.querySelector('select'), old = select.value; box.hidden = !p?.url; if (!p?.url) { select.value = 'hier'; return; }
    select.replaceChildren(...[['hier', 'Auf diesem Rechner'], ['auto', 'Wer frei ist'], ['partner', `Auf ${p.name}`]].map(([value, text]) => h('option', {value}, text))); select.value = old || 'hier';
  }
  function draw(force) { const p = now().state.partner, next = JSON.stringify([p, now().boot?.settings.remoteHost]); if (!force && next === seen) return; const typed = settings.contains(document.activeElement) && document.activeElement.tagName === 'INPUT' && document.activeElement.type !== 'checkbox'; seen = next; if (p) code = null; drawCard(p); drawWhere(p); if (!typed || p?.name !== key) drawSettings(p); key = p?.name; }

  async function showAbout(view) {
    const [u, tray, partOn] = await Promise.all([view ?? api('GET', 'update'), api('GET', 'tray'), null]); void partOn;
    const look = act(async () => { about.querySelector('[role=status]').textContent = 'Sucht …'; try { await showAbout(await api('POST', 'update/check', {})); } catch (error) { await showAbout(); throw error; } });
    about.replaceChildren(...[h('p', {role: 'status'}, u.busy ? 'Update läuft …' : u.ready ? u.news.length === 1 ? 'Eine Neuerung ist bereit.' : `${u.news.length >= 30 ? 'Viele' : u.news.length} Neuerungen sind bereit.` : u.at ? `RED Loop ist aktuell, geprüft ${ago(u.at)}.` : 'Noch nicht geprüft.'),
      u.news.length > 0 && h('details', {}, h('summary', {}, 'Was ist neu?'), h('ul', {className: 'news'}, u.news.map(n => h('li', {}, n)))), u.stuck && h('p', {className: 'problem'}, `${u.stuck}.`),
      h('div', {className: 'row'}, u.ready && !u.stuck && h('button', {type: 'button', className: 'primary', onclick: act(async e => { const b = e; b.disabled = true; b.textContent = 'Prüft und aktualisiert …'; try { await api('POST', 'update', {}); toast('Fertig. RED Loop startet neu'); setTimeout(wait, 1500); } catch (error) { await showAbout(); throw error; } })}, 'Jetzt aktualisieren'), h('button', {type: 'button', onclick: look}, 'Nach Updates suchen')),
      h('p', {className: 'hint'}, 'Der neue Stand wird zuerst probeweise gestartet. Geht das schief, bleibt alles beim Alten.'), tray.can && h('label', {className: 'check'}, h('input', {type: 'checkbox', checked: tray.on, onchange: act(async e => { await api('POST', 'tray', {on: e.checked}); })}), h('span', {}, 'Symbol neben der Uhr zeigen'))].filter(Boolean));
  }
  async function wait() { for (let i = 0; i < 60; i++) { try { await api('GET', 'boot'); location.reload(); return; } catch { await new Promise(r => setTimeout(r, 1000)); } } toast('RED Loop meldet sich nicht zurück. Bitte von Hand starten'); }
  return {draw, showAbout: () => showAbout().catch(error => about.replaceChildren(h('p', {className: 'problem'}, error.message)))};
}
