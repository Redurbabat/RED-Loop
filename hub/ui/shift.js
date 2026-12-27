/** Dauerlauf: Formular in den Vorlagen und Karte auf der Übersicht. */
export function createShift({h, api, act, toast, confirmed, now, showTask, clock, account, report}) {
  const box = document.querySelector('#shift-box'), card = document.querySelector('#shift-card'), two = n => String(n).padStart(2, '0');
  const field = d => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;
  const next = (hour, minute, from = new Date()) => { const d = new Date(from); d.setHours(hour, minute, 0, 0); if (d <= from) d.setDate(d.getDate() + 1); return d; };
  const day = t => { const d = new Date(t); return d.toDateString() === new Date().toDateString() ? clock(t) : `${d.toLocaleDateString('de-CH', {weekday: 'short'})} ${clock(t)}`; };
  const TOPICS = ['Design', 'Bedienung', 'Fehler', 'Handy', 'Tempo'], DAYS = [[1, 'Mo'], [2, 'Di'], [3, 'Mi'], [4, 'Do'], [5, 'Fr'], [6, 'Sa'], [0, 'So']], picks = (name, list, on = () => false) => h('div', {className: 'chips'}, list.map(([v, l]) => h('label', {className: 'pick'}, h('input', {type: 'checkbox', name, value: v, checked: on(v)}), h('span', {}, l)))), chosen = (f, name) => [...f.querySelectorAll(`[name=${name}]:checked`)].map(x => x.value);
  const planText = p => `${DAYS.filter(([d]) => p.days.includes(d)).map(([, l]) => l).join(', ')} von ${p.time} bis ${p.end}`;
  function openForm() {
    const {state} = now(); if (!state.projects.length) throw new Error('Füge zuerst unter «Projekte» ein Projekt hinzu'); let text = '', name = '';
    const max = next(5, 30), stop = h('select', {name: 'stop'}), stopRow = h('label', {hidden: true}, 'Anhalten nach', stop), info = h('p', {className: 'hint', role: 'status'}, 'Ohne Datei beginnt der Dauerlauf gleich mit eigenen Verbesserungen.');
    const guess = state.projects.find(p => /redion/i.test(p.name)) ?? state.projects[0];
    const file = h('input', {type: 'file', name: 'file', accept: '.md,.txt,text/markdown,text/plain', onchange: act(async () => {
      const f = file.files[0]; text = name = ''; stopRow.hidden = true; if (!f) { info.textContent = 'Ohne Datei beginnt der Dauerlauf gleich mit eigenen Verbesserungen.'; return; }
      if (f.size > 200_000) { file.value = ''; throw new Error('Die Auftragsdatei darf höchstens 60 000 Zeichen haben'); }
      text = await f.text(); name = f.name; const r = await api('POST', 'shift/read', {text}); stopRow.hidden = !r.stages.length || weekly.checked;
      stop.replaceChildren(...r.stages.map((s, i) => h('option', {value: i}, s))); if (r.stages.length) stop.value = String(r.stop ?? r.stages.length - 1);
      info.textContent = r.stages.length ? `${r.stages.length} Abschnitte gefunden. Nach dem gewählten wartet die Datei auf dich, und der Dauerlauf verbessert die App weiter.` : 'Keine Abschnitte gefunden. Die ganze Datei wird ein Auftrag.';
    })});
    const old = state.shiftPlan, others = h('fieldset', {className: 'plain-set'}), weekly = h('input', {type: 'checkbox', name: 'weekly', checked: Boolean(old), onchange: () => swap()}), once = h('div', {className: 'pair'}), plan = h('div', {className: 'stack'}), start = h('button', {className: 'primary'});
    const swap = () => { const w = weekly.checked; plan.hidden = !w; for (const x of [once, orderRow, branchRow]) x.hidden = w; stopRow.hidden = w || !stop.children.length; info.hidden = w; for (const x of once.querySelectorAll('input')) x.disabled = w; for (const x of plan.querySelectorAll('input')) x.disabled = !w; start.textContent = w ? 'Plan speichern' : 'Dauerlauf starten'; };
    const drawOthers = id => { const rest = state.projects.filter(p => p.id !== id); others.hidden = !rest.length; others.replaceChildren(h('legend', {}, 'Abwechselnd auch an'), picks('others', rest.map(p => [p.id, p.name]), v => old?.others.includes(v))); };
    const orderRow = h('label', {}, 'Auftragsdatei', file), branchRow = h('label', {}, 'Start bei Branch', h('input', {name: 'branch', autocomplete: 'off', spellcheck: false, autocapitalize: 'none', placeholder: 'leer = heutiger Stand', maxLength: 200})), guessed = state.projects.find(p => p.id === old?.project) ?? guess;
    once.append(h('label', {}, 'Claude Max ab', h('input', {name: 'max', type: 'datetime-local', value: field(max)})), h('label', {}, 'Ende', h('input', {name: 'until', type: 'datetime-local', required: true, value: field(next(14, 0, max))})));
    plan.append(picks('days', DAYS, v => old ? old.days.includes(v) : v > 0 && v < 6), h('div', {className: 'pair three'}, h('label', {}, 'Beginn', h('input', {name: 'time', type: 'time', required: true, value: old?.time ?? '22:00'})), h('label', {}, 'Claude Max ab', h('input', {name: 'maxTime', type: 'time', value: old ? old.maxTime ?? '' : '05:30'})), h('label', {}, 'Ende', h('input', {name: 'end', type: 'time', required: true, value: old?.end ?? '07:00'}))), h('p', {className: 'hint'}, 'Zur gewählten Zeit muss der Rechner laufen. Geplante Läufe machen nur Verbesserungen, ohne Auftragsdatei.'));
    const form = h('form', {className: 'stack', onsubmit: act(async f => {
      const same = {project: f.project.value, others: chosen(f, 'others'), topics: chosen(f, 'topics'), spread: f.spread.checked}; if (!same.topics.length) throw new Error('Wähle mindestens ein Thema');
      if (weekly.checked) { await api('POST', 'shift/plan', {...same, days: chosen(f, 'days').map(Number), time: f.time.value, end: f.end.value, maxTime: f.maxTime.value || null}); box.close(); toast('Plan gespeichert'); return; }
      await api('POST', 'shift', {...same, branch: f.branch.value.trim(), file: name, text, stop: stopRow.hidden ? null : Number(stop.value), until: new Date(f.until.value).getTime(), max: f.max.value ? new Date(f.max.value).getTime() : null}); box.close(); location.hash = 'uebersicht'; toast('Der Dauerlauf läuft');
    })},
      h('label', {}, 'Projekt', h('select', {name: 'project', onchange: e => drawOthers(e.target.value)}, state.projects.map(p => h('option', {value: p.id, selected: p === guessed}, p.name)))), others,
      orderRow, info, stopRow,
      branchRow, h('fieldset', {className: 'plain-set'}, h('legend', {}, 'Woran er selbst weiterarbeitet'), picks('topics', TOPICS.map(t => [t, t]), v => !old?.topics.length || old.topics.includes(v))),
      h('label', {className: 'check'}, weekly, h('span', {}, 'Jede Woche von selbst starten')), once, plan,
      h('label', {className: 'check'}, h('input', {type: 'checkbox', name: 'spread', checked: old?.spread === true}), h('span', {}, 'Limit über die ganze Zeit verteilen, dafür mit Pausen')),
      h('ul', {className: 'plain hint'}, ['Zuerst arbeitet Codex, dazu Claude Pro. Ab der gewählten Zeit arbeitet Claude Max statt Claude Pro.', 'Hat eine KI unter 10 % frei, übernimmt der andere Anbieter. Sind beide knapp, wartet der Dauerlauf.', 'Jeder Auftrag wird von der anderen KI kontrolliert und getestet. Nichts kommt ohne deine Freigabe auf GitHub.'].map(x => h('li', {}, x))),
      h('div', {className: 'row end'}, old && h('button', {type: 'button', onclick: act(async () => { await api('POST', 'shift/plan', {off: true}); box.close(); toast('Plan gelöscht'); })}, 'Plan löschen'), start)); drawOthers(guessed.id); swap();
    const open = state.engines.filter(e => ['codex', 'claude-pro', 'claude-max'].includes(e.id) && e.ready === false).map(e => e.id);
    if (open.length) form.prepend(h('section', {}, h('h2', {}, 'Noch nicht bereit'), account.list(open)));
    box.replaceChildren(h('div', {className: 'head'}, h('h1', {id: 'shift-title'}, 'Dauerlauf'), h('button', {type: 'button', onclick: () => box.close()}, 'Schliessen')), form); box.showModal();
  }
  function draw() {
    const {state, boot} = now(), s = state.shift; const plan = !boot.guest && state.shiftPlan, gone = !s || (s.ended && Date.now() - s.ended > 86_400_000); card.hidden = gone && !plan; if (card.hidden) return;
    const planned = plan && h('div', {className: 'line'}, h('p', {className: 'hint'}, `Plan: ${planText(plan)}`), h('button', {onclick: act(() => openForm())}, 'Ändern')); if (gone) return card.replaceChildren(h('div', {className: 'bar'}, h('h2', {}, 'Dauerlauf'), h('span', {className: 'live'}, 'geplant')), planned);
    const task = state.tasks.find(t => t.id === s.task), done = s.done.map(id => state.tasks.find(t => t.id === id)).filter(t => t && ['freigabe', 'fertig'].includes(t.status)).length;
    const crew = s.engines.map(e => h('li', {}, h('span', {}, e.label), h('span', {'data-s': e.ready === false || e.until ? 'bad' : 'ok'}, e.ready === false ? 'nicht bereit' : e.until ? `geschont bis ${day(e.until)}` : 'bereit')));
    const part = s.held ? 'Auftragsdatei ruht' : s.stages.length && s.next <= s.stop ? `Abschnitt ${s.next + 1} von ${s.stop + 1}` : s.round ? `Verbesserung ${s.round}` : 'Stopp-Punkt';
    const opened = [...card.querySelectorAll('details')].map(d => d.open && d.querySelector('summary').textContent); card.replaceChildren(h('div', {className: 'bar'}, h('h2', {}, 'Dauerlauf'), h('span', {className: 'live'}, s.ended ? 'beendet' : `bis ${day(s.until)}`)),
      h('p', {}, s.ended ? s.why : part, ' · ', done === 1 ? '1 fertig' : `${done} fertig`),
      ...(s.ended ? [] : [s.rest > Date.now() && h('p', {className: 'hint'}, `Pause bis ${day(s.rest)}, damit das Limit reicht`), h('ul', {className: 'engines'}, crew), s.max > Date.now() && h('p', {className: 'hint'}, `Claude Max übernimmt um ${day(s.max)}`)].filter(Boolean)),
      ...(!s.ended && s.next5?.length ? [h('details', {}, h('summary', {}, 'Was als Nächstes kommt'), h('ol', {className: 'plain hint'}, s.next5.map(x => h('li', {}, x.idea ? `Verbesserung: ${x.text}${x.project ? `, ${state.projects.find(p => p.id === x.project)?.name ?? ''}` : ''}` : x.text))))] : []),
      ...(planned && s.ended ? [planned] : []),
      ...(s.notes.length ? [h('details', {}, h('summary', {}, s.notes.length === 1 ? '1 Hinweis' : `${s.notes.length} Hinweise`), h('ul', {className: 'plain hint'}, s.notes.map(n => h('li', {}, n))))] : []),
      h('div', {className: 'row'}, s.done.length > 0 && !boot.guest && h('button', {className: s.ended ? 'primary' : '', onclick: act(report)}, 'Bericht'), !s.ended && task && h('button', {onclick: () => showTask(task.id)}, 'Ansehen'), !s.ended && !boot.guest && h('button', {onclick: act(async () => { if (await confirmed('Dauerlauf beenden? Der laufende Schritt wird noch fertig.', 'Beenden')) await api('POST', 'shift/stop', {}); })}, 'Beenden')));
    for (const d of card.querySelectorAll('details')) if (opened.includes(d.querySelector('summary').textContent)) d.open = true;
  }
  return {openForm, draw};
}
