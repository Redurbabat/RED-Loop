/** Zusammen: Claude und ChatGPT reden, einigen sich, teilen die Arbeit. Hier wählst du ihre Chats, liest mit und schreibst dazwischen. */
import {prove} from './safety.js';
import {manyKey} from './tasks.js';

const WHO = {claude: 'Claude', codex: 'ChatGPT'}, KEYS = Object.keys(WHO);
const STATE = {redet: 'Reden miteinander', pause: 'Angehalten', limit: 'Warten', fehler: 'Fehler', entscheid: 'Du entscheidest', los: 'Bereit zum Loslegen', arbeitet: 'Arbeiten', haengt: 'Arbeit steht', bereit: 'Bereit fürs Original', fertig: 'Fertig'};
const READY = [
  {name: 'Fehler suchen', text: 'Sucht zusammen die wichtigsten Fehler in diesem Projekt. Jeder schaut zuerst für sich, dann vergleicht ihr. Behebt, was ihr beide bestätigt habt, je mit einem Test.'},
  {name: 'App planen', roles: 'claude', text: 'Plant zusammen eine App. Klärt zuerst, für wen sie ist, was sie unbedingt können muss und was wegbleibt. Teilt den Bau danach in kleine Teile auf.\n\nIdee: '},
  {name: 'Design wählen', roles: 'claude', text: 'Findet zusammen das beste Design für diese Oberfläche. Schlagt zwei klar verschiedene Richtungen vor, wägt sie ab und entscheidet euch mit Gründen.\n\nOberfläche: '},
];
const ROLES = {gleich: 'Beide gleich', claude: 'Claude schlägt vor, ChatGPT sucht Fehler', codex: 'ChatGPT schlägt vor, Claude sucht Fehler'};
const round = n => (n < 1000 ? n : Math.round(n / 1000) * 1000).toLocaleString('de-CH'), size = n => n < 1_000_000 ? `${Math.max(1, Math.round(n / 1000))} KB` : `${(n / 1_000_000).toFixed(1)} MB`;
const time = at => new Date(at).toLocaleTimeString('de-CH', {hour: '2-digit', minute: '2-digit'});

export function createDuo(root, {h, api, act, toast, confirmed, now, ago, rich, statusText, showTask, attachment}) {
  const side = h('div', {className: 'stack duo-list'}), main = h('div', {className: 'stack duo-main'}), newer = h('button', {onclick: () => openNew()}, 'Neues Gespräch');
  const names = new Map();
  root.replaceChildren(h('div', {className: 'head'}, h('h1', {}, 'Zusammen'), h('div', {className: 'row'}, h('button', {onclick: () => reasons()}, 'Warum so?'), newer)), h('div', {className: 'duo'}, side, main));
  let list = [], at = null, view = null, shown = false, busy = false, again = false, marks = '', picked = {claude: null, codex: null}, choices = [];
  const head = h('div', {className: 'stack'}), talk = h('div', {className: 'talk-duo', role: 'log', tabIndex: 0, 'aria-label': 'Gespräch von Claude und ChatGPT'}), below = h('div', {className: 'stack'});
  /** Bilder und Dokumente zu einer Nachricht: mit Knopf, Einfügen oder Hineinziehen. */
  function attach() {
    let refs = []; const box = h('ul', {className: 'attached', hidden: true}), input = h('input', {type: 'file', multiple: true, hidden: true, accept: 'image/*,.pdf,.txt,.md,.csv,.json', 'aria-label': 'Anhänge wählen', onchange: act(async el => { try { await take(el.files); } finally { el.value = ''; } })}), button = h('button', {type: 'button', onclick: () => input.click()}, 'Anhängen');
    const draw = () => { box.hidden = !refs.length; box.replaceChildren(...refs.map(ref => h('li', {}, attachment(ref, names.get(ref)), h('button', {type: 'button', 'aria-label': `${names.get(ref) ?? 'Anhang'} entfernen`, onclick: () => { refs = refs.filter(x => x !== ref); draw(); }}, '×')))); };
    async function take(files) { for (const f of [...files]) { if (refs.length >= 5) throw new Error('Höchstens 5 Anhänge pro Nachricht'); const r = await fetch(`/api/uploads?name=${encodeURIComponent(f.name)}`, {method: 'POST', body: f}), d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(`${f.name}: ${d.error ?? 'Die Datei konnte nicht geladen werden'}`); names.set(d.name, f.name); refs.push(d.name); draw(); } }
    const watch = el => { el.addEventListener('paste', e => { if (e.clipboardData?.files.length) { e.preventDefault(); act(() => take(e.clipboardData.files))(); } }); el.addEventListener('dragover', e => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); }); el.addEventListener('drop', e => { if (e.dataTransfer?.files.length) { e.preventDefault(); e.stopPropagation(); act(() => take(e.dataTransfer.files))(); } }); };
    return {box, input, button, watch, list: () => refs, clear() { refs = []; draw(); }, set(list) { refs = list.slice(0, 5); draw(); }};
  }
  const added = attach();
  const say = h('form', {className: 'duo-say', onsubmit: act(async () => { const f = say.elements.text; if (!f.value.trim()) return; await api('POST', `duos/${at}/say`, {text: f.value, images: added.list()}); f.value = ''; added.clear(); await load(); talk.scrollTop = talk.scrollHeight; })}, h('textarea', {name: 'text', rows: 2, maxLength: 20_000, 'aria-label': 'Nachricht an beide', placeholder: 'Schreib beiden etwas', onkeydown: e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); say.requestSubmit(); } }}), h('div', {className: 'row'}, added.button, h('button', {className: 'primary'}, 'Senden')));
  const face = who => h('span', {className: 'face', 'data-who': who, 'aria-hidden': 'true'}, who === 'claude' ? 'C' : who === 'codex' ? 'G' : who === 'du' ? 'D' : who === 'lokal' ? 'L' : '✓');
  added.watch(say); say.append(added.input);

  /** Was jemand geschrieben hat, wird nie übersetzt, auch nicht in der englischen Oberfläche. */
  const said = text => { const p = rich(text); p.setAttribute('data-original', ''); return p; };

  // ---- Vorlesen: jede Seite mit einer eigenen Stimme
  const voice = globalThis.speechSynthesis; let reading = false;
  function readOut() {
    if (reading) { reading = false; voice.cancel(); draw(); return; } const all = voice.getVoices().filter(v => /^de/i.test(v.lang)), other = all.find(v => v.name !== all[0]?.name), who = {claude: [all[0], 1.08], codex: [other ?? all[0], .82]}, lines = view.msgs.filter(m => m.text); if (!lines.length) return; reading = true; draw();
    lines.forEach((m, i) => { const u = new SpeechSynthesisUtterance(`${WHO[m.who] ?? (m.who === 'du' ? 'Du' : m.who === 'lokal' ? 'Die lokale KI' : 'Ergebnis')}. ${m.text.replace(/```[\s\S]*?```/g, ' Code ').replace(/[*`#_]/g, '')}`); u.lang = 'de-DE'; const [v, pitch] = who[m.who] ?? [all[0], 1]; if (v) u.voice = v; u.pitch = pitch; if (i === lines.length - 1) u.onend = u.onerror = () => { reading = false; if (view) draw(); }; voice.speak(u); });
  }

  // ---- «Warum so?»: frühere Entscheide mit Grund
  const why = h('dialog', {className: 'duo-pick', 'aria-labelledby': 'duo-why-title'}); document.body.append(why); why.addEventListener('click', e => { if (e.target === why) why.close(); });
  async function reasons(project = null) {
    const rows = h('div', {className: 'duo-rows'}), search = h('input', {type: 'search', 'aria-label': 'Entscheide suchen', placeholder: 'Zum Beispiel: Datenbank, Farbe', oninput: () => load()}), name = id => now().state.projects.find(p => p.id === id)?.name; let run = 0;
    async function load() { const mine = ++run, {list} = await api('GET', `gruende?q=${encodeURIComponent(search.value)}${project ? `&project=${project}` : ''}`); if (mine !== run) return;
      rows.replaceChildren(...(list.length ? list.map(r => h('article', {className: 'duo-why'}, h('strong', {'data-original': ''}, r.what), r.why && said(r.why), h('div', {className: 'row'}, h('small', {}, [name(r.project), new Date(r.at).toLocaleDateString('de-CH')].filter(Boolean).join(', ')), h('button', {type: 'button', 'aria-label': `Herkunft ansehen: ${r.what}`, onclick: act(async () => { if (r.from.kind === 'auftrag') { why.close(); return showTask(r.from.id); } if (!(await api('GET', 'duos')).list.some(d => d.id === r.from.id)) throw new Error('Dieses Gespräch gibt es nicht mehr'); why.close(); at = r.from.id; view = null; marks = ''; location.hash = 'zusammen'; await reload(); })}, 'Ansehen'), h('button', {type: 'button', 'aria-label': `Vergessen: ${r.what}`, onclick: act(async () => { if (!await confirmed('Diesen Entscheid vergessen? Die KIs halten sich dann nicht mehr daran.', 'Vergessen')) return; await api('POST', 'gruende/loeschen', {at: r.at, what: r.what}); await load(); })}, 'Vergessen')))) : [h('p', {className: 'hint'}, search.value ? 'Dazu gibt es keinen Entscheid.' : 'Noch keine Entscheide. Sie kommen von selbst aus «Zusammen» und aus Beratungen.')])); }
    why.replaceChildren(h('div', {className: 'head'}, h('h1', {id: 'duo-why-title'}, 'Warum so?'), h('button', {type: 'button', onclick: () => why.close()}, 'Schliessen')), h('div', {className: 'stack'}, h('p', {className: 'hint'}, 'Was entschieden wurde und weshalb. Neue Gespräche im selben Projekt halten sich daran.'), search), rows); why.showModal(); search.focus(); await load();
  }

  // ---- Alte Kopien aufräumen
  async function tidy() {
    const {list} = await api('GET', 'duos/kopien'), old = list.filter(c => c.state !== 'offen'), rows = old.map(c => h('label', {className: 'check'}, h('input', {type: 'checkbox', checked: c.state === 'geloescht', value: c.chat}), h('span', {}, h('strong', {'data-original': ''}, c.title), h('small', {}, `${c.engine}, ${size(c.size)}, ${c.state === 'fertig' ? 'Gespräch fertig' : 'Gespräch gelöscht'}`))));
    picker.replaceChildren(h('div', {className: 'head'}, h('h1', {id: 'duo-pick-title'}, 'Alte Kopien'), h('button', {type: 'button', onclick: () => picker.close()}, 'Schliessen')), h('p', {className: 'hint'}, 'Diese Chats hat RED Loop selbst als Kopie angelegt. Deine eigenen Chats stehen nie hier.'), h('div', {className: 'duo-rows'}, rows, h('div', {className: 'row'}, h('button', {className: 'danger', onclick: act(async () => { const chats = [...picker.querySelectorAll('input:checked')].map(x => x.value); if (!chats.length) throw new Error('Wähle zuerst mindestens eine Kopie'); if (!await confirmed(`${chats.length} ${chats.length === 1 ? 'Kopie' : 'Kopien'} für immer löschen?`, 'Löschen')) return; const r = await api('POST', 'duos/kopien/loeschen', {chats}); toast(r.left.length ? r.left[0] : `${size(r.size)} frei`); picker.close(); drawCopies(); })}, 'Gewählte löschen')))); picker.showModal();
  }
  const copies = h('div', {className: 'row', hidden: true}); async function drawCopies() { const {list, old} = await api('GET', 'duos/kopien').catch(() => ({list: [], old: 0})); copies.hidden = !old; if (old) copies.replaceChildren(h('p', {className: 'hint'}, `${old} alte ${old === 1 ? 'Chat-Kopie' : 'Chat-Kopien'}, ${size(list.filter(c => c.state !== 'offen').reduce((n, c) => n + c.size, 0))}`), h('button', {type: 'button', onclick: act(() => tidy())}, 'Ansehen und aufräumen')); }

  // ---- Chat auswählen
  const picker = h('dialog', {className: 'duo-pick', 'aria-labelledby': 'duo-pick-title'}); document.body.append(picker); picker.addEventListener('click', e => { if (e.target === picker) picker.close(); });
  async function pick(who, done) {
    const rows = h('div', {className: 'duo-rows'}, h('p', {className: 'hint'}, 'Sucht deine Chats')), search = h('input', {type: 'search', 'aria-label': 'Chats suchen', placeholder: 'Titel, Ordner oder Projekt', oninput: () => draw()}); let all = null;
    picker.replaceChildren(h('div', {className: 'head'}, h('h1', {id: 'duo-pick-title'}, `Chat von ${WHO[who]}`), h('button', {type: 'button', onclick: () => picker.close()}, 'Schliessen')), search, rows); picker.showModal(); search.focus();
    const name = id => now().state.projects.find(p => p.id === id)?.name, take = c => { done(c); picker.close(); };
    function draw() {
      if (!all) return; const words = search.value.toLowerCase().split(/\s+/).filter(Boolean), hits = all.filter(c => { const t = `${c.title} ${c.folder} ${name(c.project) ?? ''}`.toLowerCase(); return words.every(w => t.includes(w)); });
      rows.replaceChildren(...(hits.length ? hits.slice(0, 200).map(c => h('button', {type: 'button', disabled: Boolean(c.locked), onclick: () => take(c)}, h('strong', {'data-original': ''}, c.title), h('small', {}, c.locked ?? `${name(c.project) ?? c.folder}, ${ago(c.at)}`))) : [h('p', {className: 'hint'}, all.length ? 'Kein Chat passt dazu.' : `Auf diesem Rechner gibt es noch keinen Chat von ${WHO[who]}.`)]));
    }
    try { all = (await api('GET', 'duos/chats'))[who]; draw(); } catch (error) { rows.replaceChildren(h('p', {className: 'hint'}, error.message)); }
  }

  // ---- Neues Gespräch
  function openNew(start = {}) { at = null; view = null; marks = ''; picked = {claude: null, codex: null}; drawList(); drawNew(start); }
  function drawNew(start = {}) {
    const {state, boot} = now(), files = attach(), local = state.engines.some(e => boot.engines[e.id]?.readOnly && e.ready), seats = h('div', {className: 'duo-seats'}), drawSeats = () => seats.replaceChildren(...KEYS.map(who => h('section', {className: 'duo-seat', 'data-who': who}, face(who), h('div', {className: 'grow'}, h('strong', {}, WHO[who]), h('p', {className: 'hint', 'data-original': picked[who] ? '' : null}, picked[who] ? picked[who].title : 'Neuer Chat')), h('div', {className: 'row'}, picked[who] && h('button', {type: 'button', 'aria-label': `${WHO[who]}: doch einen neuen Chat nehmen`, onclick: () => { picked[who] = null; drawSeats(); }}, 'Neu'), h('button', {type: 'button', 'aria-label': `Chat von ${WHO[who]} wählen`, onclick: () => pick(who, c => { picked[who] = c; if (c.project && !form.elements.project.value) form.elements.project.value = c.project; drawSeats(); })}, 'Chat wählen')))));
    const open = state.projects.filter(p => p.rights?.cloud !== false), form = h('form', {className: 'stack', onsubmit: act(async () => {
      const f = form.elements, {id} = await api('POST', 'duos', {text: f.text.value, project: f.project.value, claude: picked.claude?.id, codex: picked.codex?.id, max: f.max.value, auto: f.auto.checked, roles: f.roles.value, third: f.third.checked, tele: f.tele.checked, images: files.list()}); at = id; marks = ''; await load();
    })}, h('p', {className: 'lead'}, 'Claude und ChatGPT schreiben sich direkt, einigen sich und teilen die Arbeit auf. Du liest mit und kannst immer etwas sagen.'), seats,
    h('p', {className: 'hint'}, 'Sie reden in einer Kopie. Ein gewählter Chat bleibt, wie er ist, bis du am Schluss alles ins Original übernimmst.'),
    h('div', {className: 'chips', role: 'group', 'aria-label': 'Vorlagen'}, READY.map(r => h('button', {type: 'button', onclick: () => { const f = form.elements; f.text.value = r.text; f.roles.value = r.roles ?? 'gleich'; f.text.focus(); f.text.setSelectionRange(r.text.length, r.text.length); }}, r.name))),
    h('label', {}, 'Worum geht es?', h('textarea', {name: 'text', rows: 4, required: true, maxLength: 20_000, placeholder: 'Zum Beispiel: Macht die Startseite schneller und teilt euch die Arbeit auf.', value: start.text ?? ''})), h('div', {className: 'row'}, files.button, files.input), files.box,
    h('div', {className: 'duo-options'}, h('label', {}, 'Projekt', h('select', {name: 'project'}, h('option', {value: ''}, 'Ohne Projekt, nur reden'), open.map(p => h('option', {value: p.id, selected: p.id === start.project}, p.name)))), h('label', {}, 'Nachrichten pro KI', h('input', {name: 'max', type: 'number', min: 1, max: 999, inputMode: 'numeric', placeholder: 'Ohne Grenze'}))),
    h('label', {className: 'check'}, h('input', {type: 'checkbox', name: 'auto', checked: true}), h('span', {}, 'Sobald sie einig sind, gleich loslegen')),
    h('details', {className: 'duo-more'}, h('summary', {}, 'Rollen, dritte Stimme und Telegram'), h('div', {className: 'stack'}, h('label', {}, 'Wer macht was', h('select', {name: 'roles'}, Object.entries(ROLES).map(([k, v]) => h('option', {value: k}, v)))),
      h('label', {className: 'check'}, h('input', {type: 'checkbox', name: 'third', disabled: !local}), h('span', {}, local ? 'Die lokale KI liest mit und sagt, was fehlt' : 'Die lokale KI liest mit (sie läuft gerade nicht)')),
      h('label', {className: 'check'}, h('input', {type: 'checkbox', name: 'tele', disabled: !boot.settings.telegram?.ready}), h('span', {}, boot.settings.telegram?.ready ? 'Per Telegram mitlesen und entscheiden. Der Text geht dafür an Telegram' : 'Per Telegram mitlesen (zuerst unter Verbindungen einrichten)')))),
    h('div', {className: 'row'}, h('button', {className: 'primary'}, 'Gespräch starten')), copies); files.watch(form); if (start.images?.length) { for (const [k, v] of Object.entries(start.names ?? {})) names.set(k, v); files.set(start.images); } drawCopies(); drawSeats(); main.replaceChildren(form);
  }

  // ---- Laufendes Gespräch
  function drawList() { newer.hidden = !at; side.hidden = !list.length || (at !== null && list.length === 1); side.replaceChildren(...list.map(d => h('button', {className: 'duo-item', 'aria-current': d.id === at ? 'true' : null, onclick: act(async () => { at = d.id; marks = ''; view = null; await load(); })}, h('strong', {'data-original': ''}, d.title), h('small', {'data-s': d.status}, STATE[d.status])))); }
  const facts = () => {
    if (view.live) return `${WHO[view.live.who] ?? (view.live.who ? 'Die lokale KI' : '')} ${view.live.what || 'schreibt'}`; if (view.trying) return 'Alle Teile werden zusammen getestet'; if (view.status === 'limit') return view.resumeAt ? `${view.note}, weiter um ${time(view.resumeAt)}` : view.note; if (['pause', 'fehler', 'arbeitet'].includes(view.status) && view.note) return view.note;
    return {entscheid: 'Sie sind sich nicht in allem einig', los: 'Sie sind sich einig', arbeitet: 'Jeder arbeitet an seinem Teil', haengt: 'Ein Teil hat nicht geklappt. Öffne ihn unten', bereit: 'Alles liegt in der Kopie bereit', fertig: 'Sie sind sich einig'}[view.status] ?? '';
  };
  /** Gemeldet von den KIs selbst. Beim Kontingent zählt mit, was sonst gleichzeitig lief. */
  const spent = u => !u ? '' : `, ${u.n} ${u.n === 1 ? 'Antwort' : 'Antworten'}${u.in + u.cached + u.out ? `, ${round(u.in + u.cached + u.out)} Tokens` : ''}${u.known ? `, ${u.share < .01 ? 'unter 1' : `etwa ${Math.round(u.share * 100)}`} % vom Kontingent` : ''}`;
  function draw() {
    const v = view; for (const [k, n] of Object.entries(v.names ?? {})) names.set(k, n); const project = now().state.projects.find(p => p.id === v.project), stopped = ['pause', 'limit', 'fehler'].includes(v.status), limit = h('input', {type: 'number', min: 1, max: 999, value: v.max ?? '', placeholder: 'Ohne Grenze', 'data-key': 'max', onchange: act(async () => { await api('POST', `duos/${v.id}`, {max: limit.value}); toast(limit.value ? `Grenze: ${limit.value} pro KI` : 'Ohne Grenze'); await load(); })});
    if (!head.contains(document.activeElement) || document.activeElement.tagName === 'BUTTON') { const key = document.activeElement?.dataset?.key, mine = head.contains(document.activeElement); head.replaceChildren(h('div', {className: 'duo-top'}, h('div', {className: 'grow'}, h('h2', {'data-original': ''}, v.title), h('p', {className: 'hint', role: 'status'}, h('b', {'data-s': v.status}, STATE[v.status]), facts() && `  ${facts()}`)), h('div', {className: 'row'}, v.status === 'redet' && h('button', {'data-key': 'stop', onclick: act(async () => { await api('POST', `duos/${v.id}/stop`); await load(); })}, 'Anhalten'), stopped && h('button', {'data-key': 'go', className: 'primary', onclick: act(async () => { await api('POST', `duos/${v.id}/resume`); await load(); })}, 'Weiter'), voice && v.msgs.length > 1 && h('button', {'data-key': 'voice', 'aria-pressed': String(reading), onclick: () => readOut()}, reading ? 'Stopp' : 'Vorlesen'), h('button', {'data-key': 'del', onclick: act(async () => { if (!await confirmed('Dieses Gespräch löschen? Aufträge und deine Chats bleiben.', 'Löschen')) return; await api('DELETE', `duos/${v.id}`); at = null; view = null; marks = ''; await load(); })}, 'Löschen'))),
      h('div', {className: 'duo-facts'}, KEYS.map(who => h('p', {className: 'hint'}, h('b', {}, WHO[who]), `  ${v.seats[who].from ? `Kopie von «${v.seats[who].from.title}»` : 'Neuer Chat'}${spent(v.seats[who].used)}`)), h('p', {className: 'hint'}, h('b', {}, 'Projekt'), `  ${project?.name ?? 'Keines'}`), h('label', {className: 'inline'}, 'Nachrichten pro KI', limit), h('label', {className: 'inline'}, 'Rollen', h('select', {'data-key': 'roles', onchange: act(async el => { await api('POST', `duos/${v.id}`, {roles: el.value}); toast('Gilt ab der nächsten Antwort'); await load(); })}, Object.entries(ROLES).map(([k, x]) => h('option', {value: k, selected: k === v.roles}, x)))))); if (mine && key) head.querySelector(`[data-key="${key}"]`)?.focus(); }
    const low = talk.scrollHeight - talk.scrollTop - talk.clientHeight < 80 || !talk.childElementCount;
    talk.replaceChildren(...v.msgs.map(m => h('article', {'data-who': m.who}, face(m.who), h('div', {}, h('p', {className: 'duo-name'}, h('strong', {}, m.who === 'du' ? 'Du' : m.who === 'lokal' ? 'Lokale KI' : WHO[m.who] ?? (m.deal ? 'Ergebnis' : 'Arbeit')), h('small', {}, time(m.at)), m.stand === 'einig' && h('small', {'data-s': 'fertig'}, 'Einverstanden'), m.stand === 'uneinig' && h('small', {'data-s': 'entscheid'}, 'Nicht einverstanden')), m.who === 'werk' && !m.deal ? [h('p', {className: 'text'}, m.text.split('\n')[0]), m.text.includes('\n') && said(m.text.slice(m.text.indexOf('\n') + 1))] : said(m.text), m.images?.length > 0 && h('div', {className: 'attached'}, m.images.map(n => attachment(n, names.get(n))))))) , ...(v.live?.who ? [h('article', {'data-who': v.live.who, className: 'duo-live'}, face(v.live.who), h('div', {}, h('p', {className: 'duo-name'}, h('strong', {}, WHO[v.live.who] ?? 'Lokale KI'), h('small', {}, v.live.what || 'schreibt')), h('p', {className: 'hint'}, v.live.text || 'Denkt nach')))] : [])); if (low) talk.scrollTop = talk.scrollHeight;
    if (!below.contains(document.activeElement) || document.activeElement.tagName === 'BUTTON') below.replaceChildren(...[deciding(), homing(), working()].filter(Boolean)); if (!main.contains(talk)) main.replaceChildren(head, below, talk, h('div', {className: 'stack'}, added.box, say));
  }
  function deciding() {
    if (view.status !== 'entscheid') return null; const {open} = view.deal; if (choices.id !== `${view.id}${view.msgs.length}`) { choices = open.map(() => ({})); choices.id = `${view.id}${view.msgs.length}`; } const go = h('button', {className: 'primary', type: 'button', onclick: act(async () => { await api('POST', `duos/${view.id}/decide`, {picks: [...choices]}); await load(); })}, 'So entscheiden'), check = () => { go.disabled = choices.some(c => !c.who && !c.text?.trim()); };
    const box = h('section', {className: 'duo-card'}, h('h3', {}, 'Du entscheidest'), open.map((o, i) => { const own = h('input', {'aria-label': 'Eigene Antwort', placeholder: 'Oder deine eigene Antwort', value: choices[i].text ?? '', maxLength: 2000, oninput: () => { choices[i] = {text: own.value}; mark(); }}), buttons = KEYS.filter(k => o[k]).map(k => h('button', {type: 'button', className: 'duo-side', 'data-side': k, onclick: () => { choices[i] = {who: k}; own.value = ''; mark(); }}, h('strong', {}, WHO[k]), h('span', {'data-original': ''}, o[k]))), mark = () => { for (const b of buttons) b.setAttribute('aria-pressed', String(choices[i].who === b.dataset.side)); check(); }; const el = h('div', {className: 'stack'}, h('p', {'data-original': ''}, o.q), h('div', {className: 'duo-sides'}, buttons), own); mark(); return el; }), h('div', {className: 'row'}, go)); check(); return box;
  }
  /** «Freigabe nötig» wäre hier falsch: Ein Klick auf «Alles ins Original übernehmen» gibt alle Teile zusammen frei. */
  const stateOf = t => t.status === 'freigabe' ? 'Bereit' : statusText({...now().state.tasks.find(x => x.id === t.id), ...t});
  function working() {
    const {tasks, deal, started, status} = view, plan = deal?.work.length && !started && status !== 'entscheid' ? deal.work : [], many = new Set(tasks.filter(t => t.status !== 'fertig').map(t => t.lane)).size > 1 || new Set(plan.map((_, i) => deal.lanes[i])).size > 1; if (!tasks.length && !plan.length) return null;
    return h('section', {className: 'duo-card'}, h('h3', {}, 'Wer macht was'), many && h('p', {className: 'hint'}, 'Teile mit verschiedenen Nummern berühren sich nicht und laufen gleichzeitig. Am Schluss werden sie zusammen getestet.'), h('ul', {className: 'items'}, tasks.map(t => h('li', {}, face(t.who), h('div', {className: 'grow'}, h('strong', {'data-original': ''}, t.title), h('p', {className: 'hint'}, `${WHO[t.who]}, ${stateOf(t)}${many ? `, Reihe ${t.lane}` : ''}`)), h('button', {'aria-label': `${t.title} ansehen`, onclick: () => showTask(t.id)}, 'Ansehen'))), plan.map((w, i) => h('li', {}, face(w.who), h('div', {className: 'grow'}, h('strong', {'data-original': ''}, w.title), h('p', {className: 'hint'}, `${WHO[w.who]}${many ? `, Reihe ${deal.lanes[i]}` : ''}`))))), status === 'los' && h('div', {className: 'row'}, h('button', {className: 'primary', onclick: act(async () => { await api('POST', `duos/${view.id}/work`); await load(); })}, 'Loslegen')));
  }
  function homing() {
    const {home, status, tasks} = view, left = home?.list.some(x => !x.ok); if (status !== 'bereit' && !home) return null; const code = tasks.some(t => t.status === 'freigabe'), chats = KEYS.filter(k => view.seats[k].from).map(k => WHO[k]);
    const where = [code && 'Die fertige Arbeit kommt in dein Projekt auf diesem Rechner, nicht zu GitHub.', chats.length > 0 && `Das Ergebnis kommt in ${chats.length > 1 ? 'deine beiden ursprünglichen Chats' : `deinen ursprünglichen Chat von ${chats[0]}`}.`].filter(Boolean).join(' ');
    return h('section', {className: 'duo-card'}, h('h3', {}, home && status !== 'bereit' ? 'Im Original' : 'Ins Original'), home && h('ul', {className: 'duo-done'}, home.list.map(x => h('li', {'data-ok': String(x.ok)}, x.text))), status === 'bereit' && h('p', {}, where), (status === 'bereit' || left) && h('div', {className: 'row'}, h('button', {className: 'primary', onclick: act(() => bring())}, left && status !== 'bereit' ? 'Nochmals versuchen' : 'Alles ins Original übernehmen')));
  }
  async function bring(force = false) {
    const items = view.tasks.filter(t => t.status === 'freigabe').map(t => ({id: t.id, commit: t.commit})), {boot} = now();
    try { const {list: got} = await api('POST', `duos/${view.id}/home`, {items, force, proof: items.length && boot.settings.passkeys ? await prove(api, boot, await manyKey(items)) : undefined}); toast(got.every(x => x.ok) ? 'Alles ist im Original' : 'Nicht alles hat geklappt'); }
    catch (error) { if (force || !/^Angehalten/.test(error.message)) throw error; if (await confirmed(`${error.message}. Trotzdem übernehmen?`, 'Trotzdem übernehmen')) return bring(true); }
    finally { await load(); }
  }

  async function load() {
    if (busy) { again = true; return; } busy = true;
    try { do { again = false; ({list} = await api('GET', 'duos')); if (at && !list.some(d => d.id === at)) { at = null; view = null; } const want = at; if (want) { const v = await api('GET', `duos/${want}`); if (at === want) { view = v; drawList(); draw(); } else again = true; } else { drawList(); if (!main.querySelector('form.stack')) drawNew(); } } while (again); } finally { busy = false; }
  }
  const reload = () => load();
  return {
    /** Aus einem Auftrag wird ein Gespräch. */
    open(start) { openNew(start); location.hash = 'zusammen'; }, reasons, see(id) { at = id; view = null; marks = ''; load().catch(error => toast(error.message)); },
    show(on) { shown = on; if (!on && reading) readOut(); if (on) { marks = ''; if (!at && !main.querySelector('form.stack')) main.replaceChildren(); load().catch(error => toast(error.message)); } },
    /** Nur neu laden, wenn sich an einem Gespräch oder seinen Aufträgen etwas geändert hat. */
    refresh() { if (!shown) return; const {state} = now(), next = JSON.stringify([state.duos, view?.tasks.map(t => state.tasks.find(x => x.id === t.id)?.updated)]); if (next === marks) return; marks = next; load().catch(() => {}); },
  };
}
