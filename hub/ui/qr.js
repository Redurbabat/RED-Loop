/** QR-Code selbst gezeichnet, damit kein Link an einen fremden Dienst geht. Bytes, Stufe M, Version 1 bis 10. */
const EC = [[10, 1, 16], [16, 1, 28], [26, 1, 44], [18, 2, 32], [24, 2, 43], [16, 4, 27], [18, 4, 31], [22, 2, 38, 2], [22, 3, 36, 2], [26, 4, 43, 1]];
const PLACES = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
const EXP = new Uint8Array(512), LOG = new Uint8Array(256); for (let i = 0, x = 1; i < 255; i++) { EXP[i] = EXP[i + 255] = x; LOG[x] = i; x = x << 1 ^ (x > 127 ? 0x11d : 0); }
const times = (a, b) => a && b ? EXP[LOG[a] + LOG[b]] : 0, MASK = [(r, c) => (r + c) % 2, r => r % 2, (r, c) => c % 3, (r, c) => (r + c) % 3, (r, c) => ((r >> 1) + Math.floor(c / 3)) % 2, (r, c) => r * c % 2 + r * c % 3, (r, c) => (r * c % 2 + r * c % 3) % 2, (r, c) => ((r + c) % 2 + r * c % 3) % 2];
function check(data, n) { let poly = [1]; for (let i = 0; i < n; i++) { const next = Array(poly.length + 1).fill(0); poly.forEach((p, j) => { next[j] ^= p; next[j + 1] ^= times(p, EXP[i]); }); poly = next; } const rest = [...data, ...Array(n).fill(0)]; for (let i = 0; i < data.length; i++) { const f = rest[i]; if (f) poly.forEach((p, j) => { rest[i + j] ^= times(p, f); }); } return rest.slice(data.length); }
const remainder = (value, poly, bits) => { let v = value << bits; for (let i = 31 - Math.clz32(v); v && i >= bits; i = 31 - Math.clz32(v)) v ^= poly << i - bits; return v; };
function penalty(m) {
  const n = m.length; let sum = 0, dark = 0; const lines = [...m, ...m.map((_, c) => m.map(r => r[c]))];
  for (const line of lines) { let same = 1; for (let i = 1; i <= n; i++) if (i < n && line[i] === line[i - 1]) same++; else { if (same >= 5) sum += same - 2; same = 1; } const s = line.join(''); for (let i = 0; i <= n - 11; i++) if (['10111010000', '00001011101'].includes(s.slice(i, i + 11))) sum += 40; }
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) { dark += m[r][c]; if (r && c && m[r][c] === m[r - 1][c] && m[r][c] === m[r][c - 1] && m[r][c] === m[r - 1][c - 1]) sum += 3; } return sum + Math.floor(Math.abs(dark * 20 / n / n - 10)) * 10;
}
/** Gibt die Zeilen mit 1 für dunkel zurück. */
export function qr(text, only = null) {
  const bytes = [...new TextEncoder().encode(text)], v = EC.findIndex(([, a, d, b = 0], i) => a * d + b * (d + 1) >= bytes.length + (i > 8 ? 3 : 2)) + 1; if (!v) throw new Error('Zu lang für einen QR-Code');
  const [ec, a, d, b = 0] = EC[v - 1], room = a * d + b * (d + 1), bits = [[4, 4], [bytes.length, v > 9 ? 16 : 8], ...bytes.map(x => [x, 8])].map(([x, n]) => x.toString(2).padStart(n, '0')).join('') + '0000', data = []; for (let i = 0; i < room * 8 && i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).padEnd(8, '0'), 2)); data.length = Math.min(data.length, room); for (let i = 0; data.length < room; i++) data.push(i % 2 ? 0x11 : 0xec);
  const blocks = []; for (let i = 0, at = 0; i < a + b; i++) { const n = i < a ? d : d + 1; blocks.push(data.slice(at, at += n)); } const checks = blocks.map(x => check(x, ec)), stream = []; for (let i = 0; i <= d; i++) for (const x of blocks) if (i < x.length) stream.push(x[i]); for (let i = 0; i < ec; i++) for (const x of checks) stream.push(x[i]);
  const n = 17 + 4 * v, base = Array.from({length: n}, () => Array(n).fill(null)), put = (r, c, x) => { if (r >= 0 && c >= 0 && r < n && c < n) base[r][c] = x; };
  for (const [y, x] of [[0, 0], [0, n - 7], [n - 7, 0]]) for (let r = -1; r < 8; r++) for (let c = -1; c < 8; c++) { const ring = Math.max(Math.abs(r - 3), Math.abs(c - 3)); put(y + r, x + c, ring === 2 || ring === 4 ? 0 : 1); }
  const places = PLACES[v - 1]; for (const r of places) for (const c of places) if (base[r][c] === null) for (let y = -2; y < 3; y++) for (let x = -2; x < 3; x++) put(r + y, c + x, Math.max(Math.abs(y), Math.abs(x)) === 1 ? 0 : 1);
  for (let i = 8; i < n - 8; i++) base[6][i] = base[i][6] = 1 - i % 2;
  const format = (m, mask) => { const f = (mask << 10 | remainder(mask, 0x537, 10)) ^ 0x5412; for (let i = 0; i < 15; i++) { const x = f >> i & 1; m[i < 6 ? i : i < 8 ? i + 1 : n - 15 + i][8] = x; m[8][i < 8 ? n - 1 - i : i === 8 ? 7 : 14 - i] = x; } m[n - 8][8] = 1; }; format(base, 0);
  if (v > 6) { const f = v << 12 | remainder(v, 0x1f25, 12); for (let i = 0; i < 18; i++) { const r = Math.floor(i / 3), c = n - 11 + i % 3; base[r][c] = base[c][r] = f >> i & 1; } }
  const spots = []; for (let c = n - 1, up = true; c > 0; c -= 2, up = !up) { if (c === 6) c--; for (let i = 0; i < n; i++) { const r = up ? n - 1 - i : i; for (const x of [c, c - 1]) if (base[r][x] === null) spots.push([r, x]); } }
  const draw = mask => { const m = base.map(r => [...r]); spots.forEach(([r, c], i) => { m[r][c] = (stream[i >> 3] >> 7 - (i & 7) & 1) ^ (MASK[mask](r, c) === 0 ? 1 : 0); }); format(m, mask); return m; };
  return only !== null ? draw(only) : MASK.map((_, i) => draw(i)).map(m => [penalty(m), m]).sort((x, y) => x[0] - y[0])[0][1];
}
/** Immer dunkel auf weiss mit Rand, sonst liest ihn nicht jede Kamera. */
export function qrPicture(text, label) {
  const m = qr(text), n = m.length + 8, ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), back = document.createElementNS(ns, 'rect'), front = document.createElementNS(ns, 'path');
  svg.setAttribute('viewBox', `0 0 ${n} ${n}`); svg.setAttribute('class', 'qr'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', label); svg.setAttribute('shape-rendering', 'crispEdges'); back.setAttribute('width', n); back.setAttribute('height', n); back.setAttribute('fill', '#fff'); front.setAttribute('fill', '#000');
  front.setAttribute('d', m.flatMap((r, y) => r.map((x, c) => x ? `M${c + 4} ${y + 4}h1v1h-1z` : '')).join('')); svg.append(back, front); return svg;
}
