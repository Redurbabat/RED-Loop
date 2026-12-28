/** Bilder der Oberfläche vergleichen: Fotografiert jede Seite im jetzigen Stand und in einem früheren, mit denselben erfundenen Daten, und zeigt, was anders ist.
 *  node scripts/hub-bilder.mjs [--gegen origin/main] [--aus bilder-vergleich] [--streng]   Mit --streng endet es mit Code 1, sobald etwas anders ist. */
import {execFileSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {openChrome} from '../hub/lib/chrome.mjs'; // Beide Stände werden mit derselben Browser-Steuerung fotografiert, der frühere kennt vielleicht noch nicht alles.
import {comparePng} from '../hub/lib/pixels.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), arg = (k, d) => { const i = process.argv.indexOf(k); return i < 0 ? d : process.argv[i + 1]; };
const against = arg('--gegen', 'origin/main'), out = path.resolve(arg('--aus', 'bilder-vergleich')), sleep = ms => new Promise(r => setTimeout(r, ms));
const PAGES = ['uebersicht', 'auftraege', 'zusammen', 'whiteboard', 'projekte', 'auswertung', 'agenten', 'verbindungen', 'einstellungen'], VIEWS = [['hell', 1280, 820, 'light', false], ['dunkel', 1280, 820, 'dark', false], ['handy', 390, 844, 'light', true]], AT = Date.UTC(2026, 0, 15, 10);

/** Ein eigener RED Loop mit festen Daten. Er fragt keine echte KI und liegt in einem Wegwerf-Ordner. */
async function shoot(root, dir) {
  const load = f => import(pathToFileURL(path.join(root, f)).href), {openStore} = await load('hub/lib/store.mjs'), {Hub} = await load('hub/lib/hub.mjs'), {createServer} = await load('hub/server.mjs'), home = path.join(dir, 'daten'), repo = path.join(dir, 'Beispiel');
  if (!existsSync(repo)) { const git = (...a) => execFileSync('git', a, {cwd: dir, stdio: 'pipe'}); git('init', '-q', '-b', 'main', repo); await writeFile(path.join(repo, 'a.js'), 'export const a = 1;\n'); git('-C', repo, 'add', '-A'); git('-C', repo, '-c', 'user.name=T', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'Start'); }
  const store = await openStore(home), hub = new Hub(store, {engine: async () => ({ok: false, error: 'Beispiel'}), probeEngine: async () => ({ready: true, note: 'Bereit'})}); hub.chatHomes = {'claude-max': home, 'claude-pro': home, codex: home}; await hub.refreshEngines(); await hub.pauseAll(true); const p = await hub.addProject({path: repo});
  const words = ['Startseite schneller machen', 'Knopf im Menü ist am Handy zu klein und schneidet den Text ab', 'Kalender bauen', 'Anmeldung prüfen', 'Farben anpassen'], states = ['freigabe', 'fehler', 'fertig', 'fertig', 'wartet']; for (const [i, text] of words.entries()) { const t = await hub.addTask({text, project: p.id}); Object.assign(t, {id: `aaaaaaaaa${i}`, status: states[i], created: AT, updated: AT, tested: i !== 1, error: i === 1 ? 'Tests nach 3 Korrekturen immer noch rot' : null}); } hub.logs.length = 0; await hub.changed(); const news = JSON.parse(await readFile(path.join(root, 'hub/neues.json'), 'utf8')).id;
  const server = createServer({hub, telegram: {ready: () => false, restart() {}, stop() {}}, port: 0}); await new Promise(r => server.listen(0, '127.0.0.1', r)); const url = `http://127.0.0.1:${server.address().port}/`, shots = new Map(), browsers = [];
  try {
    // Jede Ansicht hat ihr eigenes Chrome, sie laufen gleichzeitig. Ein Reiter im Hintergrund lässt sich nicht fotografieren. Uhr, Zufall und Messwerte stehen still, sonst wäre jedes Bild anders.
    await Promise.all(VIEWS.map(async ([view, width, height, scheme, phone]) => {
      const browser = await openChrome(); browsers.push(browser); const page = await browser.page({width, height, phone}); await page.looks(scheme, [{name: 'prefers-reduced-motion', value: 'reduce'}]);
      await page.ask('Page.addScriptToEvaluateOnNewDocument', {source: `if (location.protocol === 'http:') { localStorage.setItem('rundgang', '1'); localStorage.setItem('neues', ${JSON.stringify(news)}); localStorage.setItem('theme', '${scheme}'); } { const RealDate = Date; Date = class extends RealDate { constructor(...a) { a.length ? super(...a) : super(${AT}); } static now() { return ${AT}; } }; Math.random = () => .5; const still = {cpu: 20, ram: 60}, json = Response.prototype.json; Response.prototype.json = async function () { const r = await json.call(this); if (r?.system) Object.assign(r.system, still); return r; }; const listen = EventSource.prototype.addEventListener; EventSource.prototype.addEventListener = function (name, ...rest) { if (name !== 'system') listen.call(this, name, ...rest); }; }`});
      await page.go(`${url}#token=${store.config.token}`); await sleep(500);
      for (const name of PAGES) {
        await page.run(`for (const d of document.querySelectorAll('dialog[open]')) d.close(); location.hash = ${JSON.stringify(name)}`); await page.calm(150, 1500); await sleep(250);
        await page.run(`{ for (const e of document.querySelectorAll('canvas')) e.style.visibility = 'hidden'; const w = document.createTreeWalker(document.body, 4); while (w.nextNode()) if (w.currentNode.data.includes('red-bilder-')) w.currentNode.data = 'Ordner'; scrollTo(0, 0); }`); shots.set(`${name}-${view}`, await page.photo());
      }
    }));
  } finally { await Promise.all(browsers.map(b => b.close())); server.closeAllConnections(); server.close(); } return shots;
}
const temp = await mkdtemp(path.join(tmpdir(), 'red-bilder-')), old = path.join(temp, 'frueher'), git = (...a) => execFileSync('git', a, {cwd: ROOT, encoding: 'utf8', stdio: 'pipe'}).trim(); let changed = 0;
try {
  const ref = git('rev-parse', '--verify', `${against}^{commit}`); git('worktree', 'add', '--detach', '--quiet', old, ref); await rm(out, {recursive: true, force: true}); await mkdir(out, {recursive: true});
  const box = async n => { const d = path.join(temp, n); await mkdir(d); return d; }, before = await shoot(old, await box('a')), now = await shoot(ROOT, await box('b'));
  for (const [name, photo] of now) {
    await writeFile(path.join(out, `${name}.png`), photo); const r = before.has(name) && comparePng(before.get(name), photo); if (!r || r.share === 0) continue; changed++; await writeFile(path.join(out, `${name}-frueher.png`), before.get(name)); await writeFile(path.join(out, `${name}-unterschied.png`), r.picture); console.log(`${name}: ${(r.share * 100).toFixed(1)} % anders, ${r.places.length} ${r.places.length === 1 ? 'Stelle' : 'Stellen'}`); }
  console.log(changed ? `${changed} von ${now.size} Bildern sind anders als ${against}. Sie liegen in ${out}` : `Alle ${now.size} Bilder sind gleich wie ${against}`);
} finally { try { git('worktree', 'remove', '--force', old); } catch { /* gab es noch nicht */ } await rm(temp, {recursive: true, force: true, maxRetries: 8, retryDelay: 200}).catch(() => {}); }
process.exit(changed && process.argv.includes('--streng') ? 1 : 0);
