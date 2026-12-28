import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {allTexts, stringsOf} from '../hub/sprachen/suchen.mjs';
import {translator} from '../hub/ui/english.js';

const list = JSON.parse(readFileSync(new URL('../hub/sprachen/en.json', import.meta.url), 'utf8'));
test('Englisch: jeder Text ist übersetzt, alle Lücken stimmen', async () => {
  assert.deepEqual(stringsOf("a('Eins', `Zwei ${b ? 'drei' : x} vier`); /'/.test(y) // 'nein'").map(x => x.text), ['Eins', 'drei', 'Zwei {0} vier']);
  const miss = (await allTexts()).filter(t => !Object.hasOwn(list, t)); assert.deepEqual(miss, [], 'Neue Texte fehlen in hub/sprachen/en.json. Zeigen: node hub/sprachen/suchen.mjs');
  const gaps = t => [...t.matchAll(/\{\d+\}/g)].map(m => m[0]).sort().join(); assert.deepEqual(Object.entries(list).filter(([k, v]) => !v.trim() || gaps(k) !== gaps(v)), []);
});
test('Türkisch und Französisch: gleiche Texte, gleiche Lücken, nichts blieb deutsch', async () => {
  const gaps = t => [...t.matchAll(/\{\d+\}/g)].map(m => m[0]).sort().join(), all = await allTexts();
  for (const lang of ['tr', 'fr']) {
    const own = JSON.parse(readFileSync(new URL(`../hub/sprachen/${lang}.json`, import.meta.url), 'utf8')); assert.deepEqual(all.filter(t => !Object.hasOwn(own, t)), [], `Neue Texte fehlen in hub/sprachen/${lang}.json`); assert.deepEqual(Object.entries(own).filter(([k, v]) => !v.trim() || gaps(k) !== gaps(v)), [], lang);
    const left = Object.entries(own).filter(([k, v]) => k === v && list[k] !== k); assert.ok(left.length < 20, `${lang}: ${left.length} Texte sind noch deutsch, zum Beispiel ${left.slice(0, 5).map(x => x[0]).join(', ')}`);
  }
});
test('Englisch: ganze Sätze, Sätze mit Lücken, Reihen, Eigenes bleibt', () => {
  const say = translator({Fertig: 'Done', 'Läuft seit {0}': 'Running for {0}', '{0} von {1} richtig': '{0} of {1} correct', 'Ein Satz.': 'One sentence.', Zwei: 'Two', '{0} Tagen': '{0} days'});
  assert.equal(say(' Fertig '), ' Done '); assert.equal(say('Läuft seit 3 Tagen'), 'Running for 3 days'); assert.equal(say('2 von 3 richtig'), '2 of 3 correct'); assert.equal(say('Ein Satz. Zwei'), 'One sentence. Two'); assert.equal(say('Mein Projekt'), 'Mein Projekt'); assert.equal(say('$& Tagen'), '$& days');
});
