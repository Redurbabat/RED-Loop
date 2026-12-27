import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {good, settle, setup, sh} from './mac-hub-helfer.mjs';
import {fill} from '../hub/ui/insight.js';

test('Auswertung: Quote, Zeit, Kosten, Wochenziel und Reichweite nur aus echten Zahlen', async t => {
  const {hub, p, store} = await setup(t, good), now = new Date(2030, 0, 16, 12), day = 86_400_000; hub.now = () => now; // ein Mittwoch
  store.stats.steps.push({at: +now - day, step: 'develop', engine: 'Claude Max 5x', ms: 3_600_000, result: 'ok', project: p.id}, {at: +now - day, step: 'develop', engine: 'Claude Max 5x', ms: 3_600_000, result: 'ok', project: 'weg'}, {at: +now - day, step: 'test', engine: null, ms: 5, result: 'ok', project: p.id}, {at: +now - day, step: 'test', engine: null, ms: 5, result: 'rot', project: p.id}, {at: +now - 200 * day, step: 'develop', engine: 'Claude Max 5x', ms: 9e9, result: 'ok', project: p.id});
  const id = Object.keys(hub.engines)[0]; for (let i = 0; i < 4; i++) store.stats.ends.push({at: +now - (i < 2 ? day : 7 * day), task: `t${i}`, ok: i !== 1, project: p.id, kind: 'build', engine: id, ms: 60_000, share: .1});
  await hub.saveInsight({prices: {[id]: 100}, minutes: 30, goal: 1}); hub.engines[id].usage = {utilization: .55, resetsAt: +now + day}; const r = hub.insight(30), x = r.projects[0];
  assert.deepEqual([x.ok, x.bad, x.tests, x.hours, x.saved], [3, 1, .5, 1, 1.5]); assert.ok(Math.abs(x.cost - 100 * 30 / 30.4 / 2) < .01); assert.deepEqual(r.weeks.slice(-2), [2, 1]); assert.equal(r.streak, 2); assert.equal(r.left[0].n, 4);
  store.stats.ends.splice(2); assert.equal(hub.insight(30).left.length, 0); await assert.rejects(hub.saveInsight({goal: -1}), /ab 0/); await assert.rejects(hub.saveInsight({minutes: 'viel'}), /Zahl/);
});

test('Kalender: Fertiges, Termine, Zeitpläne. Tabelle ist sicher für Excel', async t => {
  const {hub, p} = await setup(t, good), now = new Date(); const a = await hub.addTask({text: '=HYPERLINK("x")', project: p.id, kind: 'research'}); await settle(hub, a.id, 'fertig'); await hub.pauseAll(true);
  const two = n => String(n).padStart(2, '0'), month = `${now.getFullYear()}-${two(now.getMonth() + 1)}`, last = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate(); await hub.order({text: 'Steuer; "Teil 1"', project: p.id, kind: 'research', due: `${month}-${two(last)}`}); await hub.addSchedule({project: p.id, text: 'Prüfen', kind: 'research', days: [0, 1, 2, 3, 4, 5, 6], time: '23:59'});
  const {days} = hub.calendar(month), today = days[`${month}-${two(now.getDate())}`]; assert.ok(today.some(x => x.what === 'fertig')); assert.ok(days[`${month}-${two(last)}`].some(x => x.what === 'termin')); assert.ok(days[`${month}-${two(last)}`].some(x => x.what === 'plan')); assert.throws(() => hub.calendar('2030-13'), /Monat/);
  const csv = hub.tableOf('auftraege'); assert.ok(csv.startsWith('\uFEFFAuftrag;')); assert.ok(csv.includes(`"'=HYPERLINK(""x"")"`)); assert.ok(csv.includes('"Steuer; ""Teil 1"""')); assert.ok(hub.tableOf('schritte').split('\r\n').length > 2);
});

test('Code-Stadt: jeder Stand aus Git, ohne Pakete und Bilder, Häuser überlappen nicht', async t => {
  const {hub, p, root} = await setup(t, good, {files: {'a.js': 'x'.repeat(50), 'node_modules/b.js': 'y', 'bild.png': 'z', 'src/ü c.js': 'x'.repeat(500)}}); writeFileSync(path.join(root, 'neu.js'), 'neu'); sh(root, 'add', '.'); sh(root, 'commit', '-qm', 'Neu dazu');
  const now = await hub.city(p.id, null), old = await hub.city(p.id, 0); assert.deepEqual(now.files.map(f => f.file), ['src/ü c.js', 'a.js', 'neu.js']); assert.equal(old.files.length, 2); assert.equal(now.stops.at(-1).title, 'Neu dazu');
  const boxes = fill(Array.from({length: 60}, (_, i) => ({v: 1 + i * i})), 0, 0, 6, 6), area = boxes.reduce((n, b) => n + b.w * b.d, 0); assert.ok(Math.abs(area - 36) < .001); for (const a of boxes) for (const b of boxes) if (a !== b) assert.ok(Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) < 1e-6 || Math.min(a.y + a.d, b.y + b.d) - Math.max(a.y, b.y) < 1e-6);
});

test('Farbthemen: Schrift und Knöpfe sind in jeder Farbe gut lesbar', () => {
  const css = readFileSync(new URL('../hub/ui/style.css', import.meta.url), 'utf8'), vars = s => Object.fromEntries([...s.matchAll(/--([\w-]+):(#[0-9a-f]{3,8})\b/g)].map(m => [m[1], m[2]])), rule = q => css.includes(`${q}{`) ? vars(css.slice(css.indexOf(`${q}{`) + q.length, css.indexOf('}', css.indexOf(`${q}{`)))) : {};
  const rgb = x => (x.length === 4 ? [...x.slice(1)].map(c => c + c) : x.slice(1).match(/../g)).slice(0, 3).map(c => parseInt(c, 16) / 255), lum = x => rgb(x).map(c => c <= .03928 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4).reduce((n, c, i) => n + c * [.2126, .7152, .0722][i], 0), ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + .05) / (y + .05); };
  const dark = rule(':root'), light = {...dark, ...rule(':root[data-theme=light]')};
  for (const c of ['rot', 'blau', 'violett', 'tuerkis', 'grau']) for (const [base, q] of [[dark, `:root[data-color=${c}]`], [light, `:root[data-theme=light][data-color=${c}]`]]) { const v = {...base, ...rule(q)}; for (const [a, b] of [['accent', 'bg'], ['accent', 'card'], ['accent', 'soft'], ['text', 'soft'], ['on-accent', 'fill'], ['bad', 'card']]) assert.ok(ratio(v[a], v[b]) >= 4.5, `${q} ${a} auf ${b}: ${ratio(v[a], v[b]).toFixed(2)}`); }
});
