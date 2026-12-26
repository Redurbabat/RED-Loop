/** Das Whiteboard: Karten aus HTML, Linien aus SVG, bedienbar mit Maus, Finger, Stift und Tastatur. */
const NS = 'http://www.w3.org/2000/svg', W = {ai: 300, folder: 220, skill: 220, app: 220, note: 230}, PORT = 30;
const KIND = {build: 'Bauen', design: 'Design', research: 'Fragen und prüfen', video: 'Video'}, HINT = {build: 'Was soll die KI bauen?', design: 'Was soll anders aussehen?', research: 'Was soll die KI herausfinden oder prüfen?', video: 'Worum geht es im Video?'};
const NAME = {ai: 'KI', folder: 'Ordner', skill: 'Skill', app: 'App', note: 'Notiz'};
const ICON = {ai: 'M10 2.500v3M4.500 5.500h11v9h-11zM2.500 9v3M17.500 9v3M8 9.500v1M12 9.500v1M7.500 17.500h5', folder: 'M2.500 4.500H8l1.500 2h8v9.500h-15z', skill: 'M10 2.500l2.200 4.700 5.100.6-3.800 3.500 1 5.100L10 13.900l-4.500 2.500 1-5.100-3.800-3.500 5.100-.6z', app: 'M7 3v4M13 3v4M5 7h10v3a5 5 0 0 1-10 0zM10 15v3', note: 'M4 3h12v9.500L11.500 17H4zM11.500 17v-4.500H16', template: 'M3 3h6v6H3zM11 11h6v6h-6zM9 6h5v5', undo: 'M7 4 3 8l4 4M3 8h8.500a5 5 0 0 1 0 10H8', redo: 'M13 4l4 4-4 4M17 8H8.500a5 5 0 0 0 0 10H12', fit: 'M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4', plus: 'M10 4v12M4 10h12', minus: 'M4 10h12'};
const TEMPLATES = [
  {name: 'Idee, bauen, prüfen', does: 'Eine KI sucht Ideen, eine baut, eine andere kontrolliert', nodes: [['folder', -560, 0], ['ai', -260, 0, 'claude-pro', 'research', 'Nenne drei gute Ideen für diesen Bereich und empfiehl die beste.\n\nBereich: '], ['ai', 140, 0, 'claude-max', 'build', 'Baue die empfohlene Idee. Klein und mit Test.'], ['ai', 540, 0, 'codex', 'research', 'Prüfe die Änderung streng auf Fehler und Lücken. Nenne Datei, Zeile und Lösung.']], edges: [[0, 1], [1, 2], [2, 3]]},
  {name: 'Zwei bauen, eine entscheidet', does: 'Claude und Codex lösen dasselbe, eine dritte vergleicht', nodes: [['folder', -560, 120], ['note', -560, -110, 'Auftrag für beide: '], ['ai', -240, -180, 'claude-max', 'build', 'Löse den Auftrag aus der Notiz.'], ['ai', -240, 200, 'codex', 'build', 'Löse den Auftrag aus der Notiz.'], ['ai', 200, 20, 'claude-pro', 'research', 'Vergleiche beide Lösungen. Welche soll ich nehmen und warum?']], edges: [[0, 2], [0, 3], [1, 2], [1, 3], [2, 4], [3, 4]]},
  {name: 'Lokal schreiben, Chef prüft', does: 'Ollama schreibt, Claude oder Codex kontrolliert. Spart Kontingent', nodes: [['folder', -420, 0], ['ai', -100, 0, 'ollama', 'build', 'Baue diese kleine Funktion mit Test.\n\nFunktion: ']], edges: [[0, 1]]},
  {name: 'Design mit Kontrolle', does: 'Design-Vorschlag, Umbau und strenge Prüfung', nodes: [['folder', -560, 0], ['ai', -260, 0, 'claude-pro', 'research', 'Prüfe diese Ansicht wie ein strenger Designer. Nenne die fünf wichtigsten Fehler.\n\nAnsicht: '], ['ai', 140, 0, 'claude-max', 'design', 'Behebe diese Fehler. Alles andere bleibt gleich.']], edges: [[0, 1], [1, 2]]},
  {name: 'Video', does: 'Recherche, Drehbuch und Herstellung, zum Beispiel mit RED-Atlas', nodes: [['folder', -560, 0], ['ai', -260, 0, 'claude-pro', 'research', 'Sammle geprüfte Fakten mit Quellen für ein Video.\n\nThema: '], ['ai', 140, 0, 'claude-max', 'video', 'Erstelle daraus ein Video-Projekt nach den Regeln in diesem Ordner.']], edges: [[0, 1], [1, 2]]},
];

export function createBoard(root, {h, api, act, toast, confirmed, now, statusText, showTask, addProject}) {
  let board = {rev: 0, nodes: [], edges: [], saved: []}, view = {x: 0, y: 0, z: 1}, loaded = false, dirty = false, saving = null, timer, selected = null, linking = null, undo = [], redo = [], skills = [], shown = false, running = false;
  const svg = (tag, attributes = {}, ...children) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attributes)) e.setAttribute(k, v); e.append(...children); return e; };
  const icon = name => svg('svg', {viewBox: '0 0 20 20', 'aria-hidden': 'true'}, svg('path', {d: ICON[name]}));
  const defs = svg('defs'), lines = svg('g'), draft = svg('path', {class: 'edge draft'}), edges = svg('svg', {class: 'edges', 'aria-hidden': 'true'}, defs, lines, draft), world = h('div', {className: 'world'}, edges), cards = new Map(), cut = h('button', {className: 'cut', 'aria-label': 'Linie entfernen', title: 'Linie entfernen', hidden: true}, '×'); world.append(cut);
  const tool = (name, label, go, wide) => h('button', {className: `tool-${name}`, title: label, 'aria-label': label, onclick: go}, icon(name), wide && h('span', {}, wide));
  const zoomText = h('button', {className: 'zoom', title: 'Auf 100 % stellen', onclick: () => zoomAt(1, center())}), note = h('p', {className: 'save', role: 'status'}), empty = h('div', {className: 'board-empty'}, h('h1', {}, 'Dein Whiteboard'), h('p', {}, 'Füge eine KI ein, schreib ihr einen Auftrag und verbinde sie mit einem Ordner. Weitere KIs dahinter arbeiten mit dem Ergebnis weiter.'), h('div', {className: 'row center'}, h('button', {className: 'primary', onclick: () => insert('ai')}, 'KI einfügen'), h('button', {onclick: () => openPanel('template')}, 'Vorlage wählen')));
  const undoButton = tool('undo', 'Rückgängig', () => step(undo, redo)), redoButton = tool('redo', 'Wiederholen', () => step(redo, undo)), start = h('button', {className: 'primary run', onclick: act(() => run(null))}, 'Alles starten');
  const panel = h('aside', {className: 'insert', hidden: true, 'aria-label': 'Einfügen'}), hint = h('p', {className: 'linking', role: 'status', hidden: true});
  root.replaceChildren(world, empty, h('div', {className: 'palette', role: 'toolbar', 'aria-label': 'Einfügen'}, tool('ai', 'KI einfügen', () => insert('ai'), 'KI'), ...['folder', 'skill', 'app'].map(t => tool(t, `${NAME[t]} einfügen`, () => openPanel(t), NAME[t])), tool('note', 'Notiz einfügen', () => insert('note'), 'Notiz'), tool('template', 'Vorlagen', () => openPanel('template'), 'Vorlagen')), panel, h('div', {className: 'board-top'}, note, start), hint, h('div', {className: 'board-zoom', role: 'toolbar', 'aria-label': 'Ansicht'}, undoButton, redoButton, tool('minus', 'Kleiner', () => zoomAt(view.z / 1.25, center())), zoomText, tool('plus', 'Grösser', () => zoomAt(view.z * 1.25, center())), tool('fit', 'Alles zeigen', () => fit())));

  const newId = () => [...crypto.getRandomValues(new Uint8Array(4))].map(b => b.toString(16).padStart(2, '0')).join(''), get = id => board.nodes.find(n => n.id === id), task = n => now().state.tasks.find(t => t.id === n.task);
  const tone = n => n.type === 'ai' ? n.engine : n.type, center = () => ({x: root.clientWidth / 2, y: root.clientHeight / 2}), toWorld = p => ({x: (p.x - view.x) / view.z, y: (p.y - view.y) / view.z}), local = e => { const b = root.getBoundingClientRect(); return {x: e.clientX - b.left, y: e.clientY - b.top}; };
  const near = n => board.edges.filter(e => e.to === n.id).map(e => get(e.from)), project = (n, seen = new Set()) => { if (seen.has(n)) return null; seen.add(n); const all = near(n), own = all.find(b => b.type === 'folder' && b.ref); return own ? own.ref : all.filter(b => b.type === 'ai').map(b => project(b, seen)).find(Boolean) ?? null; };

  // Ansicht
  const place = () => { world.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.z})`; const size = 28 * (view.z < .5 ? view.z * 4 : view.z); root.style.backgroundSize = `${size}px ${size}px`; root.style.backgroundPosition = `${view.x}px ${view.y}px`; zoomText.textContent = `${Math.round(view.z * 100)} %`; };
  const remember = () => { place(); try { localStorage.setItem('board-view', JSON.stringify(view)); } catch { /* ohne Speicher beginnt die Ansicht neu */ } };
  const zoomAt = (z, p) => { z = Math.max(.2, Math.min(2.5, z)); view = {x: p.x - (p.x - view.x) * z / view.z, y: p.y - (p.y - view.y) * z / view.z, z}; remember(); };
  function fit() {
    if (!board.nodes.length) { view = {...center(), z: 1}; return remember(); }
    const xs = board.nodes.flatMap(n => [n.x, n.x + W[n.type]]), ys = board.nodes.flatMap(n => [n.y, n.y + (cards.get(n.id)?.offsetHeight || 160)]), l = Math.min(...xs), r = Math.max(...xs), t = Math.min(...ys), b = Math.max(...ys), small = root.clientWidth < 700, pad = small ? {l: 28, r: 28, t: 64, b: 130} : {l: 120, r: 48, t: 72, b: 72}, w = root.clientWidth - pad.l - pad.r, hh = root.clientHeight - pad.t - pad.b, z = Math.max(.2, Math.min(1, w / (r - l), hh / (b - t)));
    view = {z, x: pad.l + (w - (r - l) * z) / 2 - l * z, y: pad.t + (hh - (b - t) * z) / 2 - t * z}; remember();
  }

  // Ändern, speichern, rückgängig
  const copy = () => JSON.stringify({nodes: board.nodes, edges: board.edges}), push = was => { undo.push(was); if (undo.length > 80) undo.shift(); redo = []; };
  function change(fn) { const was = copy(); fn(); push(was); draw(); save(); }
  function step(from, to) { const was = from.pop(); if (!was) return; to.push(copy()); const old = Object.fromEntries(board.nodes.map(n => [n.id, n.task])); Object.assign(board, JSON.parse(was)); for (const n of board.nodes) if (n.id in old) n.task = old[n.id]; pick(null); draw(); save(); }
  function save() { dirty = true; note.textContent = 'Ungespeichert'; clearTimeout(timer); timer = setTimeout(() => flush().catch(error => toast(error.message)), 500); }
  async function flush() {
    clearTimeout(timer); while (saving) await saving; if (!dirty) return;
    dirty = false; note.textContent = 'Speichert';
    saving = api('PUT', 'board', {rev: board.rev, nodes: board.nodes, edges: board.edges}).then(({rev}) => { board.rev = rev; if (!dirty) note.textContent = 'Gespeichert'; }).finally(() => { saving = null; });
    try { await saving; } catch (error) { if (error.status === 409) { await load(); throw new Error('Das Whiteboard wurde auf einem anderen Gerät geändert und ist jetzt neu geladen'); } dirty = true; note.textContent = 'Nicht gespeichert'; if (/Kreis/.test(error.message)) { dirty = false; step(undo, []); } throw error; }
  }
  async function load() { const fresh = await api('GET', 'board'), first = !loaded; board = fresh; loaded = true; dirty = false; undo = []; redo = []; draw(); if (first) { let old; try { old = JSON.parse(localStorage.getItem('board-view')); } catch { /* neu ausrichten */ } if (old && [old.x, old.y, old.z].every(Number.isFinite) && board.nodes.length) { view = old; place(); if (!anyVisible()) begin(); } else begin(); } }
  /** Am Handy wäre alles auf einmal unlesbar klein: dort beginnt die Ansicht bei der ersten KI. */
  function begin() { fit(); const first = board.nodes.filter(n => n.type === 'ai').sort((a, b) => a.x - b.x)[0]; if (root.clientWidth < 700 && view.z < .8 && first) { view = {z: .8, x: (root.clientWidth - W.ai * .8) / 2 - first.x * .8, y: 76 - first.y * .8}; remember(); } }
  const anyVisible = () => board.nodes.some(n => { const x = n.x * view.z + view.x, y = n.y * view.z + view.y; return x > -200 && y > -100 && x < root.clientWidth && y < root.clientHeight; });

  // Linien
  const ends = e => { const a = get(e.from), b = get(e.to); return [a.x + W[a.type], a.y + PORT, b.x, b.y + PORT]; }, curve = (x1, y1, x2, y2) => { const d = Math.max(50, Math.min(220, Math.abs(x2 - x1) * .5 + (x2 < x1 ? 90 : 0))); return `M${x1} ${y1}C${x1 + d} ${y1} ${x2 - d} ${y2} ${x2} ${y2}`; };
  let picked = null; const same = (a, b) => a && b && a.from === b.from && a.to === b.to;
  function drawEdges() {
    defs.replaceChildren(); lines.replaceChildren(); cut.hidden = true;
    board.edges.forEach((e, i) => {
      const a = get(e.from), b = get(e.to), [x1, y1, x2, y2] = ends(e), d = curve(x1, y1, x2, y2), live = task(b)?.status === 'laeuft';
      // Eine waagrechte Linie hätte ohne den kleinen Versatz keinen Verlauf.
      defs.append(svg('linearGradient', {id: `edge${i}`, gradientUnits: 'userSpaceOnUse', x1, y1, x2, y2: y2 + .01}, svg('stop', {offset: '.1', class: `stop t-${tone(a)}`}), svg('stop', {offset: '.9', class: `stop t-${tone(b)}`})));
      const on = same(e, picked), line = svg('g', {class: `link${on ? ' on' : ''}${live ? ' live' : ''}`}, svg('path', {class: 'edge glow', d, stroke: `url(#edge${i})`}), svg('path', {class: 'edge', d, stroke: `url(#edge${i})`}), svg('path', {class: 'hit', d})); if (live) line.append(svg('path', {class: 'edge flow', d}));
      line.lastChild.closest('g').querySelector('.hit').addEventListener('pointerdown', x => { x.stopPropagation(); pick(null); picked = e; drawEdges(); }); lines.append(line);
      if (on) { cut.hidden = false; cut.style.left = `${(x1 + x2) / 2}px`; cut.style.top = `${(y1 + y2) / 2}px`; cut.onclick = () => { picked = null; change(() => { board.edges = board.edges.filter(o => !same(o, e)); }); }; }
    });
  }
  function connect(a, b) {
    if (!a || !b || a === b) return; if (a.type !== 'ai' && b.type !== 'ai') return toast('Verbinde diese Karte mit einer KI');
    const [from, to] = a.type === 'ai' && b.type !== 'ai' ? [b, a] : [a, b]; if (board.edges.some(e => e.from === from.id && e.to === to.id)) return;
    const reach = n => n === from || board.edges.filter(e => e.from === n.id).some(e => reach(get(e.to))); if (reach(to)) return toast('Das gäbe einen Kreis. Ein Ablauf braucht einen Anfang');
    change(() => { if (from.type === 'folder') board.edges = board.edges.filter(e => !(e.to === to.id && get(e.from).type === 'folder')); board.edges.push({from: from.id, to: to.id}); });
  }
  function link(on) { linking = on; root.classList.toggle('is-linking', Boolean(on)); hint.hidden = !on; if (on) hint.textContent = on.down ? 'Zur anderen Karte ziehen oder sie antippen' : 'Jetzt die andere Karte antippen'; draft.setAttribute('d', ''); }

  // Karten
  function pick(id) { selected = id; for (const [key, el] of cards) el.toggleAttribute('data-on', key === id); if (id && picked) { picked = null; drawEdges(); } }
  const remove = id => change(() => { board.nodes = board.nodes.filter(n => n.id !== id); board.edges = board.edges.filter(e => e.from !== id && e.to !== id); });
  const editing = (n, key) => { let was; return {onfocus: () => { was = copy(); }, oninput: e => { if (was) { push(was); was = null; } n = get(n.id) ?? n; n[key] = e.target.value; grow(e.target); save(); if (n.type === 'ai') matchSoon(n); buttons(); }}; };
  const grow = box => { box.style.height = 'auto'; box.style.height = `${Math.min(260, box.scrollHeight + 2)}px`; };
  function build(n) {
    const el = h('section', {className: `card t-${n.type}`, tabIndex: 0, role: 'group'}), port = side => { const b = h('button', {className: `port ${side}`, title: side === 'out' ? 'Von hier verbinden' : 'Hierhin verbinden', 'aria-label': side === 'out' ? 'Von hier verbinden' : 'Hierhin verbinden'}); b.onclick = e => { if (e.detail === 0) { linking ? finish(n.id) : link({id: n.id, side}); } }; b.onpointerdown = e => startLink(e, n.id, side); return b; };
    const gone = h('button', {className: 'gone', 'aria-label': `${NAME[n.type]} entfernen`, title: 'Entfernen', onclick: () => remove(n.id)}, '×'), parts = {};
    if (n.type === 'ai') {
      parts.engine = h('select', {'aria-label': 'Welche KI', onchange: e => change(() => { get(n.id).engine = e.target.value; })}); parts.kind = h('select', {'aria-label': 'Was macht sie', onchange: e => { change(() => { get(n.id).kind = e.target.value; }); matchSoon(get(n.id)); }}, Object.entries(KIND).map(([k, v]) => h('option', {value: k}, v)));
      parts.text = h('textarea', {rows: 3, maxLength: 8000, 'aria-label': 'Auftrag', ...editing(n, 'text')}); parts.skills = h('div', {className: 'chips'}); parts.state = h('p', {className: 'state'}); parts.go = h('button', {title: 'Ab dieser Karte starten', onclick: act(() => run(n.id))}, 'Starten'); parts.open = h('button', {onclick: () => showTask(get(n.id).task)}, 'Ansehen');
      el.append(port('in'), h('header', {}, icon('ai'), parts.engine, h('i', {className: 'grip', title: 'Ziehen zum Verschieben'}), gone), parts.text, parts.kind, parts.skills, h('footer', {}, parts.state, parts.open, parts.go), port('out'));
    } else if (n.type === 'note') { parts.text = h('textarea', {rows: 3, maxLength: 4000, 'aria-label': 'Notiz', placeholder: 'Infos für die KI', ...editing(n, 'text')}); el.append(h('header', {}, icon('note'), h('strong', {}, 'Notiz'), gone), parts.text, port('out')); }
    else { parts.name = h('strong'); parts.note = h('p'); parts.pick = h('button', {onclick: () => { pick(n.id); openPanel(n.type, n.id); }}, 'Wählen'); el.append(h('header', {}, icon(n.type), parts.name, gone), parts.note, parts.pick, port('out')); }
    el.parts = parts; el.addEventListener('pointerdown', e => startDrag(e, n.id)); el.addEventListener('focus', () => pick(n.id));
    el.addEventListener('keydown', e => {
      if (e.target !== el) { if (e.key === 'Escape') el.focus(); return; } const move = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]}[e.key];
      if (move) { e.preventDefault(); change(() => { const m = get(n.id); m.x += move[0] * (e.shiftKey ? 100 : 20); m.y += move[1] * (e.shiftKey ? 100 : 20); }); } else if (['Delete', 'Backspace'].includes(e.key)) { e.preventDefault(); remove(n.id); root.focus(); } else if (e.key === 'Enter') { e.preventDefault(); linking ? finish(n.id) : (parts.text ?? parts.pick).focus(); }
    });
    return el;
  }
  function update(n, el) {
    const {state, boot} = now(), p = el.parts, set = (box, v) => { if (box.value !== v && document.activeElement !== box) box.value = v; };
    el.style.transform = `translate(${n.x}px,${n.y}px)`; el.style.width = `${W[n.type]}px`;
    if (n.type === 'ai') {
      const t = task(n), local = boot.engines[n.engine].readOnly; el.className = `card t-ai t-${n.engine}`; if (t) el.dataset.s = t.status; else delete el.dataset.s; el.setAttribute('aria-label', `KI ${boot.engines[n.engine].label}, ${KIND[n.kind]}`);
      const engines = state.engines.map(e => e.label), key = engines.join(); if (p.engine.dataset.k !== key) { p.engine.dataset.k = key; p.engine.replaceChildren(...state.engines.map((e, i) => h('option', {value: e.id}, engines[i]))); } p.engine.value = n.engine;
      p.kind.value = n.kind; p.text.placeholder = HINT[n.kind]; set(p.text, n.text); if (document.activeElement !== p.text) grow(p.text);
      const engine = state.engines.find(e => e.id === n.engine), off = !t && engine.ready === false; p.state.toggleAttribute('data-off', off); p.state.textContent = t ? statusText(t) : off ? `${engine.label}: ${engine.note}` : local && ['build', 'design'].includes(n.kind) ? 'Schreibt Entwürfe, Claude oder Codex prüft' : ''; p.open.hidden = !t; p.open.textContent = t?.status === 'freigabe' ? 'Freigeben' : 'Ansehen'; p.open.classList.toggle('primary', t?.status === 'freigabe'); p.go.hidden = Boolean(t && ['wartet', 'laeuft', 'pausiert', 'limit'].includes(t.status)); p.go.disabled = !n.text.trim(); drawSkills(n, el);
    } else if (n.type === 'note') { set(p.text, n.text); if (document.activeElement !== p.text) grow(p.text); el.setAttribute('aria-label', 'Notiz'); }
    else {
      const item = n.type === 'folder' ? state.projects.find(x => x.id === n.ref) : n.type === 'skill' ? skills.find(x => x.id === n.ref) : state.apps.find(x => x.id === n.ref);
      p.name.textContent = item?.name ?? (n.ref ? `${NAME[n.type]} fehlt` : `${NAME[n.type]} wählen`); p.pick.hidden = Boolean(item); el.toggleAttribute('data-missing', !item);
      p.note.textContent = !item ? 'Noch nichts gewählt' : n.type === 'folder' ? 'Hier darf die KI arbeiten, auf eigenem Branch' : n.type === 'skill' ? item.does.slice(0, 90) + (item.does.length > 90 ? '…' : '') : item.ok === false ? item.note : `${item.tools.length} von ${item.count} Werkzeugen erlaubt`; el.setAttribute('aria-label', `${NAME[n.type]} ${p.name.textContent}`);
    }
  }
  /** Zeigt, welche Skills von selbst dazukommen. Ein Tipp nimmt einen Vorschlag weg. */
  const found = new Map(), waits = new Map();
  function drawSkills(n, el) {
    const list = n.auto ? (found.get(n.id) ?? []) : [], fixed = near(n).filter(b => b.type === 'skill').length, box = el.parts.skills, key = `${n.auto}${fixed}${list.map(s => s.id)}${n.without.length}`; if (box.dataset.k === key) return; box.dataset.k = key;
    box.replaceChildren(h('button', {className: 'auto', 'aria-pressed': String(n.auto), title: 'Passende Skills von selbst dazunehmen', onclick: () => { change(() => { const m = get(n.id); m.auto = !m.auto; m.without = []; }); matchSoon(get(n.id), 0); }}, n.auto ? 'Skills automatisch' : 'Skills nur von Hand'), ...list.map(s => h('button', {title: `${s.name} hier nicht benutzen`, 'aria-label': `Skill ${s.name} weglassen`, onclick: () => { change(() => get(n.id).without.push(s.id)); matchSoon(get(n.id), 0); }}, s.name, h('span', {'aria-hidden': 'true'}, ' ×'))));
  }
  function matchSoon(n, wait = 700) { clearTimeout(waits.get(n.id)); waits.set(n.id, setTimeout(async () => { try { const {list} = n.auto && n.text.trim() ? await api('POST', 'skills/match', {text: n.text, kind: n.kind, project: project(n), without: [...n.without, ...near(n).filter(b => b.type === 'skill').map(b => b.ref)]}) : {list: []}; found.set(n.id, list); const el = cards.get(n.id), m = get(n.id); if (el && m) drawSkills(m, el); } catch { /* beim Starten wird nochmals gewählt */ } }, wait)); }
  const buttons = () => { const any = board.nodes.some(n => n.type === 'ai'); start.hidden = !any; start.disabled = running || !board.nodes.some(n => n.type === 'ai' && n.text.trim()); empty.hidden = !loaded || board.nodes.length > 0; undoButton.disabled = !undo.length; redoButton.disabled = !redo.length; for (const n of board.nodes) if (n.type === 'ai') { const b = cards.get(n.id)?.parts.go; if (b) b.disabled = running || !n.text.trim(); } };
  function draw() {
    if (!now().state) return; for (const [id, el] of cards) if (!get(id)) { el.remove(); cards.delete(id); }
    for (const n of board.nodes) { let el = cards.get(n.id); if (!el) { el = build(n); cards.set(n.id, el); world.insertBefore(el, cut); if (n.type === 'ai') matchSoon(n, 0); } update(n, el); }
    drawEdges(); buttons(); pick(get(selected) ? selected : null);
  }

  // Einfügen
  function spot(type) {
    const at = get(selected); let p = at ? type === 'ai' ? {x: at.x + W[at.type] + 100, y: at.y} : at.type === 'ai' ? {x: at.x - W[type] - 80, y: at.y + near(at).filter(b => b.type !== 'ai').length * 130} : {x: at.x, y: at.y + 150} : (() => { const c = toWorld(center()); return {x: c.x - W[type] / 2, y: c.y - 90}; })();
    const tall = n => cards.get(n.id)?.offsetHeight ?? 160, high = type === 'ai' ? 270 : 130; for (let hit; hit = board.nodes.find(n => p.x < n.x + W[n.type] + 20 && n.x < p.x + W[type] + 20 && p.y < n.y + tall(n) + 20 && n.y < p.y + high + 20);) p = {x: p.x, y: hit.y + tall(hit) + 24}; return {x: Math.round(p.x), y: Math.round(p.y)};
  }
  function insert(type, extra = {}) {
    const at = get(selected), {state} = now(), ready = id => state.engines.find(e => e.id === id)?.ready, n = {id: newId(), type, ...spot(type), ...(type === 'ai' ? {engine: ['claude-max', 'codex', 'claude-pro', 'ollama'].find(ready) ?? 'claude-max', kind: 'build', text: '', auto: true, without: [], task: null} : type === 'note' ? {text: ''} : {ref: ''}), ...extra};
    const pair = at && (type === 'ai' ? [at.id, n.id] : at.type === 'ai' ? [n.id, at.id] : null);
    change(() => { if (pair) { if (type === 'folder') board.edges = board.edges.filter(e => !(e.to === at.id && get(e.from).type === 'folder')); board.nodes.push(n); board.edges.push({from: pair[0], to: pair[1]}); } else board.nodes.push(n); });
    pick(n.id); const x = n.x * view.z + view.x, y = n.y * view.z + view.y; if (x < 90 || y < 60 || x + W[type] * view.z > root.clientWidth - 20 || y + 260 * view.z > root.clientHeight - 60) fit();
    if (type === 'ai' || type === 'note') cards.get(n.id).parts.text.focus({preventScroll: true}); return n;
  }
  function useTemplate(t) {
    const base = toWorld(center()), shift = board.nodes.length ? {x: base.x, y: Math.max(...board.nodes.map(n => n.y + (cards.get(n.id)?.offsetHeight ?? 160))) + 260} : base, {state} = now(), wanted = localStorage.getItem('project'), one = state.projects.find(p => p.id === wanted) ?? (state.projects.length === 1 ? state.projects[0] : null), ids = t.nodes.map(newId);
    const nodes = Array.isArray(t.nodes[0]) ? t.nodes.map(([type, x, y, a, b, c], i) => ({id: ids[i], type, x: Math.round(shift.x + x), y: Math.round(shift.y + y), ...(type === 'ai' ? {engine: a, kind: b, text: c, auto: true, without: [], task: null} : type === 'note' ? {text: a} : {ref: one?.id ?? ''})})) : t.nodes.map((n, i) => ({...n, id: ids[i], task: null, x: Math.round(shift.x + n.x - t.nodes[0].x), y: Math.round(shift.y + n.y - t.nodes[0].y)}));
    const at = Object.fromEntries(t.nodes.map((n, i) => [n.id, ids[i]])); change(() => { board.nodes.push(...nodes); board.edges.push(...t.edges.map(e => Array.isArray(e) ? {from: ids[e[0]], to: ids[e[1]]} : {from: at[e.from], to: at[e.to]})); }); openPanel(null); fit();
  }
  function openPanel(type, replace = null) {
    if (!type || (panel.dataset.type === type && !replace && !panel.hidden)) { panel.hidden = true; delete panel.dataset.type; return; } panel.dataset.type = type; panel.hidden = false;
    const {state} = now(), use = ref => { if (replace && get(replace)) change(() => { get(replace).ref = ref; }); else insert(type, {ref}); openPanel(null); if (type !== 'app') for (const n of board.nodes) if (n.type === 'ai') matchSoon(n, 0); };
    const row = (name, does, go, extra) => h('li', {}, h('button', {onclick: go}, h('strong', {}, name), does && h('span', {}, does)), extra), head = h('div', {className: 'head'}, h('h2', {}, {folder: 'Ordner einfügen', skill: 'Skill einfügen', app: 'App einfügen', template: 'Vorlagen'}[type]), h('button', {'aria-label': 'Schliessen', className: 'gone', onclick: () => openPanel(null)}, '×')), list = h('ul'), more = h('div', {className: 'stack'}), search = h('input', {type: 'search', placeholder: 'Suchen', 'aria-label': 'Suchen', oninput: () => show()});
    let items = []; const show = () => { const q = search.value.toLowerCase(), hits = items.filter(i => `${i[0]} ${i[1] ?? ''}`.toLowerCase().includes(q)); search.hidden = items.length < 7; list.replaceChildren(...(hits.length ? hits.map(i => row(...i)) : [h('li', {className: 'hint'}, items.length ? 'Nichts gefunden' : {folder: 'Noch kein Ordner freigegeben.', skill: 'Noch keine Skills gefunden.', app: 'Noch keine App verbunden.', template: ''}[type])])); };
    if (type === 'folder') { items = state.projects.map(p => [p.name, p.managed ? 'Von GitHub geholt' : 'Auf diesem Rechner', () => use(p.id)]); const box = h('div'); more.append(h('button', {onclick: act(async () => { const s = await api('GET', 'github'); if (!s.user) { location.hash = 'verbindungen'; throw new Error('Zuerst bei GitHub anmelden'); } const {list: repos} = await api('GET', 'github/repos'); box.replaceChildren(h('h3', {}, 'Deine Repos auf GitHub'), h('ul', {}, repos.slice(0, 200).map(r => row(r.name.split('/')[1], r.does || (r.private ? 'Privat' : 'Öffentlich'), act(async () => { toast(`${r.name} wird geholt`); const p = await api('POST', 'github/repos', {name: r.name}); addProject(p); use(p.id); }))))); })}, 'Von GitHub holen'), h('a', {href: '#projekte'}, 'Anderen Ordner freigeben'), box); }
    if (type === 'skill') { items = skills.map(s => [s.name, s.does.slice(0, 120), () => use(s.id)]); more.append(h('a', {href: '#verbindungen'}, 'Skill-Ordner verwalten')); }
    if (type === 'app') { items = state.apps.map(a => [a.name, a.ok === false ? a.note : `${a.tools.length} Werkzeuge erlaubt`, () => use(a.id)]); more.append(h('a', {href: '#verbindungen'}, 'App verbinden')); }
    if (type === 'template') { items = [...board.saved.map(t => [t.name, 'Eigene Vorlage', () => useTemplate(t), h('button', {className: 'gone', 'aria-label': `Vorlage ${t.name} löschen`, onclick: act(async () => { if (!await confirmed(`Die Vorlage «${t.name}» löschen?`, 'Löschen')) return; board.saved = (await api('DELETE', `templates/${t.id}`)).saved; panel.hidden = true; openPanel('template'); })}, '×')]), ...TEMPLATES.map(t => [t.name, t.does, () => useTemplate(t)])];
      if (board.nodes.length) more.append(h('form', {className: 'stack', onsubmit: act(async f => { board.saved = (await api('POST', 'templates', {name: f.elements.name.value, nodes: board.nodes, edges: board.edges})).saved; toast('Vorlage gespeichert'); panel.hidden = true; openPanel('template'); })}, h('label', {}, 'Dieses Whiteboard als Vorlage', h('input', {name: 'name', required: true, maxLength: 60, placeholder: 'Name'})), h('div', {className: 'row'}, h('button', {}, 'Speichern'), h('button', {type: 'button', onclick: act(async () => { if (await confirmed('Alle Karten vom Whiteboard nehmen? Die Aufträge bleiben.', 'Leeren')) { change(() => { board.nodes = []; board.edges = []; }); openPanel(null); } })}, 'Whiteboard leeren')))); }
    show(); panel.replaceChildren(head, search, list, more); if (matchMedia('(hover:hover)').matches && !search.hidden) search.focus();
  }
  async function run(from) {
    running = true; buttons();
    try { await flush(); const {ids, rev} = await api('POST', 'board/run', {start: from}); board = {...await api('GET', 'board')}; board.rev = Math.max(rev, board.rev); draw(); toast(ids.length === 1 ? 'Auftrag gestartet' : `${ids.length} Aufträge gestartet`); }
    finally { running = false; buttons(); }
  }

  // Maus, Finger, Stift
  const pointers = new Map(); let drag = null, pinch = null;
  function startDrag(e, id) {
    if (linking && !linking.moved) { e.preventDefault(); e.stopPropagation(); finish(id); return; } if (pointers.size || e.button) return; const quiet = e.target.closest('button,select,textarea,input,a'); if (quiet) { if (selected !== id) pick(id); return; }
    e.stopPropagation(); pick(id); const n = get(id); drag = {id, from: local(e), x: n.x, y: n.y, was: copy(), pointer: e.pointerId}; pointers.set(e.pointerId, local(e)); root.setPointerCapture(e.pointerId); world.insertBefore(cards.get(id), cut);
  }
  function startLink(e, id, side) { if (e.button) return; e.stopPropagation(); e.preventDefault(); if (linking && !linking.moved && linking.id !== id) return finish(id); link({id, side, from: local(e), pointer: e.pointerId, down: true, moved: false}); pointers.set(e.pointerId, local(e)); root.setPointerCapture(e.pointerId); }
  function finish(id) { const l = linking; link(null); if (l && id && l.id !== id) l.side === 'out' ? connect(get(l.id), get(id)) : connect(get(id), get(l.id)); }
  root.addEventListener('pointerdown', e => {
    if (e.target.closest('.palette,.insert,.board-top,.board-zoom,.board-empty,.cut')) return; const p = local(e);
    if (e.pointerType === 'touch' && pointers.size === 1) { const [a] = pointers.values(); pointers.set(e.pointerId, p); if (drag) { const n = get(drag.id); Object.assign(n, {x: drag.x, y: drag.y}); drag = null; draw(); } link(null); pinch = {d: Math.hypot(a.x - p.x, a.y - p.y), z: view.z, mid: toWorld({x: (a.x + p.x) / 2, y: (a.y + p.y) / 2})}; root.setPointerCapture(e.pointerId); return; }
    if (e.target.closest('.card') || pointers.size) return; if (linking) return link(null);
    if (document.activeElement && root.contains(document.activeElement)) document.activeElement.blur(); pick(null); if (picked) { picked = null; drawEdges(); } if (!panel.hidden) openPanel(null);
    pointers.set(e.pointerId, p); drag = {pan: true, from: p, x: view.x, y: view.y, pointer: e.pointerId}; root.setPointerCapture(e.pointerId); root.classList.add('is-panning');
  });
  root.addEventListener('pointermove', e => {
    const p = local(e); if (pointers.has(e.pointerId)) pointers.set(e.pointerId, p);
    if (pinch && pointers.size === 2) { const [a, b] = pointers.values(), z = Math.max(.2, Math.min(2.5, pinch.z * Math.hypot(a.x - b.x, a.y - b.y) / Math.max(20, pinch.d))); view = {z, x: (a.x + b.x) / 2 - pinch.mid.x * z, y: (a.y + b.y) / 2 - pinch.mid.y * z}; return place(); }
    if (linking) { if (linking.down && Math.hypot(p.x - linking.from.x, p.y - linking.from.y) > 8) { linking.moved = true; } const n = get(linking.id), q = toWorld(p), out = linking.side === 'out', a = {x: n.x + (out ? W[n.type] : 0), y: n.y + PORT}; draft.setAttribute('d', out ? curve(a.x, a.y, q.x, q.y) : curve(q.x, q.y, a.x, a.y)); if (linking.moved) { const over = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.card'); for (const el of cards.values()) el.toggleAttribute('data-over', el === over && el !== cards.get(linking.id)); } return; }
    if (!drag || drag.pointer !== e.pointerId) return;
    if (drag.pan) { view.x = drag.x + p.x - drag.from.x; view.y = drag.y + p.y - drag.from.y; return place(); }
    const n = get(drag.id); if (!n) return; if (!drag.moved && Math.hypot(p.x - drag.from.x, p.y - drag.from.y) < 4) return; drag.moved = true; n.x = Math.round(drag.x + (p.x - drag.from.x) / view.z); n.y = Math.round(drag.y + (p.y - drag.from.y) / view.z); cards.get(n.id).style.transform = `translate(${n.x}px,${n.y}px)`; drawEdges();
  });
  const up = e => {
    pointers.delete(e.pointerId); root.classList.remove('is-panning'); if (pinch) { if (pointers.size < 2) { pinch = null; remember(); } return; }
    if (linking?.down && linking.pointer === e.pointerId) { for (const el of cards.values()) el.removeAttribute('data-over'); if (linking.moved) { const over = e.type === 'pointerup' && document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.card'); finish(over ? [...cards].find(([, el]) => el === over)?.[0] : null); } else linking.down = false; return; }
    if (drag?.pointer !== e.pointerId) return; if (drag.pan) remember(); else if (drag.moved) { push(drag.was); buttons(); save(); } else cards.get(drag.id)?.focus({preventScroll: true}); drag = null;
  };
  root.addEventListener('pointerup', up); root.addEventListener('pointercancel', up);
  root.addEventListener('wheel', e => { if (e.target.closest('.insert')) return; const box = e.target.closest('textarea'); if (box && document.activeElement === box && box.scrollHeight > box.clientHeight + 2 && !e.ctrlKey) return; e.preventDefault(); const unit = e.deltaMode ? 30 : 1; if (e.ctrlKey || e.metaKey) zoomAt(view.z * Math.exp(-Math.max(-60, Math.min(60, e.deltaY * unit)) * .008), local(e)); else { view.x -= (e.shiftKey ? e.deltaY : e.deltaX) * unit; view.y -= (e.shiftKey ? 0 : e.deltaY) * unit; remember(); } }, {passive: false});
  root.addEventListener('dblclick', e => { if (e.target !== root && e.target !== world && e.target !== edges) return; const p = toWorld(local(e)); insert('ai', {x: Math.round(p.x - 150), y: Math.round(p.y - 30)}); });
  root.tabIndex = -1; addEventListener('keydown', e => {
    if (!shown || document.querySelector('dialog[open]')) return; if (e.key === 'Escape') { link(null); if (!panel.hidden) openPanel(null); } if (e.target.closest?.('textarea,input,select')) return;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? step(redo, undo) : step(undo, redo); } if (picked && ['Delete', 'Backspace'].includes(e.key)) { e.preventDefault(); cut.click(); }
  });
  addEventListener('pagehide', () => { if (dirty) fetch('/api/board', {method: 'PUT', keepalive: true, headers: {'content-type': 'application/json'}, body: JSON.stringify({rev: board.rev, nodes: board.nodes, edges: board.edges})}).catch(() => {}); });
  place();
  return {
    async show(on) { if (on === shown) return; shown = on; if (!on) { openPanel(null); link(null); if (dirty) flush().catch(error => toast(error.message)); return; } try { skills = (await api('GET', 'skills')).list; await load(); } catch (error) { toast(error.message); } },
    /** Neuer Stand vom Server: Status auf den Karten, oder das Whiteboard hat sich woanders geändert. */
    refresh() { if (!shown || !loaded) return; if (now().state.board > board.rev && !dirty && !saving && !drag && !running && !root.contains(document.activeElement?.closest?.('textarea'))) load().catch(() => {}); else if (!drag) draw(); },
  };
}
