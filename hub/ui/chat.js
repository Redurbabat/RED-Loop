/** Gespräch: was die Agenten bekommen, angeschaut, getan und gesagt haben. Im Auftrag und über alle Aufträge. */
const VERBS = {Read: 'Gelesen', read_file: 'Gelesen', Edit: 'Geändert', Write: 'Geschrieben', write_file: 'Geschrieben', replace: 'Geändert', Grep: 'Gesucht', Glob: 'Gesucht', search_file_content: 'Gesucht', glob: 'Gesucht', WebSearch: 'Im Internet gesucht', Befehl: 'Befehl', App: 'App'};
const COUNT = {Gelesen: ['Datei gelesen', 'Dateien gelesen'], Geändert: ['Änderung', 'Änderungen'], Geschrieben: ['Datei geschrieben', 'Dateien geschrieben'], Gesucht: ['Suche', 'Suchen'], 'Im Internet gesucht': ['Suche im Internet', 'Suchen im Internet'], Befehl: ['Befehl', 'Befehle'], App: ['App benutzt', 'Apps benutzt'], Anderes: ['weiterer Schritt', 'weitere Schritte']};
const clock = at => new Date(at).toLocaleTimeString('de-CH', {hour: '2-digit', minute: '2-digit'}), day = at => new Date(at).toLocaleDateString('de-CH', {weekday: 'long', day: 'numeric', month: 'long'});
const srcOf = (task, p) => p.file ? `/api/tasks/${task}/bild?n=${p.file}` : `/api/tasks/${task}/shot?when=${p.when}&n=${p.n}&v=${p.v}`;

export function createChat({h, api, act, toast, rich, took, showTask, projectName, now, printOut}) {
  // ---- Bild gross, mit Blättern
  const big = h('img', {alt: ''}), under = h('p', {role: 'status'}), prev = h('button', {'aria-label': 'Voriges Bild', onclick: () => step(-1)}, '‹'), next = h('button', {'aria-label': 'Nächstes Bild', onclick: () => step(1)}, '›'), go = h('button', {}, 'Zum Auftrag'), pen = h('button', {onclick: () => sketch ? stopDraw() : startDraw()}, 'Hier stimmt etwas nicht');
  const lens = h('dialog', {id: 'lens', 'aria-label': 'Bild gross', onclick: e => { if (e.target === lens) lens.close(); }, onkeydown: e => { const n = {ArrowLeft: -1, ArrowRight: 1}[e.key]; if (n && !sketch) { e.preventDefault(); step(n); } }}, h('div', {className: 'lens-top'}, under, pen, go, h('button', {onclick: () => lens.close()}, 'Schliessen')), h('div', {className: 'lens-body'}, prev, big, next)); document.body.append(lens); lens.addEventListener('close', () => stopDraw());
  let set = [], at = 0;
  // ---- Auf dem Bild zeichnen: Der Agent bekommt das Bild mit der roten Stelle und deinem Satz.
  let sketch = null;
  function stopDraw() { sketch?.form.remove(); sketch?.canvas.replaceWith(big); if (sketch) sketch = null; pen.textContent = 'Hier stimmt etwas nicht'; prev.hidden = next.hidden = set.length < 2; }
  function startDraw() {
    const p = set[at], canvas = h('canvas', {'aria-label': 'Zeichne auf dem Bild, wo etwas nicht stimmt'}), c = canvas.getContext('2d'), lines = [], W = canvas.width = big.naturalWidth, H = canvas.height = big.naturalHeight; if (!W) return toast('Das Bild ist noch nicht da');
    const paint = () => { c.drawImage(big, 0, 0, W, H); c.strokeStyle = '#ff2d4d'; c.lineWidth = Math.max(4, W / 180); c.lineCap = c.lineJoin = 'round'; for (const l of lines) { c.beginPath(); l.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); if (l.length === 1) c.lineTo(l[0][0] + .1, l[0][1]); c.stroke(); } }, spot = e => { const b = canvas.getBoundingClientRect(), k = Math.min(b.width / W, b.height / H); return [(e.clientX - b.left - (b.width - W * k) / 2) / k, (e.clientY - b.top - (b.height - H * k) / 2) / k]; }; let line = null;
    canvas.onpointerdown = e => { canvas.setPointerCapture(e.pointerId); lines.push(line = [spot(e)]); paint(); }; canvas.onpointermove = e => { if (line) { line.push(spot(e)); paint(); } }; canvas.onpointerup = canvas.onpointercancel = () => { line = null; };
    const text = h('input', {name: 'text', required: true, maxLength: 1000, 'aria-label': 'Was ist hier falsch?', placeholder: 'Was ist hier falsch?', autocomplete: 'off'}), send = h('button', {className: 'primary'}, 'Senden'), form = h('form', {className: 'lens-say', onsubmit: act(async () => {
      if (!lines.length) throw new Error('Zeichne zuerst ein, wo'); send.disabled = true;
      try { const blob = await new Promise(y => canvas.toBlob(y, 'image/png')), r = await fetch('/api/uploads', {method: 'POST', body: blob}), d = await r.json(); if (!r.ok) throw new Error(d.error); const said = await api('POST', `tasks/${p.task}/sagen`, {text: text.value, images: [d.name]}); toast(HOW[said.how]); lens.close(); if (said.task) showTask(said.task); else kept.get(p.task)?.load(); } finally { send.disabled = false; }
    })}, text, h('button', {type: 'button', onclick: () => { lines.pop(); paint(); }}, 'Strich zurück'), send);
    sketch = {canvas, form}; big.replaceWith(canvas); lens.append(form); prev.hidden = next.hidden = true; pen.textContent = 'Abbrechen'; paint(); text.focus({preventScroll: true});
  }
  function step(n) { at = (at + n + set.length) % set.length; const p = set[at]; big.src = srcOf(p.task, p); const name = p.name.split('/').at(-1); big.alt = name; under.replaceChildren(h('strong', {}, name), ` ${[p.from, set.length > 1 && `${at + 1} von ${set.length}`].filter(Boolean).join(', ')}`); prev.hidden = next.hidden = set.length < 2; go.hidden = !p.title; go.onclick = () => { lens.close(); showTask(p.task); }; }
  // Am Handy: wischen statt drücken. Zwei Finger bleiben zum Vergrössern frei.
  let from = null; lens.addEventListener('touchstart', e => { from = !sketch && e.touches.length === 1 && !(globalThis.visualViewport?.scale > 1.05) ? e.touches[0] : null; }, {passive: true}); lens.addEventListener('touchend', e => { const to = e.changedTouches[0]; if (from && set.length > 1 && Math.abs(to.clientX - from.clientX) > 50 && Math.abs(to.clientX - from.clientX) > 1.5 * Math.abs(to.clientY - from.clientY)) step(to.clientX < from.clientX ? 1 : -1); from = null; }, {passive: true});
  const open = (list, i) => { set = list; at = i; step(0); if (!lens.open) lens.showModal(); };

  // ---- Ein Auftrag
  const words = {old: 'Dieser Auftrag lief, bevor RED Loop Gespräche gespeichert hat. Darum gibt es hier nur die Berichte, ohne Bilder.', none: 'Noch hat kein Agent etwas gesagt.'};
  const nameOf = run => run.label ?? now().boot.steps[run.step]?.label ?? 'Agent', state = (run, live) => run.end ? run.ok ? '' : run.error || 'Nicht fertig geworden' : live ? 'Arbeitet gerade' : 'Unterbrochen';
  /** Werkzeuge hintereinander werden eine Zeile. Aufklappen zeigt jeden Schritt. */
  function tools(list, key) {
    const sum = new Map(); for (const t of list) { const v = VERBS[t.name] ?? 'Anderes'; sum.set(v, (sum.get(v) ?? 0) + 1); }
    return h('details', {className: 'did', 'data-k': key}, h('summary', {}, [...sum].map(([v, n]) => `${n} ${COUNT[v][n === 1 ? 0 : 1]}`).join(', ')), h('ul', {}, list.map(t => h('li', {}, h('span', {}, VERBS[t.name] ?? t.name), h('code', {}, t.what || '')))));
  }
  function runView(task, run, live, all, stars) {
    const parts = []; let row = [], pics = []; const flush = () => { if (row.length) parts.push(tools(row, `${run.id}-${parts.length}`)); if (pics.length) { const mine = pics; parts.push(h('div', {className: 'pics'}, mine.map(p => h('button', {className: 'pic', 'aria-label': `${p.name} gross ansehen`, onclick: () => open(all, all.findIndex(x => x.run === run.id && x.file === p.file))}, h('img', {src: srcOf(task, p), alt: '', loading: 'lazy'}), h('span', {}, p.seen ? 'Angeschaut' : 'Bekommen'), h('small', {}, p.name.split('/').at(-1)))))); } row = []; pics = []; };
    for (const e of run.items) { if (e.t === 'tool') { if (pics.length) flush(); row.push(e); } else if (e.t === 'pic') { if (row.length) flush(); pics.push(e); } else { flush(); parts.push(h('div', {className: 'said-by'}, rich(e.text))); } } flush();
    if (run.me) return h('li', {className: 'talk mine'}, h('p', {className: 'hint'}, `Du, ${clock(run.at)}`), h('p', {className: 'text'}, run.items[0].text));
    const mark = state(run, live), busy = live && !run.end;
    return h('li', {className: 'talk', 'data-s': busy ? 'live' : run.end && run.ok ? 'ok' : 'bad'}, h('div', {className: 'talk-head'}, h('span', {className: 'face', 'aria-hidden': 'true'}, nameOf(run).slice(0, 2)), h('strong', {}, nameOf(run)), h('span', {className: 'hint'}, [run.engine, clock(run.at), run.end && took(run.end - run.at)].filter(Boolean).join(' · ')), mark && h('em', {}, mark), run.end && !run.id.startsWith('alt') && h('button', {className: 'star', 'aria-pressed': String(stars.has(run.id)), 'aria-label': `${nameOf(run)} von ${clock(run.at)} merken`, title: 'Merken', onclick: act(async () => { const on = !stars.has(run.id); await api('POST', `tasks/${task}/stern`, {run: run.id, on}); kept.get(task)?.load(); })}, stars.has(run.id) ? '★' : '☆')),
      run.ask && h('details', {className: 'did', 'data-k': run.id}, h('summary', {}, 'Was der Agent bekommen hat'), rich(run.ask)), ...parts, busy && h('p', {className: 'typing', role: 'status'}, 'Schreibt …'));
  }
  /** Unter dem Gespräch: Was du schreibst, hängt vom Stand ab. Der Knopf sagt immer, was passiert. */
  const SAY = {laeuft: ['Nach diesem Schritt beachten', 'Gilt für alle Agenten, die danach noch arbeiten.'], freigabe: ['Ändern lassen', 'Die Agenten arbeiten es ein und testen neu.'], frage: ['Antworten', 'Danach geht es weiter.'], fertig: ['Neuen Auftrag daraus machen', 'Baut auf diesem Auftrag auf.'], ausgelassen: ['Neuen Auftrag daraus machen', 'Baut auf diesem Auftrag auf.'], gestoppt: ['Senden und fortsetzen', 'Es geht mit deinem Hinweis weiter.'], fehler: ['Senden und nochmals versuchen', 'Es geht mit deinem Hinweis weiter.']}, WAIT = ['Mitgeben', 'Alle Agenten dieses Auftrags halten sich daran.'];
  const HOW = {aendern: 'Wird geändert', antwort: 'Antwort ist da', neu: 'Neuer Auftrag ist angelegt', sofort: 'Der Agent beginnt mit deinem Hinweis neu', spaeter: 'Die nächsten Agenten halten sich daran'};
  function answerForm(id) {
    const text = h('textarea', {rows: 2, maxLength: 5000, required: true, 'aria-label': 'Nachricht an die Agenten', placeholder: 'Schreib den Agenten'}), main = h('button', {className: 'primary'}), quick = h('button', {type: 'button', title: 'Bricht den laufenden Schritt ab und beginnt ihn mit deinem Hinweis neu', onclick: () => form.reportValidity() && go(true)()}, 'Sofort umsetzen'), hint = h('p', {className: 'hint'});
    const go = fast => act(async () => { main.disabled = quick.disabled = true; try { const r = await api('POST', `tasks/${id}/sagen`, {text: text.value, now: fast}); text.value = ''; toast(HOW[r.how]); if (r.task) showTask(r.task); else kept.get(id)?.load(); } finally { main.disabled = quick.disabled = false; } });
    const form = h('form', {className: 'say-box', onsubmit: e => { e.preventDefault(); go(false)(); }}, text, h('div', {className: 'row'}, main, quick), hint); form.draw = () => { const s = now().state.tasks.find(t => t.id === id)?.status; form.hidden = !s; [main.textContent, hint.textContent] = SAY[s] ?? WAIT; quick.hidden = s !== 'laeuft'; }; form.draw(); return form;
  }
  const kept = new Map(); let timer = null;
  /** Bleibt beim Neuzeichnen des Auftrags dasselbe Feld, damit nichts springt und nichts zuklappt. */
  function view(id) {
    const old = kept.get(id); if (old) { old.box.lastChild.draw(); old.load(); return old.box; }
    const list = h('ol', {className: 'talks'}), note = h('p', {className: 'hint'}, 'Wird geladen'), send = answerForm(id), only = h('button', {'aria-pressed': 'false', hidden: true, onclick: () => { only.setAttribute('aria-pressed', String(only.getAttribute('aria-pressed') !== 'true')); last = ''; load(); }}, 'Nur Gemerktes'), pdf = h('button', {hidden: true, onclick: () => { const t = now().state.tasks.find(x => x.id === id); printOut([h('h1', {}, t?.title ?? 'Gespräch'), ...runs.flatMap(r => [h('h2', {}, `${nameOf(r)}, ${clock(r.at)}`), ...r.items.filter(e => e.t === 'say').map(e => rich(e.text))])], `Gespräch ${t?.title ?? ''}`); }}, 'Als PDF'), short = h('button', {hidden: true, onclick: act(async () => { toast('Eine KI fasst das Gespräch zusammen'); await api('POST', `tasks/${id}/kurz`, {}); last = ''; await load(); })}, 'Kurz fassen'), brief = h('section', {className: 'simple', hidden: true}), box = h('div', {className: 'stack'}, h('div', {className: 'talk-bar'}, note, only, short, pdf), brief, list, send); let runs = [], last = '', busy = false;
    const load = async () => {
      clearTimeout(timer); if (busy) return; busy = true;
      try {
        const t = await api('GET', `tasks/${id}/gespraech`), key = JSON.stringify(t); if (key !== last) {
          last = key; const all = t.runs.flatMap(r => r.items.filter(e => e.t === 'pic').map(p => ({...p, task: id, run: r.id, from: nameOf(r)}))), opened = new Set([...list.querySelectorAll('details[open]')].map(d => d.dataset.k)), scroll = box.closest('.body'), low = scroll && t.live && scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 80, was = scroll?.scrollTop;
          note.textContent = !t.runs.length ? words.none : t.old ? words.old : `${t.runs.length} ${t.runs.length === 1 ? 'Durchgang' : 'Durchgänge'}, ${all.length} ${all.length === 1 ? 'Bild' : 'Bilder'}.`;
          const stars = new Set(t.stars), few = stars.size && only.getAttribute('aria-pressed') === 'true'; runs = few ? t.runs.filter(r => stars.has(r.id)) : t.runs; only.hidden = !stars.size; pdf.hidden = !runs.length; const said = t.runs.flatMap(r => r.items.filter(e => e.t === 'say')), fresh = t.brief?.n === said.length && t.brief; short.hidden = Boolean(fresh) || t.old || now().boot.guest || said.reduce((n, e) => n + e.text.length, 0) < 1500; brief.hidden = !t.brief; if (t.brief) brief.replaceChildren(h('h2', {}, fresh ? 'Kurz gefasst' : 'Kurz gefasst, danach kam noch etwas dazu'), rich(t.brief.text), h('p', {className: 'hint'}, `Von ${t.brief.engine}`)); send.draw(); list.replaceChildren(...runs.map(r => runView(id, r, t.live, all, stars))); for (const d of list.querySelectorAll('details')) if (opened.has(d.dataset.k)) d.open = true; if (scroll) scroll.scrollTop = low ? scroll.scrollHeight : was;
        }
        if (t.live) timer = setTimeout(() => box.offsetParent && load(), 2500);
      } catch (error) { note.textContent = error.message; } finally { busy = false; }
    };
    kept.clear(); kept.set(id, {box, load}); load(); return box;
  }

  // ---- Über alle Aufträge
  const feed = h('ol', {className: 'talks'}), wall = h('div', {className: 'gallery'}), hint = h('p', {className: 'hint', role: 'status'}), root = h('div', {className: 'stack', hidden: true}, hint, feed, wall); let what = 'gespraeche', data = null, project = '', again = null, drawn = '';
  function draw() {
    if (!data) return; const key = JSON.stringify([what, project, data]); if (key === drawn) return; drawn = key; const mine = list => list.filter(x => !project || x.project === project), pics = mine(data.pics), runs = mine(data.runs); feed.hidden = what !== 'gespraeche'; wall.hidden = !feed.hidden;
    if (!feed.hidden) {
      hint.textContent = runs.length ? 'Die letzten Schritte aller Agenten, das Neueste zuerst.' : 'Noch keine Gespräche. Ab dem nächsten Auftrag steht hier, was die Agenten sagen und anschauen.'; let head = '';
      feed.replaceChildren(...runs.flatMap(r => { const d = day(r.at), title = d !== head && h('li', {className: 'day'}, h('h2', {}, d)); head = d; const all = r.pics.map(p => ({...p, task: r.task, title: r.title, from: r.label})); return [title, h('li', {className: 'talk', 'data-s': r.live ? 'live' : r.ok ? 'ok' : 'bad'}, h('div', {className: 'talk-head'}, h('span', {className: 'face', 'aria-hidden': 'true'}, r.label.slice(0, 2)), h('strong', {}, r.label), h('span', {className: 'hint'}, [r.engine, clock(r.at), r.end && took(r.end - r.at)].filter(Boolean).join(' · ')), (r.live || !r.ok) && h('em', {}, state(r, r.live))),
        h('button', {className: 'open-task', 'aria-label': `${r.title} öffnen`, onclick: () => showTask(r.task, false, 'Gespräch')}, h('strong', {}, r.title), h('span', {className: 'hint'}, projectName(r.project))), r.last && h('div', {className: 'said-short'}, rich(r.last)),
        all.length > 0 && h('div', {className: 'pics small'}, all.map((p, i) => h('button', {className: 'pic', 'aria-label': `${p.name} gross ansehen`, onclick: () => open(all, i)}, h('img', {src: srcOf(r.task, p), alt: '', loading: 'lazy'}))), r.more > 0 && h('span', {className: 'hint'}, `+${r.more}`)), r.tools > 0 && h('p', {className: 'hint'}, `${r.tools} ${r.tools === 1 ? 'Arbeitsschritt' : 'Arbeitsschritte'}`))].filter(Boolean); }));
    } else {
      hint.textContent = pics.length ? `${pics.length} ${pics.length === 1 ? 'Bild' : 'Bilder'}: was die Agenten angeschaut haben und wie es vorher und nachher aussah.` : 'Noch keine Bilder. Sie entstehen, wenn ein Projekt einen Befehl fürs Bildschirmfoto hat, oder wenn du ein Bild an den Auftrag hängst.';
      const all = pics.map(p => ({...p, from: p.from ?? (p.when === 'vorher' ? 'Vorher' : 'Nachher')}));
      const groups = new Map(); all.forEach((p, i) => groups.set(p.task, [...(groups.get(p.task) ?? []), [p, i]]));
      wall.replaceChildren(...[...groups].map(([id, list]) => h('section', {}, h('button', {className: 'open-task', onclick: () => showTask(id)}, h('strong', {}, list[0][0].title), h('span', {className: 'hint'}, `${projectName(list[0][0].project)}, ${day(list[0][0].at)}`)), h('div', {className: 'pics'}, list.map(([p, i]) => h('button', {className: 'pic', 'aria-label': `${p.name} gross ansehen`, onclick: () => open(all, i)}, h('img', {src: srcOf(id, p), alt: '', loading: 'lazy'}), h('span', {}, p.from), h('small', {}, p.name.split('/').at(-1))))))));
    }
  }
  async function show(kind, only) {
    clearTimeout(again); root.hidden = !kind; if (!kind) return; what = kind; project = only; if (!data) hint.textContent = 'Wird geladen'; draw();
    try { data = await api('GET', 'gespraeche'); draw(); } catch (error) { toast(error.message); } again = setTimeout(() => { if (!root.hidden && root.isConnected && root.offsetParent) show(what, project); }, 6000);
  }
  return {view, root, show};
}
