/** Aussehen: Farbe, Dichte, Schriftgrösse, Kontrast, einfache Ansicht. Gilt pro Gerät. Dazu der Rundgang. */
import {demo} from './demo.js';
export const COLORS = [['rot', 'Rot'], ['blau', 'Blau'], ['violett', 'Violett'], ['tuerkis', 'Türkis'], ['grau', 'Grau'], ['orange', 'Orange'], ['gruen', 'Grün'], ['pink', 'Pink']], BACKS = [['', 'Schlicht'], ['schein', 'Lichtschein'], ['raster', 'Raster'], ['punkte', 'Punkte']], SIZES = [['1', 'Normal'], ['1.12', 'Gross'], ['1.25', 'Sehr gross']];
const root = document.documentElement, KEY = 'aussehen', basic = {color: 'rot', back: '', size: '1', dense: false, contrast: false, simple: false, keys: true, figure: 'glas'};
/** Kürzel und Name in der eigenen Sprache. Eine neue Sprache braucht nur eine Zeile hier und eine Datei in hub/sprachen. */
export const LANGS = [['de', 'Deutsch'], ['en', 'English'], ['tr', 'Türkçe'], ['fr', 'Français']];
export let look = {...basic}; try { const old = JSON.parse(localStorage.getItem(KEY)); if (old && typeof old === 'object') look = {...basic, ...old}; } catch { /* dann gilt das Übliche */ }
const more = matchMedia('(prefers-contrast:more)'); more.addEventListener('change', () => paint());
function paint() {
  root.dataset.color = COLORS.some(c => c[0] === look.color) ? look.color : 'rot'; root.toggleAttribute('data-dense', look.dense); root.toggleAttribute('data-contrast', look.contrast || more.matches); root.toggleAttribute('data-simple', look.simple); root.dataset.figure = look.figure === 'drache' ? 'drache' : 'glas';
  if (look.back) root.dataset.back = look.back; else delete root.dataset.back;
  const z = SIZES.some(s => s[0] === look.size) ? look.size : '1'; root.style.setProperty('--z', z); root.toggleAttribute('data-zoom', z !== '1');
}
export function setLook(next) { look = {...look, ...next}; localStorage.setItem(KEY, JSON.stringify(look)); paint(); dispatchEvent(new Event('aussehen')); }
/** Ein Schalter für beides. */
export const readable = () => look.contrast && look.size === '1.25', setReadable = on => setLook({contrast: on, size: on ? '1.25' : '1'});
paint();

/** Felder in den Einstellungen. Alles wirkt sofort, ohne Speichern. */
export function lookForm(box, {h, theme, startTour}) {
  const draw = () => {
    const choice = (label, list, value, go) => h('div', {}, h('p', {className: 'field-name'}, label), h('div', {className: 'choices', role: 'group', 'aria-label': label}, list.map(([k, l]) => h('button', {type: 'button', 'data-swatch': label === 'Farbe' ? k : null, 'aria-pressed': String(k === value), onclick: () => { go(k); draw(); box.querySelector(`[aria-label="${label}"] [aria-pressed=true]`)?.focus(); }}, l))));
    const tick = (key, text, note) => h('div', {}, h('label', {className: 'check'}, h('input', {type: 'checkbox', checked: look[key], onchange: e => setLook({[key]: e.target.checked})}), h('span', {}, text)), h('p', {className: 'hint'}, note));
    box.replaceChildren(choice('Helligkeit', [['dark', 'Dunkel'], ['light', 'Hell']], root.dataset.theme, k => { localStorage.setItem('theme', k); theme(k); }), choice('Sprache', LANGS, LANGS.find(l => l[0] === localStorage.getItem('sprache'))?.[0] ?? 'de', k => { localStorage.setItem('sprache', k); location.reload(); }), choice('Farbe', COLORS, look.color, k => setLook({color: k})), choice('Hintergrund', BACKS, look.back, k => setLook({back: k})), choice('Figur', [['glas', 'Glas-Drache'], ['drache', 'Kleiner Drache']], look.figure === 'drache' ? 'drache' : 'glas', k => setLook({figure: k})), choice('Schrift', SIZES, look.size, k => setLook({size: k})),
      h('div', {}, h('label', {className: 'check'}, h('input', {type: 'checkbox', checked: readable(), onchange: e => { setReadable(e.target.checked); draw(); }}), h('span', {}, 'Gut lesbar')), h('p', {className: 'hint'}, 'Grosse Schrift und hoher Kontrast mit einem Schalter.')),
      tick('simple', 'Einfache Ansicht', 'Ein Feld, ein Knopf, das Ergebnis. Alles andere ist ausgeblendet und mit «Alles zeigen» wieder da.'), tick('keys', 'Tastenkürzel', 'Zum Beispiel N für einen neuen Auftrag. Das Fragezeichen zeigt alle.'), tick('dense', 'Kompakt', 'Weniger Abstand, mehr auf einen Blick. Am Handy bleiben die Knöpfe gross.'), tick('contrast', 'Hoher Kontrast', 'Kräftigere Linien und Schrift. Folgt sonst der Einstellung deines Geräts.'),
      h('div', {className: 'row'}, h('button', {type: 'button', onclick: startTour}, 'Rundgang starten')));
  }; draw(); return {draw};
}

/** Rundgang: zeigt nacheinander auf die wichtigsten Stellen. Esc oder «Beenden» hört auf. */
const STOPS = [['#composer', 'Hier fängt alles an', 'Mit «Frage» antwortet eine KI, ohne etwas zu ändern. Mit «Auftrag» baut sie etwas.', 'auftrag'], ['.stage', 'Der Stand', 'In der Mitte siehst du, was gerade läuft und was auf dich wartet. Pause und Stopp sind auch hier.', 'stand'], ['.directory', 'Deine Aufträge', 'Ein Klick öffnet den Auftrag mit Änderungen, Tests und Bericht. Nichts kommt ohne dein Ja auf GitHub.', 'freigabe'], ['.top nav a[href="#projekte"]', 'Projekte', 'Hier trägst du Ordner ein, dazu Testbefehl, Regeln und was KIs dort dürfen.', 'projekt'], ['.top nav a[href="#auswertung"]', 'Dashboard', 'Wie viel geschafft ist, wie viel Kontingent bleibt, und ob irgendwo Tests rot sind.', 'zahlen'], ['#find-all', 'Suchen', 'Findet jede Funktion, jeden Auftrag und jedes Projekt. Wenn du etwas nicht findest, such es hier.', 'suchen']];
export function createTour({h}) {
  let at = -1, back = null; const ring = h('div', {className: 'tour-ring', hidden: true}), box = h('dialog', {className: 'tour', 'aria-labelledby': 'tour-title'}); document.body.append(ring); document.body.append(box);
  const seen = i => { const el = document.querySelector(STOPS[i]?.[0]); return el && el.getClientRects().length ? el : null; };
  function stop() { at = -1; ring.hidden = true; if (box.open) box.close(); back?.focus?.(); localStorage.setItem('rundgang', '1'); }
  function go(step) {
    let i = at + step; while (i >= 0 && i < STOPS.length && !seen(i)) i += step; if (i < 0) return; if (i >= STOPS.length) return stop(); at = i; const el = seen(i), [, title, text, show] = STOPS[i]; el.scrollIntoView({block: 'nearest'});
    const last = !STOPS.slice(i + 1).some((_, n) => seen(i + 1 + n)), first = !STOPS.slice(0, i).some((_, n) => seen(n)); box.replaceChildren(h('h2', {id: 'tour-title'}, title), h('p', {}, text), demo(h, show), h('div', {className: 'row end'}, h('button', {onclick: stop}, 'Beenden'), !first && h('button', {onclick: () => go(-1)}, 'Zurück'), h('button', {className: 'primary', onclick: () => go(1)}, last ? 'Fertig' : 'Weiter')));
    ring.hidden = false; if (!box.open) box.showModal(); place(el); box.querySelector('.primary').focus();
  }
  function place(el) {
    const z = Number(root.style.getPropertyValue('--z')) || 1, r = el.getBoundingClientRect(), W = innerWidth, H = innerHeight, b = {w: box.offsetWidth * z, h: box.offsetHeight * z}, top = Math.max(4, r.top - 6), bottom = Math.min(H - 4, r.bottom + 6), left = Math.max(4, r.left - 6), right = Math.min(W - 4, r.right + 6); const set = (e, o) => { for (const [k, v] of Object.entries(o)) e.style[k] = `${v / z}px`; }; set(ring, {left, top, width: right - left, height: bottom - top});
    const under = H - bottom > b.h + 16, over = top > b.h + 16, side = W - right > b.w + 16; set(box, {left: side && !under && !over ? right + 12 : Math.max(8, Math.min(W - b.w - 8, r.left)), top: under ? bottom + 10 : over ? top - b.h - 10 : side ? Math.max(8, Math.min(H - b.h - 8, r.top)) : H - b.h - 84});
  }
  box.addEventListener('cancel', e => { e.preventDefault(); stop(); }); box.addEventListener('close', () => { if (at >= 0) stop(); }); addEventListener('resize', () => { if (at >= 0 && seen(at)) place(seen(at)); });
  return {start() { back = document.activeElement; at = -1; location.hash = 'uebersicht'; setTimeout(() => go(1), 60); }, get on() { return at >= 0; }};
}
