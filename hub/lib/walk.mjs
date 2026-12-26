import http from 'node:http';
import {createReadStream} from 'node:fs';
import {access, realpath, stat} from 'node:fs/promises';
import path from 'node:path';

/** Klickt eine Web-App selbst durch und schreibt auf, was nicht stimmt. Knöpfe mit Folgen lässt es aus. */
export const RISKY = /lösch|entfern|delete|remove|kauf|\bbuy\b|bezahl|\bpay\b|bestell|\border\b|send|abmeld|log ?out|sign ?out|publish|veröffentlich|zurücksetz|reset|kündig|abo\b/i;
const TYPES = {html: 'text/html; charset=utf-8', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', ico: 'image/x-icon', woff2: 'font/woff2', wasm: 'application/wasm', webmanifest: 'application/manifest+json'};
/** Für Apps ohne Startbefehl: liefert den Ordner aus, nur lokal und ohne versteckte Dateien. */
export async function serveFolder(folder) {
  const root = await realpath(folder), server = http.createServer(async (q, r) => {
    try {
      let name = decodeURIComponent(new URL(q.url, 'http://x').pathname); if (name.endsWith('/')) name += 'index.html'; if (name.split(/[\\/]/).some(p => p.startsWith('.'))) throw 0;
      const file = await realpath(path.join(root, name)); if (!file.startsWith(root + path.sep) || !(await stat(file)).isFile()) throw 0;
      r.writeHead(200, {'content-type': TYPES[path.extname(file).slice(1).toLowerCase()] ?? 'application/octet-stream', 'cache-control': 'no-store'}); createReadStream(file).on('error', () => r.destroy()).pipe(r);
    } catch { r.writeHead(404).end(); }
  });
  await new Promise((yes, no) => { server.once('error', no); server.listen(0, '127.0.0.1', yes); }); return {url: `http://127.0.0.1:${server.address().port}/`, stop: () => { server.closeAllConnections(); server.close(); }};
}
export async function staticFolder(root) { for (const f of ['', 'dist', 'build', 'public', 'www', 'docs', 'src']) if (await access(path.join(root, f, 'index.html')).then(() => true, () => false)) return path.join(root, f); return null; }

// Läuft in der Seite. Ein Knopf wird an Art, Text und Reihenfolge wiedererkannt.
const TOOLS = `(() => { if (window.__red) return; const R = window.__red = {changes: 0};
  new MutationObserver(m => { R.changes += m.length; }).observe(document, {subtree: true, childList: true, attributes: true, characterData: true});
  const seen = e => { const b = e.getBoundingClientRect(), s = getComputedStyle(e); return b.width > 2 && b.height > 2 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > .05 && !e.closest('[inert]'); };
  const name = e => (e.getAttribute('aria-label') || e.innerText || e.value || e.title || e.querySelector('img')?.alt || '').replace(/\\s+/g, ' ').trim().slice(0, 60);
  R.list = () => { const n = {}; return [...document.querySelectorAll('button,a[href],summary,[role=button],[role=tab],[role=switch],[role=menuitem],input[type=checkbox],input[type=radio],input[type=button],input[type=submit]')].filter(e => seen(e) && !e.disabled && e.getAttribute('aria-disabled') !== 'true').map(e => { const label = name(e) || name(e.closest('label') ?? e), base = e.tagName.toLowerCase() + '|' + label, i = n[base] = (n[base] ?? -1) + 1; return {e, key: base + '|' + i, label, tag: e.tagName, href: e.tagName === 'A' ? e.href : null, blank: e.target === '_blank', submit: e.type === 'submit' && !!e.form, current: e.getAttribute('aria-current') || e.getAttribute('aria-selected') === 'true' || e.getAttribute('aria-pressed') === 'true' || (e.type === 'radio' && e.checked)}; }); };
  R.items = () => R.list().map(({e, ...x}) => ({...x, current: Boolean(x.current)}));
  R.aim = key => { const x = R.list().find(x => x.key === key); if (!x) return null; const target = seen(x.e) ? x.e : x.e.closest('label') ?? x.e; target.scrollIntoView({block: 'center', inline: 'center', behavior: 'instant'}); const r = target.getClientRects()[0] ?? target.getBoundingClientRect(), px = r.left + r.width / 2, py = r.top + r.height / 2, hit = document.elementFromPoint(px, py); return {x: px, y: py, free: Boolean(hit && (target.contains(hit) || hit.contains(target) && hit.closest('label,button,a') === target.closest('label,button,a') || hit.closest('label')?.contains(target))), by: hit ? name(hit) ? '«' + name(hit) + '»' : 'einem anderen Element' : 'dem Rand'}; };
  R.state = () => [R.changes, location.href, scrollX, scrollY, [...document.querySelectorAll('input,details,dialog')].map(e => (e.checked ? 1 : 0) + (e.open ? 2 : 0)).join('')].join('|');
  R.measure = phone => { const out = [], add = (what, level) => out.push({what, level}), d = document.documentElement; if (d.scrollWidth > d.clientWidth + 2) { const wide = [...document.querySelectorAll('body *')].find(e => seen(e) && e.getBoundingClientRect().right > d.clientWidth + 2 && !e.closest('[style*=overflow]')); add('Die Seite ist ' + (d.scrollWidth - d.clientWidth) + ' px zu breit' + (wide ? ', Auslöser vermutlich «' + (name(wide) || wide.tagName.toLowerCase()).slice(0, 40) + '»' : ''), 'stört'); }
    const broken = [...document.images].filter(i => i.complete && !i.naturalWidth && i.src); if (broken.length) add(broken.length + (broken.length === 1 ? ' Bild lädt' : ' Bilder laden') + ' nicht: ' + broken.slice(0, 3).map(i => i.getAttribute('src').slice(0, 60)).join(', '), 'schlimm');
    const nameless = R.list().filter(x => !x.label && !x.e.labels?.length); if (nameless.length) add(nameless.length + (nameless.length === 1 ? ' Knopf hat' : ' Knöpfe haben') + ' keinen Namen für Vorlesehilfen', 'klein');
    if (phone) { const small = R.list().filter(x => { const b = (x.e.closest('label') ?? x.e).getBoundingClientRect(); return x.tag !== 'A' && (b.height < 40 || b.width < 40); }); if (small.length) add(small.length + (small.length === 1 ? ' Knopf ist' : ' Knöpfe sind') + ' kleiner als 40 px, zum Beispiel «' + (small[0].label || 'ohne Namen') + '»', 'stört'); }
    const tiny = [...document.querySelectorAll('body *')].filter(e => seen(e) && [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim()) && parseFloat(getComputedStyle(e).fontSize) < 12); if (tiny.length) add(tiny.length + (tiny.length === 1 ? ' Text ist' : ' Texte sind') + ' kleiner als 12 px, zum Beispiel «' + tiny[0].innerText.trim().slice(0, 40) + '»', 'klein');
    if (!document.body.innerText.trim() && !document.querySelector('canvas,svg,img,video')) add('Die Seite ist leer', 'schlimm'); return out; };
})()`;

/** «/», «/index.html» und «/#» sind dieselbe Seite. */
export const same = url => { const u = new URL(url); u.pathname = u.pathname.replace(/\/index\.html?$/i, '/'); return u.href.replace(/#$/, ''); };
export async function walk(browser, start, {signal, log = () => {}, maxClicks = 80, maxPlaces = 10, time = 5 * 60_000} = {}) {
  const origin = new URL(start).origin, until = Date.now() + time, found = new Map(), photos = [], places = [start], done = new Set(), left = {risky: new Set(), rest: 0}, asked = new Map(); let where = 'Start', clicks = 0, noise = 0;
  const add = (what, level, place = where) => { const key = what; if (found.has(key)) found.get(key).where.add(place); else found.set(key, {what, level, where: new Set([place])}); };
  const page = await browser.page(), label = url => { const u = new URL(url); return u.pathname + u.search + u.hash === new URL(start).pathname ? 'Start' : (u.pathname + u.hash).slice(0, 80); };
  await page.ask('Page.addScriptToEvaluateOnNewDocument', {source: `document.documentElement ? ${TOOLS} : addEventListener('DOMContentLoaded', () => ${TOOLS}, {once: true})`});
  page.on((m, p) => {
    if (m === 'Runtime.exceptionThrown') { noise++; const d = p.exceptionDetails; add(`Fehler im Code: ${(d.exception?.description ?? d.text).split('\n')[0].slice(0, 200)}${d.url ? ` (${label(new URL(d.url, start).href)}, Zeile ${d.lineNumber + 1})` : ''}`, 'schlimm'); }
    if (m === 'Runtime.consoleAPICalled' && p.type === 'error') add(`Meldung in der Konsole: ${p.args.map(a => a.value ?? a.description ?? '').join(' ').split('\n')[0].slice(0, 200)}`, 'stört');
    if (m === 'Network.requestWillBeSent') asked.set(p.requestId, p.request.url);
    if (m === 'Network.responseReceived' && p.response.status >= 400 && !/favicon\.ico$/.test(p.response.url)) add(`${p.response.url.replace(origin, '').slice(0, 120)} antwortet mit ${p.response.status}`, p.response.url.startsWith(origin) ? 'schlimm' : 'stört');
    if (m === 'Network.loadingFailed' && !p.canceled && !/ERR_ABORTED/.test(p.errorText)) add(`${(asked.get(p.requestId) ?? 'Eine Anfrage').replace(origin, '').slice(0, 120)} lädt nicht`, 'stört');
  });
  const load = async url => { await page.go('about:blank'); await page.go(url); await page.run(TOOLS); }, press = async key => { const aim = await page.run(`__red.aim(${JSON.stringify(key)})`); if (aim?.free) await page.click(aim.x, aim.y); return aim; };
  const ok = () => !signal?.aborted && Date.now() < until;
  for (let n = 0; n < places.length && ok(); n++) {
    const url = places[n]; where = label(url); log(`Öffnet ${where}`); await load(url);
    for (const item of await page.run('__red.measure(false)')) add(item.what, item.level);
    photos.push({name: `${where}, Computer`, data: await page.photo()}); await page.size(390, 844, 2, true); await page.calm(200, 1500);
    for (const item of await page.run('__red.measure(true)')) add(item.what, item.level, `${where} am Handy`);
    photos.push({name: `${where}, Handy`, data: await page.photo()}); await page.size(1280, 800); await load(url);
    const queue = (await page.run('__red.items()')).map(x => ({...x, via: []}));
    for (let q = 0; q < queue.length && ok(); q++) {
      const x = queue[q], name = x.label || x.tag.toLowerCase(), id = x.key; if (done.has(id)) continue; done.add(id); if (x.current) continue;
      if (RISKY.test(name)) { left.risky.add(name); continue; }
      if (x.href) { const to = new URL(x.href); if (to.origin !== origin) continue; if (/\.(zip|dmg|pdf|png|jpe?g|mp4|csv|json)$/i.test(to.pathname)) continue; if (x.blank) { if (!places.some(u => same(u) === same(to.href)) && places.length < maxPlaces) places.push(to.href); continue; } }
      if (clicks >= maxClicks) { left.rest++; continue; }
      if (clicks) { await load(url); let lost = false; for (const step of x.via) { if (!(await press(step))?.free) { lost = true; break; } await page.calm(120, 1500); await page.run(TOOLS); } if (lost) continue; }
      const step = [where, ...x.via.map(k => `«${k.split('|')[1]}»`)].join(', dann '), known = new Set((await page.run('__red.items()')).map(i => i.key)); where = step; const before = await page.run('__red.state()'), wasAt = await page.run('location.href'), errors = noise, aim = await press(id); clicks++; log(`Drückt «${name}»`);
      if (!aim) { where = label(url); continue; } if (!aim.free) { add(`«${name}» ist verdeckt von ${aim.by}`, 'schlimm'); where = label(url); continue; }
      let traffic = 0;  const count = m => { if (m === 'Network.requestWillBeSent' || m === 'Page.windowOpen' || m === 'Page.javascriptDialogOpening' || m === 'Page.fileChooserOpened' || m === 'Page.downloadWillBegin') traffic++; }; page.on(count); await new Promise(r => setTimeout(r, 120)); await page.calm(120, 2500);
      try {
        await page.run(TOOLS); const now = await page.run('location.href');
        if (now !== wasAt) { if (new URL(now).origin === origin && !places.some(u => same(u) === same(now))) places.length < maxPlaces ? places.push(now) : left.rest++; }
        else if (await page.run('__red.state()') === before && !traffic && noise === errors && !x.submit && !(x.href && new URL(x.href).href === wasAt)) add(`«${name}» tut nichts`, 'schlimm');
        else if (x.via.length < 2) for (const i of await page.run('__red.items()')) if (!known.has(i.key) && !done.has(i.key)) queue.push({...i, via: [...x.via, id]});
      } catch (error) { if (signal?.aborted) throw error; }
      where = label(url);
    }
  }
  await page.close(); const rank = {schlimm: 0, stört: 1, klein: 2};
  return {found: [...found.values()].map(f => ({...f, where: [...f.where]})).sort((a, b) => rank[a.level] - rank[b.level]), photos, clicks, places: places.map(label), risky: [...left.risky], rest: left.rest, late: Date.now() >= until};
}
export function report({found, clicks, places, risky, rest, late}) {
  const one = (n, a, b) => `${n} ${n === 1 ? a : b}`;
  return [`${one(places.length, 'Seite', 'Seiten')} geöffnet, ${one(clicks, 'Knopf', 'Knöpfe')} gedrückt, ${found.length ? one(found.length, 'Fund', 'Funde') : 'nichts gefunden'}.`, ...(found.length ? ['', ...found.slice(0, 40).map(f => `- **${f.level}**: ${f.what}. Ort: ${f.where.slice(0, 3).join('; ')}${f.where.length > 3 ? ` und ${f.where.length - 3} mehr` : ''}`)] : []), '', `Nicht geprüft: Texte eintippen${risky.length ? `, Knöpfe mit Folgen (${risky.slice(0, 8).map(r => `«${r}»`).join(', ')})` : ''}${rest ? `, ${one(rest, 'weiterer Knopf', 'weitere Knöpfe')}` : ''}${late ? ', der Rest nach fünf Minuten' : ''}.`].join('\n');
}
