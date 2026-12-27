import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Hub} from '../hub/lib/hub.mjs';

/** Der Hub setzt sich aus Modulen zusammen. Heissen zwei Funktionen gleich, gewinnt sonst still die letzte. */
test('Module: kein Name kommt doppelt vor', async () => {
  const text = readFileSync(new URL('../hub/lib/hub.mjs', import.meta.url), 'utf8'), names = text.match(/Object\.assign\(Hub\.prototype, ([\w, ]+?),?\s*[{)]/)[1].split(',').map(x => x.trim()).filter(Boolean), owner = new Map(), twice = [];
  for (const name of names) { const from = text.match(new RegExp(`import \\{[^}]*\\b${name}\\b[^}]*\\} from '\\./(\\w+\\.mjs)'`))[1], part = (await import(`../hub/lib/${from}`))[name]; for (const key of Object.keys(part)) { if (owner.has(key)) twice.push(`${key}: ${owner.get(key)} und ${name}`); owner.set(key, name); if (Hub.prototype[key] !== part[key]) twice.push(`${key} aus ${name} ist überschrieben`); } }
  assert.ok(names.length > 10); assert.deepEqual(twice, []);
});
