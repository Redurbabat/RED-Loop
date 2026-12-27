/** Sammelt alle deutschen Texte der Oberfläche. «node hub/sprachen/suchen.mjs» zeigt, was in en.json noch fehlt. */
import {readFileSync, readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const REGEX_BEFORE = /(?:^|[=(,:;!&|?{}\[+>~%^*]|\b(?:return|typeof|case|in|of|do|else))\s*$/;
/** Zerlegt JavaScript in Texte. Aus `Seit ${x} Tagen` wird «Seit {0} Tagen», Texte in den Klammern zählen für sich. */
export function stringsOf(code) {
  const out = []; let at = 0;
  const run = end => { let depth = 0; while (at < code.length) {
    const c = code[at], two = code.slice(at, at + 2);
    if (two === '//') { at = code.indexOf('\n', at); if (at < 0) at = code.length; continue; } if (two === '/*') { at = code.indexOf('*/', at) + 2; continue; }
    if (c === "'" || c === '"') { let s = ''; for (at++; at < code.length && code[at] !== c; at++) s += code[at] === '\\' ? {n: '\n', u: ''}[code[++at]] ?? code[at] : code[at]; at++; out.push({text: s, before: code.slice(Math.max(0, at - s.length - 40), at - s.length - 2), after: code.slice(at, at + 3)}); continue; }
    if (c === '`') { let s = '', n = 0; for (at++; at < code.length && code[at] !== '`';) { if (code[at] === '\\') { s += code[at + 1] === 'n' ? '\n' : code[at + 1]; at += 2; } else if (code[at] === '$' && code[at + 1] === '{') { at += 2; run('}'); s += `{${n++}}`; } else s += code[at++]; } at++; out.push({text: s, before: '', after: ''}); continue; }
    if (c === '/' && REGEX_BEFORE.test(code.slice(Math.max(0, at - 12), at))) { let set = false; for (at++; at < code.length && (set || code[at] !== '/') && code[at] !== '\n'; at++) { if (code[at] === '\\') at++; else if (code[at] === '[') set = true; else if (code[at] === ']') set = false; } at++; continue; }
    if (end && c === '{') depth++; if (end && c === '}') { if (!depth) { at++; return; } depth--; } at++;
  } }; run(null); return out;
}
const WORD = /[A-Za-zÄÖÜäöüéàè]{2}/, CODE = /^(?:\.\/|[#.][\w-]|https?:|\/|--|\[|data-|aria-|api\/)|[{};]\s*[\w-]+\s*:|=>|^(?![A-ZÄÖÜ][a-zäöüA-Z]*-[A-ZÄÖÜ])\w+[-/_.][\w/.{}-]+$|\bvar\(|^M[\d. ]+|translate\(|^\{\d+\}(?:px|%|ms|s)?$|^[a-z][a-zA-Z0-9]*$|^[a-z]+(?: [a-z-]+)?$|^(?:[A-Z]{3,}|\w+\/[\w.+-]+)$|^\w+\[|\w\(\d|application\/|^[a-z-]+=/;
export const shown = text => { const t = text.trim(); return t.length > 1 && t.length < 700 && WORD.test(t.replace(/\{\d+\}/g, '')) && !CODE.test(t) && !/^(?:POST|GET|PUT|DELETE)\b/.test(t) && !/^[\w-]+(?:\/\{?\w+\}?)+/.test(t) && !/^[a-z-]+ t-\{/.test(t); };
export async function allTexts() {
  const ui = new URL('../ui/', import.meta.url), set = new Set(); const add = t => { t = t.replace(/\s+/g, ' ').trim(); if (shown(t)) set.add(t); };
  for (const f of readdirSync(ui).sort()) { const text = readFileSync(new URL(f, ui), 'utf8');
    if (f.endsWith('.js') && !['sw.js', 'english.js'].includes(f)) for (const s of stringsOf(text)) add(s.text);
    if (f === 'index.html') { for (const m of text.matchAll(/>([^<>]+)</g)) add(m[1]); for (const m of text.matchAll(/(?:aria-label|title|placeholder|alt|label)="([^"]+)"/g)) add(m[1]); } }
  const r = await import('../lib/roles.mjs'); for (const list of [r.ROLES, r.KINDS, r.STEPS, r.BUILTIN, r.SKILLS]) for (const x of Object.values(list ?? {})) for (const k of ['label', 'name', 'does', 'group']) if (typeof x?.[k] === 'string') add(x[k]);
  return [...set];
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { const en = JSON.parse((() => { try { return readFileSync(new URL('en.json', import.meta.url), 'utf8'); } catch { return '{}'; } })()), miss = (await allTexts()).filter(t => !Object.hasOwn(en, t)); console.log(JSON.stringify(miss, null, 1)); console.error(`${miss.length} fehlen`); }
