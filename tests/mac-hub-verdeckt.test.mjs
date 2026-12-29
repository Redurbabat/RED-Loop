import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Hub} from '../hub/lib/hub.mjs';

// `hub.tell = …` für Telegram verdeckte die Methode, die Hinweise an die Agenten gibt. Das Feld meldete Erfolg, und nichts kam an.
test('Der Server überschreibt keine Methode des Hubs', () => {
  const code = readFileSync(new URL('../hub/server.mjs', import.meta.url), 'utf8'), set = [...code.matchAll(/\bhub\.(\w+)\s*=(?![=>])/g)].map(m => m[1]);
  assert.ok(set.includes('tellPhone'), 'die Zuweisungen werden gefunden');
  assert.deepEqual(set.filter(name => typeof Hub.prototype[name] === 'function'), []);
});
