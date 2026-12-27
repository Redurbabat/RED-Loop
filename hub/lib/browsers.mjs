import {spawn} from 'node:child_process';
import {accessSync, constants} from 'node:fs';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {createServer} from 'node:net';
import {homedir, tmpdir} from 'node:os';
import path from 'node:path';
import {isWin, killTree} from './windows.mjs';

/** Firefox und Safari öffnen dieselben Seiten nochmals. Gesucht wird, was nur dort kaputt ist. */
const can = f => { try { accessSync(f, constants.X_OK); return true; } catch { return false; } }, sleep = ms => new Promise(r => setTimeout(r, ms));
export function findFirefox(env = process.env) {
  const list = [env.RED_LOOP_FIREFOX, ...(isWin ? [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA].filter(Boolean).map(d => path.join(d, 'Mozilla Firefox', 'firefox.exe')) : ['/Applications', path.join(homedir(), 'Applications')].map(d => `${d}/Firefox.app/Contents/MacOS/firefox`).concat('/usr/bin/firefox', '/snap/bin/firefox'))];
  return list.filter(Boolean).find(can) ?? null;
}
export const findSafari = () => process.platform === 'darwin' && can('/usr/bin/safaridriver') ? '/usr/bin/safaridriver' : null;
// Läuft in der Seite, überall gleich.
export const LOOK = `(() => { const d = document.documentElement, out = []; if (d.scrollWidth > d.clientWidth + 2) out.push('Die Seite ist ' + (d.scrollWidth - d.clientWidth) + ' px zu breit'); const bad = [...document.images].filter(i => i.complete && !i.naturalWidth && i.src).length; if (bad) out.push(bad + (bad === 1 ? ' Bild lädt' : ' Bilder laden') + ' nicht'); if (!document.body || (!document.body.innerText.trim() && !document.querySelector('canvas,svg,img,video'))) out.push('Die Seite ist leer'); return JSON.stringify(out); })()`;

/** Firefox spricht WebDriver BiDi, ganz ohne Zusatzprogramm. Eigenes leeres Profil, keine Anmeldungen. */
/** Beim allerersten Start ist Firefox manchmal lange mit sich beschäftigt und antwortet nicht. Dann einmal frisch starten. */
export async function openFirefox(options = {}) {
  try { return await startFirefox(options); } catch (error) { if (options.signal?.aborted || !/antwortet nicht|startet nicht/.test(error.message)) throw error; return startFirefox(options); }
}
async function startFirefox({signal, file = findFirefox()}) {
  if (!file) throw new Error('Firefox ist nicht installiert'); const profile = await mkdtemp(path.join(tmpdir(), 'red-firefox-'));
  await writeFile(path.join(profile, 'user.js'), ['browser.shell.checkDefaultBrowser', 'datareporting.policy.dataSubmissionEnabled', 'toolkit.telemetry.enabled', 'app.update.auto', 'app.update.enabled', 'browser.aboutwelcome.enabled'].map(k => `user_pref("${k}", false);`).join('\n'));
  const child = spawn(file, ['--headless', '--no-remote', '--profile', profile, '--remote-debugging-port=0', 'about:blank'], {detached: !isWin, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], env: {...process.env, MOZ_HEADLESS: '1', MOZ_CRASHREPORTER_DISABLE: '1'}});
  let socket, closed = false, id = 0; const open = new Map(), errors = []; const close = async () => { if (closed) return; closed = true; signal?.removeEventListener('abort', close); socket?.close(); for (const x of open.values()) x.no(new Error('Firefox wurde beendet')); open.clear(); killTree(child, 'SIGKILL', isWin); child.stderr?.destroy(); await sleep(100); await rm(profile, {recursive: true, force: true, maxRetries: 10, retryDelay: 150}).catch(() => {}); };
  try {
    const address = await new Promise((yes, no) => { let text = ''; const timer = setTimeout(() => no(new Error('Firefox startet nicht')), 45_000); child.once('error', no); child.once('exit', () => no(new Error('Firefox hat sich beendet'))); child.stderr.setEncoding('utf8').on('data', t => { text = (text + t).slice(-20_000); const m = text.match(/WebDriver BiDi listening on (ws:\/\/\S+)/); if (m) { clearTimeout(timer); yes(m[1]); } }); });
    socket = new WebSocket(`${address}/session`); await new Promise((yes, no) => { socket.onopen = yes; socket.onerror = () => no(new Error('Firefox antwortet nicht')); });
  } catch (error) { await close(); throw error; }
  socket.onmessage = ({data}) => { const m = JSON.parse(data); if (m.type === 'event') { if (m.method === 'log.entryAdded' && m.params.level === 'error') errors.push(String(m.params.text).split('\n')[0].slice(0, 200)); return; } const w = open.get(m.id); open.delete(m.id); m.type === 'error' ? w?.no(new Error(m.message)) : w?.yes(m.result); };
  signal?.addEventListener('abort', close, {once: true});
  const send = (method, params = {}) => new Promise((yes, no) => { if (closed) return no(new Error('Firefox wurde beendet')); const n = ++id, timer = setTimeout(() => { open.delete(n); no(new Error(`Firefox antwortet nicht (${method})`)); }, 30_000), end = f => v => { clearTimeout(timer); f(v); }; open.set(n, {yes: end(yes), no: end(no)}); socket.send(JSON.stringify({id: n, method, params})); });
  try {
    await send('session.new', {capabilities: {}}); await send('session.subscribe', {events: ['log.entryAdded']}); const {contexts: [{context}]} = await send('browsingContext.getTree');
    return {name: 'Firefox', close, async see(url, {width, height}) { errors.length = 0; await send('browsingContext.setViewport', {context, viewport: {width, height}}); await send('browsingContext.navigate', {context, url, wait: 'complete'}); await sleep(500); const r = await send('script.evaluate', {expression: LOOK, target: {context}, awaitPromise: false}), {data} = await send('browsingContext.captureScreenshot', {context}); return {found: JSON.parse(r.result?.value ?? '[]'), errors: [...new Set(errors)], photo: Buffer.from(data, 'base64')}; }};
  } catch (error) { await close(); throw error; }
}
/** Safari über den eingebauten safaridriver. Fehler aus der Konsole gibt er nicht heraus. */
export async function openSafari({signal, file = findSafari(), port} = {}) {
  if (!file) throw new Error('Safari gibt es nur auf dem Mac'); port ??= await new Promise((yes, no) => { const s = createServer(); s.once('error', no); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => yes(p)); }); });
  const child = spawn(file, ['-p', String(port)], {detached: !isWin, stdio: 'ignore'}), base = `http://127.0.0.1:${port}`; let session = null, dead = null; child.once('error', e => { dead = e; }); child.once('exit', () => { dead ??= new Error('safaridriver hat sich beendet'); });
  const call = async (method, place, body) => { const r = await fetch(base + place, {method, signal: AbortSignal.timeout(45_000), ...(body ? {headers: {'content-type': 'application/json'}, body: JSON.stringify(body)} : {})}), {value} = await r.json(); if (!r.ok) throw new Error(/allow remote automation/i.test(value?.message) ? 'Schalte in Safari unter Einstellungen, Entwickler «Entfernte Automation erlauben» ein' : value?.message ?? 'Safari antwortet nicht'); return value; };
  const close = async () => { signal?.removeEventListener('abort', close); if (session) await call('DELETE', `/session/${session}`).catch(() => {}); session = null; killTree(child, 'SIGKILL', isWin); }; signal?.addEventListener('abort', close, {once: true});
  try {
    for (let i = 0; ; i++) { if (dead) throw dead; if (await fetch(`${base}/status`, {signal: AbortSignal.timeout(1000)}).then(() => true, () => false)) break; if (i > 60) throw new Error('safaridriver startet nicht'); await sleep(150); }
    session = (await call('POST', '/session', {capabilities: {alwaysMatch: {browserName: 'safari'}}})).sessionId; const at = `/session/${session}`;
    return {name: 'Safari', close, async see(url, {width, height}) { await call('POST', `${at}/window/rect`, {width, height}).catch(() => {}); await call('POST', `${at}/url`, {url}); await sleep(500); return {found: JSON.parse(await call('POST', `${at}/execute/sync`, {script: `return ${LOOK}`, args: []})), errors: [], photo: Buffer.from(await call('GET', `${at}/screenshot`), 'base64')}; }};
  } catch (error) { await close(); throw error; }
}
const SIZES = [['Computer', {width: 1280, height: 800}], ['Handy', {width: 390, height: 844}]];
/** Vergleicht mit dem, was Chrome schon gefunden hat. */
export async function compareBrowsers(openers, places, known, {signal, log = () => {}} = {}) {
  const found = [], photos = [], notes = [], seen = [];
  for (const open of openers) { let b; try {
    b = await open({signal}); seen.push(b.name); log(`Prüft in ${b.name}`);
    for (const {url, name} of places.slice(0, 5)) for (const [size, box] of SIZES) { if (signal?.aborted) return {found, photos, notes, seen}; const r = await b.see(url, box); for (const what of [...r.found, ...r.errors.map(e => `Fehler im Code: ${e}`)]) if (!known.some(k => k.includes(what.replace(/^Fehler im Code: /, '').slice(0, 60)) || (/zu breit/.test(what) && /zu breit/.test(k)) || (/nicht$/.test(what) && /Bild/.test(what) && /Bild/.test(k)))) found.push({what: `Nur in ${b.name}: ${what}`, level: /leer|Fehler/.test(what) ? 'schlimm' : 'stört', where: [`${name}, ${size}`]}); if (photos.length < 6) photos.push({name: `${name}, ${b.name}, ${size}`, data: r.photo}); }
  } catch (error) { if (signal?.aborted) break; notes.push(`${b?.name ?? 'Zweiter Browser'} nicht geprüft: ${error.message}`); } finally { await b?.close(); } }
  const merged = new Map(); for (const f of found) merged.has(f.what) ? merged.get(f.what).where.push(...f.where) : merged.set(f.what, f); return {found: [...merged.values()], photos, notes, seen};
}
