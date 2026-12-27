import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';

/** `act` gibt das Feld oder den Knopf weiter, nicht das Ereignis. `e.target` wäre dort leer und der Knopf tot. */
test('Oberfläche: kein Knopf greift ins Leere', () => {
  const ui = new URL('../hub/ui/', import.meta.url), bad = [];
  for (const file of readdirSync(ui).filter(f => f.endsWith('.js'))) { const text = readFileSync(new URL(file, ui), 'utf8'); for (const m of text.matchAll(/\bact\((?:async )?\(?(\w+)\)? => /g)) { let depth = 1, at = m.index + 4; while (depth && at < text.length) { depth += text[at] === '(' ? 1 : text[at] === ')' ? -1 : 0; at++; } if (new RegExp(`\\b${m[1]}\\.(target|currentTarget\\.|preventDefault)`).test(text.slice(m.index, at))) bad.push(`${file}: ${text.slice(m.index, m.index + 70)}`); } }
  assert.deepEqual(bad, []);
});
