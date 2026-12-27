import {createRobot} from './robot.js';
import {createStats} from './charts.js';
import {createWave, play} from './live.js';
import {createBoard} from './board.js';
import {createLand, createNet, DAYS as LAND_DAYS, workHours} from './admin.js';
import {createDash} from './dash.js';
import {createCalendar, createCity, createInsight} from './insight.js';
import {createTour, look, lookForm, setLook} from './look.js';
import {byRank, createTasks, dueText, extraFields, readFields} from './tasks.js';
import {createConnect, createLocal} from './connect.js';
import {notePicker} from './house.js';
import {createFresh} from './fresh.js';
import {createShift} from './shift.js';
import {createChat} from './chat.js';
import {badge, createToday, trouble, wipe} from './today.js';
import {createAway, follow, isFar} from './away.js';
import {createAccount} from './account.js';
if (localStorage.getItem('sprache') === 'en') import('./english.js').then(m => m.startEnglish()).catch(error => toast(`Englisch lädt nicht: ${error.message}`));
import {probeBlock} from './probe.js';
import {createShield, guestMode} from './shield.js';
import {comparePrompts, createDocs, forgeBlock, qualityBlock} from './quality.js';
import {createSetup} from './setup.js';
import {createPartner} from './partner.js';
import {createApple} from './apple.js';
import {createTalk} from './talk.js';
import {createPhone, readLink} from './phone.js';
import {createSafety, prove} from './safety.js';

const $ = s => document.querySelector(s);
/** Baut Elemente nur aus Text. KI-Ausgaben und Dateien landen so nie als HTML auf der Seite. */
const h = (tag, props = {}, ...children) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) if (v !== null && v !== undefined && v !== false) k.startsWith('on') ? el.addEventListener(k.slice(2), v) : k in el && !k.includes('-') && k !== 'list' ? el[k] = v : el.setAttribute(k, v);
  el.append(...children.flat().filter(c => c !== null && c !== undefined && c !== false)); return el;
};
const LABEL = {wartet: 'Wartet', laeuft: 'Läuft', pausiert: 'Pausiert', limit: 'Limit erreicht', freigabe: 'Freigabe nötig', fertig: 'Fertig', fehler: 'Fehler', gestoppt: 'Gestoppt', frage: 'Frage an dich', ausgelassen: 'Nicht nötig'};
const clock = time => new Date(time).toLocaleTimeString('de-CH', {hour: '2-digit', minute: '2-digit'});
let setupGuide;
let news, shift, account;
let boot, state, logs = [], robot, wave, mode = 'ask', chatKey = '', moods = null, openTask = null, opening = 0, chosen = null, detailKey = '', toastTimer;

async function api(method, url, body) {
  if (boot?.guest && boot.role === 'lesen' && method !== 'GET' && url !== 'logout') throw new Error('Als Gast kannst du nur ansehen');
  let response;
  try { response = await fetch(`/api/${url}`, {method, headers: body ? {'content-type': 'application/json'} : {}, body: body ? JSON.stringify(body) : undefined}); }
  catch { throw new Error('RED Loop ist nicht erreichbar. Läuft das Programm noch?'); }
  const data = await response.json().catch(() => ({}));
  // Ein Gast darf vieles nicht lesen. Beim blossen Öffnen einer Seite soll dafür keine Meldung kommen.
  if (response.status === 403 && boot?.guest && method === 'GET') throw Object.assign(new Error(''), {status: 403});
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
/** Fragt mit einem Feld nach. Gibt null zurück, wenn abgebrochen wurde. */
async function asked(text, yes, {label, type = 'text', required = false, value = '', placeholder = '', check, show, pick, pickLabel = 'Projekt'} = {}) {
  const input = label && (type === 'long' ? h('textarea', {rows: 3, maxLength: 1000, value, placeholder}) : h('input', {type, value, placeholder, autocomplete: 'off', spellcheck: false, autocapitalize: 'none'})), tick = check && h('input', {type: 'checkbox'}), choice = pick && h('select', {}, pick.map(([v, l]) => h('option', {value: v}, l))), go = $('#confirm [value=yes]'), test = () => { go.disabled = required && !input.value.trim(); };
  if (input) { input.addEventListener('input', test); test(); if (type !== 'long') input.onkeydown = e => { if (e.key === 'Enter' && !go.disabled) { e.preventDefault(); go.click(); } }; }
  const done = await confirmed(text, yes, [choice && h('label', {}, pickLabel, choice), input && h('label', {}, label, input), tick && h('label', {className: 'check'}, tick, h('span', {}, check)), show && h('pre', {tabIndex: 0, className: 'wrap'}, show)].filter(Boolean)); go.disabled = false; return done ? {text: input?.value.trim() ?? '', check: Boolean(tick?.checked), pick: choice?.value} : null;
}
function confirmed(text, yes, extra = []) {
  const box = $('#confirm'); box.querySelector('.extra').replaceChildren(...extra); box.querySelector('p').textContent = text; box.querySelector('[value=yes]').textContent = yes; box.returnValue = 'no';
  return new Promise(done => { box.addEventListener('close', () => done(box.returnValue === 'yes'), {once: true}); box.showModal(); });
}
for (const b of document.querySelectorAll('#confirm button')) b.onclick = () => $('#confirm').close(b.value);
const projectName = id => state.projects.find(p => p.id === id)?.name ?? 'Entferntes Projekt';
const focusTask = () => state.tasks.find(t => t.id === state.current?.id) ?? state.tasks.filter(t => ['freigabe', 'frage', 'limit', 'pausiert', 'fehler'].includes(t.status)).sort((a, b) => ['frage', 'freigabe'].includes(b.status) - ['frage', 'freigabe'].includes(a.status) || b.updated - a.updated)[0];
const percent = t => t.status === 'fertig' || t.status === 'freigabe' ? 100 : Math.round(100 * t.step / t.steps.length);

function render() {
  const {tasks, current, engines} = state;
  const select = $('#composer').project, wanted = select.value || localStorage.getItem('project');
  const names = state.projects.map(p => p.id + p.name).join(); if (select.dataset.names !== names) { select.dataset.names = names; select.replaceChildren(...(state.projects.length ? state.projects.map(p => h('option', {value: p.id}, p.name)) : [h('option', {value: ''}, 'Kein Projekt')])); docOption(); renderTree(); if (state.projects.some(p => p.id === wanted)) select.value = wanted; }

  renderVersion(); daily?.draw(); away?.draw(); shift?.draw(); account?.draw(); partner?.draw(); talk?.heard(); orders?.draw(); const every = tasks.filter(x => !NEEDS.includes(x.status)).sort(byRank), sorted = every.slice(0, 40);
  keepFocus($('#tasks'), sorted.length ? sorted.map(t => h('li', {}, h('button', {'data-key': t.id, onclick: () => showTask(t.id)}, h('strong', {}, t.title), h('span', {className: 'tag', 'data-s': t.status}, statusText(t)), h('span', {className: 'tag'}, `${projectName(t.project)}${t.variant ? `, Lösung von ${t.variant}` : ''}${t.due && !['fertig', 'ausgelassen'].includes(t.status) ? `, ${dueText(t.due)}` : ''}`)))).concat(every.length > 40 ? [h('li', {className: 'hint'}, `und ${every.length - 40} weitere unter «Alle ansehen»`)] : []) : [h('li', {className: 'hint'}, tasks.length ? 'Sonst nichts offen.' : 'Noch keine Aufträge.')]);

  const t = focusTask(), active = current && t, mood = t?.status ?? 'frei', asking = ['freigabe', 'frage'].includes(mood) ? tasks.filter(x => NEEDS.includes(x.status)).length : 0, queued = tasks.filter(x => x.status === 'wartet').length;
  $('.stage').dataset.s = mood; robot.set(state.paused && !active ? 'pausiert' : mood === 'frage' ? 'freigabe' : mood);
  $('#now-title').textContent = active ? t.title : state.paused ? 'Alles pausiert' : asking ? asking === 1 ? 'Ein Auftrag wartet auf dich' : `${asking} Aufträge warten auf dich` : t ? t.title : 'Bereit';
  $('#now-text').textContent = !active && state.paused ? queued > 1 ? `${queued} Aufträge warten, bis du fortsetzt.` : queued ? 'Ein Auftrag wartet, bis du fortsetzt.' : 'Neue Aufträge warten, bis du fortsetzt.' : !t ? 'Stell unten eine Frage oder gib einen Auftrag.' : active ? `${t.stepLabel ?? 'Abschluss'}${state.paused ? ', danach Pause' : ''}${state.running.length > 1 ? `. Gleichzeitig: ${state.running.slice(1).map(x => projectName(tasks.find(y => y.id === x.id)?.project)).join(', ')}` : ''}` : asking ? `Zuletzt: ${t.title}` : statusText(t);
  const p = t ? percent(t) : 0; $('#progress').hidden = !active; $('#progress').style.setProperty('--p', p / 100); $('#progress').setAttribute('aria-valuenow', p);
  keepFocus($('#controls'), [
    state.paused ? h('button', {'data-key': 'go', className: 'primary', onclick: act(() => api('POST', 'pause', {paused: false}))}, 'Fortsetzen') : (active || tasks.some(x => x.status === 'wartet')) && h('button', {'data-key': 'pause', onclick: act(() => api('POST', 'pause', {paused: true}))}, 'Pause'),
    state.running.length > 0 && h('button', {'data-key': 'halt', onclick: act(stopAll)}, 'Not-Stopp'),
    active && h('button', {'data-key': 'stop', onclick: act(() => api('POST', `tasks/${t.id}/stop`, {}))}, 'Stopp'),
    t && !active && h('button', {'data-key': 'open', className: state.paused ? '' : 'primary', onclick: () => showTask(t.id)}, t.status === 'freigabe' ? 'Ansehen und freigeben' : t.status === 'frage' ? 'Antworten' : 'Ansehen')].filter(Boolean));

  const fresh = !tasks.length, anyReady = engines.some(e => e.ready);
  $('#setup').hidden = !fresh || state.paused; $('#now-title').hidden = $('#now-text').hidden = fresh && !state.paused;
  if (fresh) keepFocus($('#setup'), [[anyReady, 'KI anmelden', anyReady ? `${engines.filter(e => e.ready).map(e => e.label).join(', ')} bereit` : 'Claude Code oder Codex installieren und anmelden', 'Nochmals prüfen', act(() => api('POST', 'engines/refresh', {}))],
    [state.projects.length > 0, 'Projekt hinzufügen', state.projects.length ? state.projects.map(x => x.name).join(', ') : 'Ein Ordner mit Git auf diesem Rechner', 'Hinzufügen', () => { location.hash = 'projekte'; }],
    [false, 'Ersten Auftrag geben', 'Oder mit einer Vorlage beginnen', 'Vorlagen', openLibrary]].map(([done, title, text, label, go], i, all) => { const now = !done && all.slice(0, i).every(x => x[0]); return h('li', {'data-s': done ? 'done' : now ? 'now' : null}, h('i', {}, done ? '✓' : String(i + 1)), h('div', {}, h('strong', {}, title), h('p', {}, text)), now && h('button', {'data-key': `setup${i}`, className: 'primary', onclick: go}, label)); }));
  const sign = active ? 'RED LOOP arbeitet' : state.paused || mood === 'pausiert' ? 'RED LOOP Pause' : mood === 'freigabe' ? 'Freigabe nötig' : mood === 'frage' ? 'Frage an dich' : mood === 'limit' ? 'Limit erreicht' : 'RED LOOP online';
  $('#neon').textContent = sign; $('#neon').dataset.c = ['RED LOOP Pause', 'Limit erreicht'].includes(sign) ? 'warn' : '';
  if (active && $('#kind').dataset.task !== t.id && !boot.kinds[t.kind].hidden) { $('#kind').value = t.kind; $('#kind').dataset.task = t.id; }
  renderNetwork(active ? t : null); renderChat(); renderMetrics();
  $('#engines').replaceChildren(...engines.map(e => { const limit = e.blockedUntil > Date.now(), use = e.usage?.utilization; return h('li', {}, e.label, h('span', {'data-s': limit || e.ready === false || use >= .8 ? 'bad' : e.ready ? 'ok' : null}, limit ? `bis ${clock(e.blockedUntil)}` : typeof use === 'number' ? `${Math.round(use * 100)} %` : e.note === 'Nicht installiert' ? 'Fehlt' : e.note)); }));
  // Töne nur bei echten Wechseln, nie beim ersten Laden.
  const seen = Object.fromEntries(tasks.map(x => [x.id, x.status])); if (moods) for (const x of tasks) if (moods[x.id] && moods[x.id] !== x.status) { play(x.status === 'frage' ? 'freigabe' : x.status); const move = {fertig: 'jubeln', fehler: 'schuetteln', freigabe: 'winken', frage: 'winken', laeuft: 'nicken'}[x.status]; if (move && !$('#uebersicht').hidden) robot.gesture(move); } moods = seen;
  renderAgents(); renderProjects(); renderInbox(); board?.refresh(); if (!$('#agenten').hidden) local?.refresh(); if (!$('#auswertung').hidden) renderAdmin(); dash?.renderTv(); tvNet?.wake();
  if (openTask) { const x = tasks.find(y => y.id === openTask); if (x && detailKey !== `${x.status}${x.updated}`) showTask(openTask, true); }
  document.title = active ? `${p} % · RED Loop` : tasks.some(x => x.status === 'freigabe') ? 'Freigabe nötig · RED Loop' : 'RED Loop';
}
const statusText = t => t.status === 'wartet' && t.wait ? t.wait : t.status === 'limit' && t.resumeAt ? `Limit erreicht, weiter um ${clock(t.resumeAt)}` : t.status === 'laeuft' ? `Läuft: ${t.stepLabel ?? 'Abschluss'}` : LABEL[t.status];
/** Das Wichtigste zuerst: was auf eine Entscheidung wartet. In der Liste darunter steht es darum nicht nochmals. */
const NEEDS = ['freigabe', 'frage', 'fehler'];
let standing = null;
/** Neue Version: ein Knopf, ein Klick. Nach dem Neustart lädt sich die Seite selbst neu. */
function renderVersion() {
  const u = state.update, b = $('#new-version'); if (!u) return; if (standing && u.now && u.now !== standing) return location.reload(); standing ??= u.now;
  if (u.error && u.error !== b.title) toast(u.error);
  b.hidden = boot.guest || !(u.ready || u.wanted || u.busy); b.disabled = u.wanted || u.busy; b.textContent = u.busy ? 'Aktualisiert …' : u.wanted ? 'Folgt nach dem Auftrag' : 'Aktualisieren'; b.title = u.error ?? (u.wanted ? 'Der laufende Auftrag wird zuerst fertig' : 'Eine neue Version ist da');
}
$('#show-all').onclick = () => { setLook({simple: false}); lookPanel?.draw(); };
$('#new-version').onclick = act(async () => { await api('POST', 'update/soon', {}); });
function renderInbox() {
  const list = state.tasks.filter(t => NEEDS.includes(t.status)).sort((a, b) => (a.status === 'fehler') - (b.status === 'fehler') || b.updated - a.updated); $('#inbox').hidden = !list.length; if (!list.length) return;
  keepFocus($('#inbox'), [h('h2', {}, `Wartet auf dich (${list.length})`), h('ul', {}, list.slice(0, 3).map(t => h('li', {}, h('div', {}, h('strong', {}, t.title), h('p', {className: 'tag', 'data-s': t.status}, `${projectName(t.project)}, ${t.status === 'fehler' ? 'Fehler' : t.status === 'frage' ? 'hat eine Frage' : t.proposal !== undefined || t.tested === true || ['goal', 'research'].includes(t.kind) ? 'bereit' : 'nicht getestet'}`)), h('button', {'data-key': `in${t.id}`, onclick: () => showTask(t.id)}, t.status === 'frage' ? 'Antworten' : 'Ansehen')))), list.length > 3 && h('a', {className: 'all-tasks', href: '#auftraege'}, `Noch ${list.length - 3} ansehen`)].filter(Boolean));
}
/** Ersetzt den Inhalt und behält den Tastatur-Fokus auf demselben Knopf. */
function keepFocus(box, children) { const key = box.contains(document.activeElement) && document.activeElement.dataset.key; box.replaceChildren(...children); if (key) box.querySelector(`[data-key="${key}"]`)?.focus(); }

let system = null;
function renderSystem(s) { system = s; if (s) $('#host').textContent = s.host; if (state) { renderMetrics(); if (boot && !$('#auswertung').hidden) renderAdmin(); if (boot) dash?.renderTv(); } }
function renderMetrics() {
  const ready = state.engines.filter(e => e.ready).length, open = state.tasks.filter(t => ['wartet', 'laeuft', 'pausiert', 'limit', 'freigabe'].includes(t.status)).length;
  $('#metrics').replaceChildren(...[['KI bereit', `${ready}/${state.engines.length}`, !ready], ['Offen', open], ['CPU', system ? `${system.cpu}%` : '–', system?.cpu > 90], ['RAM', system ? `${system.ram}%` : '–', system?.ram > 90]].map(([name, v, hot]) => h('div', {}, h('dt', {}, name), h('dd', {'data-hot': hot ? '' : null}, String(v)))));
}

const LEAD = {local: 'boss', video: 'video', update: 'tester', build: 'developer', design: 'designer', research: 'research', goal: 'planner', check: 'tester', debate: 'judge', learn: 'planner'};
/** Zeigt, wer bei dieser Aufgabe führt, hilft oder wartet. Läuft ein Auftrag, zeigt es den echten Stand. */
function renderNetwork(task) {
  const kind = $('#kind').value, live = task?.kind === kind ? task : null, build = ['build', 'design', 'local', 'video', 'update'].includes(kind), plans = boot.kinds[kind].steps.includes('plan'), all = [...Object.entries(boot.roles).filter(([id]) => id !== 'planner').map(([id, r]) => ({id, ...r})), ...boot.builtin];
  const steps = boot.kinds[kind].steps, inUse = id => steps.some(s => boot.steps[s].role === id || boot.steps[s].builtin === id) || (['fixer', 'github'].includes(id) && build) || id === 'system';
  const number = id => String([{id: 'planner'}, ...all].findIndex(a => a.id === id) + 1).padStart(2, '0');
  const progress = id => {
    if (!live) return null; const at = live.steps.map((s, i) => boot.steps[s].role === id || boot.steps[s].builtin === id ? i : -1).filter(i => i >= 0);
    if (at.includes(live.step)) return 'now'; const past = at.filter(i => i < live.step); return past.length ? past.every(i => live.skipped.includes(live.steps[i])) ? 'skip' : 'done' : null;
  };
  const node = (id, label, role, note) => { const n = progress(id); return h('button', {'data-key': id, 'data-r': role, 'data-n': n, title: boot.roles[id]?.does ?? boot.builtin.find(b => b.id === id)?.does ?? '', onclick: () => { location.hash = 'agenten'; }}, h('span', {}, h('b', {}, id === 'master' ? '00' : number(id)), label), (n || note) && h('small', {}, n === 'now' ? 'arbeitet' : n === 'done' ? 'erledigt' : n === 'skip' ? 'übersprungen' : note) ); };
  const lead = all.find(a => a.id === LEAD[kind]) ?? {id: 'planner', label: 'Planer'}, rest = all.filter(a => a !== lead), engine = id => boot.settings.roles[id] === 'auto' ? 'automatisch' : boot.engines[boot.settings.roles[id]]?.label ?? 'Aus';
  const support = rest.filter(a => inUse(a.id)), standby = rest.filter(a => !inUse(a.id));
  $('#topology').dataset.k = kind; $('#team-kind').textContent = boot.kinds[kind].label;
  keepFocus($('#topology'), [h('div', {className: 'trunk'}, node('master', 'RED MASTER', 'master', 'verteilt die Arbeit'), node(lead.id, lead.label, 'lead', boot.roles[lead.id] ? `führt, ${engine(lead.id)}` : 'führt, ohne KI')),
    h('div', {}, plans && node('planner', 'Planer', 'support', engine('planner')), support.map(a => node(a.id, a.label, 'support', boot.roles[a.id] ? engine(a.id) : ''))),
    h('div', {}, h('button', {'data-key': 'rest', 'data-r': 'standby', onclick: () => { location.hash = 'agenten'; }}, `${standby.length} weitere in Bereitschaft`))]);
  if ($('#skills').dataset.k !== kind) { $('#skills').dataset.k = kind; $('#skills').replaceChildren(...boot.skills.filter(s => s.kind === kind).slice(0, 3).map(s => h('button', {title: s.does, onclick: () => useSkill(s)}, s.name)), h('button', {onclick: openLibrary}, 'Alle Vorlagen')); }
}
const HINT = {copy: 'Hänge ein Bild der gewünschten Seite an. Was soll anders sein als auf dem Bild?', logo: 'Kein Text nötig: Macht aus dem Logo im Projekt alle Grössen. Eine andere Datei oder Farbe kannst du hier nennen', guide: 'Kein Text nötig: Macht aus deinen Klick-Tests eine Anleitung mit Bildern', replies: 'Kein Text nötig: Schreibt Entwürfe, senden tust du selbst', voice: 'Worum soll es gehen? Oder: Wörtlich: Dieser Text wird genau so gesprochen', subs: 'Name der Datei im Projekt, zum Beispiel film.mp4 auf Englisch. Oder direkt der Text', deck: 'Worüber und für wen? Leer: über diese App', social: 'Worüber? Leer: die neusten Funktionen', letter: 'Worüber? Leer: die neusten Änderungen', press: 'Worauf kommt es an? Leer: die ganze App', help: 'Was ist besonders wichtig? Leer: die ganze App', tough: 'Kein Text nötig: Prüft die App mit Tastatur, Vorlesehilfe, schwachem Netz, ohne Internet, in anderen Sprachen und mit falschen Eingaben', links: 'Kein Text nötig: Sucht kaputte Links in der App oder auf der Live-Seite', flows: 'Kein Text nötig: Spielt deine aufgenommenen Klick-Tests nach', measure: 'Kein Text nötig: Misst, welche Zeilen die Tests nie ausführen und was lange rechnet', dbtest: 'Kein Text nötig: Probt den Datenbank-Umbau an einer Kopie', leak: 'Kein Text nötig: Klickt immer wieder dasselbe und misst, ob der Speicher wächst', issues: 'Kein Text nötig: Schlägt Labels vor und findet doppelte Issues', translate: 'In welche Sprachen? Zum Beispiel Französisch, Italienisch', paint: 'Was soll gemalt werden? Braucht Draw Things oder Forge auf diesem Rechner', clip: 'Kein Text nötig: Aus Bildern der App entstehen Videos für den App Store', site: 'Kein Text nötig: Eine fertige Webseite mit Bildern, auf Deutsch und Englisch', news: 'Kein Text nötig: Neuigkeiten aus den Änderungen seit dem letzten Mal', reviews: 'Kein Text nötig: Liest neue Bewertungen und schlägt Aufträge vor', crashes: 'Kein Text nötig: Sucht neue Abstürze und schlägt Aufträge vor', style: 'Freiwillig: Worauf soll die KI bei deinem Stil besonders achten?', bisect: 'Freiwillig: Was ist kaputt?', cover: 'Freiwillig: Welcher Bereich braucht Tests?', image: 'Was soll das Bild zeigen? Zum Beispiel ein App-Icon mit einer Welle', walk: 'Kein Text nötig: Ein Programm klickt die App durch, füllt Felder aus und filmt es. Dann schaut RED UI die Bilder an', store: 'Kein Text nötig: Texte und Bilder für den App Store, auf Deutsch und Englisch', build: 'Was soll gemacht werden?', design: 'Was soll anders aussehen?', research: 'Was soll herausgefunden werden?', goal: 'Was ist das grosse Ziel?', debate: 'Welche Entscheidung steht an?', learn: 'Kein Text nötig: Eine KI liest das Projekt und merkt sich, wie es aufgebaut ist', local: 'Welche kleine Funktion soll Ollama schreiben?', video: 'Worum geht es im Video?', update: 'Kein Text nötig: Pakete aktualisieren und testen', check: 'Kein Text nötig: Die Tests des Projekts laufen ohne KI'};
const NOTEXT = ['check', 'update', 'learn', 'walk', 'store', 'style', 'bisect', 'cover', 'clip', 'site', 'news', 'reviews', 'crashes', 'measure', 'dbtest', 'leak', 'tough', 'links', 'flows', 'issues', 'logo', 'guide', 'replies'];
let attached = [];
let docCount = 0, docs = null;
/** «Meine Dokumente» steht nur im Chat zur Wahl und nur, wenn welche da sind. */
function docOption() { const select = $('#composer').project, old = select.querySelector('[value=dokumente]'), want = mode === 'ask' && docCount > 0; if (old && !want) { const was = select.value; old.remove(); if (was === 'dokumente') select.selectedIndex = 0; } else if (!old && want) select.append(h('option', {value: 'dokumente'}, 'Meine Dokumente')); }
function setMode(next) {
  mode = next; docOption(); const task = mode === 'task', kind = $('#kind').value || 'build', box = $('#composer').text;
  for (const b of document.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
  $('#attach').hidden = !task || NOTEXT.includes(kind); $('#more').hidden = $('#kind').hidden = !task; $('#chat-engine').hidden = task; $('#talk').hidden = task || !talk?.can; if (!task) openOptions(false); $('#send').textContent = task ? 'Starten' : 'Senden';
  box.placeholder = task ? HINT[kind] : 'Frag nach deinem Projekt oder dem Stand der Aufträge'; box.maxLength = task ? 20000 : 4000; box.required = !(task && [...NOTEXT, 'deck', 'social', 'press', 'letter', 'help'].includes(kind));
  $('#composer').compare.closest('label').hidden = !['build', 'design'].includes(kind); renderAttached(); showEstimate();
}
/** Was ähnliche Aufträge gebraucht haben. Ohne genug Erfahrung steht nichts da, statt etwas zu raten. */
let estimateKey = 0; const share = x => x < .01 ? 'unter 1 %' : `${Math.round(x * 100)} %`;
async function showEstimate() {
  const box = $('#estimate'), kind = $('#kind').value, project = $('#composer').project.value, key = ++estimateKey; if (mode !== 'task' || !project || kind === 'check') { box.hidden = true; return; }
  const e = await api('GET', `estimate?kind=${kind}&project=${project}`).catch(() => null); if (key !== estimateKey) return; const parts = e ? [e.ms && `${e.rough ? 'Dauert grob ' : 'Dauert etwa '}${took(e.ms).replace(/ \d+ s$/, '')}`, e.share !== null && e.share !== undefined && `braucht etwa ${share(e.share)} Kontingent`, e.free !== null && `${e.ms ? '' : `${e.engine}: `}${share(e.free)} frei`].filter(Boolean) : [];
  box.hidden = !parts.length; box.dataset.hot = e?.tight ? '1' : ''; box.textContent = parts.length ? `${parts.join(', ')}${e.tight ? '. Das wird knapp' : ''}.` : '';
}
/** Etiketten, Termin, Checkliste, Vorgänger: selten gebraucht, darum in einem eigenen Fenster. */
let extras = {}, orders = null, insight = null, tour = null, lookPanel = null;
function setExtras(next) { extras = next; const n = Object.values(next).filter(v => Array.isArray(v) ? v.length : v).length; $('#extras').textContent = n ? `Weitere Angaben (${n})` : 'Weitere Angaben'; }
function openExtras() {
  const box = $('#extra-box'), project = $('#composer').project.value, noted = [...extras.notePages ?? []]; box.replaceChildren(h('div', {className: 'head'}, h('h1', {id: 'extra-title'}, 'Weitere Angaben'), h('button', {type: 'button', onclick: () => box.close()}, 'Schliessen')), h('form', {className: 'stack', onsubmit: e => { e.preventDefault(); setExtras({...readFields(e.currentTarget), notePages: noted}); box.close(); }}, extraFields({h, now: () => ({state})}, {...extras, project}, {pair: ['build', 'design'].includes($('#kind').value)}), boot.settings.notes && h('fieldset', {className: 'plain-set'}, h('legend', {}, 'Notizen aus Redion'), h('p', {className: 'hint'}, 'Die KI bekommt sie zu diesem Auftrag dazu. Auch Tabellen gehen.'), notePicker({h, api, toast}, noted)), h('div', {className: 'row end'}, h('button', {className: 'primary'}, 'Übernehmen')))); box.showModal();
}
$('#extras').onclick = openExtras; $('#two-prompts').onclick = () => { if (!state.projects.length) return toast('Zuerst ein Projekt hinzufügen'); comparePrompts({h, api, act, toast, showTask}, $('#viewer'), {projects: state.projects, project: $('#composer').project.value, text: $('#composer').text.value}); };
async function saveAsTemplate(t) { const name = await asked('Diesen Auftrag als Vorlage speichern? Sie steht dann oben unter «Vorlagen».', 'Speichern', {label: 'Name', required: true, value: t.title.slice(0, 60)}); if (!name) return; await api('POST', 'own-templates', {name: name.text, text: t.text, kind: t.kind, labels: t.labels, checklist: t.checklist}); toast('Vorlage gespeichert'); }
function openOptions(on) { $('#task-options').hidden = !on; $('#more').setAttribute('aria-expanded', String(on)); }
function renderAttached() { $('#attached').hidden = !attached.length || mode !== 'task'; $('#attached').replaceChildren(...attached.map(name => h('li', {}, h('img', {src: `/api/uploads/${name}`, alt: 'Angehängtes Bild'}), h('button', {type: 'button', 'aria-label': 'Bild entfernen', onclick: () => { attached = attached.filter(x => x !== name); renderAttached(); }}, '×')))); }
async function addImages(list) {
  for (const file of [...list].filter(f => f.type.startsWith('image/'))) {
    if (attached.length >= 5) throw new Error('Höchstens 5 Bilder pro Auftrag');
    const response = await fetch('/api/uploads', {method: 'POST', body: file}), data = await response.json().catch(() => ({})); if (!response.ok) throw new Error(data.error ?? 'Bild konnte nicht geladen werden');
    attached.push(data.name); setMode('task');
  }
}
const images = act(async () => { const f = $('#files'); try { await addImages(f.files); } finally { f.value = ''; } });
/** Diktat und Vorlesen übernimmt der Browser. Je nach Browser geht die Aufnahme dafür an Apple oder Google. */
const Speech = globalThis.SpeechRecognition ?? globalThis.webkitSpeechRecognition; let listening = null, spoken = false;
function dictate() {
  if (listening) return listening.stop();
  const box = $('#composer').text, before = box.value ? `${box.value.trimEnd()} ` : ''; speechSynthesis?.cancel(); listening = new Speech(); listening.lang = 'de-CH'; listening.interimResults = true; listening.continuous = true;
  listening.onresult = e => { box.value = before + [...e.results].map(r => r[0].transcript).join('').trimStart(); spoken = true; };
  listening.onerror = e => { if (!['aborted', 'no-speech'].includes(e.error)) toast(e.error === 'not-allowed' ? 'Das Mikrofon ist gesperrt. Bitte im Browser erlauben' : 'Das Diktat geht in diesem Browser gerade nicht'); };
  listening.onend = () => { listening = null; $('#mic').setAttribute('aria-pressed', 'false'); box.focus(); };
  listening.start(); $('#mic').setAttribute('aria-pressed', 'true');
}
function speak(text) { if (!globalThis.speechSynthesis) return; const on = speechSynthesis.speaking; speechSynthesis.cancel(); if (on) return; const u = new SpeechSynthesisUtterance(text.replace(/```[\s\S]*?```/g, ' Code ').replace(/[*`#_]/g, '')); u.lang = 'de-DE'; speechSynthesis.speak(u); }
function useSkill(s) { $('#library').close(); if (s.labels || s.checklist) setExtras({labels: s.labels ?? [], checklist: (s.checklist ?? []).map(text => ({text, done: false}))}); location.hash = 'uebersicht'; $('#kind').value = s.kind; setMode('task'); const box = $('#composer').text; box.value = s.text; box.focus(); box.setSelectionRange(s.text.length, s.text.length); render(); }
async function copyText(text) { await navigator.clipboard.writeText(text); toast('Prompt kopiert'); }
function openLibrary() {
  const box = $('#library');
  box.replaceChildren(...[h('div', {className: 'head'}, h('h1', {id: 'library-title'}, 'Vorlagen'), h('div', {className: 'row'}, h('button', {onclick: act(async () => { box.close(); await news.market(); })}, 'Pakete'), h('button', {onclick: () => box.close()}, 'Schliessen'))), h('section', {}, h('h2', {}, 'Automationen'), h('ul', {className: 'library'}, h('li', {}, h('h3', {}, 'Dauerlauf'), h('p', {}, 'Arbeitet eine Auftragsdatei ab, kontrolliert und testet jeden Teil und verbessert die App danach selbständig weiter, bis zur Endzeit.'), h('div', {className: 'row'}, state.shift && !state.shift.ended ? h('span', {className: 'lamp', 'data-t': 'ok'}, 'Läuft') : h('button', {className: 'primary', onclick: act(() => { box.close(); shift.openForm(); })}, 'Einrichten'))))), state.templates.length > 0 && h('section', {}, h('h2', {}, 'Eigene Vorlagen'), h('ul', {className: 'library'}, state.templates.map(s => h('li', {}, h('h3', {}, s.name), h('p', {}, `${boot.kinds[s.kind].label}. ${s.text.slice(0, 140)}${s.text.length > 140 ? '…' : ''}`), h('div', {className: 'row'}, h('button', {onclick: () => useSkill(s)}, 'Einsetzen'), h('button', {onclick: act(async () => { box.close(); if (await confirmed(`Vorlage «${s.name}» löschen?`, 'Löschen')) { await api('DELETE', `own-templates/${s.id}`); toast('Vorlage gelöscht'); } })}, 'Löschen')))))), ...Object.entries(boot.kinds).filter(([kind]) => boot.skills.some(s => s.kind === kind)).map(([kind, k]) => h('section', {}, h('h2', {}, k.label), h('ul', {className: 'library'}, boot.skills.filter(s => s.kind === kind).map(s => h('li', {}, h('h3', {}, s.name), h('p', {}, s.does), h('div', {className: 'row'}, h('button', {onclick: () => useSkill(s)}, 'Einsetzen'), h('button', {onclick: act(() => copyText(s.text))}, 'Kopieren')))))))].filter(Boolean));
  box.showModal();
}
function renderChat() {
  const {chat, thinking} = state, key = `${chat.length}${chat.at(-1)?.at}${thinking}`, ready = state.engines.filter(e => e.ready), wanted = boot.settings.roles.assistant, who = ready.find(e => e.id === wanted) ?? ready[0];
  $('#chat-engine').textContent = who?.label ?? 'Keine KI bereit'; if (key === chatKey) return; if (chatKey && spoken && !thinking && chat.at(-1)?.who === 'ai') { spoken = false; speak(chat.at(-1).text); } chatKey = key;
  const box = $('#chat'); box.hidden = !chat.length && !thinking; box.replaceChildren(...(chat.length ? chat.map(m => h('div', {'data-w': m.who}, m.engine && h('small', {}, m.engine, globalThis.speechSynthesis && h('button', {className: 'say', 'aria-label': 'Antwort vorlesen', onclick: () => speak(m.text)}, 'Vorlesen')), m.who === 'ai' ? rich(m.text) : h('p', {}, m.text))) : []), thinking ? h('p', {className: 'think'}, 'Denkt nach') : '');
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
  box.replaceChildren(...['Leitung', 'Entwicklung', 'Kreativität', 'Verwaltung', ...(all.some(a => a.own) ? ['Eigene Rollen'] : [])].map(group => h('section', {}, h('h2', {}, group), h('ul', {className: 'agents'}, all.filter(a => a.group === group).map(a => h('li', {'data-now': state.running.some(x => x.role === a.id) ? '' : null}, h('strong', {}, a.label), a.own ? h('div', {className: 'own-role'}, h('p', {}, a.does), h('div', {className: 'row'}, h('button', {'aria-label': `${a.label} ändern`, onclick: () => editRole(a)}, 'Ändern'), h('button', {'aria-label': `${a.label} löschen`, onclick: act(async () => { if (!await confirmed(`Rolle ${a.label} löschen?`, 'Löschen')) return; Object.assign(boot, await api('DELETE', `roles/${a.id}`)); document.activeElement?.blur(); renderAgents(); })}, 'Löschen'))) : h('p', {}, a.does), a.ai ? roleSelect(a) : h('span', {className: 'state', 'data-off': a.planned || (a.id === 'telegram' && !boot.settings.telegram.ready) ? '' : null}, a.planned ? 'Geplant' : a.id === 'telegram' && !boot.settings.telegram.ready ? 'Nicht eingerichtet' : 'Aktiv')))))));
}
function editRole(a) {
  const box = $('#viewer'), pick = Object.entries(boot.engines).map(([id, e]) => h('option', {value: id, selected: id === (a ? boot.settings.roles[a.id] : 'claude-max')}, e.label));
  box.replaceChildren(h('div', {className: 'head'}, h('h1', {}, a ? 'Rolle ändern' : 'Neue Rolle'), h('button', {type: 'button', onclick: () => box.close()}, 'Schliessen')), h('form', {className: 'stack', onsubmit: act(async f => { Object.assign(boot, await api('POST', 'roles', {id: a?.id, label: f.label.value, prompt: f.prompt.value, engine: f.engine.value, kinds: [...f.querySelectorAll('[name=kind]:checked')].map(x => x.value)})); box.close(); document.activeElement?.blur(); renderAgents(); toast('Rolle gespeichert. Sie prüft ab jetzt mit'); })},
    h('p', {className: 'hint'}, 'Eine eigene Rolle liest nach dem Programmieren alle Änderungen. Findet sie einen Mangel, wird er behoben.'), h('label', {}, 'Name', h('input', {name: 'label', required: true, maxLength: 40, value: a?.label ?? '', placeholder: 'Datenschutz', autocomplete: 'off'})), h('label', {}, 'Worauf soll sie achten?', h('textarea', {name: 'prompt', rows: 5, required: true, minLength: 10, maxLength: 4000, value: a?.prompt ?? '', placeholder: 'Achte darauf, dass keine Namen, E-Mails oder Standorte gespeichert werden, ohne dass der Nutzer zustimmt.'})), h('label', {}, 'KI', h('select', {name: 'engine'}, pick)),
    h('fieldset', {className: 'days'}, h('legend', {}, 'Bei welchen Aufträgen?'), ['build', 'design', 'local', 'video'].map(k => h('label', {className: 'check'}, h('input', {type: 'checkbox', name: 'kind', value: k, checked: a ? a.kinds.includes(k) : k !== 'video'}), h('span', {}, boot.kinds[k].label)))), h('div', {className: 'row end'}, h('button', {className: 'primary'}, 'Speichern')))); box.showModal();
}
$('#new-role').onclick = () => editRole(null);
function roleSelect(a) {
  const value = boot.settings.roles[a.id], options = Object.entries(boot.engines).filter(([, e]) => !(a.writes && e.readOnly)).map(([id, e]) => [id, e.label + (state.engines.find(x => x.id === id).ready === false ? ' (nicht bereit)' : '')]);
  if (a.optional) options.push(['aus', 'Aus']); if (a.auto) options.unshift(['auto', a.id === 'boss' ? 'Wer mehr frei hat' : 'Wer es am besten kann']);
  const model = boot.settings.models[a.id]; return h('div', {className: 'role-ai'}, h('select', {'aria-label': `KI für ${a.label}`, onchange: async e => { try { boot.settings = await api('PUT', 'settings', {roles: {[a.id]: e.target.value}}); toast(`${a.label} gespeichert`); e.target.blur(); renderAgents(); } catch (error) { toast(error.message); e.target.value = value; } }}, options.map(([v, text]) => h('option', {value: v, selected: v === value}, text))), !a.own && !['auto', 'aus'].includes(value) && h('input', {'aria-label': `Modell für ${a.label}`, value: model?.engine === value ? model.model : '', placeholder: 'Modell: Standard', maxLength: 80, spellcheck: false, autocapitalize: 'none', autocomplete: 'off', onchange: async e => { const el = e.target; try { boot.settings.models = (await api('PUT', `models`, {role: a.id, model: el.value})).models; toast(el.value ? `${a.label} benutzt ${el.value.trim()}` : `${a.label} benutzt wieder das Standard-Modell`); } catch (error) { toast(error.message); el.value = model?.model ?? ''; } }}));
}

/** Ampel: zählt nur, wenn die Tests genau auf dem jetzigen Stand gelaufen sind. */
let health = {};
const ago = time => { const m = Math.round((Date.now() - time) / 60_000); return m < 1 ? 'gerade eben' : m < 60 ? `vor ${m} min` : m < 1440 ? `vor ${Math.round(m / 60)} h` : new Date(time).toLocaleDateString('de-CH'); };
function light(p) {
  if (state.tasks.some(t => t.project === p.id && t.kind === 'check' && t.status === 'laeuft')) return ['run', 'Tests laufen'];
  if (!p.test) return ['none', 'Kein Testbefehl']; if (!p.health) return ['none', 'Noch nicht getestet'];
  if (health[p.id]?.commit && health[p.id].commit !== p.health.commit) return ['old', `Geändert seit dem letzten Test, ${ago(p.health.at)}`];
  return p.health.ok ? ['ok', `Tests grün, ${ago(p.health.at)}`] : ['bad', `Tests rot, ${ago(p.health.at)}`];
}
async function loadHealth() { try { const {projects} = await api('GET', 'health'); health = Object.fromEntries(projects.map(p => [p.id, p])); renderProjects(); if (!$('#auswertung').hidden) dash?.renderProjects(); dash?.renderTv(); } catch { /* die Ampel zeigt dann den letzten Test */ } }
const testProject = id => api('POST', 'tasks', {project: id, kind: 'check'});
$('#test-all').onclick = act(async () => { const list = state.projects.filter(p => p.test); if (!list.length) throw new Error('Noch kein Projekt mit Testbefehl'); for (const p of list) await testProject(p.id).catch(error => toast(`${p.name}: ${error.message}`)); });
let healthKey = '';
function renderProjects() {
  if (chosen && !state.projects.some(p => p.id === chosen)) { chosen = null; $('#project').replaceChildren(); }
  $('#test-all').hidden = !state.projects.length; const key = state.projects.map(p => p.health?.at).join(); if (key !== healthKey) { healthKey = key; if (!$('#projekte').hidden) loadHealth(); }
  keepFocus($('#projects'), state.projects.length ? state.projects.map(p => { const [tone, text] = light(p), open = state.tasks.filter(t => t.project === p.id && ['wartet', 'laeuft', 'pausiert', 'limit', 'freigabe'].includes(t.status)).length; return h('li', {}, h('button', {'data-key': p.id, 'aria-pressed': String(p.id === chosen), onclick: () => showProject(p.id)}, h('strong', {className: 'named'}, badge(h, p), p.name), h('span', {className: 'lamp', 'data-t': tone}, text), h('span', {className: 'tag'}, open ? `${open} ${open === 1 ? 'offener Auftrag' : 'offene Aufträge'}` : 'Nichts offen'))); }) : [h('li', {className: 'hint'}, 'Noch kein Projekt eingetragen.')]);
  if (chosen) { const [tone, text] = light(state.projects.find(p => p.id === chosen)), lamp = $('#project .lamp'); if (lamp) { lamp.dataset.t = tone; lamp.textContent = text; } renderPlans(); }
}
const DAYS = [[1, 'Mo'], [2, 'Di'], [3, 'Mi'], [4, 'Do'], [5, 'Fr'], [6, 'Sa'], [0, 'So']];
const dayText = days => days.length === 7 ? 'Jeden Tag' : days.length === 5 && ![0, 6].some(d => days.includes(d)) ? 'Montag bis Freitag' : DAYS.filter(([d]) => days.includes(d)).map(([, name]) => name).join(', ');
function renderPlans() {
  const box = $('#plans'); if (!box) return; const list = state.schedules.filter(x => x.project === chosen);
  keepFocus(box, list.length ? list.map(x => h('li', {}, h('div', {}, h('strong', {}, x.text.split('\n')[0]), h('p', {className: 'hint'}, `${dayText(x.days)} um ${x.time}, ${boot.kinds[x.kind].label}`)), h('button', {'data-key': x.id, onclick: act(async () => { if (await confirmed('Diesen wiederkehrenden Auftrag entfernen?', 'Entfernen')) await api('DELETE', `schedules/${x.id}`); })}, 'Entfernen'))) : [h('li', {className: 'hint'}, 'Noch keine. Zum Beispiel jeden Montag die Sicherheit prüfen.')]);
}
/** Die Stadt lädt erst, wenn man sie aufklappt. */
function cityBlock(id, block) { let city = null; return block('Code-Stadt', 'Dein Projekt in 3D. Mit der Zeitreise siehst du, wie es gewachsen ist.', h('details', {className: 'city-fold', ontoggle: act(async e => { if (e?.open && !city) { city = createCity({h, api, act, openFile}, id); e.append(city.box); await city.open(); } })}, h('summary', {}, 'Stadt ansehen'))); }
const TINTS = ['Grau', 'Rot', 'Orange', 'Gelb', 'Grün', 'Türkis', 'Blau', 'Violett', 'Pink'];
async function showProject(id) {
  chosen = id; renderProjects(); const p = state.projects.find(x => x.id === id), git = h('p', {className: 'hint'}, 'Git wird gelesen'), files = h('div', {className: 'files'}), [tone, text] = light(p);
  const field = (name, label, placeholder) => h('label', {}, label, h('input', {name, value: p[name] ?? '', placeholder, spellcheck: false, autocomplete: 'off'})), block = (title, note, ...rest) => h('section', {className: 'stack block'}, h('div', {}, h('h3', {}, title), note && h('p', {className: 'hint'}, note)), ...rest);
  $('#project').replaceChildren(h('div', {}, h('h2', {className: 'named'}, badge(h, p), p.name), h('p', {className: 'path'}, p.path), git, h('div', {className: 'row lamp-row'}, h('span', {className: 'lamp', 'data-t': tone}, text), h('button', {onclick: act(() => testProject(id))}, 'Jetzt testen'), p.speed?.length > 0 && h('span', {className: 'hint'}, `Lädt in ${(p.speed.at(-1).ms / 1000).toFixed(1).replace('.', ',')} s`), p.health?.ok === false && p.test && h('button', {onclick: act(async () => { const x = await api('POST', 'tasks', {project: id, kind: 'bisect'}); toast('Sucht den Commit, seit dem die Tests rot sind'); showTask(x.id); })}, 'Seit wann rot?'))),
    h('form', {className: 'stack', onsubmit: act(async f => { const {recht, ...rest} = Object.fromEntries(new FormData(f)), on = [...f.querySelectorAll('[name=recht]')]; await api('PUT', `projects/${id}`, {...rest, keepDocs: f.elements.keepDocs.checked ? 'an' : '', two: f.elements.two.checked ? 'an' : '', pages: f.elements.pages.checked ? '' : 'aus', ...(f.elements.wsl ? {wsl: f.elements.wsl.checked ? 'an' : ''} : {}), ...(on.some(x => x.checked !== (p.rights?.[x.value] !== false)) ? {rights: Object.fromEntries(on.map(x => [x.value, x.checked]))} : {})}); toast('Projekt gespeichert'); })},
      block('Zeichen und Farbe', 'So erkennst du das Projekt überall sofort.', h('div', {className: 'signs'}, h('label', {}, 'Zeichen', h('input', {name: 'sign', value: p.sign ?? '', placeholder: p.name.slice(0, 1).toUpperCase(), maxLength: 16, autocomplete: 'off'})), h('fieldset', {className: 'plain-set'}, h('legend', {}, 'Farbe'), h('div', {className: 'tints'}, ['', '1', '2', '3', '4', '5', '6', '7', '8'].map((c, i) => h('label', {}, h('input', {type: 'radio', name: 'tint', value: c, checked: (p.tint ?? '') === c, 'aria-label': TINTS[i]}), h('span', {className: 'badge', 'data-c': c || null, title: TINTS[i]}))))))),
      block('Gedächtnis', 'Diese Regeln bekommt jeder Agent bei jedem Auftrag in diesem Projekt.', h('textarea', {name: 'rules', rows: 4, maxLength: 6000, 'aria-label': 'Regeln für dieses Projekt', placeholder: '- Rot bleibt unsere Hauptfarbe\n- Texte immer auf Deutsch\n- Den Ordner Legacy nie ändern', value: p.rules ?? ''})),
      boot.settings.notes && block('Notizen aus Redion', 'Diese Seiten und Tabellen bekommt die KI bei jedem Auftrag in diesem Projekt als Wissen dazu.', notePicker({h, api, toast}, p.notePages = [...p.notePages ?? []], {most: 12, onchange: () => api('PUT', `projects/${id}`, {notePages: p.notePages}).catch(error => toast(error.message))})),
      block('Rechte', 'Was KIs in diesem Projekt dürfen. Lesen dürfen sie immer.', ...Object.entries(boot.rights).map(([k, label]) => h('label', {className: 'check'}, h('input', {type: 'checkbox', name: 'recht', value: k, checked: p.rights?.[k] !== false}), h('span', {}, label)))),
      block('Tests', null, field('test', 'Testbefehl', 'npm test'), field('setup', 'Vor dem Start ausführen', 'npm ci'), field('testSome', 'Nur betroffene Tests, freiwillig', 'npx vitest run {dateien}'), h('p', {className: 'hint'}, 'Zuerst laufen die Tests, welche die Änderung betreffen, danach alle. Bei node, Vitest, Jest und pytest geht das ohne Eintrag.')),
      block('Bilder', 'Für iPhone-Apps reicht das Schema: RED Loop baut die App und fotografiert sie auf jedem Gerät. Ein eigener Befehl hat Vorrang.', field('iosScheme', 'Xcode-Schema', 'RedFit'), field('iosDevices', 'Geräte, mit Komma getrennt', 'iPhone 16, iPhone SE (3rd generation)'), field('shot', 'Eigener Befehl', 'node foto.mjs "$RED_LOOP_SHOT"')),
      block('Web-App durchklicken', 'So startet RED Loop die App zum Prüfen. Die Adresse muss auf diesem Rechner liegen. Ohne Befehl nimmt es die index.html im Projekt.', field('serve', 'Startbefehl', 'npm run dev -- --port $PORT'), field('serveUrl', 'Adresse', 'http://localhost:$PORT/'), h('label', {className: 'check'}, h('input', {type: 'checkbox', name: 'pages', value: 'ja', checked: p.pages !== 'aus'}), h('span', {}, 'Mit Startbefehl: jede Seite vor und nach der Arbeit fotografieren'))),
      block('Programm für Windows oder Mac', 'Damit drückt «Durchklicken» auch die Knöpfe eines normalen Programms. Es zählt nur, wenn oben kein Startbefehl steht.', field('deskBuild', 'Bauen, freiwillig', 'npm run build'), field('desk', 'Programm im Projekt', boot.settings.win ? 'dist/MeineApp.exe' : 'build/MeineApp.app'), boot.settings.win && h('label', {className: 'check'}, h('input', {type: 'checkbox', name: 'wsl', value: 'an', checked: p.wsl === 'an'}), h('span', {}, 'Befehle dieses Projekts unter Linux (WSL) ausführen'))),
      block('Live-Seite', 'Die veröffentlichte Adresse. RED Loop schaut alle fünf Minuten nach und meldet sich, wenn sie zweimal nacheinander nicht geht.', field('liveUrl', 'Adresse', 'https://beispiel.ch'), field('liveText', 'Dieser Text muss dort stehen, freiwillig', 'Willkommen')),
      block('App Store', 'Für Bewertungen, Abstürze und den Knopf auf der Webseite. Die Nummer steht in der Adresse der App nach «id».', field('storeId', 'Nummer oder Adresse der App', '1234567890')),
      block('TestFlight', 'Mit Xcode-Schema geht es ohne Befehl. Hochgeladen wird nur, was du freigegeben hast, und nur auf Knopfdruck.', field('release', 'Eigener Befehl', 'fastlane beta')),
      block('Schutz und Aufbau', 'Ändert ein Auftrag heikle Dateien, prüft ein zweiter Anbieter mit. Anmeldung, Zahlung, Schlüssel und Datenbank gehören von selbst dazu.', field('touchy', 'Weitere heikle Dateien oder Ordner, mit Komma getrennt', 'src/abo, preise.json'), h('label', {}, 'Aufbau-Regeln, eine pro Zeile. Links darf rechts nicht benutzen.', h('textarea', {name: 'layers', rows: 3, maxLength: 6000, spellcheck: false, placeholder: 'ui -> datenbank\nkern -> ui', value: p.layers ?? ''})), field('weekHours', 'Höchstens so viele KI-Stunden pro Woche', 'Leer: ohne Grenze'), h('label', {className: 'check'}, h('input', {type: 'checkbox', name: 'keepDocs', value: 'ja', checked: Boolean(p.keepDocs)}), h('span', {}, 'Anleitung bei jeder Änderung nachführen')), h('label', {className: 'check'}, h('input', {type: 'checkbox', name: 'two', value: 'ja', checked: p.two === 'an'}), h('span', {}, 'Freigabe nur, wenn zwei Geräte zustimmen'))),
      block('Datenbank', 'Mit «Datenbank-Umbau proben» läuft der Umbau zweimal an einer Kopie. Deine echten Daten werden nur gelesen.', field('db', 'SQLite-Datei', 'daten/app.sqlite'), field('migrate', 'Befehl für den Umbau', 'node umbau.mjs "$RED_LOOP_DB"'), h('div', {className: 'row'}, h('button', {type: 'button', onclick: act(async () => { const t = await api('POST', 'tasks', {project: id, kind: 'dbtest'}); toast('Auftrag angelegt'); showTask(t.id); })}, 'Umbau proben'))),
      block('Herstellen und aktualisieren', 'Der erste Befehl stellt Videos oder andere Dateien her und legt sie in $RED_LOOP_OUT. Der zweite aktualisiert Pakete, bei Node geht es ohne.', field('make', 'Herstellungs-Befehl', 'python render.py --out "$RED_LOOP_OUT"'), field('update', 'Befehl für Updates', 'npm update')),
      h('div', {className: 'row'}, h('button', {className: 'primary'}, 'Speichern'), h('button', {type: 'button', onclick: act(async () => { const {added} = await api('POST', `projects/${id}/issues`, {}); toast(added === 1 ? '1 Issue übernommen' : added ? `${added} Issues übernommen` : 'Keine neuen Issues mit dem Label «red-loop»'); })}, 'GitHub-Issues laden'),
        h('button', {type: 'button', onclick: act(async () => { if (await confirmed(`${p.name} aus RED Loop entfernen? Der Ordner auf dem Rechner bleibt unverändert.`, 'Entfernen')) await api('DELETE', `projects/${id}`); })}, 'Entfernen'))),
    qualityBlock({h, api, act, toast, openFile, showTask, ago}, id, block), probeBlock({h, api, act, toast, asked, confirmed, showTask, ago}, id, block, p), forgeBlock({h, api, act, toast, confirmed, showTask, ago}, id, block), cityBlock(id, block), searchBlock(id, block), knowBlock(p, block), crashBlock(id, block),
    block('Wiederkehrende Aufträge', null, h('ul', {id: 'plans', className: 'plain'}),
      h('details', {}, h('summary', {}, 'Neuer Zeitplan'), h('form', {className: 'stack', onsubmit: act(async f => { await api('POST', 'schedules', {project: id, text: f.text.value, kind: f.kind.value, time: f.time.value, days: [...f.querySelectorAll('[name=day]:checked')].map(x => Number(x.value))}); f.reset(); toast('Zeitplan gespeichert'); })},
        h('label', {}, 'Art', h('select', {name: 'kind', onchange: e => { e.target.form.text.required = !NOTEXT.includes(e.target.value); }}, Object.entries(boot.kinds).filter(([, v]) => !v.hidden).map(([k, v]) => h('option', {value: k, selected: k === 'research'}, v.label)))),
        h('label', {}, 'Auftrag', h('textarea', {name: 'text', rows: 2, required: true, maxLength: 5000, placeholder: 'Suche Sicherheitsrisiken und nenne Datei, Zeile und Lösung.'})),
        h('fieldset', {className: 'days'}, h('legend', {}, 'Tage'), DAYS.map(([d, name]) => h('label', {className: 'check'}, h('input', {type: 'checkbox', name: 'day', value: String(d), checked: d === 1}), h('span', {}, name)))),
        h('label', {}, 'Zeit', h('input', {type: 'time', name: 'time', required: true, value: '08:00'})), h('div', {className: 'row'}, h('button', {}, 'Zeitplan speichern'))))), files);
  renderPlans(); browse(id, '', files);
  const s = await api('GET', `projects/${id}/status`).catch(e => ({error: e.message}));
  git.replaceChildren(s.error ?? `${s.branch}, ${s.changed ? `${s.changed} ${s.changed === 1 ? 'offene Änderung' : 'offene Änderungen'}` : 'keine offenen Änderungen'}${s.ahead ? `, ${s.ahead} nicht gepusht` : ''}${s.behind ? `, ${s.behind} neu auf GitHub` : ''}. `, s.github ? h('a', {href: s.github, target: '_blank', rel: 'noreferrer'}, 'Auf GitHub öffnen') : '');
}
/** Suche im Code, auf Deutsch gefragt. */
function searchBlock(id, block) {
  const list = h('ul', {className: 'plain code-hits'}), note = h('p', {className: 'hint', role: 'status'});
  return block('Im Code suchen', 'Frag in normalen Worten, zum Beispiel «Wo wird die Anmeldung geprüft?».', h('form', {className: 'stack', onsubmit: act(async f => { note.textContent = 'Sucht'; const r = await api('GET', `projects/${id}/search?q=${encodeURIComponent(f.q.value)}`).catch(e => { note.textContent = ''; throw e; }); list.replaceChildren(...r.hits.map(x => h('li', {}, h('button', {type: 'button', className: 'path', onclick: () => openFile(id, x.file)}, `${x.file}, Zeile ${x.line}`), h('pre', {tabIndex: 0}, x.text)))); note.textContent = `${r.hits.length ? '' : 'Nichts gefunden. '}${r.deep ? 'Nach Wörtern und Bedeutung gesucht.' : r.model ? 'Nach Wörtern gesucht. Die Suche nach Bedeutung wird im Hintergrund vorbereitet.' : 'Nach Wörtern gesucht. Für die Suche nach Bedeutung lade in Ollama das Modell nomic-embed-text.'}`; })}, h('div', {className: 'row search-row'}, h('input', {name: 'q', type: 'search', required: true, maxLength: 500, 'aria-label': 'Im Code suchen', placeholder: 'Wo wird gespeichert?'}), h('button', {}, 'Suchen'))), note, list);
}
/** Was die KIs über das Projekt wissen und was du ihnen zurückgemeldet hast. */
function knowBlock(p, block) {
  const id = p.id, text = h('textarea', {rows: 7, maxLength: 14000, value: p.knowledge ?? '', 'aria-label': 'Wissen über dieses Projekt'}), learn = act(async () => { await api('POST', 'tasks', {project: id, kind: 'learn'}); toast('Eine KI liest das Projekt. Das Ergebnis steht danach hier'); });
  return h('div', {className: 'stack'}, block('Wissen', p.learnt ? `Gelernt ${ago(p.learnt.at)}. Es geht bei jedem Auftrag mit und erspart den KIs das Suchen.` : 'Eine KI liest das Projekt einmal gründlich. Danach kennt jede KI den Aufbau, ohne jedes Mal neu zu suchen.', ...(p.knowledge ? [h('details', {}, h('summary', {}, 'Ansehen und ändern'), h('div', {className: 'stack'}, text, h('div', {className: 'row'}, h('button', {onclick: act(async () => { await api('PUT', `projects/${id}`, {knowledge: text.value}); toast('Gespeichert'); })}, 'Speichern'))))] : []), h('div', {className: 'row'}, h('button', {onclick: learn}, p.knowledge ? 'Neu lernen' : 'Projekt kennenlernen'))),
    block('Dein Stil', p.style ? `Gelernt ${ago(p.style.at)} aus deinen eigenen Änderungen. KIs schreiben danach.` : 'Eine KI liest deine eigenen Änderungen und merkt sich, wie du schreibst.', ...(p.style ? [h('details', {}, h('summary', {}, 'Ansehen'), rich(p.style.text))] : []), h('div', {className: 'row'}, h('button', {onclick: act(async () => { await api('POST', 'tasks', {project: id, kind: 'style'}); toast('Eine KI liest deine Änderungen. Das Ergebnis steht danach hier'); })}, p.style ? 'Neu lernen' : 'Stil lernen'), p.style && h('button', {onclick: act(async () => { await api('PUT', `projects/${id}`, {style: ''}); toast('Vergessen'); })}, 'Vergessen'))),
    block('Rückmeldungen', 'Aus deinen Änderungswünschen und Absagen lernen die KIs. Die letzten zehn gehen bei jedem Auftrag mit.', p.lessons?.length ? h('ul', {className: 'plain lessons'}, [...p.lessons].reverse().slice(0, 30).map(l => h('li', {}, h('div', {}, h('p', {}, l.text), h('p', {className: 'hint'}, `${l.title}, ${ago(l.at)}`)), h('div', {className: 'row'}, h('button', {onclick: act(async () => { await api('POST', `projects/${id}/lesson`, {id: l.id, keep: true}); toast('Gilt jetzt als feste Regel'); showProject(id); })}, 'Als Regel'), h('button', {onclick: act(async () => { await api('POST', `projects/${id}/lesson`, {id: l.id}); showProject(id); })}, 'Vergessen'))))) : h('p', {className: 'hint'}, 'Noch keine.')));
}
/** Absturzberichte: vom Mac gesucht oder als Datei gewählt, mit einem Klick ein Auftrag. */
function crashBlock(id, block) {
  const list = h('ul', {className: 'plain'}), send = async body => { const x = await api('POST', `projects/${id}/crashes`, body); toast('Auftrag angelegt'); showTask(x.id); }, file = h('input', {type: 'file', accept: '.ips,.crash,.txt', hidden: true, onchange: act(async () => { const f = file.files[0]; file.value = ''; if (f) { if (f.size > 5_000_000) throw new Error('Die Datei ist zu gross'); await send({text: await f.text()}); } })});
  return block('Abstürze', 'Aus einem Absturzbericht von Apple wird ein Auftrag mit Grund und genauer Stelle.', h('div', {className: 'row'}, boot.settings.mac && h('button', {onclick: act(async () => { const {list: found} = await api('GET', `projects/${id}/crashes`); list.replaceChildren(...(found.length ? found.map(c => h('li', {}, h('div', {}, h('strong', {}, c.reason.split(',')[0] || 'Absturz'), h('p', {className: 'hint'}, `${c.app} ${c.version}, ${ago(c.at)}`)), h('button', {onclick: act(() => send({crash: c}))}, 'Beheben lassen'))) : [h('li', {className: 'hint'}, 'Keine Berichte der letzten 30 Tage auf diesem Rechner.')])); })}, 'Auf diesem Mac suchen'), h('button', {onclick: () => file.click()}, 'Bericht wählen'), file), list);
}
async function browse(id, path, box) {
  try {
    const data = await api('GET', `projects/${id}/files?path=${encodeURIComponent(path)}`), parts = path.split('/').filter(Boolean);
    const crumbs = h('div', {className: 'crumbs'}, h('button', {onclick: () => browse(id, '', box)}, 'Dateien'), parts.flatMap((part, i) => ['/', h('button', {onclick: () => browse(id, parts.slice(0, i + 1).join('/'), box)}, part)]));
    const body = data.type === 'dir' ? h('ul', {}, data.entries.length ? data.entries.map(e => h('li', {}, h('button', {'data-dir': e.dir ? '' : null, onclick: () => browse(id, [...parts, e.name].join('/'), box)}, e.dir ? `${e.name}/` : e.name))) : h('li', {className: 'hint'}, 'Leerer Ordner')) : h('pre', {tabIndex: 0}, data.type === 'binary' ? 'Diese Datei ist kein Text.' : data.text + (data.cut ? '\n[gekürzt]' : ''));
    box.replaceChildren(crumbs, body);
  } catch (error) { toast(error.message); }
}

/** Teilt den Diff nach Dateien, mit Zahl der neuen und entfernten Zeilen. */
function splitDiff(text) {
  return text.split(/^(?=diff --git )/m).filter(Boolean).map(part => {
    const lines = part.replace(/\n$/, '').split('\n'), first = lines.findIndex(l => l.startsWith('@@')), body = first < 0 ? [] : lines.slice(first), head = first < 0 ? lines : lines.slice(0, first), named = p => head.find(l => l.startsWith(p))?.slice(6);
    return {path: named('+++ b/') ?? named('--- a/') ?? lines[0].replace(/^diff --git a\/(.+) b\/.+$/, '$1'), kind: head.some(l => l.startsWith('new file')) ? 'neu' : head.some(l => l.startsWith('deleted file')) ? 'gelöscht' : head.some(l => l.startsWith('rename')) ? 'umbenannt' : '', plus: body.filter(l => l[0] === '+').length, minus: body.filter(l => l[0] === '-').length, body};
  });
}
/** Kommentare zu Zeilen bleiben hier, bis sie zusammen als Änderungswunsch gesendet werden. */
const comments = new Map();
function diffView(files, notes, redraw) {
  const note = (path, n, code, row) => {
    if (row.nextSibling?.matches?.('.say-line')) return row.nextSibling.querySelector('textarea').focus();
    const box = h('form', {className: 'say-line', onsubmit: e => { e.preventDefault(); const text = e.target.text.value.trim(); if (text) { notes.push({path, n, code, text}); redraw(); } }}, h('textarea', {name: 'text', rows: 2, required: true, maxLength: 1000, 'aria-label': `Kommentar zu Zeile ${n}`, placeholder: 'Was soll hier anders sein?'}), h('div', {className: 'row'}, h('button', {className: 'primary'}, 'Merken'), h('button', {type: 'button', onclick: () => box.remove()}, 'Abbrechen')));
    row.after(box); box.text.focus();
  };
  return h('div', {className: 'diffs'}, files.map((f, i) => {
    let left = 0, right = 0;
    const rows = f.body.flatMap(l => {
      const at = l.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)/); if (at) { [left, right] = [+at[1], +at[2]]; return h('div', {className: 'hunk'}, h('span', {}), h('code', {}, l)); }
      if (l[0] === '\\') return h('div', {className: 'hunk'}, h('span', {}), h('code', {}, 'Kein Zeilenumbruch am Dateiende'));
      const kind = l[0] === '+' ? 'add' : l[0] === '-' ? 'del' : '', n = kind === 'del' ? left++ : (kind || left++, right++), row = h('div', {className: kind}, notes ? h('button', {tabIndex: -1, 'aria-label': `Zeile ${n} kommentieren`, title: 'Kommentieren', onclick: () => note(f.path, n, l, row)}, String(n)) : h('span', {}, String(n)), h('code', {}, l || ' '));
      return [row, ...(notes ?? []).filter(x => x.path === f.path && x.n === n && x.code === l).map(x => h('div', {className: 'said'}, h('p', {}, x.text), h('button', {'aria-label': 'Kommentar entfernen', onclick: () => { notes.splice(notes.indexOf(x), 1); redraw(); }}, '×')))];
    });
    return h('details', {open: i < 6}, h('summary', {}, h('span', {className: 'path'}, f.path), f.kind && h('em', {}, f.kind), h('span', {className: 'count'}, h('b', {className: 'add'}, `+${f.plus}`), h('b', {className: 'del'}, `−${f.minus}`))), h('div', {className: 'code', tabIndex: 0}, rows.length ? h('div', {}, rows) : h('p', {className: 'hint'}, 'Keine Textänderung, zum Beispiel ein Bild.')));
  }));
}
/** Vorher und nachher nebeneinander, pro Gerät. */
function shotsView(t) {
  const {vorher, nachher, anders} = t.shots, names = [...new Set([...vorher, ...nachher])]; if (!nachher.length) return null;
  const one = (when, list, name, title) => { const n = list.indexOf(name); return n >= 0 && h('figure', {}, title && h('figcaption', {}, title), h('a', {href: `/api/tasks/${t.id}/shot?when=${when}&n=${n}&v=${t.updated}`, target: '_blank', rel: 'noreferrer', 'aria-label': `${[title, name].filter(Boolean).join(', ') || 'Bild'} gross ansehen`}, h('img', {className: 'shot', src: `/api/tasks/${t.id}/shot?when=${when}&n=${n}&v=${t.updated}`, alt: [title, name].filter(Boolean).join(', ') || 'Bild'}))); };
  const changed = name => { const n = (anders ?? []).findIndex(d => d.name === name), d = anders?.[n]; if (!d) return null; const share = d.share * 100, text = !d.share ? 'Nichts sichtbar anders' : `${share < .1 ? 'Unter 0,1' : share.toFixed(share < 10 ? 1 : 0).replace('.', ',')} % anders, ${d.places} ${d.places === 1 ? 'Stelle' : 'Stellen'}`, src = `/api/tasks/${t.id}/shot?when=anders&n=${n}&v=${t.updated}`; return h('figure', {}, h('figcaption', {}, text), d.share > 0 && h('a', {href: src, target: '_blank', rel: 'noreferrer', 'aria-label': 'Unterschied gross ansehen'}, h('img', {className: 'shot', src, alt: 'Unterschied, geänderte Stellen sind rot umrahmt'}))); };
  return h('section', {}, h('h2', {}, vorher.length ? 'Vorher und nachher' : nachher.length > 1 ? 'Bilder' : 'Bild'), names.map(name => h('div', {}, name && h('h3', {}, name), vorher.includes(name) && nachher.includes(name) ? [wipe({h}, `/api/tasks/${t.id}/shot?when=vorher&n=${vorher.indexOf(name)}&v=${t.updated}`, `/api/tasks/${t.id}/shot?when=nachher&n=${nachher.indexOf(name)}&v=${t.updated}`, name), h('details', {}, h('summary', {}, 'Nebeneinander und Unterschied'), h('div', {className: 'pair'}, one('vorher', vorher, name, 'Vorher'), one('nachher', nachher, name, 'Nachher'), changed(name)))] : h('div', {className: 'pair'}, one('vorher', vorher, name, 'Vorher'), one('nachher', nachher, name, vorher.length ? 'Nachher' : ''), changed(name)))));
}
const took = ms => ms < 1000 ? 'unter 1 s' : ms < 60_000 ? `${Math.round(ms / 1000)} s` : ms >= 3_600_000 ? `${Math.floor(ms / 3_600_000)} h ${Math.floor(ms % 3_600_000 / 60_000)} min` : `${Math.floor(ms / 60_000)} min ${Math.round(ms % 60_000 / 1000)} s`;
const RESULT = {ok: 'Erledigt', uebersprungen: 'Übersprungen', rot: 'Tests rot', fehler: 'Fehler', limit: 'Limit', gestoppt: 'Gestoppt'};
/** Zeigt fett und Code aus KI-Texten richtig an. Alles andere bleibt Text. */
const rich = text => h('p', {className: 'text'}, text.replace(/^( *)[-*] +/gm, '$1• ').replace(/^#{1,6} +(.+)$/gm, '**$1**').split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/).map(x => /^\*\*.+\*\*$/.test(x) ? h('strong', {}, x.slice(2, -2).replaceAll('`', '')) : /^`.+`$/.test(x) ? h('code', {}, x.slice(1, -1)) : x));
const JOB = {offen: 'Wird geschrieben', entwurf: 'Wartet auf die Kontrolle', gut: 'Geprüft', drin: 'Übernommen', chef: 'Macht Claude oder Codex fertig'}, CHANGES = ['build', 'design', 'local', 'video', 'update', 'cover', 'translate', 'copy'];
let tab = null, chat, daily, away;
async function showTask(id, refresh = false, want = null) {
  const known = state.tasks.find(t => t.id === id); if (known) detailKey = `${known.status}${known.updated}`;
  openTask = id; let t; if (!refresh) opening++; try { t = await api('GET', `tasks/${id}`); } catch (error) { openTask = null; return toast(error.message); } finally { if (!refresh) opening--; }
  if (openTask !== id) return;
  const box = $('#detail'), draft = refresh ? box.querySelector('#wish')?.value : '', twins = t.group ? state.tasks.filter(x => x.group === t.group && x.id !== id) : [], live = {...t, ...known}, go = (path, body = {}) => act(() => api('POST', `tasks/${id}/${path}`, body)), files = splitDiff(t.diff), history = t.history ?? [];
  if (t.status === 'freigabe' && !comments.has(id)) comments.set(id, []); const notes = t.status === 'freigabe' && !t.proposal ? comments.get(id) : null;
  const reports = [['Plan', t.out.plan], ['Vorschlag', t.out.opinion], ['Gegenrede', t.out.counter], ['RED UI', t.out.uicheck], ['Gestaltung', t.out.design], ['Analyse', t.out.analyse], ['Codeprüfung', t.out.review], ...Object.entries(boot.roles).filter(([, r]) => r.own).map(([k, r]) => [r.label, t.out[k]]), ['Testausgabe', t.out.test]].filter(([, text]) => text), sum = key => files.reduce((n, f) => n + f[key], 0);
  const facts = [['Projekt', projectName(t.project)], ['Von', t.from?.name], ['Lösung von', t.variant], ['KI-Regeln', state.projects.find(p => p.id === t.project)?.rules ? 'Mit Gedächtnis' : null], ['Tests', ['research', 'goal', 'debate', 'learn', 'walk', 'image', 'store', 'release', 'style', 'bisect', 'paint', 'clip', 'site', 'news', 'reviews', 'crashes', 'measure', 'dbtest', 'leak', 'tough', 'links', 'record', 'flows', 'issues', 'deck', 'social', 'subs', 'voice', 'press', 'logo', 'letter', 'guide', 'help', 'replies', 'extra'].includes(t.kind) ? null : t.testLine], ['Änderungen', files.length ? `${files.length} ${files.length === 1 ? 'Datei' : 'Dateien'}, +${sum('plus')} −${sum('minus')}` : null], ['Skills', t.skills?.map(s => s.name).join(', ')], ['Apps', t.apps?.map(a => state.apps.find(x => x.id === a)?.name).filter(Boolean).join(', ')], ['Arbeitszeit', history.length ? took(history.reduce((n, x) => n + x.ms, 0)) : null]].filter(([, v]) => v);
  const arrange = body => api('POST', `tasks/${id}/arrange`, body);
  const views = {
    Frage: t.status === 'frage' && (() => t.asks === 'quelle' ? [h('p', {className: 'question'}, t.questions[0]), h('details', {open: true}, h('summary', {}, 'Der ganze Text'), h('pre', {}, t.text)), h('div', {className: 'row'}, h('button', {onclick: act(async () => { await api('POST', `tasks/${id}/answer`, {text: 'Nein'}); box.close(); })}, 'Nicht ausführen'), h('button', {onclick: act(async () => { await api('POST', `tasks/${id}/answer`, {text: 'Ja'}); box.close(); })}, 'Ausführen'))] : t.asks === 'ja' ? [h('p', {className: 'question'}, h('strong', {}, t.questions[0])), t.shown && h('section', {}, h('h2', {}, 'Das kam davor heraus'), rich(t.shown)), h('form', {className: 'stack', onsubmit: act(async f => { await api('POST', `tasks/${id}/answer`, {text: `Ja${f.text.value.trim() ? `, ${f.text.value.trim()}` : ''}`}); box.close(); })}, h('label', {}, 'Etwas dazu sagen, freiwillig', h('textarea', {id: 'wish', name: 'text', rows: 2, maxLength: 4000, value: draft ?? ''})), h('div', {className: 'row'}, h('button', {className: 'primary'}, 'Ja, weiter'), h('button', {type: 'button', onclick: act(async () => { await api('POST', `tasks/${id}/answer`, {text: `Nein${$('#wish').value.trim() ? `, ${$('#wish').value.trim()}` : ''}`}); box.close(); })}, 'Nein, hier aufhören')))] : t.asks === 'pakete' ? [h('p', {className: 'hint'}, 'Der Code braucht etwas Neues aus dem Internet. RED Loop hat noch nichts davon installiert.'), h('ul', {className: 'asks'}, t.questions.map(q => h('li', {}, q))), h('p', {className: 'hint'}, 'Im Zweifel ablehnen. Dann löst die KI die Aufgabe ohne.'), h('div', {className: 'row'}, h('button', {className: 'primary', onclick: act(async () => { await api('POST', `tasks/${id}/answer`, {text: 'nein'}); box.close(); })}, 'Ablehnen'), h('button', {onclick: act(async () => { await api('POST', `tasks/${id}/answer`, {text: 'ja'}); box.close(); })}, 'Trotzdem erlauben'))] : [h('p', {className: 'hint'}, 'Bevor es losgeht, will der Planer etwas wissen. Danach läuft der Auftrag von selbst weiter.'), h('ol', {className: 'asks'}, t.questions.map(q => h('li', {}, q))), h('form', {className: 'stack', onsubmit: act(async f => { await api('POST', `tasks/${id}/answer`, {text: f.text.value}); box.close(); })}, h('label', {}, 'Deine Antwort', h('textarea', {id: 'wish', name: 'text', rows: 3, required: true, maxLength: 5000, value: draft ?? ''})), h('div', {className: 'row'}, h('button', {className: 'primary'}, 'Antworten'), h('button', {type: 'button', onclick: act(async () => { await api('POST', `tasks/${id}/answer`, {text: ''}); box.close(); })}, 'Entscheide selbst')))]),
    Vorschlag: t.proposal && t.status === 'freigabe' && (() => [h('p', {className: 'hint'}, 'Prüfe die Teile, ändere den Text oder nimm Häkchen weg. Danach laufen sie der Reihe nach, jeder baut auf dem vorherigen auf. Jeder Teil wartet am Schluss auf deine Freigabe.'),
      h('ol', {id: 'parts', className: 'parts'}, t.proposal.map((x, i) => h('li', {}, h('label', {className: 'check'}, h('input', {type: 'checkbox', checked: true}), h('span', {}, `Teil ${i + 1}, ${boot.kinds[x.kind].label}`)), h('textarea', {rows: Math.min(8, x.text.split('\n').length + Math.ceil(x.text.length / 100)), maxLength: 4000, 'data-kind': x.kind, 'aria-label': `Teil ${i + 1}`, value: x.text})))), h('label', {}, 'Wann?', h('select', {id: 'pace'}, [[0, 'Gleich, einer nach dem anderen'], [1, 'Ein Teil pro Nacht'], [2, 'Zwei Teile pro Nacht'], [3, 'Drei Teile pro Nacht']].map(([v, l]) => h('option', {value: v, selected: v === (t.proposal.length > 8 ? 2 : 0)}, l))))]),
    Ergebnis: () => [
      t.error && t.status !== 'limit' && trouble(h, t),
      t.replies?.length > 0 && h('ul', {className: 'plain replies'}, t.replies.map(r => { const box = h('textarea', {rows: 4, value: r.reply, 'aria-label': `Antwort auf ${r.title || 'die Bewertung'}`, readOnly: Boolean(r.sent)}); return h('li', {className: 'stack'}, h('p', {}, h('strong', {}, `${r.stars} von 5 Sternen${r.title ? `, ${r.title}` : ''}`), h('br'), r.text), box, h('div', {className: 'row'}, r.sent ? h('span', {className: 'hint'}, 'Gesendet') : [h('button', {type: 'button', onclick: act(async () => copyText(box.value))}, 'Kopieren'), t.canReply && h('button', {type: 'button', onclick: act(async () => { if (!await confirmed('Diese Antwort öffentlich im App Store zeigen?', 'Antworten')) return; await api('POST', `tasks/${id}/reply`, {review: r.id, text: box.value}); toast('Antwort ist bei Apple'); })}, 'Im App Store antworten')])); })),
      t.recording && h('div', {className: 'question stack'}, h('p', {}, 'Das Fenster mit der App ist offen. Klick vor, was gehen muss. Mit gedrückter Alt-Taste auf einen Text klicken heisst: Das muss da stehen.'), h('div', {className: 'row'}, h('button', {className: 'primary', onclick: act(async () => { await api('POST', `tasks/${id}/recorded`, {}); toast('Aufnahme wird gespeichert'); })}, 'Aufnahme fertig'))),
      twins.length > 0 && h('div', {className: 'row twins'}, h('span', {}, 'Andere Lösungen:'), twins.map(x => h('button', {onclick: () => showTask(x.id)}, `${x.variant}, ${statusText(x)}`))),
      t.sure && ['freigabe', 'fertig'].includes(t.status) && h('p', {className: 'sure', 'data-l': t.sure.level}, h('strong', {}, `Die KI ist sich ${{hoch: 'sicher', mittel: 'ziemlich sicher', niedrig: 'unsicher'}[t.sure.level]}`), t.sure.why ? `: ${t.sure.why}` : '.'),
      t.touchy?.length > 0 && ['freigabe', 'fertig'].includes(t.status) && h('p', {}, h('strong', {}, 'Heikle Dateien: '), t.touchy.join(', '), t.steps.includes('second') ? '. Ein zweiter Prüfer hat mitgelesen.' : '.'),
      t.commit && CHANGES.includes(t.kind) && t.simple?.commit === t.commit && h('section', {className: 'simple'}, h('h2', {}, 'Einfach erklärt'), rich(t.simple.text), h('p', {className: 'hint'}, `Erklärt von ${t.simple.engine}`)),
      t.second && h('section', {className: 'simple'}, h('h2', {}, 'Zweite Meinung'), rich(t.second.text), h('p', {className: 'hint'}, `Von ${t.second.engine}`)),
      t.commit && CHANGES.includes(t.kind) && h('div', {className: 'row'}, t.simple?.commit !== t.commit && h('button', {'data-key': 'simple', onclick: act(async () => { toast('Eine KI erklärt die Änderung'); await api('POST', `tasks/${id}/explain`, {}); if (openTask === id) await showTask(id, true); })}, 'Einfach erklären'),
        !t.second && !boot.guest && h('button', {'data-key': 'second', onclick: act(async () => { toast('Eine andere KI schaut sich die Änderung an'); await api('POST', `tasks/${id}/zweite`, {}); if (openTask === id) await showTask(id, true); })}, 'Zweite Meinung holen'),
        h('button', {'data-key': 'lesson', onclick: () => news.learn(id)}, t.lesson?.commit === t.commit ? `Lektion ansehen${t.lesson.best === null ? '' : `, ${t.lesson.best} von ${t.lesson.quiz.length} richtig`}` : 'Daraus lernen')),
      t.status === 'fertig' && t.talk && !t.talk.sent && h('section', {className: 'askbox'}, h('h2', {}, 'Antworten auf GitHub'), h('p', {className: 'hint'}, 'Die Antworten stehen unten bei «Was gemacht wurde». Gesendet werden sie erst hier. Andere sehen sie dann unter deinem Namen.'), h('div', {className: 'row'}, h('button', {'data-key': 'replies', onclick: act(async () => { if (!await confirmed('Alle Antworten unter deinem Namen auf GitHub senden?', 'Senden')) return; const r = await api('POST', `tasks/${id}/replies`, {}); toast(`${r.sent} ${r.sent === 1 ? 'Antwort' : 'Antworten'} gesendet`); showTask(id, true); })}, 'Antworten senden'))),
      t.status === 'fertig' && t.sorting?.some(s => s.labels.length && !s.set) && h('div', {className: 'row'}, h('button', {'data-key': 'labels', onclick: act(async () => { const n = t.sorting.filter(s => s.labels.length && !s.set).length; if (!await confirmed(`Bei ${n} ${n === 1 ? 'Issue' : 'Issues'} die vorgeschlagenen Labels setzen? Geschlossen wird nichts.`, 'Setzen')) return; await api('POST', `tasks/${id}/labels`, {}); toast('Labels gesetzt'); showTask(id, true); })}, 'Labels setzen')),
      t.secrets?.length > 0 && t.status === 'freigabe' && h('section', {className: 'warnbox'}, h('h2', {}, 'Vermutlich steht hier ein Schlüssel oder Passwort'), h('ul', {}, t.secrets.slice(0, 8).map(s => h('li', {}, `${s.kind} in ${s.file}${s.line ? `, Zeile ${s.line}` : ''}`))), h('p', {}, 'Lass ihn entfernen und mach ihn danach beim Anbieter ungültig. Er steckt sonst im Verlauf auf GitHub.')),
      t.deleted && t.status === 'freigabe' && h('section', {className: 'warnbox'}, h('h2', {}, `Löscht ${t.deleted.n} von ${t.deleted.all} Dateien`), h('ul', {}, t.deleted.names.map(n => h('li', {className: 'path'}, n)), t.deleted.n > t.deleted.names.length && h('li', {}, `und ${t.deleted.n - t.deleted.names.length} mehr`)), h('p', {}, 'Schau unter Änderungen nach, ob das gewollt ist.')),
      t.undone && h('p', {className: 'hint'}, `Zurückgenommen ${ago(t.undone)}. Der Branch ${t.branch} liegt noch auf diesem Rechner.`), t.undoTask && h('p', {}, 'Wird zurückgenommen. ', h('button', {onclick: () => showTask(t.undoTask)}, 'Auftrag ansehen')),
      t.text !== t.title && h('section', {}, h('h2', {}, 'Auftrag'), h('p', {className: 'text'}, t.text)),
      t.notes.length > 0 && h('section', {}, h('h2', {}, 'Hinweise'), h('ul', {className: 'notes'}, t.notes.map(n => h('li', {}, n)))),
      t.images?.length > 0 && h('section', {}, h('h2', {}, 'Angehängte Bilder'), h('div', {className: 'pair'}, t.images.map(n => h('img', {className: 'shot small', src: `/api/uploads/${n}`, alt: 'Angehängtes Bild'})))),
      t.files?.length > 0 && h('section', {}, h('h2', {}, t.files.length === 1 ? 'Datei' : 'Dateien'), ...(cells => { const small = t.files.filter(f => /\.png$/i.test(f.name)).length > 1; return small ? [h('div', {className: 'made-list'}, cells.filter(c => c.querySelector('img'))), ...cells.filter(c => !c.querySelector('img'))] : cells; })(t.files.map((f, n) => { const src = `/api/tasks/${id}/file?n=${n}`, media = /\.(mp4|m4v|webm|mov)$/i.test(f.name) ? h('video', {src, controls: true, preload: 'metadata', playsInline: true, className: 'shot'}) : /\.(mp3|m4a|wav)$/i.test(f.name) ? h('audio', {src, controls: true, preload: 'metadata'}) : /\.(png|jpe?g|gif)$/i.test(f.name) ? h('img', {src, alt: f.name, className: 'shot'}) : null; return h('div', {className: 'made'}, media, h('p', {}, h('a', {href: `${src}&laden`}, `${f.name} laden`), h('span', {className: 'hint'}, ` ${f.size > 1e6 ? `${(f.size / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(f.size / 1000))} kB`}`))); }))),
      ...((shots, answer) => t.kind === 'walk' ? [answer, shots] : [shots, answer])(shotsView(t), (t.out.research || t.out.develop) && h('section', {}, h('h2', {}, t.out.research ? 'Antwort' : 'Was gemacht wurde'), rich(t.out.research ?? t.out.develop))),
      t.mail && h('div', {className: 'row'}, h('a', {className: 'button', href: `mailto:${t.mail.to.map(encodeURIComponent).join(',').replaceAll('%40', '@')}?subject=${encodeURIComponent(t.mail.subject)}&body=${encodeURIComponent(t.mail.body)}`}, 'Im Mailprogramm öffnen'), t.mail.cut && h('span', {className: 'hint'}, 'Der Text ist lang. Vollständig steht er in der Datei oben.')),
      t.link && h('p', {}, h('a', {href: t.pr ?? t.link, target: '_blank', rel: 'noreferrer'}, t.pr ? 'Pull Request auf GitHub ansehen' : 'Branch auf GitHub ansehen')),
      ['goal', 'reviews', 'crashes'].includes(t.kind) && t.status === 'fertig' && state.tasks.some(x => x.after === id) && h('p', {className: 'hint'}, 'Die Teile stehen als eigene Aufträge in der Liste.'),
      t.status === 'fertig' && !t.link && !t.undone && CHANGES.includes(t.kind) && h('p', {className: 'hint'}, `Der Branch ${t.branch} liegt im Projekt bereit.`),
      t.status === 'fertig' && t.commit && !t.undone && ['build', 'design', 'local'].includes(t.kind) && h('div', {className: 'row rate'}, h('p', {className: 'hint'}, 'War das genau richtig? Dann können andere Aufträge davon lernen.'), h('button', {'data-key': 'skill', onclick: act(async () => { toast('Eine KI schreibt den Entwurf. Das dauert etwa eine Minute'); const {text} = await api('POST', `tasks/${id}/skill`, {}); editSkill(text); })}, 'Skill daraus machen')),
      ['research', 'debate'].includes(t.kind) && t.status === 'fertig' && h('div', {className: 'row rate'}, h('p', {className: 'hint'}, t.good === undefined ? 'Hat das geholfen?' : t.good ? 'Du fandest das hilfreich.' : 'Das hat dir nicht geholfen.'), ...[[true, 'Ja'], [false, 'Nein']].map(([good, text]) => h('button', {'data-key': `gut${good}`, 'aria-pressed': String(t.good === good), onclick: act(async () => { await api('POST', `tasks/${id}/rate`, {good}); await showTask(id, true); })}, text))),
      t.status === 'freigabe' && h('form', {className: 'stack', onsubmit: act(async f => { await api('POST', `tasks/${id}/change`, {text: f.text.value, remember: f.remember?.checked}); box.close(); })}, h('label', {}, t.proposal ? 'Anders aufteilen lassen' : 'Etwas ändern lassen', h('textarea', {id: 'wish', name: 'text', rows: 2, required: true, maxLength: 5000, value: draft ?? ''})), !t.proposal && h('label', {className: 'check'}, h('input', {type: 'checkbox', name: 'remember'}), h('span', {}, 'Für dieses Projekt immer merken')), h('div', {className: 'row'}, h('button', {}, 'Änderung verlangen')))],
    Gespräch: !boot.guest && (history.length > 0 || t.status === 'laeuft') && (() => [chat.view(id)]),
    Änderungen: files.length && (() => [t.diffCut && h('p', {className: 'problem'}, 'Sehr grosse Änderung, hier nur der Anfang.'), notes && h('div', {className: 'row comment-bar'}, h('p', {className: 'hint grow'}, notes.length ? `${notes.length} ${notes.length === 1 ? 'Kommentar' : 'Kommentare'} bereit` : 'Klick auf eine Zeilennummer, um etwas dazu zu schreiben.'), notes.length > 0 && h('button', {className: 'primary', onclick: act(async () => { await api('POST', `tasks/${id}/change`, {text: notes.map(x => `${x.path}, Zeile ${x.n}: \`${x.code.slice(1).trim().slice(0, 200)}\`\n${x.text}`).join('\n\n')}); comments.delete(id); box.close(); })}, 'Kommentare senden')), diffView(files, notes, () => { const at = body.scrollTop; select('Änderungen'); body.scrollTop = at; })]),
    Entwürfe: t.jobs?.length && (() => [h('p', {className: 'hint'}, 'Die lokale KI schreibt hier hinein. Erst nach der Kontrolle kommt eine Datei ins Projekt.'), ...t.jobs.map(j => { const d = t.drafts.find(x => x.file === j.file); return h('details', {}, h('summary', {className: 'job'}, h('span', {className: 'path'}, j.file), h('em', {'data-s': j.state}, JOB[j.state])), h('p', {className: 'text'}, j.task), j.problem && h('p', {className: 'problem'}, j.problem), d?.text && h('pre', {tabIndex: 0}, d.text)); })]),
    Ordnen: t.status !== 'laeuft' && (() => [t.checklist?.length > 0 && h('section', {}, h('h2', {}, 'Checkliste'), h('p', {className: 'hint'}, 'Hak ab, was du selbst geprüft hast.'), h('ul', {className: 'plain checks'}, t.checklist.map((x, i) => h('li', {}, h('label', {className: 'check'}, h('input', {type: 'checkbox', checked: x.done, onchange: e => { x.done = e.target.checked; arrange({checklist: t.checklist}).catch(error => toast(error.message)); }}), h('span', {}, x.text)))))),
      h('form', {className: 'stack', onsubmit: act(async f => { await arrange(readFields(f, t)); toast('Gespeichert'); showTask(id, true); })}, extraFields({h, now: () => ({state})}, live), h('div', {className: 'row'}, h('button', {className: 'primary'}, 'Speichern'), t.status === 'fertig' && h('button', {type: 'button', onclick: act(async () => { await api('POST', 'tasks/archive', {ids: [id], on: !t.archived}); toast(t.archived ? 'Zurück in der Liste' : 'Liegt im Archiv'); box.close(); })}, t.archived ? 'Aus dem Archiv holen' : 'Ins Archiv'), !boot.kinds[t.kind].hidden && h('button', {type: 'button', onclick: act(() => saveAsTemplate(t))}, 'Als Vorlage speichern')))]),
    Berichte: reports.length && (() => reports.map(([title, text], i) => h('details', {open: i === 0}, h('summary', {}, title), title === 'Testausgabe' ? h('pre', {tabIndex: 0}, text) : rich(text)))),
    Verlauf: history.length && (() => [h('ol', {className: 'history'}, history.map(x => h('li', {'data-s': x.result}, h('time', {}, clock(x.at)), h('strong', {}, boot.steps[x.step]?.label ?? 'Eigene Rolle'), h('span', {}, x.engine ?? ''), h('span', {}, RESULT[x.result] ?? x.result), h('span', {}, x.result === 'uebersprungen' ? '' : took(x.ms)))))]),
  };
  const names = Object.keys(views).filter(n => views[n]); const stay = refresh && names.includes(tab) ? box.querySelector('.body')?.scrollTop : 0; if (!stay && (!refresh || !names.includes(tab))) tab = names.includes(want) ? want : t.status === 'laeuft' && names.includes('Gespräch') ? 'Gespräch' : names[0];
  const body = h('div', {className: 'body', role: 'tabpanel', tabIndex: 0, 'aria-label': tab}), tabs = h('div', {className: 'tabbar', role: 'tablist'}, names.map(n => h('button', {role: 'tab', 'data-key': n, onclick: () => select(n)}, n === 'Änderungen' ? `${n} (${files.length})` : n)));
  const select = n => { tab = n; for (const x of tabs.children) { const on = x.dataset.key === n; x.setAttribute('aria-selected', String(on)); x.tabIndex = on ? 0 : -1; } body.setAttribute('aria-label', n); body.replaceChildren(...views[n]().filter(Boolean)); body.scrollTop = 0; };
  tabs.onkeydown = e => { const step = {ArrowRight: 1, ArrowLeft: -1}[e.key]; if (!step) return; const next = names[(names.indexOf(tab) + step + names.length) % names.length]; select(next); tabs.querySelector(`[data-key="${next}"]`).focus(); };
  const focused = refresh && box.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  box.replaceChildren(
    h('div', {className: 'head'}, h('div', {}, h('span', {className: 'badge', 'data-s': t.status}, statusText(live)), h('h1', {id: 'detail-title'}, t.title)), h('button', {'data-key': 'close', onclick: () => box.close()}, 'Schliessen')),
    h('dl', {className: 'facts'}, facts.map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v)))), tabs, body,
    h('div', {className: 'row end foot'}, ...[
      t.status !== 'laeuft' && h('button', {'data-key': 'delete', onclick: act(async () => { if (t.status === 'freigabe' && !t.proposal && CHANGES.concat('undo').includes(t.kind)) { const no = await asked('Auftrag und alle seine Änderungen verwerfen? Das lässt sich nicht rückgängig machen.', 'Verwerfen', {label: 'Was hat nicht gepasst? Daraus lernen die KIs (freiwillig)', type: 'long', check: 'Als feste Regel für dieses Projekt'}); if (no) { await api('POST', `tasks/${id}/discard`, {why: no.text, remember: no.check}); box.close(); } return; } const lost = !['fertig', 'wartet'].includes(t.status) && CHANGES.includes(t.kind); if (await confirmed(lost ? 'Auftrag und alle seine Änderungen löschen? Das lässt sich nicht rückgängig machen.' : 'Diesen Auftrag aus der Liste löschen?', 'Löschen')) { await api('DELETE', `tasks/${id}`); box.close(); } })}, t.status === 'freigabe' && !t.proposal ? 'Verwerfen' : 'Löschen'),
      ['laeuft', 'wartet', 'limit', 'pausiert', 'frage'].includes(t.status) && h('button', {'data-key': 'stop', onclick: go('stop')}, 'Stopp'),
      ['gestoppt', 'fehler', 'limit', 'pausiert'].includes(t.status) && h('button', {'data-key': 'go', className: 'primary', onclick: go('resume')}, t.status === 'fehler' ? 'Nochmals versuchen' : 'Fortsetzen'),
      t.status === 'fertig' && t.commit && !t.undone && !t.undoTask && t.kind !== 'undo' && h('button', {'data-key': 'undo', onclick: act(async () => { if (!await confirmed('Diese Freigabe zurücknehmen? Ist die Arbeit noch nicht übernommen, verschwindet nur der Branch auf GitHub. Sonst entsteht ein neuer Auftrag, der sie wieder entfernt und auf deine Freigabe wartet.', 'Zurücknehmen')) return; const r = await api('POST', `tasks/${id}/undo`, {}); toast(r.id ? 'Auftrag zum Zurücknehmen angelegt' : 'Zurückgenommen'); showTask(r.id ?? id, true); })}, 'Rückgängig'),
      t.status === 'fertig' && t.commit && !t.undone && t.tested !== false && CHANGES.includes(t.kind) && ((p => p?.release || p?.iosScheme)(state.projects.find(p => p.id === t.project))) && h('button', {'data-key': 'flight', onclick: act(async () => { if (!await confirmed('Diesen freigegebenen Stand bauen und zu TestFlight hochladen? Deine Tester sehen ihn danach.', 'Hochladen')) return; const r = await api('POST', `tasks/${id}/testflight`, {proof: await prove(api, boot, `testflight:${id}`)}); toast('Wird gebaut und hochgeladen'); showTask(r.id, true); })}, 'Zu TestFlight'),
      ['research', 'debate', 'walk', ...(t.culprit ? ['bisect'] : [])].includes(t.kind) && t.status === 'fertig' && h('button', {'data-key': 'use', onclick: () => { box.close(); location.hash = 'uebersicht'; $('#composer').project.value = t.project; $('#kind').value = 'build'; setMode('task'); const f = $('#composer').text; f.value = `${t.title}\n\nSetze das um:\n${t.out.research}`.slice(0, 20000); f.focus(); f.setSelectionRange(0, 0); f.scrollTop = 0; render(); }}, 'Als Auftrag geben'),
      t.proposal && t.wasKind && t.status === 'freigabe' && h('button', {'data-key': 'whole', onclick: act(async () => { await api('POST', `tasks/${id}/whole`, {}); box.close(); toast('Wird in einem Stück gebaut'); })}, 'Doch in einem Stück'),
      (t.out.research || t.out.develop) && h('button', {'data-key': 'pdf', onclick: () => printOut([h('h1', {}, t.title), h('p', {}, `${projectName(t.project)}, ${new Date(t.updated).toLocaleDateString('de-CH')}. ${t.testLine ?? ''}`), rich(t.out.research ?? t.out.develop)], t.title)}, 'Als PDF'),
      t.status === 'fertig' && t.link && !t.pr && h('button', {'data-key': 'pr', className: 'primary', onclick: act(async () => { if (await confirmed('Auf GitHub einen Pull Request für diesen Branch eröffnen? Andere mit Zugang zum Projekt sehen ihn.', 'Eröffnen')) { await api('POST', `tasks/${id}/pr`, {proof: await prove(api, boot, `pr:${id}`)}); toast('Pull Request ist eröffnet'); showTask(id, true); } })}, 'Pull Request eröffnen'),
      t.proposal && t.status === 'freigabe' && h('button', {'data-key': 'accept', className: 'primary', onclick: act(async () => { if (!$('#parts')) select('Vorschlag'); await api('POST', `tasks/${id}/accept`, {items: [...$('#parts').children].filter(li => li.querySelector('input').checked).map(li => { const x = li.querySelector('textarea'); return {text: x.value, kind: x.dataset.kind}; }), pace: Number($('#pace').value)}); box.close(); toast('Aufträge angelegt'); })}, 'Aufträge anlegen'),
      t.status === 'freigabe' && !t.proposal && h('button', {'data-key': 'ok', className: 'primary', onclick: act(async () => { if (t.tested !== true && !await confirmed('Diese Änderungen sind nicht getestet. Trotzdem freigeben?', 'Freigeben')) return; const send = async force => api('POST', `tasks/${id}/approve`, {commit: t.commit, force, proof: await prove(api, boot, `frei:${id}:${t.commit}`)}); if (t.secrets?.length && !await confirmed('In den Änderungen steht vermutlich ein Schlüssel oder Passwort. Nach dem Hochladen muss man ihn als bekannt ansehen. Wirklich hochladen?', 'Trotzdem hochladen')) return; if (t.deleted && !await confirmed(`Dieser Auftrag löscht ${t.deleted.n} von ${t.deleted.all} Dateien. Ist das gewollt?`, 'Trotzdem freigeben')) return; const sent = await send(Boolean(t.secrets?.length || t.deleted)); comments.delete(id); if (sent?.waiting) return toast('Erste Freigabe gespeichert. Jetzt muss ein zweites Gerät zustimmen'); toast('Freigegeben'); const rest = twins.filter(x => !['fertig', 'laeuft'].includes(x.status)); if (rest.length && await confirmed(`${rest.length === 1 ? `Die Lösung von ${rest[0].variant}` : `Die ${rest.length} anderen Lösungen`} löschen? Du brauchst sie nicht mehr.`, 'Löschen')) for (const x of rest) await api('DELETE', `tasks/${x.id}`); })}, 'Freigeben')].filter(Boolean)));
  select(tab); if (stay) body.scrollTop = stay;
  if (!box.open) box.showModal(); else if (focused) box.querySelector(`[data-key="${focused}"]`)?.focus();
}
/** Skill lesen, ändern und erst dann speichern. */
function editSkill(text, done) {
  const box = $('#viewer'); $('#detail').open && $('#detail').close();
  box.replaceChildren(h('div', {className: 'head'}, h('h1', {}, 'Skill'), h('button', {onclick: () => box.close()}, 'Schliessen')), h('form', {className: 'stack', onsubmit: act(async f => { const {name} = await api('POST', 'skills', {text: f.text.value}); box.close(); toast(`${name} gespeichert. Passende Aufträge benutzen ihn jetzt`); done?.(); })}, h('label', {}, 'Oben Name und Beschreibung, darunter die Anleitung. Lies ihn durch, bevor du ihn speicherst.', h('textarea', {name: 'text', rows: 18, required: true, maxLength: 60000, className: 'mono', spellcheck: false, value: text})), h('div', {className: 'row end'}, h('button', {className: 'primary'}, 'Speichern')))); box.showModal();
}
// Der Browser meldet das Schliessen etwas später. Wird schon der nächste Auftrag geöffnet, bleibt der.
$('#detail').addEventListener('close', () => { if (!opening) openTask = null; });

function fillSettings() {
  const f = $('#settings').elements, s = boot.settings;
  f.nightEnabled.checked = s.night.enabled; f.start.value = s.night.start; f.end.value = s.night.end; f.importIssues.checked = s.night.importIssues; f.chatId.value = s.telegram.chatId; f.botToken.value = '';
  for (const k of ['claudeProDir', 'ollamaModel', 'lmUrl', 'lmModel', 'reports', 'maxFixes', 'remoteHost']) f[k].value = s[k];
  f.parallel.value = s.parallel; f.saver.checked = s.saver; f.fallback.checked = s.fallback; f.questions.checked = s.questions; f.autoSplit.checked = s.autoSplit; f.netMode.value = s.net.mode; f.netHosts.value = s.net.hosts.join('\n'); $('#net-hosts').hidden = s.net.mode !== 'liste'; f.keychain.checked = s.keychain; safety.show(); shield.show(); phone.show(); partner.draw(); partner.showAbout(); f.desktop.checked = s.desktop; f.sandbox.checked = s.sandbox; f.sandbox.disabled = $('#sandbox-test').disabled = !s.canSandbox; f.weekly.checked = s.weekly.enabled; f.monthly.checked = s.monthly; f.sharePackages.checked = s.sharePackages; f.archiveDays.value = s.archiveDays; f.paintUrl.value = s.paintUrl; apple.show(); f.weeklyDay.value = s.weekly.day; f.weeklyTime.value = s.weekly.time;
  $('#mac').hidden = !s.mac && !s.win; if (s.win) windowsTexts(); if (s.mac || s.win) api('GET', 'autostart').then(({on}) => { $('#autostart').checked = on; }, () => {}); loadBackups();
  $('#telegram-state').textContent = s.telegram.ready ? 'Eingerichtet. Du bekommst Berichte und kannst im Chat freigeben.' : 'Nicht eingerichtet. Berichte erscheinen nur hier.';
  $('#telegram-test').disabled = $('#telegram-off').disabled = !s.telegram.ready;
}
const theme = value => { document.documentElement.dataset.theme = value === 'light' ? 'light' : 'dark'; $('#light').setAttribute('aria-checked', String(value !== 'light')); wave?.paint(); lookPanel?.draw(); };
addEventListener('aussehen', () => { wave?.paint(); net?.wake(); land?.wake(); });
$('#light').setAttribute('aria-label', 'Dunkle Darstellung'); $('#sound').setAttribute('aria-label', 'Ton');
$('#light').onclick = () => { const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light'; localStorage.setItem('theme', next); theme(next); };
const sound = on => { $('#sound').setAttribute('aria-checked', String(on)); };
$('#sound').onclick = () => { const on = localStorage.getItem('sound') !== 'on'; localStorage.setItem('sound', on ? 'on' : 'off'); sound(on); if (on) play('fertig'); };
sound(localStorage.getItem('sound') === 'on');
$('#settings').onsubmit = act(async form => {
  const f = form.elements;
  boot.settings = await api('PUT', 'settings', {night: {enabled: f.nightEnabled.checked, start: f.start.value, end: f.end.value, importIssues: f.importIssues.checked}, telegram: {chatId: f.chatId.value, botToken: f.botToken.value.trim()}, claudeProDir: f.claudeProDir.value, ollamaModel: f.ollamaModel.value, lmUrl: f.lmUrl.value.trim(), lmModel: f.lmModel.value.trim(), reports: f.reports.value, maxFixes: Number(f.maxFixes.value), parallel: Number(f.parallel.value), saver: f.saver.checked, fallback: f.fallback.checked, desktop: f.desktop.checked, sandbox: f.sandbox.checked, questions: f.questions.checked, autoSplit: f.autoSplit.checked, keychain: f.keychain.checked, net: {mode: f.netMode.value, hosts: f.netHosts.value.split('\n')}, weekly: {enabled: f.weekly.checked, day: Number(f.weeklyDay.value), time: f.weeklyTime.value}, remoteHost: f.remoteHost.value.trim(), monthly: f.monthly.checked, sharePackages: f.sharePackages.checked, archiveDays: Number(f.archiveDays.value), paintUrl: f.paintUrl.value.trim()});
  fillSettings(); render(); toast('Gespeichert');
});
$('#settings').elements.netMode.onchange = e => { $('#net-hosts').hidden = e.target.value !== 'liste'; };
document.addEventListener('sicherungen', () => loadBackups());
/** Unter Windows heissen die Dinge anders. */
function windowsTexts() {
  $('#mac legend').textContent = 'Windows'; $('#net-note').textContent = 'Gilt nur zusammen mit der Sandbox. Unter Windows halten sich npm, pip, Git, curl, Node und Python daran. Ein Programm, das die Sperre absichtlich umgeht, kommt trotzdem ins Internet. Ganz dicht ist sie nur bei Projekten unter Linux (WSL). Gesperrte Seiten stehen im Protokoll auf der Übersicht.'; api('GET', 'desktop').then(({entries}) => { $('#entries-row').hidden = !entries.there; $('#entries').checked = entries.on; }, () => {});
  for (const [id, text] of [['keychain-text', 'Zugänge mit deinem Windows-Konto verschlüsseln'], ['desktop-text', 'Mitteilungen in Windows zeigen'], ['autostart-text', 'Mit Windows starten, auch nach einem Absturz'], ['autostart-note', 'Gilt ab der nächsten Anmeldung.']]) $(`#${id}`).textContent = text;
  document.querySelector('[name=path][list=found]').placeholder = 'C:\\Users\\name\\Developer\\Redion'; $('#settings').elements.remoteHost.placeholder = 'mein-pc.beispiel.ts.net';
}
$('#entries').onchange = async e => { const box = e.target; box.disabled = true; try { box.checked = (await api('POST', 'desktop/entries', {on: box.checked})).on; toast(box.checked ? 'Rechtsklick und Sprungliste sind da' : 'Beides ist entfernt'); } catch (error) { box.checked = !box.checked; toast(error.message); } finally { box.disabled = false; } };
$('#autostart').onchange = async e => { const box = e.target; box.disabled = true; try { box.checked = (await api('POST', 'autostart', {on: box.checked})).on; toast(box.checked ? `RED Loop startet jetzt mit ${boot.settings.win ? 'Windows' : 'dem Mac'}` : 'Automatischer Start ist aus'); } catch (error) { box.checked = !box.checked; toast(error.message); } finally { box.disabled = false; } };
async function stopAll() { const {stopped} = await api('POST', 'notstopp', {}); toast(stopped ? `${stopped} ${stopped === 1 ? 'Auftrag' : 'Aufträge'} angehalten. Du kannst sie später fortsetzen` : 'Alles ist angehalten'); }
async function runCheck() {
  $('#check-note').textContent = 'Wird geprüft'; let list; try { ({list} = await api('GET', 'check')); } catch (error) { $('#check-note').textContent = 'Prüfung fehlgeschlagen'; throw error; }
  const bad = list.filter(x => !x.ok), must = bad.filter(x => x.need); $('#check-note').textContent = must.length ? `${must.length} ${must.length === 1 ? 'wichtiger Punkt fehlt' : 'wichtige Punkte fehlen'}` : bad.length ? `Bereit. ${bad.length} ${bad.length === 1 ? 'Zusatz ist' : 'Zusätze sind'} nicht eingerichtet` : 'Alles ist bereit';
  $('#check-list').replaceChildren(...[...must, ...bad.filter(x => !x.need), ...list.filter(x => x.ok)].map(x => h('li', {'data-s': x.ok ? 'ok' : x.need ? 'bad' : 'opt'}, h('div', {}, h('strong', {}, x.label), h('span', {}, x.note)), x.fix && !x.install && !x.form && h('p', {className: 'hint'}, x.fix), x.command && h('div', {className: 'command'}, h('code', {}, x.command), h('button', {'aria-label': `Befehl für ${x.label} kopieren`, onclick: act(async () => { await navigator.clipboard.writeText(x.command); toast('Befehl kopiert. Im Terminal einfügen'); })}, 'Kopieren')), setupGuide?.fixer(x, runCheck))));
}
$('#check').onclick = act(runCheck); $('#guide').onclick = () => setupGuide.open();
const size = n => n > 1e9 ? `${(n / 2 ** 30).toFixed(1).replace('.', ',')} GB` : n ? `${Math.max(1, Math.round(n / 2 ** 20))} MB` : '0 MB';
$('#clutter').onclick = act(async () => {
  const c = await api('GET', 'clutter'), list = $('#clutter-list'), free = c.free === null ? '' : `, ${size(c.free)} sind frei`; $('#clutter-note').textContent = c.groups.length ? `${size(c.size)} lassen sich löschen${free}.` : `Alles aufgeräumt${free}.`; list.hidden = !c.groups.length;
  list.replaceChildren(...c.groups.map(g => h('li', {}, h('span', {}, `${g.label}: ${g.n}`), h('span', {className: 'hint'}, size(g.size)))), h('li', {}, h('button', {className: 'primary', onclick: act(async () => { const r = await api('POST', 'clutter', {}); toast(`${size(r.size)} frei gemacht`); list.hidden = true; $('#clutter-note').textContent = 'Alles aufgeräumt.'; })}, 'Aufräumen'), h('span', {className: 'hint'}, 'Offene Arbeit und Branches bleiben.')));
});
$('#report').onclick = act(async () => { const {text} = await api('GET', 'report'); if (await confirmed('Lies den Bericht kurz durch, bevor du ihn weitergibst.', 'Kopieren', [h('pre', {tabIndex: 0, className: 'wrap'}, text)])) { await navigator.clipboard.writeText(text); toast('Bericht kopiert'); } });
function showBackups(list) { $('#backups').replaceChildren(...(list.length ? list.slice(0, 15).map(name => h('li', {}, h('span', {}, /\D$/.test(name) ? `${new Date(`${name.slice(0, 10)}T12:00`).toLocaleDateString('de-CH')}, ${name.endsWith('-redhome') ? 'von Red Home' : 'vor dem Zurückholen'}` : new Date(`${name}T12:00`).toLocaleDateString('de-CH')), h('button', {onclick: act(async () => { if (!await confirmed('Diesen Stand zurückholen? Der jetzige wird vorher gesichert. Danach ist alles pausiert.', 'Zurückholen')) return; boot.settings = (await api('POST', 'backups/restore', {name})).settings; fillSettings(); toast('Stand zurückgeholt, alles ist pausiert'); })}, 'Zurückholen'))) : [h('li', {className: 'hint'}, 'Noch keine Sicherung.')])); }
const loadBackups = () => api('GET', 'backups').then(x => showBackups(x.list), () => {});
$('#backup').onclick = act(async () => { showBackups((await api('POST', 'backups', {})).list); toast('Gesichert'); });
$('#telegram-test').onclick = act(async () => { await api('POST', 'telegram/test', {}); toast('Testnachricht gesendet'); });
$('#telegram-off').onclick = act(async () => { if (await confirmed('Bot-Schlüssel von diesem Rechner entfernen?', 'Entfernen')) { boot.settings = await api('PUT', 'settings', {telegram: {remove: true}}); setTimeout(fillSettings); } });
$('#composer').onsubmit = act(async form => {
  const f = form.elements, project = f.project.value; if (project !== 'dokumente') localStorage.setItem('project', project);
  if (mode === 'ask') { await api('POST', 'chat', {text: f.text.value, project: project || undefined}); f.text.value = ''; return; }
  if (!project) { location.hash = 'projekte'; throw new Error('Zuerst ein Projekt hinzufügen'); }
  const sent = await api('POST', 'tasks', {where: f.where.value, text: f.text.value, project, kind: $('#kind').value, night: f.night.checked, high: f.high.checked, images: attached, ...extras, compare: f.compare.closest('label').hidden ? false : f.compare.value === '3' ? 3 : f.compare.value === '2'}); if (sent.partner) toast(`An ${sent.partner} geschickt`); f.text.value = ''; f.high.checked = false; f.compare.value = ''; attached = []; setExtras({}); openOptions(false); setMode('task'); showTab('tasks');
});
$('#composer').text.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && (mode === 'ask' || e.metaKey || e.ctrlKey)) { e.preventDefault(); $('#composer').requestSubmit($('#send')); } };
for (const b of document.querySelectorAll('[data-mode]')) b.onclick = () => { setMode(b.dataset.mode); $('#composer').text.focus(); };
const showTab = name => { for (const b of document.querySelectorAll('[data-tab]')) { b.setAttribute('aria-pressed', String(b.dataset.tab === name)); $(`#${b.dataset.tab}`).hidden = b.dataset.tab !== name; } };
for (const b of document.querySelectorAll('[data-tab]')) b.onclick = () => showTab(b.dataset.tab);
$('#sandbox-test').onclick = act(async () => { toast('Fünf Proben laufen'); const r = await api('POST', 'sandbox/test', {}), box = $('#sandbox-result'); box.hidden = false; box.replaceChildren(...r.list.map(x => h('li', {}, `${x.ok ? 'Gut' : 'Nicht gut'}: ${x.name}`))); boot.settings.sandbox = $('#settings').elements.sandbox.checked = r.on; toast(r.ok ? 'Die Sandbox hält dicht und ist eingeschaltet' : 'Die Sandbox hat nicht alles bestanden'); });
$('#kind').onchange = () => { setMode(mode); render(); }; $('#composer').project.onchange = () => showEstimate();
$('#attach').onclick = () => $('#files').click(); $('#files').onchange = images; $('#more').onclick = () => openOptions($('#task-options').hidden);
$('#mic').hidden = !Speech; $('#mic').onclick = () => { try { dictate(); } catch { toast('Das Diktat geht in diesem Browser nicht'); } };
$('#composer').text.onpaste = e => { const list = [...e.clipboardData.files].filter(f => f.type.startsWith('image/')); if (list.length) { e.preventDefault(); addImages(list).catch(error => toast(error.message)); } };
{ const panel = $('.assistant'); panel.ondragover = e => { if ([...e.dataTransfer.items].some(i => i.kind === 'file')) { e.preventDefault(); panel.dataset.drop = ''; } }; panel.ondragleave = e => { if (!panel.contains(e.relatedTarget)) delete panel.dataset.drop; }; panel.ondrop = e => { delete panel.dataset.drop; if (e.dataTransfer.files.length) { e.preventDefault(); addImages(e.dataTransfer.files).catch(error => toast(error.message)); } }; }
$('#copy').onclick = act(async () => { const own = $('#composer').text.value.trim(), kind = $('#kind').value; const text = own || boot.skills.find(s => s.kind === kind)?.text; if (!text) throw new Error('Dafür gibt es keinen Prompt'); await copyText(text); });
$('#new-project').onsubmit = act(async form => { const p = await api('POST', 'projects', {path: form.elements.path.value.trim()}); form.reset(); $('#found-list').replaceChildren(); state.projects.some(x => x.id === p.id) || state.projects.push(p); render(); showProject(p.id); });
$('#find').onclick = act(async () => { const {found} = await api('GET', 'repos/find'); $('#found-list').replaceChildren(...(found.length ? found.map(p => h('li', {}, h('span', {className: 'path'}, p), h('button', {type: 'button', onclick: () => { $('#new-project').elements.path.value = p; $('#new-project').requestSubmit(); }}, 'Wählen'))) : [h('li', {className: 'hint'}, 'Keine weiteren Git-Projekte in den üblichen Ordnern gefunden.')])); });
$('#only-problems').onchange = () => renderLog(true);

/** Kontingent: nur was das Programm selbst meldet, mit Zeitpunkt. */
const LIMIT = {five_hour: '5-Stunden-Fenster', seven_day: 'Wochenlimit', seven_day_opus: 'Wochenlimit Opus', seven_day_sonnet: 'Wochenlimit Sonnet'};
const when = time => new Date(time).toLocaleString('de-CH', {weekday: 'short', hour: '2-digit', minute: '2-digit'});
function renderQuota() {
  $('#quota').replaceChildren(h('h2', {}, 'Kontingent'), h('ul', {className: 'quota'}, state.engines.map(e => {
    const u = e.usage, over = u?.resetsAt && u.resetsAt < Date.now(), use = !over && typeof u?.utilization === 'number' ? Math.min(1, u.utilization) : null, blocked = e.blockedUntil > Date.now();
    const text = e.id === 'ollama' ? 'Läuft auf deinem Rechner, ohne Limit' : blocked ? `Limit erreicht, weiter ${when(e.blockedUntil)}` : !e.ready ? e.note : over ? 'Seit dem Zurücksetzen noch nicht benutzt' : use === null ? u?.status === 'allowed' ? 'Im Rahmen, Prozent werden nicht gemeldet' : 'Meldet keinen Stand' : `${LIMIT[u.type] ?? 'Limit'}${u.resetsAt ? `, neu ${when(u.resetsAt)}` : ''}`;
    return h('li', {'data-hot': blocked || use >= .8 ? '' : null}, h('div', {}, h('strong', {}, e.label), use !== null && h('b', {}, `${Math.round(use * 100)} % benutzt`)), use !== null && h('meter', {min: 0, max: 1, value: use, 'aria-label': `${e.label}, Verbrauch`}), usageCurve(e), emptyText(e) && h('p', {className: 'hint', 'data-empty': e.forecast.enough ? null : ''}, emptyText(e)), h('p', {className: 'hint'}, text), u && !over && h('p', {className: 'hint'}, `Stand ${ago(u.at)}`));
  })));
}

/** Zeugnis: wie oft du die Arbeit einer KI gleich gut fandest. */
function renderGrades(list) {
  const box = $('#grades'), kinds = Object.keys(boot.kinds).filter(k => list.some(r => r.kinds[k])); box.hidden = !list.length; if (!list.length) return;
  box.replaceChildren(h('div', {}, h('h2', {}, 'KI-Zeugnis'), h('p', {className: 'hint'}, 'Gleich freigegeben zählt voll, nach Änderungswünschen weniger, verworfen gar nicht. In Klammern die Zahl der Aufträge. Unter Agenten kannst du «Wer es am besten kann» wählen.')), h('div', {className: 'data', tabIndex: 0}, h('table', {}, h('thead', {}, h('tr', {}, ['KI', 'Note', 'Gleich gut', 'Mit Änderung', 'Verworfen', ...kinds.map(k => boot.kinds[k].label)].map(x => h('th', {scope: 'col'}, x)))), h('tbody', {}, list.map(r => h('tr', {}, h('th', {scope: 'row'}, r.label), h('td', {}, h('b', {}, `${r.score} %`)), ...[r.yes - 0, r.redo, r.no].map(n => h('td', {}, String(n))), ...kinds.map(k => h('td', {}, r.kinds[k] ? `${r.kinds[k].score} % (${r.kinds[k].n})` : '–'))))))));
}

/** PDF macht der Browser selbst: Im Druckfenster «Als PDF sichern» wählen. */
function printOut(parts, title) { const old = document.title; $('#print').replaceChildren(...parts); document.title = title; addEventListener('afterprint', () => { document.title = old; $('#print').replaceChildren(); }, {once: true}); print(); }
/** Auswertung: lädt neu, solange sie offen ist, und zeichnet nur bei neuen Daten. */
let drawStats, statsKey = '', days = Number(localStorage.getItem('days')) || 30;
async function loadStats(force = false) {
  if (!boot || $('#auswertung').hidden) return;
  const pick = $('#stats-project'), chosenProject = pick.value; pick.replaceChildren(h('option', {value: ''}, 'Alle Projekte'), ...state.projects.map(p => h('option', {value: p.id}, p.name))); pick.value = state.projects.some(p => p.id === chosenProject) ? chosenProject : '';
  for (const b of $('#range').children) b.setAttribute('aria-pressed', String(Number(b.dataset.days) === days));
  let data; try { data = await api('GET', 'stats'); } catch (error) { if (force) toast(error.message); return; }
  dash.ends(data.ends); showLand(data.steps); const key = JSON.stringify(data); if (!force && key === statsKey) return; statsKey = key;
  drawStats ??= createStats($('#stats'), {role: id => boot.roles[id]?.label ?? boot.builtin.find(b => b.id === id)?.label ?? id}); drawStats(data, {days, project: pick.value}); renderGrades(data.grades); renderQuota(); $('#reports').replaceChildren(...(state.reports.length ? [h('h2', {}, 'Berichte'), ...[...state.reports].reverse().map((x, i) => h('details', {open: !i}, h('summary', {}, x.text.startsWith('Monatsbericht') ? x.text.split('\n')[0] : `Woche bis ${new Date(x.at).toLocaleDateString('de-CH', {day: 'numeric', month: 'long', year: 'numeric'})}`), h('p', {className: 'text'}, x.text.split('\n').slice(2).join('\n')), h('div', {className: 'row'}, h('button', {onclick: () => printOut([h('h1', {}, x.text.split('\n')[0]), h('p', {}, x.text.split('\n').slice(2).join('\n'))], x.text.split('\n')[0])}, 'Als PDF'))))] : []));
}
$('#range').onclick = e => { if (e.target.dataset.days) { days = Number(e.target.dataset.days); localStorage.setItem('days', days); loadStats(true); } };
$('#stats-project').onchange = () => loadStats(true); setInterval(() => { if (!document.hidden && !$('#stats').matches(':hover,:focus-within')) loadStats(); }, 20_000);

/** Das Dashboard: alles Wichtige auf einen Blick, dazu Netz und Landschaft in 3D. */
let board, net, land, dash, tvNet, connect, local, safety, shield, phone, partner, apple, talk, landscape = null, admin = null, homeInfo = null;
const uptime = s => s >= 86_400 ? `${Math.floor(s / 86_400)} ${Math.floor(s / 86_400) === 1 ? 'Tag' : 'Tage'}` : s >= 3600 ? `${Math.floor(s / 3600)} h` : `${Math.max(1, Math.round(s / 60))} min`;
/** Ein Bogen für Prozent, sonst eine Zahl. */
function gauge(label, value, note, {share, hot, go} = {}) {
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 100 58'); svg.setAttribute('aria-hidden', 'true');
  for (const [cls, len] of [['track', 100], ['fill', share ?? 0]]) if (len > 0) { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', 'M8 52a42 42 0 0 1 84 0'); p.setAttribute('pathLength', '100'); p.setAttribute('class', cls); p.style.strokeDasharray = `${len} 200`; svg.append(p); }
  return h(go ? 'button' : 'div', {className: 'gauge', 'data-hot': hot ? '' : null, 'data-key': label, onclick: go}, share !== undefined && svg, h('strong', {}, value), h('span', {}, label), note && h('small', {}, note));
}
const soon = t => new Date(t).toDateString() === new Date().toDateString() ? `um ${clock(t)}` : when(t);
/** Satz zur Vorhersage. Kurz für die Anzeige, lang für die Kontingent-Karte. */
function emptyText(e, short) {
  const f = e.forecast, reset = e.usage?.resetsAt; if (!f || !e.ready || f.full === null || e.blockedUntil > Date.now()) return short ? '' : null;
  if (f.enough) return short ? ', reicht' : 'Reicht bei diesem Tempo bis zum Zurücksetzen'; const early = reset ? Math.round((reset - f.full) / 60_000) : 0;
  return short ? `, leer ${soon(f.full)}` : `Bei diesem Tempo leer ${soon(f.full)}${early > 0 ? `, ${early < 60 ? `${early} min` : early < 2880 ? `${Math.round(early / 60)} h` : `${Math.round(early / 1440)} Tage`} zu früh` : ''}`;
}
/** Verbrauch bis jetzt als Linie, danach gestrichelt, wie es weitergeht. */
function usageCurve(e) {
  const f = e.forecast, reset = e.usage?.resetsAt; if (!f || f.curve.length < 2 || !e.ready) return null; const NS = 'http://www.w3.org/2000/svg', from = f.curve[0][0], [at, use] = f.curve.at(-1), to = Math.max(reset ?? 0, at + (at - from) * .3), x = t => (t - from) / (to - from) * 300, y = u => 57 - Math.min(1, u) * 52, make = (tag, a) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a)) n.setAttribute(k, v); return n; };
  const svg = make('svg', {viewBox: '0 0 300 60', preserveAspectRatio: 'none', class: 'use-curve', 'aria-hidden': 'true'}), d = f.curve.map(([t, u], i) => `${i ? 'L' : 'M'}${x(t).toFixed(1)} ${y(u).toFixed(1)}`).join('');
  svg.append(make('path', {class: 'full', d: 'M0 5H300'}), make('path', {class: 'area', d: `${d}L${x(at)} 57L0 57Z`}), make('path', {class: 'line', d})); if (f.full !== null) { const end = Math.min(f.full, to), then = use + (1 - use) * (f.full > at ? (end - at) / (f.full - at) : 1); svg.append(make('path', {class: f.enough ? 'next' : 'next bad', d: `M${x(at)} ${y(use)}L${x(end)} ${y(then)}`})); }
  return svg;
}
const stateLine = () => { const bad = state.tasks.filter(t => t.status === 'fehler').length, ready = state.engines.filter(e => e.ready).length; return [bad || !ready ? 'bad' : state.paused ? 'old' : state.running.length ? 'run' : 'ok', !ready ? 'Keine KI bereit' : bad ? `${bad} ${bad === 1 ? 'Auftrag hat' : 'Aufträge haben'} einen Fehler` : state.paused ? 'Alles pausiert' : state.running.length ? `${state.running.length} ${state.running.length === 1 ? 'Auftrag läuft' : 'Aufträge laufen'}` : 'Alles in Ordnung']; };
function gauges() {
  const wait = state.tasks.filter(t => t.status === 'freigabe').length, open = state.tasks.filter(t => ['wartet', 'limit', 'pausiert'].includes(t.status)).length, rate = [...state.engines].filter(e => e.ready && typeof e.usage?.utilization === 'number' && !(e.usage.resetsAt < Date.now())).sort((a, b) => b.usage.utilization - a.usage.utilization)[0], l = state.local, tasks = () => { location.hash = 'uebersicht'; };
  return [gauge('CPU', system ? `${system.cpu} %` : '–', null, {share: system?.cpu ?? 0, hot: system?.cpu > 90}), gauge('RAM', system ? `${system.ram} %` : '–', null, {share: system?.ram ?? 0, hot: system?.ram > 90}), gauge('Kontingent', rate ? `${Math.round(rate.usage.utilization * 100)} %` : '–', rate ? `${rate.label}${emptyText(rate, true)}` : 'Noch nicht gemeldet', {share: rate ? rate.usage.utilization * 100 : 0, hot: rate?.usage.utilization >= .8}),
    gauge('Läuft', String(state.running.length), open ? `${open} ${open === 1 ? 'wartet' : 'warten'}` : 'Nichts wartet', {go: tasks}), gauge('Freigabe nötig', String(wait), wait ? 'Jetzt ansehen' : 'Nichts offen', {hot: wait, go: wait ? () => showTask(state.tasks.find(t => t.status === 'freigabe').id) : tasks}), gauge('Lokale KI', l.enabled ? String(l.finds) : 'Aus', l.enabled ? l.finds === 1 ? 'Hinweis' : 'Hinweise' : 'Einschalten', {go: () => { location.hash = 'agenten'; }})];
}
function renderAdmin() {
  const [tone, line] = stateLine(); $('#admin-state').dataset.t = tone; $('#admin-state').textContent = line; keepFocus($('#gauges'), gauges()); dash?.renderProjects();
  const p = $('#problems'); if (admin && !p.contains(document.activeElement)) p.replaceChildren(h('h2', {}, 'Zustand'), h('ul', {className: 'facts-list'}, [['RED Loop läuft seit', uptime(admin.uptime / 1000)], ['Letzte Sicherung', admin.backup ? new Date(`${admin.backup}T12:00`).toLocaleDateString('de-CH') : 'Noch keine'], ['Telegram', admin.telegram ? 'Eingerichtet' : 'Aus'], ['Sandbox', admin.sandbox ? 'An' : 'Aus'], ['Zugang für andere KIs', admin.mcp ? 'An' : 'Aus'], ['Arbeitsordner', String(admin.worktrees)]].map(([k, v]) => h('li', {}, h('span', {}, k), h('b', {}, v)))), h('h3', {}, 'Letzte Meldungen'), admin.problems.length ? h('ul', {className: 'problem-list'}, admin.problems.slice(0, 6).map(x => h('li', {'data-l': x.level}, h('time', {}, clock(x.at)), h('span', {}, x.text.split('\n')[0].slice(0, 160))))) : h('p', {className: 'hint'}, 'Keine Fehler oder Warnungen.'));
  const s = homeInfo?.status, bar = (label, v, note) => h('li', {'data-hot': v >= 90 ? '' : null}, h('div', {}, h('span', {}, label), h('b', {}, v === null ? '–' : `${v} %`)), v !== null && h('meter', {min: 0, max: 100, value: v, 'aria-label': label}), note && h('small', {}, note)), on = s?.apps?.filter(a => a.connected) ?? [], service = {sqlite: 'Datenbank', sync: 'Abgleich', redId: 'RED ID', mcp: 'MCP-Zugang'}, row = (k, v, bad) => h('li', {}, h('span', {}, k), h('b', {'data-bad': bad ? '' : null}, v));
  if (homeInfo && !$('#home-card').contains(document.activeElement)) $('#home-card').replaceChildren(h('div', {className: 'chart-head'}, h('h2', {}, 'Red Home'), homeInfo.connected && h('span', {className: 'lamp', 'data-t': homeInfo.ok ? 'ok' : 'bad'}, homeInfo.ok ? `läuft seit ${s.uptime ? uptime(s.uptime) : '–'}` : homeInfo.note)), ...(s ? [h('ul', {className: 'home-bars'}, bar('CPU', s.cpu, s.temperature !== null ? `${Math.round(s.temperature)} °C` : null), bar('RAM', s.ram), bar('Speicher', s.disk, s.free !== null ? `${Math.round(s.free / 1e9)} GB frei` : null)), h('ul', {className: 'facts-list'}, Object.entries(s.services ?? {}).map(([k, v]) => row(service[k] ?? k, ['ready', 'enabled'].includes(v) ? 'Läuft' : v === 'disabled' ? 'Aus' : v, !['ready', 'enabled', 'disabled'].includes(v))), s.storage && s.storage !== 'ok' && row('Speicherplatz', s.storage === 'critical' ? 'Fast voll' : 'Wird knapp', true), s.apps?.length > 0 && row('Apps verbunden', `${on.length} von ${s.apps.length}`), s.devices?.length > 0 && row('Geräte angemeldet', String(s.devices.length))), (on.length > 0 || s.devices?.length > 0) && h('details', {'data-id': 'home', open: $('#home-card details')?.open}, h('summary', {}, 'Apps und Geräte'), h('ul', {className: 'facts-list'}, on.map(a => row(a.name, `${a.sessions} ${a.sessions === 1 ? 'Gerät' : 'Geräte'}`)), (s.devices ?? []).slice(0, 12).map(d => row(d.name, d.own ? 'Diese Verbindung' : 'Angemeldet'))))].filter(Boolean) : [h('p', {className: 'hint'}, homeInfo.connected ? 'Noch keine Werte.' : 'Verbinde deinen Server, dann siehst du hier CPU, RAM und Speicher.'), !homeInfo.connected && h('div', {}, h('a', {className: 'button', href: '#verbindungen'}, 'Red Home verbinden'))].filter(Boolean)));
  net?.wake();
}
async function loadAdmin() { if (!boot || $('#auswertung').hidden || document.hidden) return; renderAdmin(); await Promise.all([api('GET', 'admin').then(x => { admin = x; }, () => {}), api('GET', 'home').then(x => { homeInfo = x; }, () => {})]); renderAdmin(); }
setInterval(loadAdmin, 15_000);
let landSteps = [], landBack = 0, playing = 0;
const landDay = back => { const d = new Date(); if (back) { d.setDate(d.getDate() - back); d.setHours(23, 59, 59, 0); } return d.getTime(); }, longDay = t => new Date(t).toLocaleDateString('de-CH', {day: 'numeric', month: 'long'});
function stopPlay() { clearInterval(playing); playing = 0; $('#land-play').setAttribute('aria-pressed', 'false'); $('#land-play').setAttribute('aria-label', 'Abspielen'); }
/** Regler: links am weitesten zurück, rechts heute. */
$('#land-slide').oninput = () => { stopPlay(); landBack = $('#land-slide').max - $('#land-slide').value; showLand(landSteps); };
$('#land-play').onclick = () => { if (playing) return stopPlay(); if (!landBack) landBack = Number($('#land-slide').max); $('#land-play').setAttribute('aria-pressed', 'true'); $('#land-play').setAttribute('aria-label', 'Anhalten'); showLand(landSteps); playing = setInterval(() => { if (!landBack || $('#auswertung').hidden) return stopPlay(); landBack--; showLand(landSteps); if (!landBack) stopPlay(); }, 260); };
function showLand(steps) {
  landSteps = steps; const oldest = steps.find(s => s.engine)?.at ?? Date.now(), most = Math.max(0, Math.min(365, Math.ceil((Date.now() - oldest) / 86_400_000) - LAND_DAYS + 1)); landBack = Math.min(landBack, most); $('#land-time').hidden = !most; $('#land-slide').max = most; $('#land-slide').value = most - landBack;
  landscape = workHours(steps, landDay(landBack)); const first = landscape[0].at, last = landscape.at(-1).at; $('#land-when').textContent = `${longDay(first)} bis ${landBack ? longDay(last) : 'heute'}`; $('#land-slide').setAttribute('aria-valuetext', $('#land-when').textContent); $('#land-note').textContent = `Minuten KI-Arbeit pro Stunde. Jede Kurve ist ein Tag, vorne ist ${landBack ? `der ${longDay(last)}` : 'heute'}.`; $('.land').toggleAttribute('data-past', landBack > 0);
  land?.wake(); const t = h('table', {}, h('thead', {}, h('tr', {}, ['Tag', 'Minuten', 'Stärkste Stunde'].map(x => h('th', {scope: 'col'}, x)))), h('tbody', {}, [...landscape].reverse().map(d => { const sum = d.hours.reduce((a, b) => a + b, 0), top = d.hours.indexOf(Math.max(...d.hours)); return h('tr', {}, h('th', {scope: 'row'}, new Date(d.at).toLocaleDateString('de-CH', {weekday: 'short', day: 'numeric', month: 'numeric'})), h('td', {}, String(Math.round(sum))), h('td', {}, sum ? `${top} Uhr` : '–')); }))); $('#land-data').replaceChildren(t);
}
$('#land-table').onclick = e => { const on = $('#land-data').hidden; $('#land-data').hidden = !on; $('.land-box').hidden = on; e.currentTarget.setAttribute('aria-pressed', String(on)); land?.wake(); };
$('#nav-more').onclick = () => { $('#more-menu nav').replaceChildren(...[...document.querySelectorAll('.top nav .wide-only')].map(a => { const c = a.cloneNode(true); c.classList.remove('wide-only'); c.onclick = () => { $('#more-menu').close(); if (a.id === 'show-all') a.click(); }; return c; })); $('#more-menu').showModal(); };

/** Schnellsuche: alle Aktionen, Aufträge, Projekte und Vorlagen an einem Ort. */
const mac = /Mac|iPhone|iPad/.test(navigator.platform); $('#find-all kbd').textContent = mac ? '⌘K' : 'Ctrl K';
const palette = $('#palette'), search = palette.querySelector('input'), hits = $('#palette-list'); let found = [], at = 0;
function commands() {
  const open = view => () => { location.hash = view; }, write = next => () => { location.hash = 'uebersicht'; setMode(next); setTimeout(() => $('#composer').text.focus()); };
  return [['Aktion', 'Neuer Auftrag', write('task')], ['Aktion', 'Frage stellen', write('ask')],
    ['Aktion', state.paused ? 'Fortsetzen' : 'Alles pausieren', act(() => api('POST', 'pause', {paused: !state.paused}))], ['Aktion', 'Not-Stopp: alles sofort anhalten', act(stopAll)],
    ['Aktion', 'Vorlagen öffnen', openLibrary], ...['claude-pro', 'claude-max'].map(id => ['Aktion', `Bei ${boot.engines[id].label} anmelden`, act(() => account.open(id))]), ['Aktion', 'Neue App aus einem Satz', news.newApp], ...(state.shift && !state.shift.ended ? [] : [['Aktion', 'Dauerlauf einrichten', act(() => shift.openForm())]]), ['Aktion', 'Von unterwegs öffnen', () => { location.hash = 'einstellungen'; setTimeout(() => $('#away').scrollIntoView({block: 'center'})); }], ['Aktion', 'Was ist heute passiert?', () => $('#today').onclick()], ['Aktion', 'Was ist neu?', () => daily.openNews()], ...(state.shift ? [['Aktion', 'Bericht zum Dauerlauf', act(() => daily.report())]] : []), ['Aktion', 'Vorlagen-Pakete', act(news.market)], ['Aktion', 'Vier gewinnt gegen eine KI', act(news.game)], ['Aktion', 'Grossansicht für den Fernseher', () => $('#tv-open').click()], ['Aktion', 'Einrichtung prüfen', () => { location.hash = 'einstellungen'; act(runCheck)(); }], ['Aktion', 'Alle Projekte testen', () => $('#test-all').click()], ['Aktion', 'Jetzt sichern', () => $('#backup').click()], ['Aktion', 'KI-Zugänge neu prüfen', act(async () => { await api('POST', 'engines/refresh', {}); toast('Zugänge geprüft'); })], ['Aktion', 'Chat leeren', act(async () => { if (await confirmed('Den ganzen Chat-Verlauf löschen?', 'Löschen')) await api('DELETE', 'chat'); })],
    ['Aktion', 'Rundgang starten', () => tour.start()], ['Aktion', look.simple ? 'Alles zeigen' : 'Einfache Ansicht', () => { setLook({simple: !look.simple}); lookPanel.draw(); }], ['Aktion', 'Aussehen und Farben', () => { location.hash = 'einstellungen'; setTimeout(() => $('#look').scrollIntoView({block: 'center'})); }],
    ['Aktion', document.documentElement.dataset.theme === 'light' ? 'Dunkle Darstellung' : 'Helle Darstellung', () => $('#light').click()],
    ...[['uebersicht', 'Übersicht'], ['whiteboard', 'Whiteboard'], ['projekte', 'Projekte'], ['auswertung', 'Dashboard und Auswertung'], ['agenten', 'Agenten und lokale KI'], ['verbindungen', 'Verbindungen, GitHub, Apps und Skills'], ['einstellungen', 'Einstellungen'], ['auftraege', 'Aufträge ordnen und suchen']].map(([id, name]) => ['Bereich', name, open(id)]),
    ...[...state.tasks].sort((a, b) => b.updated - a.updated).map(t => ['Auftrag', t.title, () => showTask(t.id), statusText(t)]),
    ...state.projects.map(p => ['Projekt', p.name, () => { location.hash = 'projekte'; showProject(p.id); }]), ...boot.skills.map(x => ['Vorlage', x.name, () => { location.hash = 'uebersicht'; useSkill(x); }, x.does])];
}
function listHits() {
  const words = search.value.toLowerCase().split(/\s+/).filter(Boolean); found = commands().filter(([kind, name, , note = '']) => words.every(w => `${kind} ${name} ${note}`.toLowerCase().includes(w))).slice(0, 40); at = 0; if (words.length) found.push(['Suche', `«${search.value.trim()}» in allen Aufträgen und Berichten`, (q => () => { location.hash = 'auftraege'; orders.find(q); })(search.value.trim())]);
  hits.replaceChildren(...(found.length ? found.map(([kind, name, , note], i) => h('li', {id: `hit${i}`, role: 'option', onclick: () => choose(i), onpointermove: () => at !== i && mark(i)}, h('small', {}, kind), h('span', {}, name), note && h('em', {}, note))) : [h('li', {className: 'hint'}, 'Nichts gefunden')])); mark(0);
}
function mark(i) { if (!found.length) { search.removeAttribute('aria-activedescendant'); return; } at = (i + found.length) % found.length; [...hits.children].forEach((x, n) => x.setAttribute('aria-selected', String(n === at))); hits.children[at].scrollIntoView({block: 'nearest'}); search.setAttribute('aria-activedescendant', `hit${at}`); }
function choose(i) { const go = found[i]?.[2]; palette.close(); go?.(); }
const openPalette = () => { if (!boot || document.querySelector('dialog[open]')) return; search.value = ''; listHits(); palette.showModal(); search.focus(); };
search.oninput = listHits; $('#find-all').onclick = openPalette;
search.onkeydown = e => { const step = {ArrowDown: 1, ArrowUp: -1}[e.key]; if (step) { e.preventDefault(); mark(at + step); } if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); choose(at); } };
addEventListener('keydown', e => { if ((mac ? e.metaKey : e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); palette.open ? palette.close() : openPalette(); } });
for (const box of document.querySelectorAll('dialog')) box.addEventListener('click', e => { if (e.target !== box) return; const b = box.getBoundingClientRect(); if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) box.close(); });

function route() {
  const views = ['uebersicht', 'auftraege', 'whiteboard', 'verbindungen', 'agenten', 'projekte', 'auswertung', 'einstellungen', 'tv'], view = !boot ? 'login' : views.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'uebersicht';
  for (const id of ['login', ...views]) $(`#${id}`).hidden = id !== view;
  for (const a of document.querySelectorAll('nav a')) a.getAttribute('href') === `#${view}` ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  ['auftraege', 'agenten', 'verbindungen', 'einstellungen'].includes(view) ? $('#nav-more').setAttribute('aria-current', 'page') : $('#nav-more').removeAttribute('aria-current'); $('#more-menu').close();
  if (boot) { orders?.show(view === 'auftraege'); board?.show(view === 'whiteboard'); net?.show(view === 'auswertung'); land?.show(view === 'auswertung'); tvNet.show(view === 'tv'); dash.tv(view === 'tv'); if (view !== 'auswertung') dash.stop(); if (['tv', 'auswertung'].includes(view)) loadHealth(); view === 'verbindungen' ? connect.show() : connect?.stop(); if (view === 'agenten') local.load(); if (view === 'auswertung') { loadAdmin(); insight.load().catch(error => toast(error.message)); } }
  $('nav').hidden = $('#find-all').hidden = !boot; robot?.show(view === 'uebersicht'); wave?.show(view === 'uebersicht');
  if (view === 'auswertung') loadStats(true); if (view === 'projekte') loadHealth(); if (view === 'einstellungen') fillSettings(); if (view === 'projekte' && !chosen && state.projects.length) showProject(state.projects[0].id); if (view === 'uebersicht') { renderLog(true); chatKey = ''; renderChat(); } scrollTo(0, 0);
}
/** Rechtsklick im Explorer oder Finder: findet das Projekt zu diesem Ort oder bietet an, es einzutragen. */
const fromPlace = act(async place => {
  let at = await api('POST', 'desktop/find', {path: place}); if (!at.project) { if (!at.git) return toast('Dieser Ordner ist noch kein Git-Projekt'); if (!await confirmed(`«${at.folder}» gehört noch zu keinem Projekt. Als Projekt eintragen?`, 'Eintragen')) return; await api('POST', 'projects', {path: at.folder}); const fresh = await api('GET', 'boot'); state = fresh.state; render(); at = await api('POST', 'desktop/find', {path: place}); }
  setMode('task'); const f = $('#composer'); f.project.value = at.project; f.text.value = at.file ? `Datei: ${at.file}\n\n` : ''; f.text.focus(); toast('Vorbereitet. Was soll gemacht werden?');
});
/** Aus einer Mitteilung oder von einem Knopf in Red Home. */
function followLink() {
  const to = boot && readLink(location.hash); if (!to) return false; history.replaceState(null, '', '#uebersicht'); route();
  if (to.task) { state.tasks.some(t => t.id === to.task) ? showTask(to.task) : toast('Diesen Auftrag gibt es nicht mehr'); return true; }
  if (to.place) { fromPlace(to.place); return true; }
  const plain = s => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''), p = to.project && state.projects.find(x => plain(x.name) === plain(to.project)), box = $('#composer').text; if (boot.kinds[to.kind] && !boot.kinds[to.kind].hidden) $('#kind').value = to.kind; if (p) $('#composer').project.value = p.id;
  setMode('task'); box.value = to.text; box.focus(); box.setSelectionRange(0, 0); box.scrollTop = 0; toast(to.project && !p ? `Projekt «${to.project}» gibt es hier nicht. Bitte wählen` : to.text ? 'Vorbereitet. Schau ihn an und starte ihn selbst' : 'Was soll gebaut werden?'); return true;
}
addEventListener('hashchange', () => followLink() || route()); navigator.serviceWorker?.addEventListener('message', e => { if (typeof e.data?.open === 'string') { history.replaceState(null, '', e.data.open || '#uebersicht'); followLink() || route(); } });
const link = (text, bad) => { $('#link').textContent = text; bad ? $('#link').dataset.bad = '' : delete $('#link').dataset.bad; };

async function start() {
  try { boot = await api('GET', 'boot'); } catch (error) { boot = null; if (error.status !== 401) toast(error.message); link('Nicht verbunden', error.status !== 401); route(); return; }
  ({state, logs} = boot); robot ??= createRobot($('#robot')); wave ??= createWave($('#wave'), $('#rate'));
  { const GROUP = {Bauen: ['build', 'design', 'local', 'goal', 'copy', 'translate', 'update', 'cover'], Nachdenken: ['research', 'debate', 'learn', 'style', 'issues'], Prüfen: ['check', 'walk', 'tough', 'links', 'flows', 'measure', 'leak', 'dbtest', 'bisect', 'crashes'], Inhalte: ['deck', 'social', 'letter', 'help', 'guide', 'site', 'press', 'news'], 'Bild und Ton': ['image', 'paint', 'logo', 'video', 'clip', 'voice', 'subs'], 'App Store': ['store', 'reviews', 'replies']}, all = Object.keys(boot.kinds).filter(k => !boot.kinds[k].hidden), left = all.filter(k => !Object.values(GROUP).flat().includes(k)); if (left.length) GROUP.Weiteres = left; $('#kind').replaceChildren(...Object.entries(GROUP).map(([label, ids]) => h('optgroup', {label}, ids.filter(k => all.includes(k)).map(id => h('option', {value: id}, boot.kinds[id].label))))); }
  if (!board) {
    const addProject = p => { if (!state.projects.some(x => x.id === p.id)) state.projects.push(p); render(); }, ctx = {h, api, act, toast, confirmed, statusText, showTask, ago, openFile, addProject, asked, editSkill, now: () => ({state, boot})};
    account = createAccount({...ctx, now: () => ({state, boot})}); shift = createShift({...ctx, account, clock, confirmed, report: () => daily.report(), now: () => ({state, boot})}); board = createBoard($('#whiteboard'), ctx); connect = createConnect($('#connect'), ctx); local = createLocal($('#local'), ctx); safety = createSafety($('#safety'), ctx); shield = createShield($('#shield'), ctx); if (boot.guest) guestMode(h, api, boot.role); news = createFresh($('#fresh-box'), ctx); $('#new-app').onclick = news.newApp; phone = createPhone($('#phone'), ctx); apple = createApple($('#apple'), ctx); talk = createTalk($('#talk'), {...ctx, chosen: () => $('#composer').project.value}); partner = createPartner({settings: $('#partner'), card: $('#partner-card'), about: $('#about')}, ctx); setupGuide = createSetup($('#guided'), ctx);
    away = createAway({settings: $('#away'), card: $('#away-card')}, ctx); chat = createChat({...ctx, printOut, rich, took, projectName}); daily = createToday({...ctx, rich, took, projectName, printOut, showProject}); $('#today').onclick = () => { location.hash = 'auftraege'; orders.open('heute'); };
    orders = createTasks($('#auftraege'), {...ctx, chat, daily, prove, projectName, keepFocus, calendar: createCalendar({...ctx, projectName}), newTask: () => { location.hash = 'uebersicht'; setMode('task'); setTimeout(() => $('#composer').text.focus()); }});
    docs = createDocs($('#docs'), {...ctx, changed: n => { docCount = n; docOption(); }}); docs.load().catch(() => {}); insight = createInsight($('#insight'), {...ctx, clock: soon}); tour = createTour({h}); lookPanel = lookForm($('#look'), {h, theme, startTour: () => tour.start()});
    $('#guided').addEventListener('close', () => { if (!localStorage.getItem('rundgang')) tour.start(); });
    net = createNet($('#net'), {now: ctx.now, open: (view, id) => { if (id) chosen = id; location.hash = view; if (id) showProject(id); }}); land = createLand($('#land'), $('#land-tip'), {data: () => landscape}); tvNet = createNet($('#tv-net'), {now: ctx.now, open: () => {}});
    dash = createDash({...ctx, light, gauges, stateLine, keepFocus, openProject: id => { chosen = id; location.hash = 'projekte'; showProject(id); }});
  }
  renderSystem(boot.system); render(); setMode(mode); followLink() || route();
  if (!state.projects.length && !state.tasks.length && !localStorage.getItem('eingerichtet')) setupGuide.open();
  let seenAt = Date.now(); const gone = () => link(`Rechner nicht erreichbar, zuletzt ${clock(seenAt)}`, true), addLog = entry => { logs.push(entry); board?.log(entry); wave.hit(); if (logs.length > 500) logs.shift(); renderLog(); };
  if (isFar) return follow({onopen: () => link('Verbunden'), onlost: gone, onstate: s => { state = s; render(); }, onsystem: s => { seenAt = Date.now(); renderSystem(s); }, onlog: addLog});
  const events = new EventSource('/api/events'); let lost = false;
  events.onopen = async () => { link('Verbunden'); if (lost) { lost = false; try { const fresh = await api('GET', 'boot'); boot.settings = fresh.settings; logs = fresh.logs; renderLog(true); } catch { /* nächster Versuch folgt */ } } };
  events.onerror = () => { lost = true; link('Verbindung verloren', true); if (events.readyState === 2) setTimeout(() => location.reload(), 4000); };
  events.addEventListener('state', e => { state = JSON.parse(e.data); render(); });
  events.addEventListener('patch', e => { const {changed, gone, ...rest} = JSON.parse(e.data), all = new Map(state.tasks.map(t => [t.id, t])); for (const id of gone) all.delete(id); for (const t of changed) all.set(t.id, t); state = {...rest, tasks: [...all.values()]}; render(); });
  events.addEventListener('system', e => renderSystem(JSON.parse(e.data)));
  events.addEventListener('log', e => addLog(JSON.parse(e.data)));
}
$('#login-form').onsubmit = act(async form => { await api('POST', 'login', {token: form.elements.token.value.trim()}); form.reset(); await start(); });
theme(localStorage.getItem('theme'));
if (isFar) { $('#login p').textContent = 'Am Rechner in den Einstellungen unter «Von unterwegs» auf «Handy verbinden» drücken und den Code scannen.'; $('#login-form').hidden = true; }
const token = location.hash.match(/^#token=([0-9a-f]+)$/)?.[1]; const guestCode = location.hash.match(/^#gast=([0-9a-f]+)$/)?.[1]; if (guestCode) { history.replaceState(null, '', '/'); await api('POST', 'login', {guest: guestCode}).catch(error => toast(error.message)); }
const pairCode = location.hash.match(/^#koppeln=([0-9a-f]+)$/)?.[1]; if (pairCode) { history.replaceState(null, '', '/'); await api('POST', 'login', {pair: pairCode}).catch(error => toast(error.message)); }
if (token) { history.replaceState(null, '', '/'); await api('POST', 'login', {token}).catch(error => toast(error.message)); }
await start();
