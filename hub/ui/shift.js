/** Dauerlauf: Formular in den Vorlagen und Karte auf der Übersicht. */
export function createShift({h, api, act, toast, confirmed, now, showTask, clock, account, report}) {
  const box = document.querySelector('#shift-box'), card = document.querySelector('#shift-card'), two = n => String(n).padStart(2, '0');
  const field = d => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;
  const next = (hour, minute, from = new Date()) => { const d = new Date(from); d.setHours(hour, minute, 0, 0); if (d <= from) d.setDate(d.getDate() + 1); return d; };
  const day = t => { const d = new Date(t); return d.toDateString() === new Date().toDateString() ? clock(t) : `${d.toLocaleDateString('de-CH', {weekday: 'short'})} ${clock(t)}`; };
  function openForm() {
    const {state} = now(); if (!state.projects.length) throw new Error('Füge zuerst unter «Projekte» ein Projekt hinzu'); let text = '', name = '';
    const max = next(5, 30), stop = h('select', {name: 'stop'}), stopRow = h('label', {hidden: true}, 'Anhalten nach', stop), info = h('p', {className: 'hint', role: 'status'}, 'Ohne Datei beginnt der Dauerlauf gleich mit eigenen Verbesserungen.');
    const guess = state.projects.find(p => /redion/i.test(p.name)) ?? state.projects[0];
    const file = h('input', {type: 'file', name: 'file', accept: '.md,.txt,text/markdown,text/plain', onchange: act(async () => {
      const f = file.files[0]; text = name = ''; stopRow.hidden = true; if (!f) { info.textContent = 'Ohne Datei beginnt der Dauerlauf gleich mit eigenen Verbesserungen.'; return; }
      if (f.size > 200_000) { file.value = ''; throw new Error('Die Auftragsdatei darf höchstens 60 000 Zeichen haben'); }
      text = await f.text(); name = f.name; const r = await api('POST', 'shift/read', {text}); stopRow.hidden = !r.stages.length;
      stop.replaceChildren(...r.stages.map((s, i) => h('option', {value: i}, s))); if (r.stages.length) stop.value = String(r.stop ?? r.stages.length - 1);
      info.textContent = r.stages.length ? `${r.stages.length} Abschnitte gefunden. Nach dem gewählten wartet die Datei auf dich, und der Dauerlauf verbessert die App weiter.` : 'Keine Abschnitte gefunden. Die ganze Datei wird ein Auftrag.';
    })});
    const form = h('form', {className: 'stack', onsubmit: act(async f => {
      await api('POST', 'shift', {project: f.project.value, branch: f.branch.value.trim(), file: name, text, stop: stopRow.hidden ? null : Number(stop.value), until: new Date(f.until.value).getTime(), max: f.max.value ? new Date(f.max.value).getTime() : null, spread: f.spread.checked}); box.close(); location.hash = 'uebersicht'; toast('Der Dauerlauf läuft');
    })},
      h('label', {}, 'Projekt', h('select', {name: 'project'}, state.projects.map(p => h('option', {value: p.id, selected: p === guess}, p.name)))),
      h('label', {}, 'Auftragsdatei', file), info, stopRow,
      h('label', {}, 'Start bei Branch', h('input', {name: 'branch', autocomplete: 'off', spellcheck: false, autocapitalize: 'none', placeholder: 'leer = heutiger Stand', maxLength: 200})),
      h('div', {className: 'pair'}, h('label', {}, 'Claude Max ab', h('input', {name: 'max', type: 'datetime-local', value: field(max)})), h('label', {}, 'Ende', h('input', {name: 'until', type: 'datetime-local', required: true, value: field(next(14, 0, max))}))),
      h('label', {className: 'check'}, h('input', {type: 'checkbox', name: 'spread'}), h('span', {}, 'Limit über die ganze Zeit verteilen, dafür mit Pausen')),
      h('ul', {className: 'plain hint'}, ['Zuerst arbeitet Codex, dazu Claude Pro. Ab der gewählten Zeit arbeitet Claude Max statt Claude Pro.', 'Hat eine KI unter 10 % frei, übernimmt der andere Anbieter. Sind beide knapp, wartet der Dauerlauf.', 'Jeder Auftrag wird von der anderen KI kontrolliert und getestet. Nichts kommt ohne deine Freigabe auf GitHub.'].map(x => h('li', {}, x))),
      h('div', {className: 'row end'}, h('button', {className: 'primary'}, 'Dauerlauf starten')));
    const open = state.engines.filter(e => ['codex', 'claude-pro', 'claude-max'].includes(e.id) && e.ready === false).map(e => e.id);
    if (open.length) form.prepend(h('section', {}, h('h2', {}, 'Noch nicht bereit'), account.list(open)));
    box.replaceChildren(h('div', {className: 'head'}, h('h1', {id: 'shift-title'}, 'Dauerlauf'), h('button', {type: 'button', onclick: () => box.close()}, 'Schliessen')), form); box.showModal();
  }
  function draw() {
    const {state, boot} = now(), s = state.shift; card.hidden = !s || (s.ended && Date.now() - s.ended > 86_400_000); if (card.hidden) return;
    const task = state.tasks.find(t => t.id === s.task), done = s.done.map(id => state.tasks.find(t => t.id === id)).filter(t => t && ['freigabe', 'fertig'].includes(t.status)).length;
    const crew = s.engines.map(e => h('li', {}, h('span', {}, e.label), h('span', {'data-s': e.ready === false || e.until ? 'bad' : 'ok'}, e.ready === false ? 'nicht bereit' : e.until ? `geschont bis ${day(e.until)}` : 'bereit')));
    const part = s.held ? 'Auftragsdatei ruht' : s.stages.length && s.next <= s.stop ? `Abschnitt ${s.next + 1} von ${s.stop + 1}` : s.round ? `Verbesserung ${s.round}` : 'Stopp-Punkt';
    card.replaceChildren(h('div', {className: 'bar'}, h('h2', {}, 'Dauerlauf'), h('span', {className: 'live'}, s.ended ? 'beendet' : `bis ${day(s.until)}`)),
      h('p', {}, s.ended ? s.why : part, ' · ', done === 1 ? '1 fertig' : `${done} fertig`),
      ...(s.ended ? [] : [s.rest > Date.now() && h('p', {className: 'hint'}, `Pause bis ${day(s.rest)}, damit das Limit reicht`), h('ul', {className: 'engines'}, crew), s.max > Date.now() && h('p', {className: 'hint'}, `Claude Max übernimmt um ${day(s.max)}`)].filter(Boolean)),
      ...(s.notes.length ? [h('details', {}, h('summary', {}, s.notes.length === 1 ? '1 Hinweis' : `${s.notes.length} Hinweise`), h('ul', {className: 'plain hint'}, s.notes.map(n => h('li', {}, n))))] : []),
      h('div', {className: 'row'}, s.done.length > 0 && !boot.guest && h('button', {className: s.ended ? 'primary' : '', onclick: act(report)}, 'Bericht'), !s.ended && task && h('button', {onclick: () => showTask(task.id)}, 'Ansehen'), !s.ended && !boot.guest && h('button', {onclick: act(async () => { if (await confirmed('Dauerlauf beenden? Der laufende Schritt wird noch fertig.', 'Beenden')) await api('POST', 'shift/stop', {}); })}, 'Beenden')));
  }
  return {openForm, draw};
}
