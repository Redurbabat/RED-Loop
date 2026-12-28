/** Dashboard zum Selberbauen, Projekte auf einen Blick und die Grossansicht für den Fernseher. */
const KEY = 'dash';
export function createDash({h, now, light, statusText, openProject, showTask, gauges, stateLine, keepFocus}) {
  const $ = q => document.querySelector(q), root = $('#dash'), bar = $('#dash-bar'), blocks = new Map([...root.children].map(b => [b.dataset.block, b])), basic = [...blocks.keys()];
  let editing = false, drag = null, ends = [], lock = null, clock = 0, full = false, layout = {order: basic, hidden: []};
  try { const old = JSON.parse(localStorage.getItem(KEY)); if (Array.isArray(old?.order)) { const known = old.order.filter(k => blocks.has(k)); for (const [i, k] of basic.entries()) if (!known.includes(k)) known.splice(i, 0, k); layout = {order: [...new Set(known)], hidden: (old.hidden ?? []).filter(k => blocks.has(k))}; } } catch { /* dann gilt die normale Ordnung */ }
  const name = k => blocks.get(k).dataset.name, shown = () => layout.order.filter(k => !layout.hidden.includes(k));
  const save = () => { localStorage.setItem(KEY, JSON.stringify(layout)); apply(); };
  function apply() {
    // Nur bewegen, was falsch liegt: sonst verlieren Zeichnungen und Felder ihren Zustand.
    layout.order.forEach((k, i) => { const b = blocks.get(k); if (root.children[i] !== b) root.insertBefore(b, root.children[i] ?? null); b.hidden = layout.hidden.includes(k); });
    const list = shown(); for (const [k, b] of blocks) { const m = b.querySelector(':scope>.mover'); if (m) { m.querySelector('.back').disabled = list[0] === k; m.querySelector('.on').disabled = list.at(-1) === k; } }
    if (!editing) return; bar.replaceChildren(h('p', {}, 'Am Balken ziehen oder die Pfeile nehmen. Gilt nur für dieses Gerät.'), h('div', {className: 'row'}, ...layout.hidden.map(k => h('button', {onclick: () => { layout.hidden = layout.hidden.filter(x => x !== k); save(); blocks.get(k).scrollIntoView({block: 'center'}); }}, `+ ${name(k)}`)), h('button', {disabled: !layout.hidden.length && layout.order.join() === basic.join(), onclick: () => { layout = {order: [...basic], hidden: []}; save(); }}, 'Zurücksetzen')));
  }
  function place(k, target, after) { const order = layout.order.filter(x => x !== k); order.splice(order.indexOf(target) + (after ? 1 : 0), 0, k); if (order.join() === layout.order.join()) return; layout.order = order; save(); }
  function step(k, by) { const list = shown(), to = list[list.indexOf(k) + by]; if (!to) return; place(k, to, by > 0); const b = blocks.get(k).querySelector(by > 0 ? '.on' : '.back'); (b.disabled ? blocks.get(k).querySelector(by > 0 ? '.back' : '.on') : b).focus(); blocks.get(k).scrollIntoView({block: 'nearest'}); }
  function mover(k) {
    const m = h('div', {className: 'mover'}, h('strong', {}, name(k)), h('button', {className: 'back', 'aria-label': `${name(k)} nach vorne`, onclick: () => step(k, -1)}, '←'), h('button', {className: 'on', 'aria-label': `${name(k)} nach hinten`, onclick: () => step(k, 1)}, '→'), h('button', {'aria-label': `${name(k)} ausblenden`, onclick: () => { layout.hidden.push(k); save(); bar.querySelector('button')?.focus({preventScroll: true}); }}, 'Ausblenden'));
    m.onpointerdown = e => { if (e.button || e.target.closest('button')) return; e.preventDefault(); drag = {k, y: e.clientY, x: e.clientX}; m.setPointerCapture(e.pointerId); blocks.get(k).dataset.drag = ''; };
    m.onpointermove = e => {
      if (drag?.k !== k) return; const page = $('#auswertung'), edge = e.clientY < 110 ? -14 : e.clientY > innerHeight - 110 ? 14 : 0; if (edge) { page.scrollBy(0, edge); scrollBy(0, edge); }
      const over = document.elementsFromPoint(e.clientX, e.clientY).map(x => x.closest?.('.slot')).find(b => b && b.dataset.block !== k); if (!over) { drag.over = null; return; } if (drag.over === over) return; drag.over = over; place(k, over.dataset.block, layout.order.indexOf(over.dataset.block) > layout.order.indexOf(k));
    };
    m.onpointerup = m.onpointercancel = () => { drag = null; delete blocks.get(k).dataset.drag; }; return m;
  }
  function edit(on) {
    editing = on; $('#dash-edit').setAttribute('aria-pressed', String(on)); $('#dash-edit').textContent = on ? 'Fertig' : 'Anpassen'; bar.hidden = !on; root.toggleAttribute('data-edit', on);
    for (const [k, b] of blocks) { b.querySelector(':scope>.mover')?.remove(); if (on) b.prepend(mover(k)); } apply();
  }
  $('#dash-edit').onclick = () => edit(!editing);

  /** Zuerst, was rot ist oder auf dich wartet. */
  function projects() {
    const {state} = now(); return state.projects.map(p => {
      const [tone, text] = light(p), mine = state.tasks.filter(t => t.project === p.id), wait = mine.filter(t => ['freigabe', 'frage'].includes(t.status)), run = mine.filter(t => t.status === 'laeuft'), queue = mine.filter(t => ['wartet', 'limit', 'pausiert'].includes(t.status)).length, failed = mine.filter(t => t.status === 'fehler').length;
      return {p, tone, text, wait, run, failed, last: ends.filter(e => e.project === p.id).slice(-12), line: run.length ? statusText(run[0]) : wait.length ? `${wait.length} ${wait.length === 1 ? 'wartet' : 'warten'} auf dich` : failed ? `${failed} mit Fehler` : queue ? `${queue} in der Schlange` : 'Nichts offen', rank: (tone === 'bad' || failed ? 0 : wait.length ? 1 : run.length ? 2 : 3)};
    }).sort((a, b) => a.rank - b.rank || a.p.name.localeCompare(b.p.name));
  }
  const strip = last => { const ok = last.filter(e => e.ok).length, i = h('i', {className: 'strip', role: 'img', 'aria-label': `${ok} von ${last.length} letzten Aufträgen geschafft`, title: `${ok} von ${last.length} letzten Aufträgen geschafft`}); i.append(...last.map(e => h('b', {'data-ok': String(e.ok)}))); return i; };
  const tileOf = (x, tag) => h(tag, {className: 'project-tile', 'data-key': `d${x.p.id}`, 'data-t': x.tone, onclick: tag === 'button' ? () => openProject(x.p.id) : null}, h('strong', {}, x.p.name), h('span', {className: 'lamp', 'data-t': x.tone}, x.text), h('span', {className: 'tag', 'data-s': x.run.length ? 'laeuft' : x.wait.length ? 'freigabe' : x.failed ? 'fehler' : null}, x.line), x.last.length > 0 && strip(x.last));
  function renderProjects() {
    const list = projects(), bad = list.filter(x => x.tone === 'bad' || x.failed).length, wait = list.reduce((n, x) => n + x.wait.length, 0), box = $('#dash-projects');
    keepFocus(box, [h('div', {className: 'chart-head'}, h('h2', {}, 'Projekte'), h('p', {className: 'hint'}, !list.length ? '' : [bad ? `${bad} mit Problem` : 'Kein Problem gemeldet', wait && `${wait} ${wait === 1 ? 'Auftrag wartet' : 'Aufträge warten'} auf dich`].filter(Boolean).join(', '))), list.length ? h('div', {className: 'project-grid'}, ...list.map(x => tileOf(x, 'button'))) : h('p', {className: 'hint'}, 'Noch kein Projekt. '), !list.length && h('div', {}, h('a', {className: 'button', href: '#projekte'}, 'Projekt hinzufügen'))].filter(Boolean));
  }

  // Grossansicht
  const time = () => { $('#tv-clock').textContent = new Date().toLocaleTimeString('de-CH', {hour: '2-digit', minute: '2-digit'}); };
  function renderTv() {
    const {state} = now(); if ($('#tv').hidden) return; time(); const [tone, text] = stateLine(); $('#tv-state').dataset.t = tone; $('#tv-state').textContent = text; $('#tv-gauges').replaceChildren(...gauges());
    const list = state.tasks.filter(t => ['laeuft', 'freigabe', 'frage', 'fehler'].includes(t.status)).sort((a, b) => (b.status === 'laeuft') - (a.status === 'laeuft') || (a.status === 'fehler') - (b.status === 'fehler') || b.updated - a.updated), next = state.tasks.filter(t => ['wartet', 'limit', 'pausiert'].includes(t.status)).length;
    const rows = $('#tv-now'), box = rows.parentElement; let many = Math.min(6, list.length);
    const fill = () => { const rest = list.length - many; rows.replaceChildren(...(list.length ? list.slice(0, many).map(t => h('li', {}, h('strong', {}, t.title), h('span', {className: 'tag', 'data-s': t.status}, statusText(t)))) : [h('li', {className: 'hint'}, 'Gerade arbeitet niemand.')]), ...(rest || next ? [h('li', {className: 'hint'}, [rest && `und ${rest} weitere`, next && `${next} in der Schlange`].filter(Boolean).join(', '))] : [])); };
    const all = projects(), count = Math.min(8, all.length); $('#tv-projects').style.gridTemplateColumns = `repeat(${count > 6 ? 4 : Math.max(3, count)},minmax(0,1fr))`; $('#tv-projects').replaceChildren(...all.slice(0, 8).map(x => tileOf(x, 'div')), ...(all.length > 8 ? [h('p', {className: 'hint'}, `und ${all.length - 8} weitere`)] : []));
    fill(); if (getComputedStyle($('#tv')).display === 'grid') while (many > 1 && box.scrollHeight > box.clientHeight + 1) { many--; fill(); }
  }
  const awake = async () => { try { lock = await navigator.wakeLock?.request('screen'); } catch { lock = null; } };
  /** Der Bildschirm bleibt an, solange die Ansicht offen ist. */
  function tv(on) { document.documentElement.toggleAttribute('data-tv', on); clearInterval(clock); if (on) { clock = setInterval(time, 5000); awake(); renderTv(); } else { lock?.release().catch(() => {}); lock = null; if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); } }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('#tv').hidden) awake(); });
  document.addEventListener('fullscreenchange', () => { if (document.fullscreenElement) full = true; else if (full) { full = false; if (!$('#tv').hidden) location.hash = 'auswertung'; } });
  addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#tv').hidden) location.hash = 'auswertung'; });
  $('#tv-open').onclick = () => { location.hash = 'tv'; document.documentElement.requestFullscreen?.().catch(() => {}); }; $('#tv-close').onclick = () => { location.hash = 'auswertung'; };
  apply(); return {renderProjects, renderTv, tv, ends: list => { ends = list; renderProjects(); }, stop: () => editing && edit(false)};
}
