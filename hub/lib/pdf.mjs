/** Holt den Text aus einer PDF-Datei, ohne Zusatzprogramm. Gescannte Seiten enthalten nur Bilder und bleiben leer, verschlüsselte Dateien auch. */
import {readFile, stat} from 'node:fs/promises';
import {Worker, parentPort, workerData} from 'node:worker_threads';
import {constants, inflateSync} from 'node:zlib';

const MOST = 400_000, WHITE = /[\0\t\n\f\r ]/, END = /[\0\t\n\f\r ()<>[\]{}/%]/;
class Ref { constructor(n) { this.n = n; } }
class Name { constructor(v) { this.v = v; } }
class Op { constructor(v) { this.v = v; } }
class Raw { constructor(v) { this.v = v; } }
const EOF = Symbol('Ende'), CLOSE = Symbol('zu');

/** Liest Werte aus der PDF-Schreibweise. Zahlen, Namen, Texte, Listen und Verzeichnisse. */
class Reader {
  constructor(s, at = 0) { this.s = s; this.at = at; }
  skip() { for (;;) { while (this.at < this.s.length && WHITE.test(this.s[this.at])) this.at++; if (this.s[this.at] !== '%') return; while (this.at < this.s.length && !/[\r\n]/.test(this.s[this.at])) this.at++; } }
  word() { const from = this.at; while (this.at < this.s.length && !END.test(this.s[this.at])) this.at++; return this.s.slice(from, this.at); }
  next(deep = 0) {
    this.skip(); const {s} = this, c = s[this.at]; if (c === undefined) return EOF; if (deep > 60) throw new Error('zu tief');
    if (c === '/') { this.at++; return new Name(this.word().replace(/#([0-9a-f]{2})/gi, (_, x) => String.fromCharCode(parseInt(x, 16)))); }
    if (c === '(') return this.text();
    if (c === '<' && s[this.at + 1] === '<') { this.at += 2; const d = {}; for (;;) { const k = this.next(deep + 1); if (k === EOF || k === CLOSE) return d; if (!(k instanceof Name)) continue; const v = this.next(deep + 1); if (v === EOF || v === CLOSE) return d; d[`/${k.v}`] = v; } }
    if (c === '<') { const to = s.indexOf('>', this.at), hex = s.slice(this.at + 1, to < 0 ? s.length : to).replace(/[^0-9a-f]/gi, ''); this.at = to < 0 ? s.length : to + 1; return new Raw((hex.length % 2 ? `${hex}0` : hex).replace(/../g, x => String.fromCharCode(parseInt(x, 16)))); }
    if (c === '>') { this.at += s[this.at + 1] === '>' ? 2 : 1; return CLOSE; }
    if (c === '[') { this.at++; const list = []; for (;;) { const v = this.next(deep + 1); if (v === EOF || v === CLOSE) return list; list.push(v); } }
    if (c === ']') { this.at++; return CLOSE; } if (END.test(c)) { this.at++; return new Op(c); }
    const w = this.word(); if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(w)) return w === 'true' ? true : w === 'false' ? false : w === 'null' ? null : new Op(w);
    if (/^\d+$/.test(w) && !this.plain) { const m = /\s+\d+\s+R(?![\w])/y; m.lastIndex = this.at; if (m.test(s)) { this.at = m.lastIndex; return new Ref(Number(w)); } } return Number(w);
  }
  text() {
    const {s} = this; let out = '', open = 1; this.at++;
    while (this.at < s.length) {
      const c = s[this.at++]; if (c === '(') open++; else if (c === ')' && !--open) break; if (c !== '\\') { out += c; continue; }
      const e = s[this.at++]; if (/[0-7]/.test(e ?? '')) { let o = e; while (o.length < 3 && /[0-7]/.test(s[this.at] ?? '')) o += s[this.at++]; out += String.fromCharCode(parseInt(o, 8) & 255); } else if (e === '\r') { if (s[this.at] === '\n') this.at++; } else if (e !== '\n' && e !== undefined) out += {n: '\n', r: '\r', t: '\t', b: '\b', f: '\f'}[e] ?? e;
    }
    return new Raw(out);
  }
}

const list = v => Array.isArray(v) ? v : v === undefined || v === null ? [] : [v];
function base85(s) { const out = []; let g = []; s = s.replace(/\s/g, '').replace(/^<~/, '').replace(/~>[^]*$/, ''); const put = n => { let v = 0; for (const x of g) v = v * 85 + x; for (let i = 3; i > 3 - n; i--) out.push(Math.floor(v / 256 ** i) & 255); g = []; }; for (const c of s) { if (c === 'z' && !g.length) { out.push(0, 0, 0, 0); continue; } g.push(c.charCodeAt(0) - 33); if (g.length === 5) put(4); } if (g.length > 1) { const n = g.length - 1; while (g.length < 5) g.push(84); put(n); } return Buffer.from(out); }
/** Manche Dateien speichern Zeilen als Unterschied zur vorigen Zeile. */
function undo(data, {'/Predictor': p = 1, '/Columns': cols = 1, '/Colors': colors = 1, '/BitsPerComponent': bits = 8}) {
  if (p < 10) return data; const bpp = Math.max(1, colors * bits >> 3), row = Math.ceil(cols * colors * bits / 8), n = Math.floor(data.length / (row + 1)), out = Buffer.alloc(n * row);
  for (let y = 0; y < n; y++) { const f = data[y * (row + 1)]; for (let x = 0; x < row; x++) { const a = x >= bpp ? out[y * row + x - bpp] : 0, b = y ? out[(y - 1) * row + x] : 0, c = y && x >= bpp ? out[(y - 1) * row + x - bpp] : 0, q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); out[y * row + x] = data[y * (row + 1) + 1 + x] + [0, a, b, a + b >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f]; } } return out;
}

const GLYPHS = {space: ' ', exclam: '!', quotedbl: '"', numbersign: '#', dollar: '$', percent: '%', ampersand: '&', quotesingle: '\'', parenleft: '(', parenright: ')', asterisk: '*', plus: '+', comma: ',', hyphen: '-', period: '.', slash: '/', zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', colon: ':', semicolon: ';', less: '<', equal: '=', greater: '>', question: '?', at: '@', bracketleft: '[', backslash: '\\', bracketright: ']', underscore: '_', braceleft: '{', bar: '|', braceright: '}', asciitilde: '~', quoteleft: '‘', quoteright: '’', quotedblleft: '“', quotedblright: '”', quotedblbase: '„', quotesinglbase: '‚', guillemotleft: '«', guillemotright: '»', guilsinglleft: '‹', guilsinglright: '›', endash: '–', emdash: '—', bullet: '•', ellipsis: '…', fi: 'fi', fl: 'fl', ff: 'ff', ffi: 'ffi', ffl: 'ffl', germandbls: 'ß', degree: '°', section: '§', paragraph: '¶', copyright: '©', registered: '®', trademark: '™', Euro: '€', sterling: '£', multiply: '×', divide: '÷', plusminus: '±', minus: '−', periodcentered: '·', ae: 'æ', AE: 'Æ', oe: 'œ', OE: 'Œ', oslash: 'ø', Oslash: 'Ø', dotlessi: 'ı', nbspace: ' '};
const MARKS = {dieresis: '\u0308', acute: '\u0301', grave: '\u0300', circumflex: '\u0302', tilde: '\u0303', cedilla: '\u0327', caron: '\u030c', ring: '\u030a', breve: '\u0306', ogonek: '\u0328', dotaccent: '\u0307', macron: '\u0304'};
function glyph(n) { n = n.split('.')[0]; if (GLYPHS[n]) return GLYPHS[n]; if (/^[A-Za-z]$/.test(n)) return n; const u = /^uni([0-9A-F]{4})|^u([0-9A-F]{4,6})$/.exec(n), code = u && parseInt(u[1] ?? u[2], 16); if (u) return code <= 0x10ffff ? String.fromCodePoint(code) : ''; const m = /^([A-Za-z])([a-z]+)$/.exec(n); return m && MARKS[m[2]] ? (m[1] + MARKS[m[2]]).normalize('NFC') : ''; }
const utf16 = s => { let out = ''; for (let i = 0; i + 1 < s.length; i += 2) out += String.fromCharCode(s.charCodeAt(i) << 8 | s.charCodeAt(i + 1)); return out; }, num = s => { let n = 0; for (let i = 0; i < s.length; i++) n = n * 256 + s.charCodeAt(i); return n; };
/** Tabelle von Zeichennummern zu Buchstaben. */
function readMap(s) {
  const r = new Reader(s), map = new Map(), sizes = new Set(); let args = [];
  for (let v; (v = r.next()) !== EOF;) {
    if (!(v instanceof Op)) { args.push(v); if (args.length > 100_000) break; continue; }
    if (v.v === 'endcodespacerange') for (const x of args) if (x instanceof Raw) sizes.add(x.v.length);
    if (v.v === 'endbfchar') for (let i = 0; i + 1 < args.length; i += 2) if (args[i] instanceof Raw && args[i + 1] instanceof Raw) map.set(num(args[i].v), utf16(args[i + 1].v));
    if (v.v === 'endbfrange') for (let i = 0; i + 2 < args.length; i += 3) { const [a, b, to] = args.slice(i, i + 3); if (!(a instanceof Raw && b instanceof Raw)) continue; const from = num(a.v), last = Math.min(num(b.v), from + 65_535); for (let c = from; c <= last; c++) if (Array.isArray(to)) { if (to[c - from] instanceof Raw) map.set(c, utf16(to[c - from].v)); } else if (to instanceof Raw) { const t = utf16(to.v); map.set(c, t.slice(0, -1) + String.fromCharCode(t.charCodeAt(t.length - 1) + c - from)); } }
    args = [];
  }
  return {map, size: sizes.size === 1 ? [...sizes][0] : null};
}
const times = (m, n) => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]], ONE = [1, 0, 0, 1, 0, 0];

/** Liest die ganze Datei. `locked` heisst verschlüsselt. */
export function readPdf(data) {
  const s = data.toString('latin1'), objects = new Map(), find = /(\d+)\s+\d+\s+obj\b/g; let budget = 300_000_000, locked = false, root = null;
  const get = v => { for (let i = 0; v instanceof Ref && i < 20; i++) v = objects.get(v.n); return v instanceof Ref ? undefined : v; };
  const plain = d => Object.fromEntries(Object.entries(d ?? {}).map(([k, v]) => [k, get(v)]));
  const open = o => {
    if (!o?.raw) return ''; let out = o.raw; const parms = list(get(o['/DecodeParms']));
    for (const [i, f] of list(get(o['/Filter'])).entries()) { const n = get(f)?.v; if (/^(FlateDecode|Fl)$/.test(n)) { out = undo(inflateSync(out, {finishFlush: constants.Z_SYNC_FLUSH, maxOutputLength: Math.max(1, Math.min(budget, 80_000_000))}), plain(get(parms[i]))); budget -= out.length; } else if (/^(ASCII85Decode|A85)$/.test(n)) out = base85(out.toString('latin1')); else if (/^(ASCIIHexDecode|AHx)$/.test(n)) out = Buffer.from(out.toString('latin1').replace(/>[^]*$/, '').replace(/[^0-9a-f]/gi, ''), 'hex'); else return ''; }
    return out.toString('latin1');
  };
  for (let m; (m = find.exec(s));) {
    const r = new Reader(s, find.lastIndex); let v; try { v = r.next(); } catch { continue; } if (v === EOF || v === CLOSE) continue; r.skip();
    if (v && typeof v === 'object' && s.startsWith('stream', r.at)) { let from = r.at + 6; if (s[from] === '\r') from++; if (s[from] === '\n') from++; const n = v['/Length'], sure = Number.isInteger(n) && /^\s*endstream/.test(s.slice(from + n, from + n + 20)); let to = sure ? from + n : s.indexOf('endstream', from); if (to < 0) to = s.length; v.raw = data.subarray(from, to); r.at = to; if (v['/Type']?.v === 'XRef') { root = v['/Root'] ?? root; if (v['/Encrypt']) locked = true; } }
    objects.set(Number(m[1]), v); find.lastIndex = r.at;
  }
  for (const m of s.matchAll(/\btrailer\b/g)) { try { const d = new Reader(s, m.index + 7).next(); root = d['/Root'] ?? root; if (d['/Encrypt']) locked = true; } catch { /* ein kaputtes Ende schadet nicht */ } }
  if (locked) return {pages: 0, text: '', locked};
  for (const o of [...objects.values()]) if (o?.['/Type']?.v === 'ObjStm') try { const t = open(o), head = new Reader(t); head.plain = true; const n = get(o['/N']), first = get(o['/First']), spots = []; for (let i = 0; i < n; i++) spots.push([head.next(), head.next()]); for (const [id, at] of spots) if (Number.isInteger(id) && !objects.has(id)) objects.set(id, new Reader(t, first + at).next()); } catch { /* unlesbarer Behälter: der Rest geht trotzdem */ }

  const fonts = new Map(), width = (l, n) => typeof get(l) === 'number' ? get(l) : n;
  const fontOf = f => {
    if (fonts.has(f)) return fonts.get(f); const kind = get(f['/Subtype'])?.v, wide = kind === 'Type0', cmap = get(f['/ToUnicode']), enc = get(f['/Encoding']); let to = null; try { if (cmap?.raw) to = readMap(open(cmap)); } catch { /* ohne Tabelle weiter */ }
    const w = new Map(); let usual = 500, scale = .001;
    if (wide) { const d = get(list(get(f['/DescendantFonts']))[0]) ?? {}, l = list(get(d['/W'])).map(get); usual = width(d['/DW'], 1000); for (let i = 0; i < l.length;) { if (Array.isArray(l[i + 1])) { l[i + 1].forEach((x, n) => w.set(l[i] + n, width(x, usual))); i += 2; } else { for (let c = l[i]; c <= Math.min(l[i + 1], l[i] + 65_535); c++) w.set(c, l[i + 2]); i += 3; } } }
    else { const first = width(f['/FirstChar'], 0); list(get(f['/Widths'])).forEach((x, i) => w.set(first + i, width(x, usual))); if (kind === 'Type3') scale = Math.abs(get(list(get(f['/FontMatrix']))[0]) ?? .001); }
    const set = new TextDecoder((enc?.v ?? get(enc?.['/BaseEncoding'])?.v) === 'MacRomanEncoding' ? 'macintosh' : 'windows-1252'), own = new Map(); let at = 0; for (const x of list(get(enc?.['/Differences'])).map(get)) if (typeof x === 'number') at = x; else if (x instanceof Name) own.set(at++, glyph(x.v));
    const step = wide ? 2 : 1, out = {read(t) { const chars = []; for (let i = 0; i + step <= t.length; i += step) { const c = num(t.slice(i, i + step)); chars.push([to?.map.get(c) ?? (wide ? '' : own.get(c) ?? set.decode(Uint8Array.of(c))), (w.get(c) ?? usual) * scale, !wide && c === 32]); } return chars; }}; fonts.set(f, out); return out;
  };

  let all = '', pages = 0; const seen = new Set();
  const page = (content, resources) => {
    let out = '', last = null;
    const put = (text, x, y, end, size) => { if (!text) return; if (last) { const dy = Math.abs(y - last.y), h = Math.max(size, last.size, 1); if (dy > h * .5) out += dy > h * 1.9 ? '\n\n' : '\n'; else if ((x - last.end > h * .18 || x < last.end - h * 2) && !/\s$/.test(out) && !/^\s/.test(text)) out += ' '; } out += text; last = {y, end, size}; };
    const draw = (code, res, base, deep) => {
      const r = new Reader(code); r.plain = true; let args = [], ctm = base, tm = ONE, line = ONE, f = null, size = 1, lead = 0, gap = 0, words = 0, stretch = 1; const kept = [], named = (k, n) => get(get(get(res)?.[k])?.[`/${n}`]);
      const move = (x, y) => { line = times([1, 0, 0, 1, x, y], line); tm = line; }, shift = x => { tm = times([1, 0, 0, 1, x, 0], tm); };
      const show = t => { if (!f || !(t instanceof Raw)) return; let text = ''; const a = times(tm, ctm); for (const [c, w, space] of f.read(t.v)) { text += c; shift((w * size + gap + (space ? words : 0)) * stretch); } const b = times(tm, ctm); put(text.replace(/[\0-\x08\x0b-\x1f\u00ad]/g, ''), a[4], a[5], b[4], Math.abs(size) * Math.hypot(a[2], a[3])); };
      for (let v; (v = r.next()) !== EOF;) {
        if (!(v instanceof Op)) { args.push(v); if (args.length > 5000) args = []; continue; } const n = args.map(x => typeof x === 'number' ? x : 0);
        switch (v.v) {
          case 'q': kept.push([ctm, f, size, lead, gap, words, stretch]); break; case 'Q': if (kept.length) [ctm, f, size, lead, gap, words, stretch] = kept.pop(); break;
          case 'cm': if (n.length >= 6) ctm = times(n.slice(-6), ctm); break; case 'BT': tm = line = ONE; break;
          case 'Tf': { const o = args[0] instanceof Name ? named('/Font', args[0].v) : null; f = o ? fontOf(o) : null; size = n[1] ?? 1; break; }
          case 'Tm': if (n.length >= 6) tm = line = n.slice(-6); break; case 'Td': move(n[0] ?? 0, n[1] ?? 0); break; case 'TD': lead = -(n[1] ?? 0); move(n[0] ?? 0, n[1] ?? 0); break; case 'T*': move(0, -lead); break;
          case 'TL': lead = n[0] ?? 0; break; case 'Tc': gap = n[0] ?? 0; break; case 'Tw': words = n[0] ?? 0; break; case 'Tz': stretch = (n[0] ?? 100) / 100; break;
          case 'Tj': show(args[0]); break; case '\'': move(0, -lead); show(args[0]); break; case '"': words = n[0] ?? 0; gap = n[1] ?? 0; move(0, -lead); show(args[2]); break;
          case 'TJ': for (const x of list(args[0])) if (typeof x === 'number') shift(-x / 1000 * size * stretch); else show(x); break;
          case 'Do': { const o = args[0] instanceof Name ? named('/XObject', args[0].v) : null; if (o?.raw && get(o['/Subtype'])?.v === 'Form' && deep < 8) try { const m = list(get(o['/Matrix'])).map(get); draw(open(o), o['/Resources'] ?? res, m.length === 6 ? times(m, ctm) : ctm, deep + 1); } catch { /* dieses Teil fehlt dann */ } break; }
          // Bilder mitten im Text überspringen, ihre Daten sehen sonst wie Befehle aus.
          case 'ID': { const m = /\sEI(?=[\s]|$)/g; m.lastIndex = r.at; r.at = m.test(code) ? m.lastIndex : code.length; break; } default:
        }
        args = []; if (out.length > MOST) return;
      }
    };
    draw(content, resources, ONE, 0); return out.replace(/[ \t]+\n/g, '\n').trim();
  };
  const walk = (ref, res, deep) => {
    const o = get(ref); if (!o || seen.has(o) || deep > 40 || all.length > MOST) return; seen.add(o); res = o['/Resources'] ?? res; const kids = get(o['/Kids']); if (Array.isArray(kids)) { for (const k of kids) walk(k, res, deep + 1); return; }
    pages++; let text = ''; try { text = page(list(get(o['/Contents'])).map(x => open(get(x))).join('\n'), res); } catch { /* eine kaputte Seite hält den Rest nicht auf */ } if (text) all += `${all ? '\n\n' : ''}[Seite ${pages}]\n${text}`;
  };
  const top = get(get(root)?.['/Pages']); if (top) walk(top, null, 0); if (!pages) for (const o of objects.values()) if (o?.['/Type']?.v === 'Page') walk(o, null, 0);
  return {pages, text: all.slice(0, MOST), locked: false};
}

const cache = new Map();
/** Eigener Arbeiter mit Zeit- und Speichergrenze: Eine kaputte Datei hält RED Loop nicht auf. */
export async function pdfText(file, {timeout = 20_000} = {}) {
  const s = await stat(file), key = `${file}|${s.size}|${s.mtimeMs}`; if (cache.has(key)) return cache.get(key);
  const out = await new Promise(done => {
    const w = new Worker(new URL(import.meta.url), {workerData: {pdf: file}, resourceLimits: {maxOldGenerationSizeMb: 768}, execArgv: []}), stop = r => { clearTimeout(timer); done(r); w.terminate(); }, timer = setTimeout(() => stop({pages: 0, text: '', failed: true}), timeout);
    w.on('message', stop); w.on('error', () => stop({pages: 0, text: '', failed: true})); w.on('exit', () => stop({pages: 0, text: '', failed: true}));
  });
  cache.set(key, out); if (cache.size > 30) cache.delete(cache.keys().next().value); return out;
}
if (workerData?.pdf) { let out; try { out = readPdf(await readFile(workerData.pdf)); } catch { out = {pages: 0, text: '', failed: true}; } parentPort.postMessage(out); }
