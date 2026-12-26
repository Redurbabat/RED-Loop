/** Diagramme aus echten Daten. Farben sind auf Farbenblindheit geprüft, jede Zahl steht auch in der Tabelle. */
const NS = 'http://www.w3.org/2000/svg';
const s = (tag, attributes = {}, text) => { const el = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attributes)) el.setAttribute(k, v); if (text !== undefined) el.textContent = text; return el; };
const el = (tag, className, ...children) => { const node = document.createElement(tag); if (className) node.className = className; node.append(...children); return node; };
const DAY = 86_400_000;
export const duration = ms => ms < 1000 ? '0 s' : ms < 60_000 ? `${Math.round(ms / 1000)} s` : ms < 3_600_000 ? `${Math.round(ms / 60_000)} min` : `${Math.floor(Math.round(ms / 60_000) / 60)} h${Math.round(ms / 60_000) % 60 ? ` ${Math.round(ms / 60_000) % 60} min` : ''}`;
const midnight = time => new Date(time).setHours(0, 0, 0, 0);
const shift = (time, days) => { const d = new Date(time); d.setDate(d.getDate() + days); return d.getTime(); };
const date = time => new Date(time).toLocaleDateString('de-CH', {day: 'numeric', month: 'numeric'});
const longDate = time => new Date(time).toLocaleDateString('de-CH', {weekday: 'short', day: 'numeric', month: 'long'});
const hour = time => new Date(time).toLocaleTimeString('de-CH', {hour: '2-digit', minute: '2-digit'});
const niceTop = n => { for (let unit = 1; ; unit *= 10) for (const f of [1, 2, 3, 5]) if (f * unit * 4 >= n) return f * unit * 4; };

/** Tage, ab 90 Tagen Wochen: sonst werden die Säulen zu dünn. */
export function buckets(days, now) {
  const size = days > 31 ? 7 : 1, count = Math.ceil(days / size), end = shift(midnight(now), 1);
  return Array.from({length: count}, (_, i) => { const from = shift(end, -(count - i) * size); return {from, to: shift(from, size), label: date(from), title: size === 1 ? longDate(from) : `${date(from)} bis ${date(shift(from, 6))}`}; });
}

/** Eine Karte: Titel, Legende, Diagramm und umschaltbare Tabelle. */
function card(title, note, series, table, wide) {
  const plot = el('div', 'plot'), button = el('button', 'to-table', 'Tabelle'), rows = el('div', 'data'), box = el('section', `chart${wide ? ' wide' : ''}`);
  button.setAttribute('aria-pressed', 'false'); button.setAttribute('aria-label', `${title} als Tabelle`); rows.hidden = true; rows.tabIndex = 0;
  button.onclick = () => { rows.hidden = !rows.hidden; plot.hidden = !rows.hidden; button.setAttribute('aria-pressed', String(!rows.hidden)); };
  const [head, ...body] = table, t = el('table'), row = (cells, tag) => el('tr', '', ...cells.map((c, i) => { const x = el(tag, '', c); if (tag === 'td' && !i) { const th = el('th', '', c); th.scope = 'row'; return th; } if (tag === 'th') x.scope = 'col'; return x; }));
  t.append(el('thead', '', row(head, 'th')), el('tbody', '', ...body.map(b => row(b, 'td')))); rows.append(t);
  const names = el('div', '', el('h2', '', title), el('p', 'hint', note)), legend = el('ul', 'legend', ...series.map(({name, tone, line}) => { const key = el('i', line ? 'line' : ''); key.dataset.tone = tone; return el('li', '', key, name); }));
  box.append(el('div', 'chart-head', names, button), ...(series.length > 1 ? [legend] : []), plot, rows);
  return {box, plot};
}

/** Zeigt Werte zur Stelle unter Maus, Finger oder Pfeiltasten. */
function reader(plot, svg, {count, at, x, show, label}) {
  const tip = el('div', 'tip'); tip.hidden = true; plot.append(tip); let index = -1;
  const pick = i => { index = Math.max(0, Math.min(count - 1, i)); const {title, rows} = show(index); tip.replaceChildren(el('p', '', title), ...rows.map(({tone, value, name}) => { const key = el('i', 'line'); key.dataset.tone = tone; return el('div', '', key, el('strong', '', value), el('span', '', name)); })); tip.hidden = false; const left = x(index), width = tip.offsetWidth; tip.style.left = `${left + 14 + width > plot.clientWidth ? Math.max(0, left - 14 - width) : left + 14}px`; };
  const leave = () => { index = -1; tip.hidden = true; show(-1); };
  svg.setAttribute('tabindex', '0'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', `${label}. Pfeiltasten zeigen Werte, die Tabelle zeigt alle.`);
  svg.onpointermove = svg.onpointerdown = e => pick(at(e.clientX - svg.getBoundingClientRect().left)); svg.onpointerleave = leave; svg.onblur = leave;
  svg.onkeydown = e => { const step = {ArrowRight: 1, ArrowLeft: -1}[e.key]; if (step) { e.preventDefault(); pick(index < 0 ? count - 1 : index + step); } if (e.key === 'Escape') leave(); };
  const live = el('p', 'sr'); live.setAttribute('aria-live', 'polite'); plot.append(live); svg.addEventListener('keyup', () => { if (!tip.hidden) live.textContent = [...tip.children].map(c => c.textContent).join(', '); });
}
const H = 210, TOP = 12, FOOT = 26, LEFT = 44;
function frame(plot, top, unit = '') {
  const width = plot.clientWidth, svg = s('svg', {width, height: H, viewBox: `0 0 ${width} ${H}`}), y = v => H - FOOT - v / top * (H - FOOT - TOP);
  for (let i = 0; i <= 4; i++) { const v = top / 4 * i; svg.append(s('line', {class: i ? 'grid' : 'grid base', x1: LEFT, x2: width, y1: y(v), y2: y(v)}), s('text', {x: LEFT - 8, y: y(v) + 4, 'text-anchor': 'end'}, `${v}${unit}`)); }
  return {svg, width, y};
}
const cap = (x, y, w, h, r) => { r = Math.min(r, h, w / 2); return `M${x} ${y + h}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h}Z`; };

function columns(plot, slots, series, label) {
  const {svg, width, y} = frame(plot, niceTop(Math.max(1, ...slots.map((_, i) => series.reduce((n, a) => n + a.values[i], 0))))), band = (width - LEFT) / slots.length, w = Math.min(24, Math.max(3, band * .62)), every = Math.ceil(slots.length / Math.floor((width - LEFT) / 58));
  const middle = i => LEFT + band * (i + .5), marks = slots.map((slot, i) => {
    const g = s('g'), used = series.filter(a => a.values[i]); let sum = 0;
    used.forEach((a, n) => { const low = y(sum), high = y(sum += a.values[i]), gap = n ? 2 : 0, height = Math.max(1, low - high - gap); g.append(n === used.length - 1 ? s('path', {d: cap(middle(i) - w / 2, high, w, height, 4), 'data-tone': a.tone}) : s('rect', {x: middle(i) - w / 2, y: high, width: w, height, 'data-tone': a.tone})); });
    if ((slots.length - 1 - i) % every === 0) svg.append(s('text', {x: Math.min(middle(i), width - 20), y: H - 6, 'text-anchor': 'middle'}, slot.label));
    svg.append(g); return g;
  });
  plot.replaceChildren(svg);
  reader(plot, svg, {label, count: slots.length, x: middle, at: px => Math.floor((px - LEFT) / band), show: i => { marks.forEach((g, n) => g.classList.toggle('dim', i >= 0 && n !== i)); return i < 0 ? null : {title: slots[i].title, rows: series.map(a => ({tone: a.tone, value: String(a.values[i]), name: a.name}))}; }});
}
function bars(plot, items) {
  const most = Math.max(...items.map(i => i.value));
  plot.replaceChildren(el('ul', 'bars', ...items.map(({name, value, note}) => { const fill = el('i'); fill.style.width = `${Math.max(.5, value / most * 100)}%`; const li = el('li', '', el('span', '', name), el('div', '', fill), el('strong', '', duration(value))); li.title = note; return li; })));
}
/** Lücken, in denen der Rechner aus war, bleiben Lücken. */
function lines(plot, points, series, now, label) {
  const {svg, width, y} = frame(plot, 100, '%'), from = now - DAY, right = 12, x = t => LEFT + Math.max(0, (t - from) / DAY) * (width - LEFT - right), step = width < 500 ? 6 : 3;
  for (let t = new Date(from).setMinutes(0, 0, 0) + 3_600_000; t <= now; t += 3_600_000) if (new Date(t).getHours() % step === 0 && x(t) > LEFT + 14 && x(t) < width - 20) svg.append(s('text', {x: x(t), y: H - 6, 'text-anchor': 'middle'}, hour(t)));
  for (const a of series) {
    let d = '', start = null; const parts = []; points.forEach((p, i) => { const gap = !i || p.at - points[i - 1].at > 900_000; if (gap && start !== null) parts.push([start, i - 1]); if (gap) start = i; d += `${gap ? 'M' : 'L'}${x(p.at).toFixed(1)} ${y(p[a.key]).toFixed(1)}`; }); parts.push([start, points.length - 1]);
    if (a.area) for (const [i, j] of parts) svg.append(s('path', {class: 'area', 'data-tone': a.tone, d: `M${x(points[i].at)} ${y(0)}${points.slice(i, j + 1).map(p => `L${x(p.at).toFixed(1)} ${y(p[a.key]).toFixed(1)}`).join('')}L${x(points[j].at)} ${y(0)}Z`}));
    svg.append(s('path', {class: 'stroke', 'data-tone': a.tone, d})); const end = points.at(-1); svg.append(s('circle', {class: 'dot', r: 4.5, cx: x(end.at), cy: y(end[a.key]), 'data-tone': a.tone}));
  }
  const hair = s('line', {class: 'hair', y1: TOP, y2: H - FOOT, x1: -9, x2: -9}); svg.append(hair); plot.replaceChildren(svg);
  reader(plot, svg, {label, count: points.length, x: i => x(points[i].at), at: px => { let best = 0; points.forEach((p, i) => { if (Math.abs(x(p.at) - px) < Math.abs(x(points[best].at) - px)) best = i; }); return best; }, show: i => { const px = i < 0 ? -9 : x(points[i].at); hair.setAttribute('x1', px); hair.setAttribute('x2', px); return i < 0 ? null : {title: `${hour(points[i].at)} Uhr`, rows: series.map(a => ({tone: a.tone, value: `${points[i][a.key]} %`, name: a.name}))}; }});
}

const share = (part, all) => all ? Math.round(100 * part / all) : null;
/** Kennzahl mit Vergleich zum gleich langen Zeitraum davor. */
function tile(label, value, detail, now, before, format) {
  const box = el('div', 'tile', el('p', '', label), el('strong', '', value), el('p', 'hint', detail));
  if (before !== null && now !== null) { const change = now - before; box.append(el('p', 'delta', change ? `${change > 0 ? '+' : '−'}${format(Math.abs(change))} zum Zeitraum davor` : 'Gleich wie im Zeitraum davor')); }
  return box;
}

export function createStats(root, labels) {
  let draws = [], width = 0;
  new ResizeObserver(() => { if (root.clientWidth && root.clientWidth !== width) { width = root.clientWidth; for (const d of draws) d(); } }).observe(root);
  return function render({steps, ends, system}, {days, project}, now = Date.now()) {
    const slots = buckets(days, now), from = slots[0].from, back = shift(from, -Math.round((slots.at(-1).to - from) / DAY)), mine = x => !project || x.project === project, within = (list, a, b) => list.filter(x => mine(x) && x.at >= a && x.at < b);
    const work = within(steps, from, now + 1), done = within(ends, from, now + 1), oldWork = within(steps, back, from), oldDone = within(ends, back, from), tests = work.filter(x => x.step === 'test' && ['ok', 'rot'].includes(x.result)), oldTests = oldWork.filter(x => x.step === 'test' && ['ok', 'rot'].includes(x.result));
    const ok = list => list.filter(x => x.ok).length, green = list => list.filter(x => x.result === 'ok').length, sum = list => list.reduce((n, x) => n + x.ms, 0), had = oldWork.length || oldDone.length, points = system.filter(p => p.at >= now - DAY);
    const cards = []; draws = [];
    const add = (c, draw) => { cards.push(c.box); draws.push(() => { if (!c.plot.hidden && c.plot.clientWidth) draw(c.plot); }); c.box.querySelector('button').addEventListener('click', () => { if (!c.plot.hidden) draw(c.plot); }); };
    const stacked = (title, note, list, test, names) => { const count = want => slots.map(b => list.filter(x => x.at >= b.from && x.at < b.to && test(x) === want).length), series = [{name: names[0], tone: 'a', values: count(true)}, {name: names[1], tone: 'b', values: count(false)}]; add(card(title, note, series, [[days > 31 ? 'Woche' : 'Tag', ...names], ...slots.map((b, i) => [b.title, ...series.map(a => String(a.values[i]))]).reverse()]), plot => columns(plot, slots, series, title)); };
    const ranked = (title, note, key, label) => { const map = new Map(); for (const x of work) if (x[key]) { const m = map.get(x[key]) ?? {value: 0, n: 0}; m.value += x.ms; m.n++; map.set(x[key], m); } const items = [...map].map(([id, m]) => ({name: label(id), value: m.value, n: m.n, note: `${m.n} ${m.n === 1 ? 'Schritt' : 'Schritte'}`})).sort((a, b) => b.value - a.value); if (items.length) add(card(title, note, [], [['Name', 'Zeit', 'Schritte'], ...items.map(i => [i.name, duration(i.value), String(i.n)])]), plot => bars(plot, items)); };
    const per = days > 31 ? 'pro Woche' : 'pro Tag', output = [];
    if (work.length || done.length) {
      const rate = share(ok(done), done.length), passed = share(green(tests), tests.length), points2 = v => `${v} Prozentpunkte`;
      output.push(el('div', 'tiles',
        tile('Aufträge geschafft', String(ok(done)), `${done.length - ok(done)} mit Fehler`, ok(done), had ? ok(oldDone) : null, String),
        tile('Erfolgsquote', rate === null ? '–' : `${rate} %`, 'Geschafft von allen beendeten', rate, had ? share(ok(oldDone), oldDone.length) : null, points2),
        tile('Arbeitszeit der KI', duration(sum(work.filter(x => x.engine))), `${work.filter(x => x.engine).length} Schritte`, sum(work.filter(x => x.engine)), had ? sum(oldWork.filter(x => x.engine)) : null, duration),
        tile('Tests bestanden', passed === null ? '–' : `${passed} %`, `${tests.length} ${tests.length === 1 ? 'Testlauf' : 'Testläufe'}`, passed, had ? share(green(oldTests), oldTests.length) : null, points2)));
      stacked(`Aufträge ${per}`, 'Nach dem letzten Ergebnis jedes Auftrags', done, x => x.ok, ['Geschafft', 'Fehler']);
      stacked(`Testläufe ${per}`, 'Rote Tests gehen zurück an die Fehlerbehebung', tests, x => x.result === 'ok', ['Bestanden', 'Rot']);
      ranked('Zeit pro Agent', 'Wer wie lange gearbeitet hat', 'role', id => labels.role(id)); ranked('Zeit pro KI', 'Welcher Zugang wie stark genutzt wurde', 'engine', id => id);
    } else output.push(el('div', 'nothing', el('strong', '', steps.length ? 'Keine Aufträge in diesem Zeitraum' : 'Noch keine Aufträge ausgewertet'), el('p', '', steps.length ? 'Wähle einen längeren Zeitraum oder ein anderes Projekt.' : 'Die Diagramme füllen sich, sobald der erste Auftrag läuft.')));
    if (points.length > 1) { const series = [{name: 'CPU', key: 'cpu', tone: 'a', line: true, area: true}, {name: 'RAM', key: 'ram', tone: 'b', line: true}]; add(card('Auslastung des Rechners', 'Letzte 24 Stunden, unabhängig von Zeitraum und Projekt', series, [['Zeit', 'CPU', 'RAM'], ...points.map(p => [hour(p.at), `${p.cpu} %`, `${p.ram} %`]).reverse()], true), plot => lines(plot, points, series, now, 'Auslastung des Rechners')); }
    root.replaceChildren(...output, el('div', 'charts', ...cards)); for (const d of draws) d();
  };
}
