import {createRobot} from './robot.js';
import {createWave, play} from './live.js';

const $ = s => document.querySelector(s);
/** Baut Elemente nur aus Text. KI-Ausgaben und Dateien landen so nie als HTML auf der Seite. */
const h = (tag, props = {}, ...children) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) if (v !== null && v !== undefined && v !== false) k.startsWith('on') ? el.addEventListener(k.slice(2), v) : k in el && !k.includes('-') ? el[k] = v : el.setAttribute(k, v);
  el.append(...children.flat().filter(c => c !== null && c !== undefined && c !== false)); return el;
};
const LABEL = {wartet: 'Wartet', laeuft: 'Läuft', pausiert: 'Pausiert', limit: 'Limit erreicht', freigabe: 'Freigabe nötig', fertig: 'Fertig', fehler: 'Fehler', gestoppt: 'Gestoppt'};
const clock = time => new Date(time).toLocaleTimeString('de-CH', {hour: '2-digit', minute: '2-digit'});
let boot, state, logs = [], robot, wave, mode = 'ask', chatKey = '', moods = null, openTask = null, chosen = null, detailKey = '', toastTimer;

async function api(method, url, body) {
  let response;
  try { response = await fetch(`/api/${url}`, {method, headers: body ? {'content-type': 'application/json'} : {}, body: body ? JSON.stringify(body) : undefined}); }
  catch { throw new Error('RED Loop ist nicht erreichbar. Läuft das Programm noch?'); }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error ?? 'Unbekannter Fehler'), {status: response.status});
  return data;
}
function toast(text) { $('#toast').textContent = text; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('#toast').textContent = ''; }, 5000); }
/** Sperrt den Knopf, solange die Aktion läuft, und zeigt Fehler im Klartext. */
const act = fn => async event => {
  event?.preventDefault(); const form = event?.currentTarget, button = event?.submitter ?? (form?.tagName === 'BUTTON' ? form : null);
  if (button) button.disabled = true;
  try { await fn(form); } catch (error) { toast(error.message); } finally { if (button) button.disabled = false; }
};
function confirmed(text, yes) {
  const box = $('#confirm'); box.querySelector('p').textContent = text; box.querySelector('[value=yes]').textContent = yes; box.returnValue = 'no';
  return new Promise(done => { box.addEventListener('close', () => done(box.returnValue === 'yes'), {once: true}); box.showModal(); });
}
for (const b of document.querySelectorAll('#confirm button')) b.onclick = () => $('#confirm').close(b.value);
const projectName = id => state.projects.find(p => p.id === id)?.name ?? 'Entferntes Projekt';
const focusTask = () => state.tasks.find(t => t.id === state.current?.id) ?? state.tasks.filter(t => ['freigabe', 'limit', 'pausiert', 'fehler'].includes(t.status)).sort((a, b) => (b.status === 'freigabe') - (a.status === 'freigabe') || b.updated - a.updated)[0];
const percent = t => t.status === 'fertig' || t.status === 'freigabe' ? 100 : Math.round(100 * t.step / t.steps.length);

function render() {
  const {tasks, current, engines} = state;
  const select = $('#composer').project, wanted = select.value || localStorage.getItem('project');
  const names = state.projects.map(p => p.id + p.name).join(); if (select.dataset.names !== names) { select.dataset.names = names; select.replaceChildren(...(state.projects.length ? state.projects.map(p => h('option', {value: p.id}, p.name)) : [h('option', {value: ''}, 'Kein Projekt')])); renderTree(); if (state.projects.some(p => p.id === wanted)) select.value = wanted; }

  const rank = {laeuft: 0, freigabe: 1, fehler: 2, limit: 3, pausiert: 3, wartet: 4, gestoppt: 5, fertig: 6};
  const sorted = [...tasks].sort((a, b) => rank[a.status] - rank[b.status] || (a.status === 'wartet' ? b.high - a.high || a.created - b.created : b.updated - a.updated));
  keepFocus($('#tasks'), sorted.length ? sorted.map(t => h('li', {}, h('button', {'data-key': t.id, onclick: () => showTask(t.id)}, h('strong', {}, t.title), h('span', {className: 'tag', 'data-s': t.status}, statusText(t)), h('span', {className: 'tag'}, projectName(t.project))))) : [h('li', {className: 'hint'}, 'Noch keine Aufträge.')]);

  const t = focusTask(), active = current && t, mood = t?.status ?? 'frei';
  $('.stage').dataset.s = mood; robot.set(state.paused && !active ? 'pausiert' : mood);
  $('#now-title').textContent = t ? t.title : state.paused ? 'Alles pausiert' : 'Bereit';
  $('#now-text').textContent = !t ? state.paused ? 'Neue Aufträge warten, bis du fortsetzt.' : 'Stell links eine Frage oder gib einen Auftrag.' : active ? `${t.stepLabel ?? 'Abschluss'}${state.paused ? ', danach Pause' : ''}` : statusText(t);
  const p = t ? percent(t) : 0; $('#progress').hidden = !t; $('#progress').style.setProperty('--p', p / 100); $('#progress').setAttribute('aria-valuenow', p);
  keepFocus($('#controls'), [
    state.paused ? h('button', {'data-key': 'go', className: 'primary', onclick: act(() => api('POST', 'pause', {paused: false}))}, 'Fortsetzen') : (active || tasks.some(x => x.status === 'wartet')) && h('button', {'data-key': 'pause', onclick: act(() => api('POST', 'pause', {paused: true}))}, 'Pause'),
    active && h('button', {'data-key': 'stop', onclick: act(() => api('POST', `tasks/${t.id}/stop`, {}))}, 'Stopp'),
    t && !active && h('button', {'data-key': 'open', className: state.paused ? '' : 'primary', onclick: () => showTask(t.id)}, t.status === 'freigabe' ? 'Ansehen und freigeben' : 'Ansehen')].filter(Boolean));

  const sign = active ? 'RED LOOP arbeitet' : state.paused || mood === 'pausiert' ? 'RED LOOP Pause' : mood === 'freigabe' ? 'Freigabe nötig' : mood === 'limit' ? 'Limit erreicht' : 'RED LOOP online';
  $('#neon').textContent = sign; $('#neon').dataset.c = ['RED LOOP Pause', 'Limit erreicht'].includes(sign) ? 'warn' : '';
  if (active && $('#kind').dataset.task !== t.id) { $('#kind').value = t.kind; $('#kind').dataset.task = t.id; }
  renderNetwork(active ? t : null); renderChat(); renderMetrics();
  $('#engines').replaceChildren(...engines.map(e => { const limit = e.blockedUntil > Date.now(), use = e.usage?.utilization; return h('li', {}, e.label, h('span', {'data-s': limit || e.ready === false || use >= .8 ? 'bad' : e.ready ? 'ok' : null}, limit ? `bis ${clock(e.blockedUntil)}` : typeof use === 'number' ? `${Math.round(use * 100)} %` : e.note)); }));
  // Töne nur bei echten Wechseln, nie beim ersten Laden.
  const seen = Object.fromEntries(tasks.map(x => [x.id, x.status])); if (moods) for (const x of tasks) if (moods[x.id] && moods[x.id] !== x.status) play(x.status); moods = seen;
  renderAgents(); renderProjects();
  if (openTask) { const x = tasks.find(y => y.id === openTask); if (x && detailKey !== `${x.status}${x.updated}`) showTask(openTask, true); }
  document.title = active ? `${p} % · RED Loop` : tasks.some(x => x.status === 'freigabe') ? 'Freigabe nötig · RED Loop' : 'RED Loop';
}
const statusText = t => t.status === 'wartet' && t.wait ? t.wait : t.status === 'limit' && t.resumeAt ? `Limit erreicht, weiter um ${clock(t.resumeAt)}` : t.status === 'laeuft' ? `Läuft: ${t.stepLabel ?? 'Abschluss'}` : LABEL[t.status];
/** Ersetzt den Inhalt und behält den Tastatur-Fokus auf demselben Knopf. */
function keepFocus(box, children) { const key = box.contains(document.activeElement) && document.activeElement.dataset.key; box.replaceChildren(...children); if (key) box.querySelector(`[data-key="${key}"]`)?.focus(); }

let system = null;
function renderSystem(s) { system = s; if (s) $('#host').textContent = s.host; if (state) renderMetrics(); }
function renderMetrics() {
  const ready = state.engines.filter(e => e.ready).length, open = state.tasks.filter(t => ['wartet', 'laeuft', 'pausiert', 'limit', 'freigabe'].includes(t.status)).length;
  $('#metrics').replaceChildren(...[['KI bereit', `${ready}/${state.engines.length}`, !ready], ['Offen', open], ['CPU', system ? `${system.cpu}%` : '–', system?.cpu > 90], ['RAM', system ? `${system.ram}%` : '–', system?.ram > 90]].map(([name, v, hot]) => h('div', {}, h('dt', {}, name), h('dd', {'data-hot': hot ? '' : null}, String(v)))));
}

const LEAD = {build: 'developer', design: 'designer', research: 'research'};
/** Zeigt, wer bei dieser Aufgabe führt, hilft oder wartet. Läuft ein Auftrag, zeigt es den echten Stand. */
function renderNetwork(task) {
  const kind = $('#kind').value, live = task?.kind === kind ? task : null, all = [...Object.entries(boot.roles).filter(([id]) => id !== 'planner').map(([id, r]) => ({id, ...r})), ...boot.builtin];
  const steps = boot.kinds[kind].steps, inUse = id => steps.some(s => boot.steps[s].role === id || boot.steps[s].builtin === id) || (id === 'fixer' && kind !== 'research') || (id === 'github' && kind !== 'research') || id === 'system';
  const number = id => String([{id: 'planner'}, ...all].findIndex(a => a.id === id) + 1).padStart(2, '0');
  const progress = id => {
    if (!live) return null; const at = live.steps.map((s, i) => boot.steps[s].role === id || boot.steps[s].builtin === id ? i : -1).filter(i => i >= 0);
    if (at.includes(live.step)) return 'now'; const past = at.filter(i => i < live.step); return past.length ? past.every(i => live.skipped.includes(live.steps[i])) ? 'skip' : 'done' : null;
  };
  const node = (id, label, role, note) => { const n = progress(id); return h('button', {'data-key': id, 'data-r': role, 'data-n': n, title: boot.roles[id]?.does ?? boot.builtin.find(b => b.id === id)?.does ?? '', onclick: () => { location.hash = 'agenten'; }}, `${id === 'master' ? '00' : number(id)}_${label}`, (n || note) && h('small', {}, n === 'now' ? 'arbeitet' : n === 'done' ? 'erledigt' : n === 'skip' ? 'übersprungen' : note) ); };
  const lead = all.find(a => a.id === LEAD[kind]), rest = all.filter(a => a !== lead), engine = id => boot.engines[boot.settings.roles[id]]?.label ?? 'Aus';
  const support = rest.filter(a => inUse(a.id)), standby = rest.filter(a => !inUse(a.id));
  $('#topology').dataset.k = kind;
  keepFocus($('#topology'), [h('div', {className: 'trunk'}, node('master', 'RED MASTER', 'master', 'verteilt die Arbeit'), node(lead.id, lead.label, 'lead', `führt, ${engine(lead.id)}`)),
    h('div', {}, kind !== 'research' && node('planner', 'Planer', 'support', engine('planner')), support.map(a => node(a.id, a.label, 'support', boot.roles[a.id] ? engine(a.id) : ''))),
    h('div', {}, standby.map(a => node(a.id, a.label, 'standby', a.planned ? 'geplant' : '')))]);
  if ($('#skills').dataset.k !== kind) { $('#skills').dataset.k = kind; $('#skills').replaceChildren(...boot.skills.filter(s => s.kind === kind).slice(0, 3).map(s => h('button', {title: s.does, onclick: () => useSkill(s)}, s.name)), h('button', {onclick: openLibrary}, 'Alle Vorlagen')); }
}
function setMode(next) {
  mode = next; for (const b of document.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
  $('#task-options').hidden = mode !== 'task'; $('#send').textContent = mode === 'task' ? 'Starten' : 'Senden';
  $('#composer').text.placeholder = mode === 'task' ? 'Was soll gemacht werden?' : 'Frage eingeben'; $('#composer').text.maxLength = mode === 'task' ? 20000 : 4000;
}
function useSkill(s) { $('#library').close(); $('#kind').value = s.kind; setMode('task'); const box = $('#composer').text; box.value = s.text; box.focus(); box.setSelectionRange(s.text.length, s.text.length); render(); }
async function copyText(text) { await navigator.clipboard.writeText(text); toast('Prompt kopiert'); }
function openLibrary() {
  const box = $('#library');
  box.replaceChildren(h('div', {className: 'head'}, h('h1', {id: 'library-title'}, 'Vorlagen'), h('button', {onclick: () => box.close()}, 'Schliessen')), ...Object.entries(boot.kinds).map(([kind, k]) => h('section', {}, h('h2', {}, k.label), h('ul', {className: 'library'}, boot.skills.filter(s => s.kind === kind).map(s => h('li', {}, h('h3', {}, s.name), h('p', {}, s.does), h('div', {className: 'row'}, h('button', {onclick: () => useSkill(s)}, 'Einsetzen'), h('button', {onclick: act(() => copyText(s.text))}, 'Kopieren'))))))));
  box.showModal();
}
function renderChat() {
  const {chat, thinking} = state, key = `${chat.length}${chat.at(-1)?.at}${thinking}`, ready = state.engines.filter(e => e.ready), wanted = boot.settings.roles.assistant, who = ready.find(e => e.id === wanted) ?? ready[0];
  $('#chat-engine').textContent = who?.label ?? 'Keine KI bereit'; if (key === chatKey) return; chatKey = key;
  const box = $('#chat'); box.replaceChildren(...(chat.length ? chat.map(m => h('div', {'data-w': m.who}, m.engine && h('small', {}, m.engine), m.who === 'ai' ? rich(m.text) : h('p', {}, m.text))) : [h('p', {className: 'hint'}, 'Frag nach deinem Projekt oder dem Stand der Aufträge. Mit «Auftrag» arbeitet das ganze Team.')]), thinking ? h('p', {className: 'think'}, 'Denkt nach') : '');
  // Lange Antworten von oben lesen, nicht vom Ende.
  const last = box.querySelector('[data-w]:last-of-type'); box.scrollTop = !thinking && last?.dataset.w === 'ai' ? last.offsetTop : box.scrollHeight;
}
const ICON = {dir: 'M1.5 4h5l1.500 2h6.500v7.500h-13z', file: 'M3.500 1.500h6l3 3v10h-9zM9.500 1.500v3h3'};
const icon = kind => { const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); svg.setAttribute('viewBox', '0 0 16 16'); svg.setAttribute('aria-hidden', 'true'); p.setAttribute('d', ICON[kind]); svg.append(p); return svg; };
function renderTree() { $('#tree').replaceChildren(state.projects.length ? h('ul', {}, state.projects.map(p => branch(p.id, p.name, ''))) : h('p', {className: 'hint'}, 'Noch kein Projekt. ', h('a', {href: '#projekte'}, 'Projekt hinzufügen'))); }
/** Ordner laden ihren Inhalt erst beim Aufklappen. */
function branch(id, name, path) {
  const item = h('li'), button = h('button', {'aria-expanded': 'false', onclick: act(async () => {
    if (button.getAttribute('aria-expanded') === 'true') { button.setAttribute('aria-expanded', 'false'); item.lastChild.remove(); return; }
    const {entries} = await api('GET', `projects/${id}/files?path=${encodeURIComponent(path)}`); button.setAttribute('aria-expanded', 'true');
    item.append(h('ul', {}, entries.length ? entries.map(e => { const next = path ? `${path}/${e.name}` : e.name; return e.dir ? branch(id, e.name, next) : h('li', {}, h('button', {onclick: act(() => openFile(id, next))}, h('i', {}), icon('file'), e.name)); }) : h('li', {className: 'hint'}, 'Leerer Ordner')));
  })}, h('i', {}, '›'), icon('dir'), name);
  item.append(button); return item;
}
async function openFile(id, path) {
  const box = $('#viewer'), at = encodeURIComponent(path), image = /\.(png|jpe?g|gif|webp)$/i.test(path), data = image ? null : await api('GET', `projects/${id}/files?path=${at}`);
  box.replaceChildren(h('div', {className: 'head'}, h('p', {className: 'path'}, path), h('button', {onclick: () => box.close()}, 'Schliessen')), image ? h('img', {src: `/api/projects/${id}/image?path=${at}`, alt: path}) : h('pre', {tabIndex: 0}, data.type === 'binary' ? 'Diese Datei ist kein Text.' : data.text + (data.cut ? '\n[gekürzt]' : ''))); box.showModal();
}
function renderLog(all) {
  const box = $('#log'), only = $('#only-problems').checked, bottom = all || box.scrollHeight - box.scrollTop - box.clientHeight < 40;
  const line = e => h('p', {'data-l': e.level}, h('time', {}, clock(e.at)), e.text), show = e => !only || ['warn', 'error'].includes(e.level);
  if (all) { const list = logs.filter(show); box.replaceChildren(...(list.length ? list.map(line) : [h('p', {'data-l': 'out'}, only ? 'Keine Fehler.' : 'Hier erscheint jeder Schritt, sobald etwas läuft.')])); }
  else { if (logs.length === 1) box.replaceChildren(); if (show(logs.at(-1))) box.append(line(logs.at(-1))); while (box.children.length > 500) box.firstChild.remove(); }
  if (bottom) box.scrollTop = box.scrollHeight;
}

function renderAgents() {
  const box = $('#agents'); if (box.contains(document.activeElement)) return;
  const all = [...Object.entries(boot.roles).map(([id, r]) => ({id, ...r, ai: true})), ...boot.builtin];
  box.replaceChildren(...['Leitung', 'Entwicklung', 'Kreativität', 'Verwaltung'].map(group => h('section', {}, h('h2', {}, group), h('ul', {className: 'agents'}, all.filter(a => a.group === group).map(a => h('li', {'data-now': state.current?.role === a.id ? '' : null}, h('strong', {}, a.label), h('p', {}, a.does), a.ai ? roleSelect(a) : h('span', {className: 'state', 'data-off': a.planned || (a.id === 'telegram' && !boot.settings.telegram.ready) ? '' : null}, a.planned ? 'Geplant' : a.id === 'telegram' && !boot.settings.telegram.ready ? 'Nicht eingerichtet' : 'Aktiv')))))));
}
function roleSelect(a) {
  const value = boot.settings.roles[a.id], options = Object.entries(boot.engines).filter(([, e]) => !(a.writes && e.readOnly)).map(([id, e]) => [id, e.label + (state.engines.find(x => x.id === id).ready === false ? ' (nicht bereit)' : '')]);
  if (a.optional) options.push(['aus', 'Aus']);
  return h('select', {'aria-label': `KI für ${a.label}`, onchange: async e => { try { boot.settings = await api('PUT', 'settings', {roles: {[a.id]: e.target.value}}); toast(`${a.label} gespeichert`); } catch (error) { toast(error.message); e.target.value = value; } }}, options.map(([v, text]) => h('option', {value: v, selected: v === value}, text)));
}

function renderProjects() {
  if (chosen && !state.projects.some(p => p.id === chosen)) { chosen = null; $('#project').replaceChildren(); }
  keepFocus($('#projects'), state.projects.length ? state.projects.map(p => h('li', {}, h('button', {'data-key': p.id, 'aria-pressed': String(p.id === chosen), onclick: () => showProject(p.id)}, h('strong', {}, p.name), h('span', {className: 'path'}, p.path)))) : [h('li', {className: 'hint'}, 'Noch kein Projekt eingetragen.')]);
}
async function showProject(id) {
  chosen = id; renderProjects(); const p = state.projects.find(x => x.id === id), git = h('p', {className: 'hint'}, 'Git wird gelesen'), files = h('div', {className: 'files'});
  const field = (name, label, placeholder) => h('label', {}, label, h('input', {name, value: p[name] ?? '', placeholder, spellcheck: false, autocomplete: 'off'}));
  $('#project').replaceChildren(h('div', {}, h('h2', {}, p.name), h('p', {className: 'path'}, p.path), git),
    h('form', {className: 'stack', onsubmit: act(async f => { await api('PUT', `projects/${id}`, Object.fromEntries(new FormData(f))); toast('Projekt gespeichert'); })},
      field('test', 'Testbefehl', 'npm test'), field('setup', 'Vor dem Start ausführen', 'npm ci'), field('shot', 'Befehl für das Bildschirmfoto', 'xcrun simctl io booted screenshot "$RED_LOOP_SHOT"'),
      h('div', {className: 'row'}, h('button', {className: 'primary'}, 'Speichern'), h('button', {type: 'button', onclick: act(async () => { const {added} = await api('POST', `projects/${id}/issues`, {}); toast(added === 1 ? '1 Issue übernommen' : added ? `${added} Issues übernommen` : 'Keine neuen Issues mit dem Label «red-loop»'); })}, 'GitHub-Issues laden'),
        h('button', {type: 'button', onclick: act(async () => { if (await confirmed(`${p.name} aus RED Loop entfernen? Der Ordner auf dem Rechner bleibt unverändert.`, 'Entfernen')) await api('DELETE', `projects/${id}`); })}, 'Entfernen'))), files);
  browse(id, '', files);
  const s = await api('GET', `projects/${id}/status`).catch(e => ({error: e.message}));
  git.replaceChildren(s.error ?? `${s.branch}, ${s.changed ? `${s.changed} ${s.changed === 1 ? 'offene Änderung' : 'offene Änderungen'}` : 'keine offenen Änderungen'}${s.ahead ? `, ${s.ahead} nicht gepusht` : ''}${s.behind ? `, ${s.behind} neu auf GitHub` : ''}. `, s.github ? h('a', {href: s.github, target: '_blank', rel: 'noreferrer'}, 'Auf GitHub öffnen') : '');
}
async function browse(id, path, box) {
  try {
    const data = await api('GET', `projects/${id}/files?path=${encodeURIComponent(path)}`), parts = path.split('/').filter(Boolean);
    const crumbs = h('div', {className: 'crumbs'}, h('button', {onclick: () => browse(id, '', box)}, 'Dateien'), parts.flatMap((part, i) => ['/', h('button', {onclick: () => browse(id, parts.slice(0, i + 1).join('/'), box)}, part)]));
    const body = data.type === 'dir' ? h('ul', {}, data.entries.length ? data.entries.map(e => h('li', {}, h('button', {'data-dir': e.dir ? '' : null, onclick: () => browse(id, [...parts, e.name].join('/'), box)}, e.dir ? `${e.name}/` : e.name))) : h('li', {className: 'hint'}, 'Leerer Ordner')) : h('pre', {tabIndex: 0}, data.type === 'binary' ? 'Diese Datei ist kein Text.' : data.text + (data.cut ? '\n[gekürzt]' : ''));
    box.replaceChildren(crumbs, body);
  } catch (error) { toast(error.message); }
}

function diffView(text) { return h('pre', {tabIndex: 0}, text.split('\n').map(l => h('span', {className: /^(diff|index|---|\+\+\+|@@)/.test(l) ? 'meta' : l[0] === '+' ? 'add' : l[0] === '-' ? 'del' : ''}, `${l}\n`))); }
/** Zeigt fett und Code aus KI-Texten richtig an. Alles andere bleibt Text. */
const rich = text => h('p', {className: 'text'}, text.replace(/^#{1,6} +(.+)$/gm, '**$1**').split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/).map(x => /^\*\*.+\*\*$/.test(x) ? h('strong', {}, x.slice(2, -2).replaceAll('`', '')) : /^`.+`$/.test(x) ? h('code', {}, x.slice(1, -1)) : x));
async function showTask(id, refresh = false) {
  const known = state.tasks.find(t => t.id === id); if (known) detailKey = `${known.status}${known.updated}`;
  openTask = id; let t; try { t = await api('GET', `tasks/${id}`); } catch (error) { openTask = null; return toast(error.message); }
  if (openTask !== id) return;
  const box = $('#detail'), draft = refresh ? box.querySelector('textarea')?.value : '', live = {...t, ...known}, go = (path, body = {}) => act(() => api('POST', `tasks/${id}/${path}`, body));
  const part = (title, text, open) => text && h('details', {open}, h('summary', {}, title), title === 'Testausgabe' ? h('pre', {tabIndex: 0}, text) : rich(text));
  box.replaceChildren(...[
    h('div', {className: 'head'}, h('div', {}, h('h1', {id: 'detail-title'}, t.title), h('p', {className: 'tag', 'data-s': t.status}, statusText(live)), h('p', {className: 'tag'}, projectName(t.project))), h('button', {onclick: () => box.close()}, 'Schliessen')),
    t.error && t.status !== 'limit' && h('p', {className: 'problem'}, t.error),
    t.text !== t.title && h('p', {className: 'text'}, t.text),
    t.out.research && rich(t.out.research),
    t.status === 'freigabe' && h('p', {}, h('strong', {}, t.testLine)),
    t.notes.length > 0 && h('ul', {className: 'hint'}, t.notes.map(n => h('li', {}, n))),
    t.photo && h('img', {className: 'shot', src: `/api/tasks/${id}/shot?v=${t.updated}`, alt: 'Bildschirmfoto des Ergebnisses'}),
    t.link && h('p', {}, h('a', {href: t.link, target: '_blank', rel: 'noreferrer'}, 'Branch auf GitHub ansehen')),
    t.status === 'fertig' && !t.link && t.kind !== 'research' && h('p', {className: 'hint'}, `Der Branch ${t.branch} liegt im Projekt bereit.`),
    part('Was gemacht wurde', t.out.develop, t.status === 'freigabe'),
    t.diff && h('details', {open: t.status === 'freigabe'}, h('summary', {}, 'Änderungen'), t.diffCut && h('p', {className: 'problem'}, 'Sehr grosse Änderung, hier nur der Anfang.'), diffView(t.diff)),
    part('Plan', t.out.plan), part('Gestaltung', t.out.design), part('Analyse', t.out.analyse), part('Codeprüfung', t.out.review), part('Testausgabe', t.out.test),
    t.status === 'freigabe' && h('form', {className: 'stack', onsubmit: act(async f => { await api('POST', `tasks/${id}/change`, {text: f.text.value}); box.close(); })}, h('label', {}, 'Etwas ändern lassen', h('textarea', {name: 'text', rows: 2, required: true, maxLength: 5000, value: draft ?? ''})), h('div', {className: 'row'}, h('button', {}, 'Änderung verlangen'))),
    h('div', {className: 'row end foot'},
      t.status !== 'laeuft' && h('button', {onclick: act(async () => { const lost = !['fertig', 'wartet'].includes(t.status) && t.kind !== 'research'; if (await confirmed(lost ? 'Auftrag und alle seine Änderungen löschen? Das lässt sich nicht rückgängig machen.' : 'Diesen Auftrag aus der Liste löschen?', 'Löschen')) { await api('DELETE', `tasks/${id}`); box.close(); } })}, 'Löschen'),
      ['laeuft', 'wartet', 'limit', 'pausiert'].includes(t.status) && h('button', {onclick: go('stop')}, 'Stopp'),
      ['gestoppt', 'fehler', 'limit', 'pausiert'].includes(t.status) && h('button', {className: 'primary', onclick: go('resume')}, t.status === 'fehler' ? 'Nochmals versuchen' : 'Fortsetzen'),
      t.status === 'freigabe' && h('button', {className: 'primary', onclick: act(async () => { if (t.tested !== true && !await confirmed('Diese Änderungen sind nicht getestet. Trotzdem freigeben?', 'Freigeben')) return; await api('POST', `tasks/${id}/approve`, {commit: t.commit}); toast('Freigegeben'); })}, 'Freigeben'))].filter(Boolean));
  if (!box.open) { box.showModal(); box.scrollTop = 0; }
}
$('#detail').addEventListener('close', () => { openTask = null; });

function fillSettings() {
  const f = $('#settings').elements, s = boot.settings;
  f.nightEnabled.checked = s.night.enabled; f.start.value = s.night.start; f.end.value = s.night.end; f.importIssues.checked = s.night.importIssues; f.chatId.value = s.telegram.chatId; f.botToken.value = '';
  for (const k of ['claudeProDir', 'ollamaModel', 'maxFixes', 'remoteHost']) f[k].value = s[k]; f.theme.value = localStorage.getItem('theme') || 'dark';
  $('#telegram-state').textContent = s.telegram.ready ? 'Eingerichtet. Du bekommst Berichte und kannst im Chat freigeben.' : 'Nicht eingerichtet. Berichte erscheinen nur hier.';
  $('#telegram-test').disabled = $('#telegram-off').disabled = !s.telegram.ready;
}
const theme = value => { document.documentElement.dataset.theme = value === 'light' ? 'light' : 'dark'; $('#light').setAttribute('aria-checked', String(value !== 'light')); wave?.paint(); };
$('#light').setAttribute('aria-label', 'Dunkle Darstellung'); $('#sound').setAttribute('aria-label', 'Ton');
$('#light').onclick = () => { const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light'; localStorage.setItem('theme', next); theme(next); };
const sound = on => { $('#sound').setAttribute('aria-checked', String(on)); };
$('#sound').onclick = () => { const on = localStorage.getItem('sound') !== 'on'; localStorage.setItem('sound', on ? 'on' : 'off'); sound(on); if (on) play('fertig'); };
sound(localStorage.getItem('sound') === 'on');
$('#settings').onsubmit = act(async form => {
  const f = form.elements; localStorage.setItem('theme', f.theme.value); theme(f.theme.value);
  boot.settings = await api('PUT', 'settings', {night: {enabled: f.nightEnabled.checked, start: f.start.value, end: f.end.value, importIssues: f.importIssues.checked}, telegram: {chatId: f.chatId.value, botToken: f.botToken.value.trim()}, claudeProDir: f.claudeProDir.value, ollamaModel: f.ollamaModel.value, maxFixes: Number(f.maxFixes.value), remoteHost: f.remoteHost.value.trim()});
  fillSettings(); render(); toast('Gespeichert');
});
$('#telegram-test').onclick = act(async () => { await api('POST', 'telegram/test', {}); toast('Testnachricht gesendet'); });
$('#telegram-off').onclick = act(async () => { if (await confirmed('Bot-Schlüssel von diesem Rechner entfernen?', 'Entfernen')) { boot.settings = await api('PUT', 'settings', {telegram: {remove: true}}); setTimeout(fillSettings); } });
$('#composer').onsubmit = act(async form => {
  const f = form.elements, project = f.project.value; localStorage.setItem('project', project);
  if (mode === 'ask') { await api('POST', 'chat', {text: f.text.value, project: project || undefined}); f.text.value = ''; return; }
  if (!project) { location.hash = 'projekte'; throw new Error('Zuerst ein Projekt hinzufügen'); }
  await api('POST', 'tasks', {text: f.text.value, project, kind: $('#kind').value, night: f.night.checked, high: f.high.checked}); f.text.value = ''; f.high.checked = false; showTab('tasks');
});
$('#composer').text.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && (mode === 'ask' || e.metaKey || e.ctrlKey)) { e.preventDefault(); $('#composer').requestSubmit($('#send')); } };
for (const b of document.querySelectorAll('[data-mode]')) b.onclick = () => { setMode(b.dataset.mode); $('#composer').text.focus(); };
const showTab = name => { for (const b of document.querySelectorAll('[data-tab]')) { b.setAttribute('aria-pressed', String(b.dataset.tab === name)); $(`#${b.dataset.tab}`).hidden = b.dataset.tab !== name; } };
for (const b of document.querySelectorAll('[data-tab]')) b.onclick = () => showTab(b.dataset.tab);
$('#kind').onchange = () => render();
$('#copy').onclick = act(async () => { const own = $('#composer').text.value.trim(), kind = $('#kind').value; await copyText(own || boot.skills.find(s => s.kind === kind).text); });
setMode('ask');
$('#new-project').onsubmit = act(async form => { const p = await api('POST', 'projects', {path: form.elements.path.value.trim()}); form.reset(); $('#found-list').replaceChildren(); state.projects.some(x => x.id === p.id) || state.projects.push(p); render(); showProject(p.id); });
$('#find').onclick = act(async () => { const {found} = await api('GET', 'repos/find'); $('#found-list').replaceChildren(...(found.length ? found.map(p => h('li', {}, h('span', {className: 'path'}, p), h('button', {type: 'button', onclick: () => { $('#new-project').elements.path.value = p; $('#new-project').requestSubmit(); }}, 'Wählen'))) : [h('li', {className: 'hint'}, 'Keine weiteren Git-Projekte in den üblichen Ordnern gefunden.')])); });
$('#only-problems').onchange = () => renderLog(true);

function route() {
  const views = ['uebersicht', 'agenten', 'projekte', 'einstellungen'], view = !boot ? 'login' : views.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'uebersicht';
  for (const id of ['login', ...views]) $(`#${id}`).hidden = id !== view;
  for (const a of document.querySelectorAll('nav a')) a.getAttribute('href') === `#${view}` ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  $('nav').hidden = !boot; robot?.show(view === 'uebersicht'); wave?.show(view === 'uebersicht');
  if (view === 'einstellungen') fillSettings(); if (view === 'projekte' && !chosen && state.projects.length) showProject(state.projects[0].id); if (view === 'uebersicht') { renderLog(true); chatKey = ''; renderChat(); } scrollTo(0, 0);
}
addEventListener('hashchange', route);
const link = (text, bad) => { $('#link').textContent = text; bad ? $('#link').dataset.bad = '' : delete $('#link').dataset.bad; };

async function start() {
  try { boot = await api('GET', 'boot'); } catch (error) { boot = null; if (error.status !== 401) toast(error.message); link('Nicht verbunden', error.status !== 401); route(); return; }
  ({state, logs} = boot); robot ??= createRobot($('#robot')); wave ??= createWave($('#wave'), $('#rate'));
  $('#kind').replaceChildren(...Object.entries(boot.kinds).map(([id, k]) => h('option', {value: id}, k.label)));
  renderSystem(boot.system); render(); route();
  const events = new EventSource('/api/events'); let lost = false;
  events.onopen = async () => { link('Verbunden'); if (lost) { lost = false; try { const fresh = await api('GET', 'boot'); boot.settings = fresh.settings; logs = fresh.logs; renderLog(true); } catch { /* nächster Versuch folgt */ } } };
  events.onerror = () => { lost = true; link('Verbindung verloren', true); if (events.readyState === 2) setTimeout(() => location.reload(), 4000); };
  events.addEventListener('state', e => { state = JSON.parse(e.data); render(); });
  events.addEventListener('system', e => renderSystem(JSON.parse(e.data)));
  events.addEventListener('log', e => { logs.push(JSON.parse(e.data)); wave.hit(); if (logs.length > 500) logs.shift(); renderLog(); });
}
$('#login-form').onsubmit = act(async form => { await api('POST', 'login', {token: form.elements.token.value.trim()}); form.reset(); await start(); });
theme(localStorage.getItem('theme'));
const token = location.hash.match(/^#token=([0-9a-f]+)$/)?.[1];
if (token) { history.replaceState(null, '', '/'); await api('POST', 'login', {token}).catch(error => toast(error.message)); }
await start();
