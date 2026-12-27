/** Kleine bewegte Beispiele für Rundgang und Hilfe. Jedes läuft einmal, dann steht das Schlussbild. Ohne Bewegung steht es sofort. */
// Teile: [Art, x, y, Breite, Text, erscheint nach ms, verschwindet nach ms]. Zeiger: [ms, x, y, klickt]. x, y und Breite in Prozent.
const SCENES = {
  auftrag: {parts: [['feld', 4, 10, 92, ''], ['tippt', 8, 14, 84, 'Mach den Knopf grösser', 500], ['knopf', 66, 40, 30, 'Los'], ['karte', 4, 70, 92, 'Die KI arbeitet', 2900, 4100], ['gut', 4, 70, 92, 'Fertig, wartet auf dich', 4300]], hand: [[1900, 60, 62], [2600, 92, 58, 1]]},
  stand: {parts: [['karte', 4, 8, 92, 'Planen', 200], ['karte', 4, 36, 92, 'Programmieren', 1100], ['karte', 4, 64, 92, 'Testen', 2000, 3200], ['gut', 4, 64, 92, 'Tests bestanden', 3400]]},
  freigabe: {parts: [['karte', 4, 8, 92, 'Knopf grösser'], ['zeile', 4, 38, 60, '+ Höhe 48', 500], ['knopf', 62, 70, 34, 'Freigeben', 0, 3000], ['gut', 46, 70, 50, 'Freigegeben', 3000]], hand: [[1400, 40, 60], [2600, 92, 88, 1]]},
  projekt: {parts: [['karte', 4, 8, 92, 'Meine App'], ['zeile', 4, 38, 60, 'Testbefehl', 500], ['feld', 40, 36, 56, ''], ['tippt', 44, 40, 50, 'npm test', 1000], ['knopf', 62, 70, 34, 'Speichern', 0, 3300], ['gut', 46, 70, 50, 'Gespeichert', 3300]], hand: [[2200, 50, 60], [2900, 92, 88, 1]]},
  zahlen: {parts: [['zeile', 4, 6, 60, 'Geschafft', 0], ['balken', 4, 30, 40, '', 400], ['balken', 4, 48, 65, '', 800], ['balken', 4, 66, 88, '', 1200], ['zeile', 4, 82, 90, 'Jede Woche etwas mehr', 2000]]},
  suchen: {parts: [['feld', 4, 8, 92, ''], ['tippt', 8, 12, 84, 'Dauerlauf', 500], ['karte', 4, 38, 92, 'Dauerlauf starten', 1700], ['karte', 4, 68, 92, 'Bericht vom Dauerlauf', 1900]], hand: [[2300, 80, 90], [3000, 90, 50, 1]]},
  tafel: {parts: [['karte', 2, 30, 38, 'Idee suchen'], ['karte', 60, 30, 38, 'Bauen', 600], ['linie', 40, 43, 20, '', 2300], ['zeile', 2, 74, 96, 'Das Ergebnis geht weiter', 2900]], hand: [[1000, 20, 70], [1700, 40, 44, 1], [2500, 60, 44, 1]]},
  agent: {parts: [['karte', 4, 8, 92, 'Programmierer'], ['knopf', 4, 40, 28, 'Claude'], ['knopf', 36, 40, 28, 'Codex'], ['knopf', 68, 40, 28, 'Lokal'], ['gut', 4, 72, 92, 'Codex schreibt den Code', 2600]], hand: [[1200, 20, 70], [2200, 61, 58, 1]]},
};
export function demo(h, name) {
  const scene = SCENES[name]; if (!scene) return null; let running = [];
  const pieces = scene.parts.map(([kind, x, y, w, text, from = 0, to = null]) => { const el = h('span', {className: `demo-${kind}`}, text); el.style.left = `${x}%`; el.style.top = `${y}%`; el.style[kind === 'zeile' || kind === 'tippt' ? 'maxWidth' : 'width'] = `${w}%`; return {el, kind, from, to}; });
  const hand = scene.hand && h('span', {className: 'demo-hand'}), box = h('div', {className: 'demo', 'aria-hidden': 'true'}, ...pieces.map(p => p.el), hand), again = h('button', {type: 'button', onclick: () => play()}, 'Nochmal zeigen');
  const still = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
  function play() {
    for (const a of running) a.cancel(); running = []; const run = (el, frames, o) => running.push(el.animate(frames, {fill: 'both', easing: 'ease-out', ...o}));
    if (still()) { for (const p of pieces) p.el.hidden = p.to !== null; if (hand) hand.hidden = true; again.hidden = true; return; }
    for (const {el, kind, from, to} of pieces) {
      if (kind === 'tippt') run(el, [{clipPath: 'inset(0 100% 0 0)'}, {clipPath: 'inset(0 0 0 0)'}], {delay: from, duration: 1100, easing: 'linear'});
      else if (kind === 'balken' || kind === 'linie') run(el, [{transform: 'scaleX(0)'}, {transform: 'scaleX(1)'}], {delay: from, duration: 500});
      else if (from || to !== null) run(el, [{opacity: from ? 0 : 1}, {opacity: 1, offset: to === null ? 1 : Math.min(.9, 250 / (to - from))}, ...(to === null ? [] : [{opacity: 1, offset: .95}, {opacity: 0}])], {delay: from, duration: to === null ? 250 : to - from});
    }
    if (hand) {
      const end = scene.hand.at(-1)[0] + 500; run(hand, [{left: '50%', top: '95%', offset: 0}, ...scene.hand.map(([t, x, y]) => ({left: `${x}%`, top: `${y}%`, offset: t / end})), {left: `${scene.hand.at(-1)[1]}%`, top: `${scene.hand.at(-1)[2]}%`, offset: 1}], {duration: end, easing: 'ease-in-out'});
      run(hand, [{opacity: 1}, {opacity: 0}], {delay: end + 300, duration: 300, fill: 'forwards'});
      for (const [t, , , click] of scene.hand) if (click) run(hand, [{opacity: 1}, {opacity: .2}, {opacity: 1}], {delay: t, duration: 350, fill: 'none'});
    }
  }
  queueMicrotask(play); return h('div', {className: 'demo-wrap'}, box, h('div', {className: 'row end'}, again));
}
