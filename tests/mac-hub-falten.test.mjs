import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {findChrome, openChrome} from '../hub/lib/chrome.mjs';

test('Zuklappen: Stand bleibt sichtbar, offene Bereiche merken sich das, ein falsches Feld klappt auf', {skip: !findChrome() && 'braucht Chrome'}, async t => {
  const b = await openChrome({}); t.after(() => b.close()); const page = await b.page({width: 400, height: 600}), code = readFileSync(new URL('../hub/ui/falten.js', import.meta.url), 'utf8').replace(/export /g, '');
  await page.html('<form><fieldset id="a"><legend>Nachtlauf</legend><input name="n" type="number" max="10" value="4"><div id="leer"></div></fieldset><button>Speichern</button></form><section id="b"><div><h2>Sicherung</h2></div><p>Text</p></section>');
  const r = JSON.parse(await page.run(`(async () => { ${code}
    const $ = q => document.querySelector(q), wait = () => new Promise(r => setTimeout(r, 60)), out = {}, form = watchForm($('form')); let sent = 0; form.onsubmit = e => { e.preventDefault(); sent++; };
    fold($('#a')); fold($('#a')); fold($('#b')); out.parts = document.querySelectorAll('.fold-part').length; out.title = $('#a h3').textContent; out.kept = Boolean($('#leer')); out.shut = !$('input').checkVisibility();
    state($('#leer'), 'Aus', 'bad'); out.state = $('#a .fold-state').textContent + ' ' + $('#a .fold-state').dataset.t; out.seen = $('#a .fold-state').checkVisibility();
    $('input').value = '99'; $('input').dispatchEvent(new Event('input', {bubbles: true})); out.changed = 'changed' in form.dataset; form.querySelector('button').click(); await wait(); out.sent = sent; out.open = $('#a details').open; out.focus = document.activeElement.name;
    reveal($('#b')); await wait(); out.b = $('#b details').open; const again = document.createElement('section'); again.innerHTML = '<h2>Sicherung</h2><p>Neu</p>'; document.body.append(again); fold(again); out.again = again.querySelector('details').open; return JSON.stringify(out); })()`));
  assert.deepEqual(r, {parts: 2, title: 'Nachtlauf', kept: true, shut: true, state: 'Aus bad', seen: true, changed: true, sent: 0, open: true, focus: 'n', b: true, again: true});
});
