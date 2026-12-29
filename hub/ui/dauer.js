/** 24/7: Karte auf der Übersicht mit Start, Pause, Stand und Limits. Dazu das Formular mit den Projekten. */
export function createDauer({h, api, act, toast, confirmed, now, clock, live, account}) {
  const card = document.querySelector('#dauer-card'), box = document.querySelector('#dauer-box'); let key = '';
  const day = t => new Date(t).toDateString() === new Date().toDateString() ? clock(t) : `${new Date(t).toLocaleDateString('de-CH', {weekday: 'short'})} ${clock(t)}`;
  const PHASE = {redet: 'plant', arbeitet: 'baut', limit: 'wartet auf das Limit', los: 'beginnt', bereit: 'Runde fertig', fertig: 'Runde fertig', entscheid: 'klärt eine Frage', haengt: 'versucht es nochmals', pause: 'angehalten', fehler: 'versucht es später'};
  const send = (path, body = {}) => api('POST', 'dauer' + path, body), field = (label, input, hint) => h('label', {}, label, input, hint && h('span', {className: 'hint'}, hint));
  const check = (name, checked, text, hint) => h('div', {}, h('label', {className: 'check'}, h('input', {type: 'checkbox', name, checked}), h('span', {}, text)), h('p', {className: 'hint'}, hint));
  const TEAM = [['claude-max', 'Claude Max'], ['codex', 'Codex'], ['claude-pro', 'Claude Pro']];
  function team(s, form) {
    const picks = s?.crew.map(c => c.id) ?? ['claude-max', 'codex'], info = h('p', {className: 'hint', role: 'status'}), read = () => [...set.querySelectorAll('input:checked')].map(x => x.value);
    const tell = () => { const c = read(), solo = c.length === 1, max = c.includes('claude-max'), pro = c.includes('claude-pro'); info.textContent = !c.length ? 'Wähle mindestens eine KI.' : solo ? 'Nur diese KI arbeitet. Sie plant, baut und prüft selbst. Am Limit wartet sie.' : pro && max ? 'Claude Pro hilft nur aus, wenn alle anderen am Limit sind.' : 'Sie planen zusammen und prüfen sich gegenseitig.'; const flow = form().querySelector('[name=flow]'), claude = max || pro; flow.disabled = !claude; if (!claude) flow.checked = false; };
    const set = h('fieldset', {className: 'plain-set'}, h('legend', {}, 'Wer soll arbeiten?'), h('div', {className: 'chips'}, TEAM.map(([v, l]) => h('label', {className: 'pick'}, h('input', {type: 'checkbox', name: 'crew', value: v, checked: picks.includes(v), onchange: tell}), h('span', {}, l)))), info); return {set, read, tell};
  }
  function extras(s) {
    return [field('Wunsch (freiwillig)', h('textarea', {name: 'wish', rows: 3, maxLength: 6000, placeholder: 'Zum Beispiel: neues Design und weniger Knöpfe'}, s?.wish ?? ''), 'Leer lassen, dann suchen sie selbst, was dem Projekt am meisten bringt.'),
      check('take', s?.take === true, 'Fertiges selbst ins Projekt übernehmen', 'Nur auf diesem Rechner, nie zu GitHub. Bei roten Tests, gefundenen Schlüsseln, vielen gelöschten Dateien oder ungespeicherten Änderungen wartet es auf dich.'),
      check('flow', s ? s.flow > 0 : true, 'Bilder mit Google Flow erstellen', 'Das übernimmt immer Claude, in deinem offenen Browser mit der Claude-Erweiterung. Nur Bilder, nie Videos.'),
      field('Bilder pro Tag, höchstens', h('input', {name: 'flowMax', type: 'number', min: 1, max: 100, required: true, value: s?.flow || 10}))];
  }
  function openForm(edit = false) {
    const {state} = now(), s = state.dauer; if (!state.projects.length) throw new Error('Füge zuerst unter «Projekte» ein Projekt hinzu'); const last = new Set(s?.projects ?? []), bad = state.engines.filter(e => ['codex', 'claude-max'].includes(e.id) && e.ready === false).map(e => e.id);
    const crew = team(s, () => form), form = h('form', {className: 'stack', onsubmit: act(async f => {
      const flow = f.flow.checked, n = Number(f.flowMax.value); if (!crew.read().length) throw new Error('Wähle mindestens eine KI'); if (edit) { await send('/set', {wish: f.wish.value, crew: crew.read(), flow: flow ? n : 0, take: f.take.checked}); box.close(); toast('Gespeichert. Es gilt ab der nächsten Runde'); return; }
      const projects = [...f.querySelectorAll('[name=projects]:checked')].map(x => x.value); if (!projects.length) throw new Error('Wähle mindestens ein Projekt'); await send('', {projects, wish: f.wish.value, crew: crew.read(), flow, flowMax: n, take: f.take.checked}); box.close(); location.hash = 'uebersicht'; toast('24/7 läuft');
    })}, ...(edit ? [] : [h('fieldset', {className: 'plain-set'}, h('legend', {}, 'Woran sollen sie arbeiten?'), h('div', {className: 'dauer-picks'}, state.projects.map(p => { const no = p.rights?.cloud === false || p.rights?.change === false; return h('label', {className: 'check'}, h('input', {type: 'checkbox', name: 'projects', value: p.id, checked: !no && last.has(p.id), disabled: no}), h('span', {}, h('b', {}, p.name), no && h('small', {}, 'Privat oder ohne Recht zum Ändern'))); })))]), crew.set, ...extras(s),
      ...(edit ? [] : [h('ul', {className: 'plain hint'}, ['Sie entscheiden alles selbst, planen, bauen, prüfen und beginnen die nächste Runde.', 'Hat eine KI nur noch 10 % frei, macht sie Pause. Nach dem Zurücksetzen geht es von selbst weiter.', 'Alles bleibt auf diesem Rechner. Zu GitHub geht nichts ohne dich.'].map(x => h('li', {}, x)))]),
      h('div', {className: 'row end'}, h('button', {className: 'primary'}, edit ? 'Speichern' : 'Start')));
    crew.tell(); if (bad.length && !edit) form.prepend(h('section', {}, h('h2', {}, 'Noch nicht bereit'), account.list(bad)));
    box.replaceChildren(h('div', {className: 'head'}, h('h1', {id: 'dauer-title'}, edit ? '24/7 einstellen' : '24/7 starten'), h('button', {type: 'button', onclick: () => box.close()}, 'Schliessen')), form); box.showModal();
  }
  const crewRow = c => {
    const free = typeof c.used === 'number' ? Math.max(0, Math.round((1 - c.used) * 100)) : null, text = c.ready === false ? 'nicht bereit' : c.until ? `wartet bis ${day(c.until)}` : c.spare ? 'hilft nur aus' : free === null ? 'bereit' : `${free} % frei`;
    return h('li', {}, h('span', {}, c.label), h('b', {'data-s': c.ready === false ? 'bad' : c.until ? 'warn' : 'ok'}, text), free !== null && h('progress', {max: 100, value: free, 'data-s': c.until ? 'warn' : 'ok', 'aria-label': `${c.label}: ${free} % frei`}), free !== null && c.resetsAt && !c.until && h('small', {}, `Wieder voll: ${day(c.resetsAt)}`));
  };
  function draw() {
    const {state, boot} = now(), s = state.dauer, on = s && !s.ended; card.hidden = Boolean(boot.guest && !on); if (card.hidden) return; const mark = JSON.stringify([s, state.paused, state.projects.map(p => p.name)]); if (mark === key) return; key = mark;
    const name = id => state.projects.find(p => p.id === id)?.name ?? '', focus = card.contains(document.activeElement) ? document.activeElement.dataset.k : null, opened = card.querySelector('details')?.open;
    const word = !on ? 'aus' : s.paused || state.paused ? 'pausiert' : s.back ? 'wartet' : 'aktiv', line = !on ? 'Deine KIs arbeiten zusammen immer weiter, bis du sagst: Pause.' : state.paused ? 'Alles ist pausiert. Setze es oben fort.' : s.paused ? 'Angehalten. «Weiter» macht genau hier weiter.' : s.back ? `Bleibt aktiv und arbeitet um ${day(s.back)} von selbst weiter.` : s.crew.length === 1 ? `${s.crew[0].label} arbeitet allein und plant, baut und prüft selbst.` : 'Sie planen, bauen und prüfen von selbst.';
    const b = (k, label, go, cls = '') => h('button', {type: 'button', className: cls, 'data-k': k, onclick: act(go)}, label);
    card.dataset.s = word; card.replaceChildren(h('div', {className: 'dauer-top'}, h('h2', {}, '24/7'), h('span', {className: 'dauer-word'}, h('i', {'aria-hidden': 'true'}), word), h('p', {}, line)),
      ...(!on ? [] : [h('ul', {className: 'dauer-crew'}, s.crew.map(crewRow)),
        h('ul', {className: 'dauer-jobs'}, s.jobs.map(j => h('li', {}, h('button', {type: 'button', 'data-k': j.project, disabled: !j.duo || boot.guest, onclick: () => live(j.duo)}, h('b', {}, name(j.project)), h('span', {}, j.round ? `Runde ${j.round}, ${j.rest > Date.now() ? `ruht bis ${day(j.rest)}` : PHASE[j.phase] ?? 'wartet'}` : 'kommt gleich dran'), j.ready > 0 && h('small', {}, j.ready === 1 ? '1 Teil wartet auf dich' : `${j.ready} Teile warten auf dich`), j.note && h('small', {className: 'dauer-note'}, j.note))))),
        s.flow > 0 && h('p', {className: 'hint'}, `Google Flow: heute ${s.made} von ${s.flow} Bildern, gemacht von ${s.painter}`),
        s.notes.length > 0 && h('details', {open: Boolean(opened)}, h('summary', {}, s.notes.length === 1 ? '1 Notiz für dich' : `${s.notes.length} Notizen für dich`), h('ul', {className: 'plain hint'}, s.notes.map(n => h('li', {}, `${name(n.project)}: ${n.text}`))))].filter(Boolean)),
      ...(boot.guest ? [] : [h('div', {className: 'row'}, ...(!on ? [b('start', 'Start', () => openForm(), 'primary')] : [s.paused ? b('go', 'Weiter', () => send('/weiter'), 'primary') : b('go', 'Pause', () => send('/pause'), 'primary'), b('set', 'Einstellen', () => openForm(true)), b('stop', 'Beenden', async () => { if (await confirmed('24/7 beenden? Fertige Teile bleiben da und warten auf dich.', 'Beenden')) await send('/stop'); })]))]));
    if (focus) card.querySelector(`[data-k="${focus}"]`)?.focus();
  }
  return {draw, openForm};
}
