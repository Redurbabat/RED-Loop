import test from 'node:test';
import assert from 'node:assert/strict';
import {forecast} from '../hub/lib/forecast.mjs';
import {workHours} from '../hub/ui/admin.js';
import {good, setup, settle} from './mac-hub-helfer.mjs';

const M = 60_000, now = 1_800_000_000_000, line = (list, reset, type = 'five_hour') => list.map(([min, use]) => ({at: now - min * M, use, resetsAt: reset, type}));
test('Vorhersage: leer, reicht, unbekannt', () => {
  assert.equal(forecast([], now), null);
  const fast = forecast(line([[60, .2], [30, .4], [0, .6]], now + 180 * M), now); assert.equal(fast.enough, false); assert.equal(Math.round((fast.full - now) / M), 60); assert.equal(fast.curve.length, 3);
  assert.equal(forecast(line([[60, .2], [0, .25]], now + 60 * M), now).enough, true);
  assert.equal(forecast(line([[60, .2], [0, .2]], now + 60 * M), now).full, null, 'Ohne Verbrauch keine Vorhersage');
  assert.equal(forecast(line([[5, .2], [0, .4]], now + 60 * M), now).full, null, 'Zu kurz gemessen');
  assert.equal(forecast(line([[60, .2], [0, .6]], now - M), now), null, 'Nach dem Zurücksetzen gilt nichts mehr');
  assert.equal(forecast(line([[300, .2], [240, .6]], now + 60 * M), now).full, null, 'Lange nichts benutzt');
  const mixed = [...line([[50, .9]], now - 40 * M), ...line([[20, .1], [0, .2]], now + 200 * M)]; assert.equal(Math.round((forecast(mixed, now).full - now) / M), 160, 'Das alte Fenster zählt nicht mit');
  assert.ok(forecast(line(Array.from({length: 500}, (_, i) => [500 - i, i / 1000]), now + 60 * M), now).curve.length <= 41);
});
test('Verbrauch wird aufgezeichnet, aber nicht doppelt', async t => {
  const reset = Date.now() + 100 * M; let use = .1; const {hub, p} = await setup(t, async (id, o) => ({...await good(id, o), usage: {status: 'allowed', utilization: use, resetsAt: reset, type: 'five_hour'}}));
  const a = await hub.addTask({text: 'a', project: p.id}); await settle(hub, a.id, 'freigabe'); const n = hub.store.stats.usage.length; assert.ok(n >= 1 && n <= 4);
  use = .3; const b = await hub.addTask({text: 'b', project: p.id}); await settle(hub, b.id, 'freigabe'); assert.ok(hub.store.stats.usage.length > n); assert.ok(hub.snapshot().engines.some(e => e.forecast?.curve.length));
});
test('Landschaft: ein früherer Zeitraum zeigt nur seine 14 Tage', () => {
  const end = new Date(2026, 5, 20, 23, 59, 59).getTime(), at = (d, h) => new Date(2026, 5, d, h, 30).getTime(), steps = [[20, 10], [7, 9], [6, 9], [22, 9]].map(([d, h]) => ({engine: 'x', at: at(d, h), ms: 10 * M}));
  const days = workHours(steps, end), sum = days.map(d => d.hours.reduce((a, b) => a + b, 0)); assert.equal(days.length, 14); assert.equal(sum[13], 10); assert.equal(sum[0], 10); assert.equal(sum.reduce((a, b) => a + b, 0), 20);
});
