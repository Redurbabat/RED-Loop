import {spawn} from 'node:child_process';
import {accessSync, constants} from 'node:fs';
import {mkdtemp, rm} from 'node:fs/promises';
import {homedir, tmpdir} from 'node:os';
import path from 'node:path';
import {isWin, killTree} from './windows.mjs';

/** Steuert den Chrome, der schon auf dem Rechner ist: unsichtbar, mit leerem Profil, ohne deine Anmeldungen. */
const APPS = ['Google Chrome', 'Chromium', 'Microsoft Edge', 'Brave Browser'];
const WIN = ['Google\\Chrome\\Application\\chrome.exe', 'Chromium\\Application\\chrome.exe', 'Microsoft\\Edge\\Application\\msedge.exe', 'BraveSoftware\\Brave-Browser\\Application\\brave.exe'];
export function findChrome(env = process.env) {
  const list = isWin ? [env.RED_LOOP_CHROME, ...WIN.flatMap(a => [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA].filter(Boolean).map(d => path.join(d, a)))].filter(Boolean) : [env.RED_LOOP_CHROME, ...APPS.flatMap(a => ['/Applications', path.join(homedir(), 'Applications')].map(d => `${d}/${a}.app/Contents/MacOS/${a}`)), '/opt/pw-browsers/chromium', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].filter(Boolean);
  return list.find(f => { try { accessSync(f, constants.X_OK); return true; } catch { return false; } }) ?? null;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function openChrome({signal, file = findChrome(), show = false} = {}) {
  if (!file) throw new Error('Dafür braucht es Google Chrome oder Microsoft Edge auf diesem Rechner');
  const profile = await mkdtemp(path.join(tmpdir(), 'red-chrome-')), child = spawn(file, [...(show ? ['--window-size=1280,900'] : ['--headless=new']), '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync', '--disable-background-networking', '--mute-audio', '--use-mock-keychain', '--password-store=basic', ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), 'about:blank'], {detached: !isWin, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe']});
  // Beim Schliessen auch die Leitung kappen: Auf dem Mac halten Helfer von Chrome sie sonst minutenlang offen.
  let socket, closed = false, dead = null, silent = 0, id = 0; const open = new Map(), heard = new Set();
  const close = async () => { if (closed) return; closed = true; signal?.removeEventListener('abort', close); socket?.close(); for (const {no} of open.values()) no(new Error('Chrome wurde beendet')); open.clear(); killTree(child, 'SIGKILL', isWin); child.stderr?.destroy(); await sleep(50); await rm(profile, {recursive: true, force: true, maxRetries: 8, retryDelay: 100}).catch(() => {}); };
  /** Stirbt Chrome mittendrin, scheitert alles sofort. Sonst wartete jeder weitere Befehl für sich eine halbe Minute, zusammen oft eine Stunde. */
  const lost = why => { if (closed || dead) return; dead = new Error(why); for (const {no} of open.values()) no(dead); open.clear(); };
  try {
    const address = await new Promise((yes, no) => { let text = ''; const timer = setTimeout(() => no(new Error('Chrome startet nicht')), 30_000); child.once('error', no); child.once('exit', () => no(new Error('Chrome hat sich beendet'))); child.stderr.setEncoding('utf8').on('data', t => { text = (text + t).slice(-20_000); const m = text.match(/DevTools listening on (ws:\/\/\S+)/); if (m) { clearTimeout(timer); yes(m[1]); } }); });
    socket = new WebSocket(address); await new Promise((yes, no) => { const timer = setTimeout(() => no(new Error('Chrome antwortet nicht')), 30_000), end = f => v => { clearTimeout(timer); f(v); }; socket.onopen = end(yes); socket.onerror = socket.onclose = () => end(no)(new Error('Chrome antwortet nicht')); });
    socket.onclose = socket.onerror = () => lost('Chrome ist abgestürzt'); child.once('exit', () => lost('Chrome ist abgestürzt'));
  } catch (error) { await close(); throw error; }
  socket.onmessage = ({data}) => { const m = JSON.parse(data); silent = 0; if (m.id) { const wait = open.get(m.id); open.delete(m.id); m.error ? wait?.no(new Error(m.error.message)) : wait?.yes(m.result); } else for (const f of heard) f(m); };
  signal?.addEventListener('abort', close, {once: true}); if (signal?.aborted) await close();
  const send = (method, params = {}, sessionId) => new Promise((yes, no) => { if (closed) return no(new Error('Chrome wurde beendet')); if (dead) return no(dead); const n = ++id, timer = setTimeout(() => { open.delete(n); no(new Error(`Chrome antwortet nicht (${method})`)); if (++silent >= 3) lost('Chrome antwortet nicht mehr'); }, 30_000), end = f => v => { clearTimeout(timer); f(v); }; open.set(n, {yes: end(yes), no: end(no)}); socket.send(JSON.stringify({id: n, method, params, sessionId})); });

  async function page({width = 1280, height = 800, scale = 1, phone = false} = {}) {
    const {targetId} = await send('Target.createTarget', {url: 'about:blank'}), {sessionId} = await send('Target.attachToTarget', {targetId, flatten: true}), ask = (m, p) => send(m, p, sessionId), listeners = new Set();
    let pending = new Set(); const on = m => { if (m.sessionId !== sessionId) return; if (m.method === 'Network.requestWillBeSent') pending.add(m.params.requestId); if (['Network.loadingFinished', 'Network.loadingFailed'].includes(m.method)) pending.delete(m.params.requestId); if (m.method === 'Page.javascriptDialogOpening') ask('Page.handleJavaScriptDialog', {accept: false}).catch(() => {}); for (const f of listeners) f(m.method, m.params); };
    heard.add(on); await Promise.all([ask('Page.enable'), ask('Runtime.enable'), ask('Network.enable'), ask('Log.enable'), ask('Page.setDownloadBehavior', {behavior: 'deny'}).catch(() => {})]);
    const size = (width, height, scale = 1, phone = false) => Promise.all([ask('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: scale, mobile: phone}), ask('Emulation.setTouchEmulationEnabled', {enabled: phone})]); await size(width, height, scale, phone);
    // Sonst sieht Chrome so aus wie der Rechner: Unter dunklem Windows wäre Hell nie geprüft.
    const looks = (scheme = 'light', more = []) => ask('Emulation.setEmulatedMedia', {features: [{name: 'prefers-color-scheme', value: scheme}, ...more]}); await looks();
    const run = async source => { const r = await ask('Runtime.evaluate', {expression: source, awaitPromise: true, returnByValue: true, userGesture: true}); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
    /** Wartet, bis kurz nichts mehr lädt. Dauerverbindungen halten es höchstens `max` auf. */
    const calm = async (quiet = 250, max = 5000) => { const end = Date.now() + max; let since = Date.now(); while (Date.now() < end) { if (pending.size) since = Date.now(); if (Date.now() - since >= quiet) return; await sleep(40); } };
    return {ask, run, size, looks, calm, on: f => listeners.add(f),
      async go(url) { pending = new Set(); let done; const loaded = new Promise(r => { done = r; }), f = m => m === 'Page.loadEventFired' && done(); listeners.add(f); try { const r = await ask('Page.navigate', {url}); if (r.errorText) throw new Error(`Die Seite lädt nicht (${r.errorText})`); if (r.loaderId) { let timer; await Promise.race([loaded, new Promise(r => { timer = setTimeout(r, 20_000); })]); clearTimeout(timer); } } finally { listeners.delete(f); } await calm(); },
      html: async text => { const {frameTree} = await ask('Page.getFrameTree'); await ask('Page.setDocumentContent', {frameId: frameTree.frame.id, html: text}); await run('Promise.all([...document.images].map(i => i.decode()))'); },
      click: async (x, y) => { for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await ask('Input.dispatchMouseEvent', {type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1}); },
      photo: async (options = {}) => Buffer.from((await ask('Page.captureScreenshot', {format: 'png', ...options})).data, 'base64'),
      close: async () => { heard.delete(on); await send('Target.closeTarget', {targetId}).catch(() => {}); }};
  }
  return {page, close};
}
