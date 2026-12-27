/** Das Dashboard in 3D: ohne Bibliothek, auf einer normalen Zeichenfläche mit eigener Perspektive. */
export const css = (el, name) => getComputedStyle(el).getPropertyValue(name).trim();
const still = globalThis.matchMedia?.('(prefers-reduced-motion:reduce)') ?? {}, TAU = Math.PI * 2;
/** Zeichenfläche mit Ziehen zum Drehen. Gezeichnet wird nur, wenn man sie sieht. */
export function scene(canvas, {yaw, pitch, limits, paint, spin = 0, click}) {
  const cam = {yaw, pitch}, c = canvas.getContext('2d'); let visible = false, seen = false, frame = 0, last = 0, drag = null, mouse = null, size = {w: 0, h: 0};
  const spot = (p, d) => { const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch), x = p[0] * cy + p[2] * sy, z = -p[0] * sy + p[2] * cy, y = p[1] * cp - z * sp, depth = p[1] * sp + z * cp; return {x, y, z: depth, k: d / (d + depth)}; };
  const draw = time => { const w = canvas.clientWidth, h = canvas.clientHeight, s = devicePixelRatio; if (!w || !h) return; if (canvas.width !== Math.round(w * s) || canvas.height !== Math.round(h * s)) { canvas.width = Math.round(w * s); canvas.height = Math.round(h * s); } size = {w, h}; c.setTransform(s, 0, 0, s, 0, 0); c.clearRect(0, 0, w, h); paint({c, w, h, spot, time, mouse}); };
  const loop = time => { frame = 0; if (!visible || !seen || document.hidden) return; if (time - last > 32) { const dt = Math.min(100, time - last); last = time; if (!drag && !mouse && spin) cam.yaw += spin * dt; draw(time); } if (!still.matches && (spin || drag)) frame = requestAnimationFrame(loop); };
  const wake = () => { if (!frame && visible && seen) frame = requestAnimationFrame(t => { last = Math.min(last, t - 33); loop(t); }); };
  new ResizeObserver(wake).observe(canvas); new IntersectionObserver(([e]) => { seen = e.isIntersecting; wake(); }).observe(canvas); document.addEventListener('visibilitychange', wake);
  const at = e => { const b = canvas.getBoundingClientRect(); return {x: e.clientX - b.left, y: e.clientY - b.top}; };
  canvas.onpointerdown = e => { drag = {...at(e), yaw: cam.yaw, pitch: cam.pitch, far: false}; canvas.setPointerCapture(e.pointerId); };
  canvas.onpointermove = e => { const p = at(e); if (e.pointerType !== 'touch' || drag) mouse = p; if (drag) { if (Math.hypot(p.x - drag.x, p.y - drag.y) > 5) drag.far = true; cam.yaw = drag.yaw + (p.x - drag.x) * .006; if (limits?.yaw) cam.yaw = Math.max(limits.yaw[0], Math.min(limits.yaw[1], cam.yaw)); cam.pitch = Math.max(limits.pitch[0], Math.min(limits.pitch[1], drag.pitch + (e.pointerType === 'touch' ? 0 : (p.y - drag.y) * .005))); } wake(); };
  canvas.onpointerup = e => { const was = drag; drag = null; if (was && !was.far) click?.(at(e)); if (e.pointerType === 'touch' && spin) mouse = null; wake(); }; canvas.onpointercancel = () => { drag = mouse = null; wake(); }; canvas.onpointerleave = () => { if (!drag) { mouse = null; wake(); } };
  canvas.tabIndex = 0; canvas.addEventListener('keydown', e => { const d = {ArrowLeft: -.15, ArrowRight: .15}[e.key]; if (d) { e.preventDefault(); cam.yaw += d; if (limits?.yaw) cam.yaw = Math.max(limits.yaw[0], Math.min(limits.yaw[1], cam.yaw)); wake(); } });
  return {wake, show(on) { visible = on; wake(); }};
}

/** Das Netz: RED Loop in der Mitte, innen die KIs, aussen Projekte und Apps. Leuchtende Punkte sind echte laufende Arbeit. */
export function createNet(canvas, {now, open}) {
  let spots = [];
  const items = () => {
    const {state} = now(), ring = (list, radius, tilt, start) => list.map((x, i) => { const a = start + i / list.length * TAU; return {...x, p: [Math.cos(a) * radius, Math.sin(a) * tilt * radius, Math.sin(a) * radius]}; }), busy = new Set(state.running.map(r => state.tasks.find(t => t.id === r.id)?.project));
    const engines = ring(state.engines.map(e => ({id: `e${e.id}`, name: e.label, color: e.ready ? '--teal' : '--muted', r: .2, off: !e.ready, go: () => open('agenten')})), 1.3, .22, .4);
    const projects = ring(state.projects.slice(0, 14).map(p => ({id: `p${p.id}`, name: p.name, color: busy.has(p.id) ? '--accent' : p.health && !p.health.ok ? '--warn' : '--violet', r: .15, go: () => open('projekte', p.id)})), 2.35, -.16, .9);
    const apps = ring(state.apps.slice(0, 8).map(a => ({id: `a${a.id}`, name: a.name, color: a.ok === false ? '--muted' : '--sky', r: .1, off: a.ok === false, go: () => open('verbindungen')})), 2.95, .1, 0);
    return {engines, projects, apps};
  };
  const paint = ({c, w, h, spot, time, mouse}) => {
    const {engines, projects, apps} = items(), {state} = now(), k = Math.min(w / 7.6, h / 4.7), put = p => { const s = spot(p, 8); return {x: w / 2 + s.x * k * s.k, y: h / 2 - s.y * k * s.k, z: s.z, k: s.k}; }, color = name => css(canvas, name), all = [...engines, ...projects, ...apps].map(n => ({...n, at: put(n.p)})), find = id => all.find(n => n.id === id), core = {at: put([0, 0, 0])};
    c.lineWidth = 1; c.strokeStyle = color('--line'); for (const [r, tilt, any] of [[1.3, .22, 1], [2.35, -.16, projects.length], [2.95, .1, apps.length]]) if (any) { c.beginPath(); for (let i = 0; i <= 72; i++) { const a = i / 72 * TAU, q = put([Math.cos(a) * r, Math.sin(a) * tilt * r, Math.sin(a) * r]); i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y); } c.stroke(); }
    const arc = (a, b, from, to, width, alpha) => { const m = {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 - Math.hypot(a.x - b.x, a.y - b.y) * .28}, g = c.createLinearGradient(a.x, a.y, b.x + .01, b.y); g.addColorStop(0, from); g.addColorStop(1, to); c.strokeStyle = g; c.lineWidth = width; c.globalAlpha = alpha; c.beginPath(); c.moveTo(a.x, a.y); c.quadraticCurveTo(m.x, m.y, b.x, b.y); c.stroke(); c.globalAlpha = 1; return t => ({x: (1 - t) ** 2 * a.x + 2 * (1 - t) * t * m.x + t * t * b.x, y: (1 - t) ** 2 * a.y + 2 * (1 - t) * t * m.y + t * t * b.y}); };
    const red = color('--accent'); for (const n of all) arc(core.at, n.at, red, color(n.color), n.off ? 1 : 1.6, n.off ? .18 : n.at.z > 0 ? .3 : .55);
    for (const r of state.running) { const t = state.tasks.find(x => x.id === r.id), a = find(`e${r.engine ?? ''}`)?.at ?? core.at, b = find(`p${t?.project}`)?.at; if (!b) continue; const along = arc(a, b, color('--teal'), red, 3, 1); for (let i = 0; i < 4; i++) { const p = along(still.matches ? (i + 1) / 5 : (time / 1800 + i / 4) % 1); c.fillStyle = red; c.shadowColor = red; c.shadowBlur = 14; c.beginPath(); c.arc(p.x, p.y, 4, 0, TAU); c.fill(); } c.shadowBlur = 0; }
    const ball = (p, r, tint, glow) => { const g = c.createRadialGradient(p.x - r * .35, p.y - r * .4, r * .08, p.x, p.y, r); g.addColorStop(0, '#fff'); g.addColorStop(.28, tint); g.addColorStop(1, `color-mix(in srgb,${tint} 28%,#05060c)`); if (glow) { c.shadowColor = tint; c.shadowBlur = glow; } c.fillStyle = g; c.beginPath(); c.arc(p.x, p.y, r, 0, TAU); c.fill(); c.shadowBlur = 0; };
    const over = mouse && [...all].sort((a, b) => a.at.z - b.at.z).find(n => Math.hypot(n.at.x - mouse.x, n.at.y - mouse.y) < Math.max(20, n.r * k * n.at.k + 6)); canvas.style.cursor = over ? 'pointer' : 'grab';
    const order = [...all, {core: true, at: core.at}].sort((a, b) => b.at.z - a.at.z), pulse = state.running.length && !still.matches ? 1 + Math.sin(time / 400) * .05 : 1;
    for (const n of order) n.core ? ball(n.at, .46 * k * pulse, color('--fill'), state.running.length ? 46 : 26) : ball(n.at, n.r * k * n.at.k * (n === over ? 1.25 : 1), color(n.color), n.off ? 0 : 12);
    // Namen: die nächsten zuerst. Was sich überdecken würde, erscheint beim Drüberfahren.
    c.font = `600 ${w > 1000 ? 17 : 13}px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; const used = [{x: core.at.x - .46 * k, y: core.at.y - .46 * k, w: .92 * k, h: .92 * k}], back = color('--card'), text = color('--text');
    for (const n of [...all].sort((a, b) => (b === over) - (a === over) || a.at.z - b.at.z)) { const name = n.name.length > 20 ? `${n.name.slice(0, 19)}…` : n.name, tw = c.measureText(name).width + 14, r = n.r * k * n.at.k + 5, free = b => !used.some(u => b.x < u.x + u.w && u.x < b.x + b.w && b.y < u.y + u.h && u.y < b.y + b.h), left = Math.max(4, Math.min(w - tw - 4, n.at.x - tw / 2)), spots = [n.at.y + r, n.at.y - r - 22].map(y => ({x: left, y: Math.max(30, Math.min(h - 26, y)), w: tw, h: 22})), box = spots.find(free) ?? (n === over ? spots[0] : null); if (!box) continue; used.push(box); c.globalAlpha = .88; c.fillStyle = back; c.beginPath(); c.roundRect(box.x, box.y, box.w, box.h, 6); c.fill(); c.globalAlpha = 1; c.fillStyle = text; c.fillText(name, box.x + tw / 2, box.y + 11.5); }
    spots = all;
    canvas.setAttribute('aria-label', `Netz in 3D: ${engines.filter(e => !e.off).length} von ${engines.length} KIs bereit, ${state.projects.length} Projekte, ${state.apps.length} Apps, ${state.running.length} Aufträge laufen. Pfeiltasten drehen.`);
  };
  return scene(canvas, {yaw: .5, pitch: -.42, limits: {pitch: [-1, .1]}, spin: .00012, paint, click: p => { const n = [...spots].sort((a, b) => a.at.z - b.at.z).find(n => Math.hypot(n.at.x - p.x, n.at.y - p.y) < 24); n?.go(); }});
}

export const DAYS = 14; const HOUR = 3_600_000;
/** Minuten KI-Arbeit pro Stunde und Tag. Lange Schritte verteilen sich auf ihre Stunden. */
export function workHours(steps, now) {
  const midnight = new Date(now); midnight.setHours(0, 0, 0, 0); const days = Array.from({length: DAYS}, (_, i) => { const d = new Date(midnight); d.setDate(d.getDate() - (DAYS - 1 - i)); return {at: d.getTime(), hours: new Array(24).fill(0)}; });
  for (const s of steps) { if (!s.engine || s.at < days[0].at - 86_400_000) continue; for (let t = s.at - s.ms, left = s.ms; left > 0;) { const part = Math.min(left, HOUR - t % HOUR), d = new Date(t), day = days.findLast(x => x.at <= t); if (day && t <= now) day.hours[d.getHours()] += part / 60_000; t += part; left -= part; } }
  return days;
}
/** Die Landschaft: jede Kurve ist ein Tag, vorne ist der letzte gewählte. */
export function createLand(canvas, tip, {data}) {
  const smooth = (v, i, t) => { const p = j => v[Math.max(0, Math.min(23, j))], [a, b, c, d] = [p(i - 1), p(i), p(i + 1), p(i + 2)]; return Math.max(0, .5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3)); };
  const paint = ({c, w, h, spot, mouse}) => {
    const days = data(); if (!days) return; const top = Math.max(10, ...days.flatMap(d => d.hours)), raw = (x, y, z) => { const s = spot([(x / 23 - .5) * 6, y / top * 1.9 - .75, (.5 - z / (DAYS - 1)) * 3.6], 9); return [s.x * s.k, -s.y * s.k]; }, box = [0, 23].flatMap(x => [raw(x, 0, 0), raw(x, top, 0), raw(x, top, DAYS - 1), raw(x, 0, DAYS + .3)]), xs = box.map(p => p[0]), ys = box.map(p => p[1]), left = Math.min(...xs), high = Math.min(...ys), wide = Math.max(...xs) - left, tall = Math.max(...ys) - high, fx = (w - 104) / wide, fy = (h - 34) / tall, kx = Math.min(fx, fy * 1.5), ky = Math.min(fy, fx * 1.6), put = (x, y, z) => { const p = raw(x, y, z); return {x: 56 + (w - 104 - wide * kx) / 2 + (p[0] - left) * kx, y: 8 + (h - 34 - tall * ky) / 2 + (p[1] - high) * ky}; }, teal = css(canvas, '--tone-a'), red = css(canvas, '--accent'), card = css(canvas, '--card'), muted = css(canvas, '--muted'), line = css(canvas, '--line'); let best = null;
    c.strokeStyle = line; c.lineWidth = 1; for (let x = 0; x <= 23; x += 23 / 4) { const a = put(x, 0, 0), b = put(x, 0, DAYS - 1); c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke(); }
    days.forEach((day, z) => {
      const today = z === DAYS - 1, points = []; for (let i = 0; i < 23; i++) for (let t = 0; t < 1; t += .125) points.push(put(i + t, smooth(day.hours, i, t), z)); points.push(put(23, day.hours[23], z)); const a = put(0, 0, z), b = put(23, 0, z), high = Math.min(...points.map(p => p.y)), tint = today ? red : teal;
      c.beginPath(); c.moveTo(a.x, a.y); for (const p of points) c.lineTo(p.x, p.y); c.lineTo(b.x, b.y); c.closePath(); c.globalAlpha = .82; c.fillStyle = card; c.fill(); const g = c.createLinearGradient(0, Math.min(high, a.y - 1), 0, Math.max(a.y, b.y)); g.addColorStop(0, tint); g.addColorStop(1, `color-mix(in srgb,${tint} 0%,transparent)`); c.globalAlpha = .5; c.fillStyle = g; c.fill();
      c.globalAlpha = today ? 1 : .45 + .5 * z / DAYS; c.beginPath(); points.forEach((p, i) => i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)); c.strokeStyle = tint; c.lineWidth = today ? 2.5 : 1.8; c.lineJoin = 'round'; c.stroke(); c.globalAlpha = 1;
      if (mouse) day.hours.forEach((v, x) => { const p = put(x, v, z), d = Math.hypot(p.x - mouse.x, p.y - mouse.y); if (d < 26 && (!best || d <= best.d)) best = {d, p, x, v, day}; });
    });
    c.font = '13px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif'; c.fillStyle = muted; c.textAlign = 'center'; for (const x of [0, 6, 12, 18, 23]) { const p = put(x, 0, DAYS + .3); c.fillText(x === 23 ? '23 Uhr' : String(x), p.x, p.y + 12); }
    c.textAlign = 'right'; for (const z of [0, 7, DAYS - 1]) { const p = put(-.5, 0, z), label = new Date(days[z].at).toDateString() === new Date().toDateString() ? 'Heute' : new Date(days[z].at).toLocaleDateString('de-CH', {day: 'numeric', month: 'numeric'}); c.fillText(label, Math.max(p.x, c.measureText(label).width + 2), p.y + 4); }
    tip.hidden = !best; if (best) { c.fillStyle = css(canvas, '--text'); c.beginPath(); c.arc(best.p.x, best.p.y, 4.5, 0, TAU); c.fill(); tip.textContent = `${new Date(best.day.at).toLocaleDateString('de-CH', {weekday: 'short', day: 'numeric', month: 'long'})}, ${best.x} Uhr: ${Math.round(best.v)} min`; tip.style.left = `${Math.max(0, Math.min(w - tip.offsetWidth, best.p.x - tip.offsetWidth / 2))}px`; tip.style.top = `${Math.max(0, best.p.y - 44)}px`; }
  };
  return scene(canvas, {yaw: -.32, pitch: -.5, limits: {yaw: [-.75, .75], pitch: [-1, -.2]}, paint});
}
