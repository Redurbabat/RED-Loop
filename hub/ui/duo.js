/** Zusammen: Claude und ChatGPT reden, einigen sich, teilen die Arbeit. Hier wählst du ihre Chats, liest mit und schreibst dazwischen. */
import {prove} from './safety.js';
import {manyKey} from './tasks.js';

const WHO = {claude: 'Claude', codex: 'ChatGPT'}, KEYS = Object.keys(WHO);
const STATE = {redet: 'Reden miteinander', pause: 'Angehalten', limit: 'Warten', fehler: 'Fehler', entscheid: 'Du entscheidest', los: 'Bereit zum Loslegen', arbeitet: 'Arbeiten', haengt: 'Arbeit steht', bereit: 'Bereit fürs Original', fertig: 'Fertig'};
const time = at => new Date(at).toLocaleTimeString('de-CH', {hour: '2-digit', minute: '2-digit'});

export function createDuo(root, {h, api, act, toast, confirmed, now, ago, rich, statusText, showTask}) {
  const side = h('div', {className: 'stack duo-list'}), main = h('div', {className: 'stack duo-main'}), newer = h('button', {onclick: () => openNew()}, 'Neues Gespräch');
  root.replaceChildren(h('div', {className: 'head'}, h('h1', {}, 'Zusammen'), newer), h('div', {className: 'duo'}, side, main));
  let list = [], at = null, view = null, shown = false, busy = false, again = false, marks = '', picked = {claude: null, codex: null}, choices = [];
  const head = h('div', {className: 'stack'}), talk = h('div', {className: 'talk-duo', role: 'log', tabIndex: 0, 'aria-label': 'Gespräch von Claude und ChatGPT'}), below = h('div', {className: 'stack'});
  const say = h('form', {className: 'duo-say', onsubmit: act(async () => { const f = say.elements.text; if (!f.value.trim()) return; await api('POST', `duos/${at}/say`, {text: f.value}); f.value = ''; await load(); talk.scrollTop = talk.scrollHeight; })}, h('textarea', {name: 'text', rows: 2, maxLength: 20_000, 'aria-label': 'Nachricht an beide', placeholder: 'Schreib beiden etwas', onkeydown: e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); say.requestSubmit(); } }}), h('button', {className: 'primary'}, 'Senden'));
  const face = who => h('span', {className: 'face', 'data-who': who, 'aria-hidden': 'true'}, who === 'claude' ? 'C' : who === 'codex' ? 'G' : who === 'du' ? 'D' : '✓');

  /** Was jemand geschrieben hat, wird nie übersetzt, auch nicht in der englischen Oberfläche. */
  const said = text => { const p = rich(text); p.setAttribute('data-original', ''); return p; };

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
  function openNew() { at = null; view = null; marks = ''; picked = {claude: null, codex: null}; drawList(); drawNew(); }
  function drawNew() {
    const {state} = now(), seats = h('div', {className: 'duo-seats'}), drawSeats = () => seats.replaceChildren(...KEYS.map(who => h('section', {className: 'duo-seat', 'data-who': who}, face(who), h('div', {className: 'grow'}, h('strong', {}, WHO[who]), h('p', {className: 'hint', 'data-original': picked[who] ? '' : null}, picked[who] ? picked[who].title : 'Neuer Chat')), h('div', {className: 'row'}, picked[who] && h('button', {type: 'button', 'aria-label': `${WHO[who]}: doch einen neuen Chat nehmen`, onclick: () => { picked[who] = null; drawSeats(); }}, 'Neu'), h('button', {type: 'button', 'aria-label': `Chat von ${WHO[who]} wählen`, onclick: () => pick(who, c => { picked[who] = c; if (c.project && !form.elements.project.value) form.elements.project.value = c.project; drawSeats(); })}, 'Chat wählen')))));
    const open = state.projects.filter(p => p.rights?.cloud !== false), form = h('form', {className: 'stack', onsubmit: act(async () => {
      const f = form.elements, {id} = await api('POST', 'duos', {text: f.text.value, project: f.project.value, claude: picked.claude?.id, codex: picked.codex?.id, max: f.max.value, auto: f.auto.checked}); at = id; marks = ''; await load();
    })}, h('p', {className: 'lead'}, 'Claude und ChatGPT schreiben sich direkt, einigen sich und teilen die Arbeit auf. Du liest mit und kannst immer etwas sagen.'), seats,
    h('p', {className: 'hint'}, 'Sie reden in einer Kopie. Ein gewählter Chat bleibt, wie er ist, bis du am Schluss alles ins Original übernimmst.'),
    h('label', {}, 'Worum geht es?', h('textarea', {name: 'text', rows: 4, required: true, maxLength: 20_000, placeholder: 'Zum Beispiel: Macht die Startseite schneller und teilt euch die Arbeit auf.'})),
    h('div', {className: 'duo-options'}, h('label', {}, 'Projekt', h('select', {name: 'project'}, h('option', {value: ''}, 'Ohne Projekt, nur reden'), open.map(p => h('option', {value: p.id}, p.name)))), h('label', {}, 'Nachrichten pro KI', h('input', {name: 'max', type: 'number', min: 1, max: 999, inputMode: 'numeric', placeholder: 'Ohne Grenze'}))),
    h('label', {className: 'check'}, h('input', {type: 'checkbox', name: 'auto', checked: true}), h('span', {}, 'Sobald sie einig sind, gleich loslegen')),
    h('div', {className: 'row'}, h('button', {className: 'primary'}, 'Gespräch starten'))); drawSeats(); main.replaceChildren(form);
  }

  // ---- Laufendes Gespräch
  function drawList() { newer.hidden = !at; side.hidden = !list.length || (at !== null && list.length === 1); side.replaceChildren(...list.map(d => h('button', {className: 'duo-item', 'aria-current': d.id === at ? 'true' : null, onclick: act(async () => { at = d.id; marks = ''; view = null; await load(); })}, h('strong', {'data-original': ''}, d.title), h('small', {'data-s': d.status}, STATE[d.status])))); }
  const facts = () => {
    if (view.live) return `${WHO[view.live.who] ?? ''} ${view.live.what || 'schreibt'}`; if (view.status === 'limit') return view.resumeAt ? `${view.note}, weiter um ${time(view.resumeAt)}` : view.note; if (['pause', 'fehler', 'arbeitet'].includes(view.status) && view.note) return view.note;
    return {entscheid: 'Sie sind sich nicht in allem einig', los: 'Sie sind sich einig', arbeitet: 'Jeder arbeitet an seinem Teil', haengt: 'Ein Teil hat nicht geklappt. Öffne ihn unten', bereit: 'Alles liegt in der Kopie bereit', fertig: 'Sie sind sich einig'}[view.status] ?? '';
  };
  function draw() {
    const v = view, project = now().state.projects.find(p => p.id === v.project), stopped = ['pause', 'limit', 'fehler'].includes(v.status), limit = h('input', {type: 'number', min: 1, max: 999, value: v.max ?? '', placeholder: 'Ohne Grenze', 'data-key': 'max', onchange: act(async () => { await api('POST', `duos/${v.id}`, {max: limit.value}); toast(limit.value ? `Grenze: ${limit.value} pro KI` : 'Ohne Grenze'); await load(); })});
    if (!head.contains(document.activeElement) || document.activeElement.tagName === 'BUTTON') { const key = document.activeElement?.dataset?.key, mine = head.contains(document.activeElement); head.replaceChildren(h('div', {className: 'duo-top'}, h('div', {className: 'grow'}, h('h2', {'data-original': ''}, v.title), h('p', {className: 'hint', role: 'status'}, h('b', {'data-s': v.status}, STATE[v.status]), facts() && `  ${facts()}`)), h('div', {className: 'row'}, v.status === 'redet' && h('button', {'data-key': 'stop', onclick: act(async () => { await api('POST', `duos/${v.id}/stop`); await load(); })}, 'Anhalten'), stopped && h('button', {'data-key': 'go', className: 'primary', onclick: act(async () => { await api('POST', `duos/${v.id}/resume`); await load(); })}, 'Weiter'), h('button', {'data-key': 'del', onclick: act(async () => { if (!await confirmed('Dieses Gespräch löschen? Aufträge und deine Chats bleiben.', 'Löschen')) return; await api('DELETE', `duos/${v.id}`); at = null; view = null; marks = ''; await load(); })}, 'Löschen'))),
      h('div', {className: 'duo-facts'}, KEYS.map(who => h('p', {className: 'hint'}, h('b', {}, WHO[who]), `  ${v.seats[who].from ? `Kopie von «${v.seats[who].from.title}»` : 'Neuer Chat'}`)), h('p', {className: 'hint'}, h('b', {}, 'Projekt'), `  ${project?.name ?? 'Keines'}`), h('label', {className: 'inline'}, 'Nachrichten pro KI', limit))); if (mine && key) head.querySelector(`[data-key="${key}"]`)?.focus(); }
    const low = talk.scrollHeight - talk.scrollTop - talk.clientHeight < 80 || !talk.childElementCount;
    talk.replaceChildren(...v.msgs.map(m => h('article', {'data-who': m.who}, face(m.who), h('div', {}, h('p', {className: 'duo-name'}, h('strong', {}, m.who === 'du' ? 'Du' : WHO[m.who] ?? (m.deal ? 'Ergebnis' : 'Arbeit')), h('small', {}, time(m.at)), m.stand === 'einig' && h('small', {'data-s': 'fertig'}, 'Einverstanden'), m.stand === 'uneinig' && h('small', {'data-s': 'entscheid'}, 'Nicht einverstanden')), m.who === 'werk' && !m.deal ? [h('p', {className: 'text'}, m.text.split('\n')[0]), m.text.includes('\n') && said(m.text.slice(m.text.indexOf('\n') + 1))] : said(m.text)))), ...(v.live?.who ? [h('article', {'data-who': v.live.who, className: 'duo-live'}, face(v.live.who), h('div', {}, h('p', {className: 'duo-name'}, h('strong', {}, WHO[v.live.who]), h('small', {}, v.live.what || 'schreibt')), h('p', {className: 'hint'}, v.live.text || 'Denkt nach')))] : [])); if (low) talk.scrollTop = talk.scrollHeight;
    if (!below.contains(document.activeElement) || document.activeElement.tagName === 'BUTTON') below.replaceChildren(...[deciding(), homing(), working()].filter(Boolean)); if (!main.contains(talk)) main.replaceChildren(head, below, talk, say);
  }
  function deciding() {
    if (view.status !== 'entscheid') return null; const {open} = view.deal; if (choices.id !== `${view.id}${view.msgs.length}`) { choices = open.map(() => ({})); choices.id = `${view.id}${view.msgs.length}`; } const go = h('button', {className: 'primary', type: 'button', onclick: act(async () => { await api('POST', `duos/${view.id}/decide`, {picks: [...choices]}); await load(); })}, 'So entscheiden'), check = () => { go.disabled = choices.some(c => !c.who && !c.text?.trim()); };
    const box = h('section', {className: 'duo-card'}, h('h3', {}, 'Du entscheidest'), open.map((o, i) => { const own = h('input', {'aria-label': 'Eigene Antwort', placeholder: 'Oder deine eigene Antwort', value: choices[i].text ?? '', maxLength: 2000, oninput: () => { choices[i] = {text: own.value}; mark(); }}), buttons = KEYS.filter(k => o[k]).map(k => h('button', {type: 'button', className: 'duo-side', 'data-side': k, onclick: () => { choices[i] = {who: k}; own.value = ''; mark(); }}, h('strong', {}, WHO[k]), h('span', {'data-original': ''}, o[k]))), mark = () => { for (const b of buttons) b.setAttribute('aria-pressed', String(choices[i].who === b.dataset.side)); check(); }; const el = h('div', {className: 'stack'}, h('p', {'data-original': ''}, o.q), h('div', {className: 'duo-sides'}, buttons), own); mark(); return el; }), h('div', {className: 'row'}, go)); check(); return box;
  }
  /** «Freigabe nötig» wäre hier falsch: Ein Klick auf «Alles ins Original übernehmen» gibt alle Teile zusammen frei. */
  const stateOf = t => t.status === 'freigabe' ? 'Bereit' : statusText({...now().state.tasks.find(x => x.id === t.id), ...t});
  function working() {
    const {tasks, deal, started, status} = view, plan = deal?.work.length && !started && status !== 'entscheid' ? deal.work : []; if (!tasks.length && !plan.length) return null;
    return h('section', {className: 'duo-card'}, h('h3', {}, 'Wer macht was'), h('ul', {className: 'items'}, tasks.map(t => h('li', {}, face(t.who), h('div', {className: 'grow'}, h('strong', {'data-original': ''}, t.title), h('p', {className: 'hint'}, `${WHO[t.who]}, ${stateOf(t)}`)), h('button', {'aria-label': `${t.title} ansehen`, onclick: () => showTask(t.id)}, 'Ansehen'))), plan.map(w => h('li', {}, face(w.who), h('div', {className: 'grow'}, h('strong', {'data-original': ''}, w.title), h('p', {className: 'hint'}, WHO[w.who]))))), status === 'los' && h('div', {className: 'row'}, h('button', {className: 'primary', onclick: act(async () => { await api('POST', `duos/${view.id}/work`); await load(); })}, 'Loslegen')));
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
  return {
    show(on) { shown = on; if (on) { marks = ''; if (!at) main.replaceChildren(); load().catch(error => toast(error.message)); } },
    /** Nur neu laden, wenn sich an einem Gespräch oder seinen Aufträgen etwas geändert hat. */
    refresh() { if (!shown) return; const {state} = now(), next = JSON.stringify([state.duos, view?.tasks.map(t => state.tasks.find(x => x.id === t.id)?.updated)]); if (next === marks) return; marks = next; load().catch(() => {}); },
  };
}
