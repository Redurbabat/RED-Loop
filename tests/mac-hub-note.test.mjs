import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {arrange} from '../hub/ui/boardplus.js';
import {cleanBoard} from '../hub/lib/board.mjs';
import {gradeOf} from '../hub/lib/grade.mjs';
import {findChrome, openChrome} from '../hub/lib/chrome.mjs';
import {walk} from '../hub/lib/walk.mjs';
import {good, settle, setup} from './mac-hub-helfer.mjs';

const size = n => n.type === 'area' ? {w: n.w, h: n.h} : n.type === 'ai' ? {w: 300, h: 260} : {w: 220, h: 120}, n = (id, type, x, y, more = {}) => ({id, type, x, y, ...more});
const after = (nodes, at) => nodes.map(x => ({...x, ...at.get(x.id)})), clash = list => list.some((a, i) => list.slice(i + 1).some(b => { const A = size(a), B = size(b); return a.x < b.x + B.w && b.x < a.x + A.w && a.y < b.y + B.h && b.y < a.y + A.h; }));
test('Karten ordnen: Ablauf von links nach rechts, nichts überlappt, Bereiche halten zusammen', () => {
  const nodes = [n('c', 'ai', 0, 0), n('b', 'ai', 10, 10), n('a', 'ai', 20, 20), n('f', 'folder', 30, 30), n('w', 'when', 5, 5), n('d', 'ai', 0, 40), n('m', 'note', 500, 500), n('lose', 'note', 9, 9)], edges = [['f', 'a'], ['a', 'b'], ['b', 'w'], ['w', 'c', 'ja'], ['w', 'd', 'nein'], ['m', 'c']].map(([from, to, side]) => ({from, to, side}));
  const out = after(nodes, arrange(nodes, edges, size)), at = id => out.find(x => x.id === id); assert.equal(clash(out), false); for (const e of edges) assert.ok(at(e.from).x + size(at(e.from)).w < at(e.to).x, `${e.from} vor ${e.to}`); assert.ok(at('c').y < at('d').y); assert.equal(at('m').x, at('w').x);
  assert.deepEqual([...arrange(out, edges, size)].sort(), [...arrange(nodes, edges, size)].sort(), 'zweimal ordnen ändert nichts mehr');
  const zones = [n('A', 'area', 0, 0, {w: 900, h: 400}), n('B', 'area', 0, 500, {w: 900, h: 400}), n('leer', 'area', 2000, 0, {w: 300, h: 200}), n('1', 'ai', 100, 100), n('2', 'ai', 110, 110), n('3', 'ai', 100, 600), n('4', 'ai', 3000, 0)], z = after(zones, arrange(zones, [{from: '1', to: '2'}, {from: '2', to: '3'}], size)), g = id => z.find(x => x.id === id), inside = (x, a) => g(x).x > g(a).x && g(x).y > g(a).y && g(x).x + 300 < g(a).x + g(a).w && g(x).y + 260 < g(a).y + g(a).h;
  assert.ok(inside('1', 'A') && inside('2', 'A') && inside('3', 'B')); assert.equal(clash(z.filter(x => x.type === 'area' || x.id === '4')), false); assert.equal(arrange([], [], size).size, 0);
});
test('Eingeklappt bleibt gespeichert, aber nur als Ja', () => { const make = small => cleanBoard({nodes: [{id: 'aaaaaaaa', type: 'ai', x: 0, y: 0, small}], edges: []}, null).nodes[0]; assert.equal(make(true).small, true); assert.equal('small' in make('ja'), false); });
test('Note: nur Gemessenes zählt, rote Tests drücken sie', async t => {
  const {hub, p} = await setup(t, good); assert.equal(gradeOf([]), null); assert.equal(gradeOf([{value: 1, weight: 3}, {value: 0, weight: 1}]), 4.8); const project = hub.project(p.id), at = Date.now(); hub.store.stats.ends = Array.from({length: 4}, (_, i) => ({project: p.id, at, ok: i > 0})); project.health = {ok: true}; project.test = 'npm test';
  const a = await hub.projectGrade(p.id); assert.ok(a.grade > 5, String(a.grade)); assert.match(a.parts.find(x => x.label === 'Aufträge').note, /3 von 4/); assert.ok(a.open.some(x => /Testabdeckung/.test(x))); project.health = {ok: false}; const b = await hub.projectGrade(p.id); assert.ok(b.grade < a.grade - 2); assert.match(b.parts[0].tip, /reparieren/);
  hub.store.stats.ends = []; assert.equal((await hub.projectGrade(p.id)).grade, null);
});
test('Heute zurückdrehen: nimmt die genannten Freigaben zurück und sagt, was nicht ging', async t => {
  const {hub, p} = await setup(t, good), ids = []; for (const text of ['Eins', 'Zwei', 'Drei']) { const {id} = await hub.addTask({text, project: p.id}); await settle(hub, id, 'freigabe'); await hub.approve(id, hub.task(id).commit, true); ids.push(id); }
  assert.deepEqual(new Set(hub.day(0).back.map(x => x.id)), new Set(ids)); await assert.rejects(hub.undoDay([]), /nichts/); const real = hub.undo; hub.undo = async function (id) { if (id === ids[1]) throw new Error('klemmt'); return real.call(this, id); };
  const r = await hub.undoDay(ids.slice(0, 2)); assert.equal(r.back + r.later, 1); assert.deepEqual(r.failed, [{title: 'Zwei', error: 'klemmt'}]); assert.ok(hub.task(ids[0]).undone || hub.task(ids[0]).undoTask); assert.ok(!hub.task(ids[2]).undone && !hub.task(ids[2]).undoTask); assert.equal(hub.undoable().length, 2);
});
test('Durchklicken misst auch das dunkle Aussehen', {skip: !findChrome() && 'kein Chrome'}, async t => {
  const page = dark => `<!doctype html><html lang="de"><title>Probe</title><style>body{background:#fff;color:#111}${dark ? '@media(prefers-color-scheme:dark){body{background:#111;color:#eee}p{color:#333}}' : ''}</style><h1>Hallo</h1><p>Im Dunkeln weg</p></html>`, s = http.createServer((q, r) => { r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(page(q.url.startsWith('/d'))); }); await new Promise(r => s.listen(0, '127.0.0.1', r)); const browser = await openChrome({}); t.after(async () => { await browser.close(); s.closeAllConnections(); s.close(); });
  const base = `http://127.0.0.1:${s.address().port}`, d = await walk(browser, `${base}/d`), hit = d.found.find(f => /Kontrast/.test(f.what)); assert.match(hit.what, /Im Dunkeln weg/); assert.deepEqual(hit.where, ['Start, dunkel']); assert.ok(d.photos.some(x => /dunkel/.test(x.name))); const l = await walk(browser, `${base}/l`); assert.ok(!l.found.some(f => /Kontrast/.test(f.what)) && !l.photos.some(x => /dunkel/.test(x.name)));
});
