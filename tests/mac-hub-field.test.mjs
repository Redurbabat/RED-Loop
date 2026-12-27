import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {good, settle, setup} from './mac-hub-helfer.mjs';
import {findChrome, openChrome} from '../hub/lib/chrome.mjs';
import {crawl, linkReport, linksIn} from '../hub/lib/links.mjs';
import {asPlaywright, record, replay, tidySteps} from '../hub/lib/flows.mjs';
import {readTree} from '../hub/lib/tough.mjs';
import {readScreen, walkAndroid} from '../hub/lib/android.mjs';
import {serveFolder, TOOLS} from '../hub/lib/walk.mjs';

const until = async f => { for (let i = 0; i < 400; i++) { if (await f()) return; await new Promise(r => setTimeout(r, 50)); } throw new Error(`Kam nie: ${f}`); };
const chrome = findChrome() ? false : 'kein Chrome', pages = {'/': '<a href="/b#da">1</a><a href="/b#weg">2</a><a href="/fehlt">3</a><a href="mailto:x@y.ch">4</a><!-- <a href="/nie">5</a> --><img src="/bild.png"><a href="http://fremd.invalid/x">6</a><script>"<a href=/skript>"</script>', '/b': '<h2 id="da">Da</h2><a href="/">zurück</a><a href="/zu">zu</a>'};
async function serve(t) { const s = http.createServer((q, r) => { const u = q.url.split('?')[0]; r.writeHead(pages[u] ? 200 : u === '/zu' ? 403 : 404, {'content-type': 'text/html'}).end(pages[u] ?? ''); }); await new Promise(y => s.listen(0, '127.0.0.1', y)); t.after(() => { s.closeAllConnections(); s.close(); }); return `http://127.0.0.1:${s.address().port}/`; }

test('Links: kaputte, falsche Sprungmarken, Kommentare und Skripte zählen nicht', async t => {
  assert.deepEqual(linksIn('<base href="/x/"><a href="a&amp;b">', 'https://a.ch/').links.map(l => l.url), ['https://a.ch/x/a&b']);
  const url = await serve(t), r = await crawl(url, {outside: false}), bad = r.wrong.map(w => w.url.replace(url, '/')).sort(); assert.deepEqual(bad, ['/b#weg', '/bild.png', '/fehlt']); assert.equal(r.pages, 2); assert.equal(r.left, 1); assert.match(linkReport(r, url), /3 kaputte Links/); assert.match(linkReport(r, url), /springt zu «weg»/);
  const all = await crawl(url, {get: async (u, o) => u.startsWith('http://fremd') ? Promise.reject(new Error('weg')) : fetch(u, o)}); assert.ok(all.wrong.some(w => w.url === 'http://fremd.invalid/x' && w.why === 'ist nicht erreichbar'));
});

test('Live-Seite: meldet erst beim zweiten Fehler und wenn sie wieder geht', async t => {
  const {hub, p} = await setup(t, good), told = []; hub.notify = async text => { told.push(text); }; let ok = true; hub.probeLive = async () => ok ? {ok, ms: 50} : {ok, ms: null, why: 'antwortet mit 500'}; hub.certDays = async () => 5;
  await assert.rejects(hub.updateProject(p.id, {liveUrl: 'file:///etc/passwd'}), /https/); await hub.updateProject(p.id, {liveUrl: 'https://beispiel.ch'}); assert.equal(hub.project(p.id).liveUrl, 'https://beispiel.ch/');
  const at = 1e12, look = n => hub.watchLive({now: at + n * 300_000}); await look(0); assert.match(told[0], /Zertifikat.*5 Tagen/); await hub.watchLive({now: at + 1000}); assert.equal(hub.liveOf(p.id).list.length, 1); ok = false; await look(1); assert.equal(told.length, 1); await look(2); assert.match(told[1], /gestört.*antwortet mit 500/); await look(3); assert.equal(told.length, 2); ok = true; await look(4); assert.match(told[2], /geht wieder.*10 Minuten/); assert.equal(hub.liveOf(p.id).cert, 5);
  await hub.updateProject(p.id, {liveUrl: ''}); await look(5); assert.equal(hub.liveOf(p.id), null);
});

test('Vorlesen und Aufnahme: reine Auswertung', () => {
  const n = (id, role, name, childIds = [], level) => ({nodeId: id, role: {value: role}, name: {value: name}, childIds, properties: level ? [{name: 'level', value: {value: level}}] : []}), r = readTree([n('1', 'RootWebArea', 'x', ['2', '3', '4', '6']), n('2', 'heading', 'A', ['5'], 1), n('5', 'StaticText', 'A'), n('3', 'button', ''), n('4', 'link', 'hier'), n('6', 'heading', 'B', [], 3)]);
  assert.deepEqual(r.say, ['A, Überschrift', '(kein Name), Knopf', 'hier, Link', 'B, Überschrift']); assert.equal(r.bad.length, 4);
  const s = tidySteps([{do: 'type', label: 'N', nth: 0, text: 'a', at: 1}, {do: 'type', label: 'N', nth: 0, text: 'ab', at: 2}, {do: 'enter', at: 3}, {do: 'click', key: 'button|Los|0', label: 'Los', at: 4}, {do: 'see', text: 'Da "x"', at: 900}]); assert.deepEqual(s.map(x => x.do), ['type', 'enter', 'see']); const code = asPlaywright({name: 'T"', steps: [...s, {do: 'click', key: 'button|Los|1', label: 'Los'}]}, 'http://localhost:1/'); assert.match(code, /getByRole\("button", \{name: "Los", exact: true\}\)\.nth\(1\)\.click/); assert.match(code, /getByText\("Da \\"x\\""\)/);
});

const PAGE = '<!doctype html><html lang="de"><title>x</title><h1>Liste</h1><form onsubmit="o.textContent=\'Hallo \'+t.value;t.value=\'\';return false"><label>Name <input id="t"></label><label>Geheim <input type="password"></label><button>Los</button></form><p id="o"></p></html>';
test('Klick-Test: vorklicken, nachspielen, kaputt melden', {skip: chrome}, async t => {
  const {hub, p, root} = await setup(t, good, {files: {'index.html': PAGE}}), browser = await openChrome(), site = await serveFolder(root); t.after(async () => { site.stop(); await browser.close(); });
  let page, made = false; const spy = {page: async o => (page = await browser.page(o))}, taken = record(spy, site.url, {done: () => made}); await until(() => page); await until(async () => await page.run('Boolean(window.__redEar)').catch(() => false));
  const press = async key => { const a = await page.run(`(${TOOLS}, __red.aim(${JSON.stringify(key)}))`); await page.click(a.x, a.y); }; await page.run('t.focus()'); await page.ask('Input.insertText', {text: 'Zoë'}); await page.run(`document.querySelector('[type=password]').focus()`); await page.ask('Input.insertText', {text: 'GEHEIM-1'}); await press('button|Los|0'); await until(async () => /Hallo Zoë/.test(await page.run('o.textContent'))); made = true; const {steps} = await taken;
  assert.deepEqual(steps.map(s => s.do), ['type', 'geheim', 'click', 'see']); assert.ok(!JSON.stringify(steps).includes('GEHEIM')); const flow = {name: 'Gruss', steps: [...steps.filter(s => s.do !== 'geheim' && s.do !== 'see'), {do: 'see', text: 'Hallo Zoë'}]}; assert.equal((await replay(browser, site.url, flow)).ok, true);
  hub.fakeRecord = async () => ({steps: flow.steps}); const a = await hub.addTask({project: p.id, kind: 'record', text: 'Gruss'}); await settle(hub, a.id, 'fertig'); const b = await settle(hub, (await hub.addTask({project: p.id, kind: 'flows'})).id, 'fertig'); assert.match(b.out.research, /Der Klick-Test geht/);
  hub.flowsOf(p.id)[0].steps.at(-1).text = 'Tschüss'; const r = await replay(browser, site.url, hub.flowsOf(p.id)[0], {wait: 400}); assert.equal(r.ok, false); assert.match(r.why, /Tschüss.*nicht da/); assert.match(hub.flowFile(hub.flowsOf(p.id)[0].id).text, /Gruss/); await hub.changeFlow(hub.flowsOf(p.id)[0].id, {remove: true}); assert.equal(hub.flowsOf(p.id).length, 0);
});

test('Härtetest: findet Fehler, wählbare Teile, Rechte', {skip: chrome}, async t => {
  const {hub, p} = await setup(t, good, {files: {'index.html': PAGE.replace('o.textContent=\'Hallo \'+t.value', 'o.innerHTML=t.value').replace('<label>Geheim <input type="password"></label>', '<button type="button" tabindex="-1">Nie</button>')}});
  const a = await settle(hub, (await hub.addTask({project: p.id, kind: 'tough', text: 'Nur mit der Tastatur, Falsche Eingaben'})).id, 'fertig'); assert.match(a.out.research, /nicht erreichbar, zum Beispiel «Nie»/); assert.match(a.out.research, /als HTML eingebaut/); assert.ok(!a.out.research.includes('schwachem Netz'));
  const l = await settle(hub, (await hub.addTask({project: p.id, kind: 'links'})).id, 'fertig'); assert.match(l.out.research, /funktionieren/); await hub.updateProject(p.id, {rights: {run: false}}); await assert.rejects(hub.addTask({project: p.id, kind: 'tough'}), /keine Befehle/);
});

test('Android: Bildschirm lesen, drücken, Absturz und kleine Knöpfe melden', async () => {
  const node = (text, y, h = 150, extra = '') => `<node text="${text}" resource-id="a:id/${text.toLowerCase()}" class="android.widget.Button" package="ch.a" content-desc="" clickable="true" enabled="true" bounds="[0,${y}][300,${y + h}]" ${extra}/>`, screen = inner => `<?xml version='1.0'?><hierarchy rotation="0"><node text="" class="android.widget.FrameLayout" package="ch.a" clickable="false" bounds="[0,0][1080,2000]">${inner}</node></hierarchy>UI hierarchy dumped`;
  assert.equal(readScreen(screen('<node text="" clickable="true" class="a.V" bounds="[0,0][9,9]"><node text="Innen &amp; aussen" bounds="[0,0][1,1]"/></node>'))[1].label, 'Innen & aussen');
  let at = 'start', crash = ''; const pressed = [], home = [node('Weiter', 0), node('Kaputt', 200), node('Winzig', 400, 40), node('Löschen', 600)].join(''), adb = async a => { const c = a.join(' '); if (c.startsWith('shell wm')) return 'Physical density: 480'; if (c.includes('dump')) return screen(at === 'start' ? home : node('Zurück', 0)); if (c.includes('monkey')) at = 'start'; if (c.includes('input tap')) { const y = Number(a[4]); pressed.push(y); if (at === 'start' && y < 200) at = 'zwei'; else if (at === 'start' && y < 400) crash = 'FATAL EXCEPTION: main\njava.lang.NullPointerException: weg\n'; } if (c.includes('crash -c')) crash = ''; return c.includes('-d') ? crash : ''; };
  const r = await walkAndroid({adb, pkg: 'ch.a', shot: async () => Buffer.from('x'), rest: 1}), all = r.found.map(f => f.what).join('\n'); assert.match(all, /stürzt ab nach «Kaputt»: java\.lang\.NullPointerException/); assert.match(all, /kleiner als 44 dp/); assert.match(all, /«Winzig» tut nichts/); assert.deepEqual(r.risky, ['Löschen']); assert.ok(!pressed.some(y => y > 600)); assert.equal(r.screens, 2);
});
