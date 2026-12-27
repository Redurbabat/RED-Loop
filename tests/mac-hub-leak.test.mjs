import test from 'node:test';
import assert from 'node:assert/strict';
import {findChrome} from '../hub/lib/chrome.mjs';
import {createServer} from '../hub/server.mjs';
import {good, setup, settle} from './mac-hub-helfer.mjs';

const page = script => ({'index.html': `<!doctype html><title>x</title><style>button{min-width:60px;min-height:44px}</style><button id="a">Karte</button><button>Alles löschen</button><script>${script}</script>`});
test('Speicherleck: findet liegen gebliebene Horcher, eine saubere Seite ist sauber', {skip: findChrome() ? false : 'Kein Chrome auf diesem Rechner', timeout: 180_000}, async t => {
  const look = async script => { const {hub, p} = await setup(t, good, {files: page(script)}); return (await settle(hub, (await hub.addTask({project: p.id, kind: 'leak'})).id, 'fertig', 'fehler')); };
  const [bad, ok] = await Promise.all([look('window.k=[];a.onclick=()=>{for(let i=0;i<20;i++){const d=document.createElement("div");d.innerHTML="<b>x</b>";d.addEventListener("click",()=>d);k.push(d);}}'), look('a.onclick=()=>{a.dataset.n=1}')]);
  assert.equal(bad.error, null); assert.match(bad.out.research, /Verdacht auf ein Speicherleck/); assert.match(bad.out.research, /Horcher werden nicht entfernt/); assert.ok(!bad.out.research.includes('«Alles löschen»')); assert.match(ok.out.research, /Kein Leck gefunden/);
});

test('Schnittstelle: Modell, Dokumente, Qualität, Einstellungen und drei Lösungen', async t => {
  const {hub, p} = await setup(t, good); await hub.pauseAll(true); hub.config.token = 'x'.repeat(40); const server = createServer({hub, telegram: {ready: () => false, restart() {}}, port: 0}); await new Promise(r => server.listen(0, '127.0.0.1', r)); t.after(() => { server.closeAllConnections(); server.close(); }); const base = `http://127.0.0.1:${server.address().port}`, head = {origin: base}, login = await fetch(`${base}/api/login`, {method: 'POST', headers: {...head, 'content-type': 'application/json'}, body: JSON.stringify({token: hub.config.token})}); head.cookie = login.headers.get('set-cookie').split(';')[0];
  const call = async (method, url, body, raw) => { const r = await fetch(`${base}/api/${url}`, {method, headers: {...head, ...(body && !raw ? {'content-type': 'application/json'} : {})}, body: raw ? body : body && JSON.stringify(body)}); return {status: r.status, ...await r.json()}; };
  assert.equal((await call('PUT', 'models', {role: 'planner', model: 'sonnet'})).models.planner.model, 'sonnet'); assert.equal((await call('POST', `docs?name=${encodeURIComponent('Müll.txt')}`, 'Dienstag', true)).name, 'Müll.txt'); assert.equal((await call('GET', `projects/${p.id}/quality`)).files, 1);
  assert.equal((await call('PUT', 'settings', {lmUrl: 'http://example.com:1234'})).status, 400); const s = await call('PUT', 'settings', {lmUrl: 'http://localhost:1234/', reports: 'kurz', lmModel: 'q'}); assert.deepEqual([s.lmUrl, s.reports, s.lmModel], ['http://localhost:1234', 'kurz', 'q']); assert.equal((await call('PUT', 'local', {plugged: false})).plugged, false);
  await call('POST', 'tasks', {text: 'Drei', project: p.id, kind: 'build', compare: 3}); assert.equal(hub.state.tasks.length, 3); assert.equal((await call('POST', 'tasks', {text: 'x', project: p.id, kind: 'merge'})).status, 400);
});
