import {crc32, deflateSync, inflateSync} from 'node:zlib';

/** Liest PNG ohne Zusatzpaket. Andere Arten (16 Bit, verschachtelt) geben null, dann gibt es eben keinen Vergleich. */
export function readPng(data) {
  if (data.length < 33 || data.readUInt32BE(0) !== 0x89504e47) return null; const parts = []; let head, palette, alpha;
  for (let at = 8; at + 12 <= data.length;) { const size = data.readUInt32BE(at), type = data.toString('latin1', at + 4, at + 8), body = data.subarray(at + 8, at + 8 + size); at += 12 + size; if (type === 'IHDR') head = body; else if (type === 'PLTE') palette = body; else if (type === 'tRNS') alpha = body; else if (type === 'IDAT') parts.push(body); else if (type === 'IEND') break; }
  const width = head.readUInt32BE(0), height = head.readUInt32BE(4), depth = head[8], color = head[9], channels = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}[color]; if (depth !== 8 || head[12] || !channels || width * height > 60e6 || !width || !height) return null;
  const line = width * channels; let raw; try { raw = inflateSync(Buffer.concat(parts), {maxOutputLength: (line + 1) * height}); } catch { return null; } if (raw.length < (line + 1) * height) return null;
  const out = Buffer.alloc(width * height * 4); let before = Buffer.alloc(line);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (line + 1)], row = raw.subarray(y * (line + 1) + 1, (y + 1) * (line + 1));
    if (filter) for (let i = 0; i < line; i++) { const a = i >= channels ? row[i - channels] : 0, b = before[i], c = i >= channels ? before[i - channels] : 0; let add = a; if (filter === 2) add = b; else if (filter === 3) add = (a + b) >> 1; else if (filter === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; } row[i] = row[i] + add; }
    for (let x = 0; x < width; x++) { const i = x * channels, o = (y * width + x) * 4; if (color === 3) { const n = row[i]; out[o] = palette[n * 3]; out[o + 1] = palette[n * 3 + 1]; out[o + 2] = palette[n * 3 + 2]; out[o + 3] = alpha?.[n] ?? 255; } else if (channels < 3) { out[o] = out[o + 1] = out[o + 2] = row[i]; out[o + 3] = channels === 2 ? row[i + 1] : 255; } else { out[o] = row[i]; out[o + 1] = row[i + 1]; out[o + 2] = row[i + 2]; out[o + 3] = channels === 4 ? row[i + 3] : 255; } }
    before = row;
  }
  return {width, height, data: out};
}
export function writePng({width, height, data}) {
  const raw = Buffer.alloc((width * 4 + 1) * height); for (let y = 0; y < height; y++) data.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  const chunk = (type, body) => { const b = Buffer.alloc(12 + body.length); b.writeUInt32BE(body.length); b.write(type, 4, 'latin1'); body.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + body.length)), 8 + body.length); return b; }, head = Buffer.alloc(13);
  head.writeUInt32BE(width); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 6; return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, {level: 6})), chunk('IEND', Buffer.alloc(0))]);
}
/** Vergleicht zwei Bilder Punkt für Punkt. Winzige Unterschiede durch Kantenglättung zählen nicht. `picture` zeigt blass, was gleich blieb, und rot umrahmt, was anders ist. */
export function comparePng(a, b, {step = 24, least = 40} = {}) {
  const x = readPng(a), y = readPng(b); if (!x || !y) return null;
  const width = y.width, height = y.height, sized = x.width !== width || x.height !== height, cols = Math.ceil(width / step), rows = Math.ceil(height / step), cells = new Uint32Array(cols * rows), out = Buffer.alloc(width * height * 4); let changed = 0;
  for (let r = 0; r < height; r++) for (let c = 0; c < width; c++) {
    const o = (r * width + c) * 4, i = r < x.height && c < x.width ? (r * x.width + c) * 4 : -1, d = i < 0 ? 999 : Math.abs(x.data[i] - y.data[o]) + Math.abs(x.data[i + 1] - y.data[o + 1]) + Math.abs(x.data[i + 2] - y.data[o + 2]) + Math.abs(x.data[i + 3] - y.data[o + 3]);
    if (d > least) { changed++; cells[Math.floor(r / step) * cols + Math.floor(c / step)]++; }
    for (let k = 0; k < 3; k++) out[o + k] = d > least ? y.data[o + k] : 255 - (255 - y.data[o + k]) * .35; out[o + 3] = 255;
  }
  // Nachbarfelder gehören zur selben Stelle.
  const seen = new Uint8Array(cells.length), places = []; for (let n = 0; n < cells.length; n++) if (cells[n] > 2 && !seen[n]) { const box = {left: cols, top: rows, right: 0, bottom: 0, dots: 0}, todo = [n]; seen[n] = 1; while (todo.length) { const m = todo.pop(), cx = m % cols, cy = Math.floor(m / cols); box.dots += cells[m]; box.left = Math.min(box.left, cx); box.right = Math.max(box.right, cx + 1); box.top = Math.min(box.top, cy); box.bottom = Math.max(box.bottom, cy + 1); for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const q = (cy + dy) * cols + cx + dx; if (cx + dx >= 0 && cx + dx < cols && cy + dy >= 0 && cy + dy < rows && cells[q] > 2 && !seen[q]) { seen[q] = 1; todo.push(q); } } } places.push(box); }
  places.sort((p, q) => q.dots - p.dots); const list = places.slice(0, 20).map(p => ({x: p.left * step, y: p.top * step, width: Math.min(width, p.right * step) - p.left * step, height: Math.min(height, p.bottom * step) - p.top * step})), thick = Math.max(2, Math.round(width / 500));
  for (const p of list) for (let r = p.y; r < p.y + p.height; r++) for (let c = p.x; c < p.x + p.width; c++) if (r < p.y + thick || r >= p.y + p.height - thick || c < p.x + thick || c >= p.x + p.width - thick) { const o = (r * width + c) * 4; out[o] = 214; out[o + 1] = 31; out[o + 2] = 63; }
  return {share: changed / (width * height), places: list, sized, picture: writePng({width, height, data: out})};
}
