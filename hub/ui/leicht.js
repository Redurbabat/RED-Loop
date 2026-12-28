/** Alltag auf der Oberfläche: Einfache Ansicht, Rückblick, Tippfehler, Suche über alles, Reihenfolge nach Wichtigkeit und Tastenkürzel. */
import {wipe} from './today.js';
const DO = /(^|[\s,.])(bau|baue|bauen|mach|mache|machen|änder|ändere|ändern|füge|einbauen|erstell|erstelle|erstellen|lösch|lösche|entfern|entferne|schreib|schreibe|korrigier|korrigiere|verbesser|verbessere|repariere?|behebe?|teste?|übersetze?|zeichne?|aktualisiere?)(?=[\s.,!?]|$)/i, ASK = /^(was|wie|warum|wieso|weshalb|wo|wer|wen|wem|wann|welche[rsnm]?|wieviel|erklär|erkläre|gibt es|ist|sind|hat|haben)\b/i;
/** Frage oder Auftrag? Wer etwas getan haben will, bekommt einen Auftrag, auch mit Fragezeichen. */
export const isQuestion = text => { const t = String(text).trim(); return !DO.test(t) && (/\?\s*$/.test(t) || ASK.test(t)); };
const names = (list, most = 3) => { const some = list.slice(0, most).map(x => `«${x.title.length > 60 ? `${x.title.slice(0, 57)}…` : x.title}»`); return `${some.join(', ')}${list.length > most ? ` und ${list.length - most} weitere` : ''}`; };
/** Höchstens drei Sätze. Zuerst, was dich braucht. */
export function backText(d) {
  const waits = [...d.waits, ...d.talks]; return [waits.length && (waits.length === 1 ? `Eines wartet auf dich: ${names(waits)}.` : `${waits.length} warten auf dich: ${names(waits)}.`), d.bad.length ? `Nicht geklappt: ${names(d.bad)}.` : null, d.done.length ? `Fertig: ${names(d.done)}.` : null, d.runs.length ? `Gerade läuft: ${names(d.runs, 2)}.` : null].filter(Boolean).slice(0, 3);
}
export const PAGES = [['u', 'uebersicht', 'Übersicht'], ['a', 'auftraege', 'Aufträge'], ['z', 'zusammen', 'Zusammen'], ['w', 'whiteboard', 'Whiteboard'], ['p', 'projekte', 'Projekte'], ['d', 'auswertung', 'Dashboard'], ['g', 'agenten', 'Agenten'], ['v', 'verbindungen', 'Verbindungen'], ['e', 'einstellungen', 'Einstellungen']];
const REASON = {faellig: () => 'ist fällig', bald: () => 'ist bald fällig', dringend: () => 'als dringend markiert', blockiert: x => x.waits === 1 ? 'ein anderer wartet darauf' : `${x.waits} andere warten darauf`, fehler: () => 'behebt einen Fehler', klein: () => 'geht schnell'};
const KIND = {auftrag: 'Auftrag', zusammen: 'Zusammen', grund: 'Warum so?', gespraech: 'Gespräch', datei: 'Datei', dokument: 'Dokument', notiz: 'Notiz', erinnerung: 'Erinnerung'};

export function createSimple(ctx) {
  const {h, api, act, toast, statusText, showTask, now, projectName, keepFocus, look, search, duo, reasons, openFile, newTask, isFar} = ctx, $ = s => document.querySelector(s), root = document.documentElement;

  // ---- Einfache Ansicht: Feld, Knopf, Ergebnis
  const results = h('section', {id: 'leicht', className: 'leicht', 'aria-label': 'Ergebnisse'}); $('.hub').append(results);
  const SAY = {freigabe: 'Bereit. Schau es dir an', frage: 'Hat eine Frage an dich', fertig: 'Übernommen', fehler: 'Hat nicht geklappt', wartet: 'Kommt gleich dran', laeuft: 'Wird gemacht', limit: 'Macht später von selbst weiter', pausiert: 'Pause', gestoppt: 'Angehalten', ausgelassen: 'War nicht nötig'}, GO = {freigabe: 'Ansehen und freigeben', frage: 'Antworten'};
  let shown = '';
  function draw() {
    if (!look().simple) { if (shown) { shown = ''; results.replaceChildren(); } return; }
    const list = [...now().state.tasks].filter(t => !t.archived).sort((a, b) => ['freigabe', 'frage'].includes(b.status) - ['freigabe', 'frage'].includes(a.status) || b.updated - a.updated).slice(0, 6), key = JSON.stringify(list.map(t => [t.id, t.status, t.updated, t.stepLabel, t.wait])); if (key === shown) return; shown = key;
    keepFocus(results, list.length ? [h('h2', {}, 'Ergebnisse'), h('ul', {}, list.map(t => { const say = h('p', {'data-s': t.status}, SAY[t.status] ?? statusText(t)), li = h('li', {}, h('div', {className: 'grow'}, h('strong', {}, t.title), say, t.status === 'laeuft' && t.steps?.length > 0 && h('progress', {max: t.steps.length, value: t.step, 'aria-label': `${t.title}, Fortschritt`})), h('button', {'data-key': `l${t.id}`, className: GO[t.status] ? 'primary' : null, 'aria-label': `${GO[t.status] ?? 'Ansehen'}: ${t.title}`, onclick: () => showTask(t.id)}, GO[t.status] ?? 'Ansehen')); if (t.status === 'freigabe') picture(t, li); return li; })), h('a', {className: 'all-tasks', href: '#auftraege'}, 'Alle ansehen')] : []);
  }
  /** Bei Fertigem gleich das Bild: vorher und nachher zum Schieben. */
  async function picture(t, li) { const {shots} = await api('GET', `tasks/${t.id}`).catch(() => ({})); if (!shots?.nachher.length || !li.isConnected) return; const i = Math.max(0, shots.nachher.findIndex(n => shots.vorher.includes(n))), name = shots.nachher[i], b = shots.vorher.indexOf(name), src = (when, n) => `/api/tasks/${t.id}/shot?when=${when}&n=${n}&v=${t.updated}`; li.append(b >= 0 ? wipe({h}, src('vorher', b), src('nachher', i), name) : h('img', {className: 'shot', src: src('nachher', i), alt: name || 'Bild'})); }

  // ---- Als du weg warst
  const card = h('section', {id: 'back-card', className: 'panel shift', 'aria-label': 'Als du weg warst', hidden: true}); $('.overview').prepend(card); const AWAY = 20 * 60_000, mark = () => localStorage.setItem('gesehen', Date.now());
  async function back() {
    const seen = Number(localStorage.getItem('gesehen')); mark(); if (!seen || Date.now() - seen < AWAY || now().boot.guest) return; const d = await api('GET', `weg?seit=${seen}`).catch(() => null), text = d && backText(d); if (!text?.length) return; const first = d.waits[0] ?? null;
    card.hidden = false; card.replaceChildren(h('div', {className: 'bar'}, h('h2', {}, 'Als du weg warst')), h('p', {}, text.join(' ')), h('div', {className: 'row'}, first && h('button', {className: 'primary', onclick: () => { card.hidden = true; showTask(first.id); }}, 'Ansehen'), h('button', {onclick: () => { card.hidden = true; }}, 'Alles klar')));
  }
  document.addEventListener('visibilitychange', () => document.hidden ? mark() : back()); setInterval(() => { if (!document.hidden) mark(); }, 60_000);

  // ---- Meintest du
  const box = $('#composer').text, hint = h('p', {className: 'hint meant', role: 'status', hidden: true}); $('#estimate').before(hint); let wait, no = 0; const left = new Set();
  box.addEventListener('input', () => { clearTimeout(wait); hint.hidden = true; wait = setTimeout(check, 700); });
  async function check() {
    const text = box.value, n = ++no; if (text.trim().length < 4 || text.length > 6000 || now().boot.guest) return; const r = await api('POST', 'gemeint', {text, project: $('#composer').project.value}).catch(() => null); if (n !== no || box.value !== text) return; const words = r?.words.filter(([a]) => !left.has(a)) ?? []; hint.hidden = !words.length; if (!words.length) return;
    const fix = list => { let t = box.value; for (const [a, b] of list) t = t.replace(new RegExp(`(?<!\\p{L})${a}(?!\\p{L})`, 'gu'), b); box.value = t; hint.hidden = true; box.focus(); };
    hint.replaceChildren(h('span', {}, 'Meintest du'), h('span', {className: 'words', 'data-original': ''}, words.slice(0, 6).map(([, b]) => b).join(', ')), h('button', {type: 'button', onclick: () => fix(words)}, 'Übernehmen'), h('button', {type: 'button', onclick: () => { for (const [a] of words) left.add(a); hint.hidden = true; }}, 'So lassen'));
  }

  // ---- Suche über alles
  const open = x => ({auftrag: () => showTask(x.id), gespraech: () => showTask(x.id, false, 'Gespräch'), zusammen: () => { location.hash = 'zusammen'; duo().see(x.id); }, grund: () => reasons(x.id), datei: () => openFile(x.id, x.file), dokument: () => { location.hash = 'projekte'; setTimeout(() => $('#docs').scrollIntoView({block: 'center'})); }, notiz: () => { location.hash = 'verbindungen'; }, erinnerung: () => { location.hash = 'auftraege'; ctx.orders().open('heute'); }})[x.kind];
  let asking = 0, later; search.input.addEventListener('input', () => { clearTimeout(later); const q = search.input.value.trim(), n = ++asking; if (q.length < 2 || now().boot.guest) return; later = setTimeout(async () => { const r = await api('GET', `suche?q=${encodeURIComponent(q)}`).catch(() => null); if (n === asking && r) search.add(r.hits.map(x => [KIND[x.kind], x.title, open(x), x.text ?? '', x.kind === 'auftrag' ? x.id : null])); }, 250); });

  // ---- Nach Wichtigkeit
  async function sortByWeight() {
    const {list} = await api('GET', 'tasks/wichtig'); if (list.length < 2) return toast('Es gibt noch nichts zu sortieren'); const why = x => x.why.map(k => REASON[k](x)).join(', ');
    if (!await ctx.confirmed('So würde ich sie der Reihe nach machen:', 'So sortieren', [h('ol', {className: 'ranked'}, list.slice(0, 20).map(x => h('li', {}, h('strong', {}, x.title), h('span', {className: 'hint'}, `${projectName(x.project)}${x.why.length ? `, ${why(x)}` : ''}`)))), list.length > 20 && h('p', {className: 'hint'}, `und ${list.length - 20} weitere`)].filter(Boolean))) return;
    await api('POST', 'tasks/reorder', {ids: list.map(x => x.id)}); toast('Nach Wichtigkeit sortiert. Am Griff kannst du sie weiter verschieben');
  }

  // ---- Tastenkürzel
  const sheet = h('dialog', {id: 'kuerzel', 'aria-labelledby': 'kuerzel-title'}); document.body.append(sheet); let lead = 0;
  function openKeys() {
    const line = (keys, text) => h('div', {}, h('dt', {}, keys.map(k => h('kbd', {}, k))), h('dd', {}, text)); sheet.replaceChildren(h('div', {className: 'head'}, h('h1', {id: 'kuerzel-title'}, 'Tastenkürzel'), h('button', {type: 'button', onclick: () => sheet.close()}, 'Schliessen')), h('dl', {className: 'keys'}, line(['N'], 'Neuer Auftrag'), line(['/'], 'Alles durchsuchen'), line(['J', 'K'], 'In Listen runter und hoch'), line(['Enter'], 'Öffnen'), line(['Esc'], 'Fenster schliessen'), line(['?'], 'Diese Übersicht'), ...PAGES.map(([k, , name]) => line(['G', k.toUpperCase()], name))), h('p', {className: 'hint'}, 'Nur ausserhalb von Textfeldern. Ausschalten kannst du sie unter Einstellungen, Aussehen.')); if (!sheet.open) sheet.showModal();
  }
  addEventListener('keydown', e => {
    if (!now().boot || !look().keys || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || document.querySelector('dialog[open]') || e.target.closest?.('input,textarea,select,[contenteditable=true],[role=slider]')) return; const k = e.key.toLowerCase(), done = fn => { e.preventDefault(); lead = 0; fn(); };
    if (lead > Date.now()) { const page = PAGES.find(p => p[0] === k), a = page && document.querySelector(`.top nav a[href="#${page[1]}"]`); lead = 0; if (a && !(now().boot.guest && getComputedStyle(a).display === 'none')) return done(() => { location.hash = page[1]; }); return; }
    if (k === 'g') return done(() => { lead = Date.now() + 1500; }); if (e.key === '?') return done(openKeys); if (k === '/') return done(search.open); if (k === 'n') return done(newTask);
    if (['j', 'k'].includes(k)) { const list = [...document.querySelectorAll('main:not([hidden]) :is(.orders .open,.results .head button,.leicht li>button,#tasks button,#projects button,.next button,.duo-list button)')].filter(x => x.getClientRects().length); if (!list.length) return; const at = list.indexOf(document.activeElement); done(() => list[Math.max(0, Math.min(list.length - 1, at + (k === 'j' ? 1 : -1)))].focus()); }
  });

  // ---- Ausprobieren
  /** Der Browser schickt Anmelde-Kekse an jeden Anschluss desselben Namens. Darum bekommt die Probe den anderen Namen. */
  const safeUrl = url => { const u = new URL(url); if (['127.0.0.1', 'localhost'].includes(u.hostname)) u.hostname = location.hostname === 'localhost' ? '127.0.0.1' : 'localhost'; return u.href; };
  function tryRow(t) {
    if (t.status !== 'freigabe' || !t.commit || t.proposal || now().boot.guest) return null; const p = now().state.projects.find(x => x.id === t.project); if (!t.canTry || p?.rights?.run === false) return null; const row = h('div', {className: 'row try'});
    const here = !isFar && ['127.0.0.1', 'localhost'].includes(location.hostname), show = url => row.replaceChildren(...(url ? [here ? h('a', {className: 'button', href: safeUrl(url), target: '_blank', rel: 'noopener noreferrer', 'data-key': 'try'}, 'Geänderte App öffnen') : h('p', {className: 'hint'}, 'Sie läuft. Öffnen kannst du sie nur direkt am Rechner.'), h('button', {type: 'button', onclick: act(async () => { await api('POST', `tasks/${t.id}/ausprobieren`, {on: false}); show(null); toast('Probe beendet'); })}, 'Probe beenden')] : [h('button', {type: 'button', 'data-key': 'try', onclick: act(async () => { row.replaceChildren(h('p', {className: 'hint', role: 'status'}, 'Die App startet. Das kann eine Minute dauern')); try { const r = await api('POST', `tasks/${t.id}/ausprobieren`, {}); show(r.url); row.querySelector('a')?.focus(); } catch (error) { show(null); throw error; } })}, 'App ausprobieren'), h('p', {className: 'hint'}, 'Startet die geänderte App aus der Kopie. Dein Projekt bleibt, wie es ist.')])); show(t.trying); return row;
  }
  back(); draw(); return {draw, sortByWeight, openKeys, tryRow, back};
}
