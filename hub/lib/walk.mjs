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
export const TOOLS = `(() => { if (window.__red) return; const R = window.__red = {changes: 0};
  new MutationObserver(m => { R.changes += m.length; }).observe(document, {subtree: true, childList: true, attributes: true, characterData: true});
  const seen = e => { const b = e.getBoundingClientRect(), s = getComputedStyle(e); return b.width > 2 && b.height > 2 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > .05 && !e.closest('[inert]'); };
  const name = e => (e.getAttribute('aria-label') || e.innerText || e.value || e.title || e.querySelector('img')?.alt || '').replace(/\\s+/g, ' ').trim().slice(0, 60);
  R.list = () => { const n = {}; return [...document.querySelectorAll('button,a[href],summary,[role=button],[role=tab],[role=switch],[role=menuitem],input[type=checkbox],input[type=radio],input[type=button],input[type=submit]')].filter(e => seen(e) && !e.disabled && e.getAttribute('aria-disabled') !== 'true').map(e => { const label = name(e) || name(e.closest('label') ?? e), base = e.tagName.toLowerCase() + '|' + label, i = n[base] = (n[base] ?? -1) + 1; return {e, key: base + '|' + i, label, tag: e.tagName, href: e.tagName === 'A' ? e.href : null, blank: e.target === '_blank', submit: e.type === 'submit' && !!e.form, current: e.getAttribute('aria-current') || e.getAttribute('aria-selected') === 'true' || e.getAttribute('aria-pressed') === 'true' || (e.type === 'radio' && e.checked)}; }); };
  const rgb = c => { const m = c.match(/^rgba?\\(([\\d.]+)[, ]+([\\d.]+)[, ]+([\\d.]+)(?:[,\\/ ]+([\\d.]+))?\\)$/); return m ? [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]] : null; }, over = (a, b) => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3])).concat(1), lum = c => { const [r, g, b] = c.map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
  const behind = e => { const stack = []; for (let x = e; x; x = x.parentElement) { const s = getComputedStyle(x); if (s.backgroundImage !== 'none' || Number(s.opacity) < 1) return null; const c = rgb(s.backgroundColor); if (!c) return null; if (c[3]) stack.push(c); if (c[3] === 1) break; } return stack.reduceRight((under, c) => over(c, under), [255, 255, 255, 1]); };
  const FIELDS = 'input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=reset]):not([type=image]):not([type=file]),textarea,select';
  const titled = e => e.labels?.length || e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') || e.title;
  R.access = () => { const out = [], add = (list, one, many, level, show) => { if (list.length) out.push({what: list.length + ' ' + (list.length === 1 ? one : many) + (show ? ', zum Beispiel ' + show(list[0]) : ''), level}); }, quote = t => '«' + String(t).replace(/\\s+/g, ' ').trim().slice(0, 40) + '»';
    const pale = []; for (const e of document.querySelectorAll('body *')) { if (pale.length > 200) break; if (!seen(e) || e.closest('[disabled],[aria-disabled=true],[aria-hidden=true]') || ![...e.childNodes].some(n => n.nodeType === 3 && n.data.trim())) continue; const s = getComputedStyle(e), back = behind(e), c = rgb(s.color); if (!back || !c) continue; const a = lum(over(c, back)), b = lum(back), ratio = (Math.max(a, b) + .05) / (Math.min(a, b) + .05), size = parseFloat(s.fontSize), big = size >= 24 || (size >= 18.6 && s.fontWeight >= 700); if (ratio < (big ? 3 : 4.5) - .05) pale.push({e, ratio}); }
    pale.sort((a, b) => a.ratio - b.ratio); add(pale, 'Text hat zu wenig Kontrast', 'Texte haben zu wenig Kontrast', 'stört', x => quote(x.e.innerText) + ' mit ' + x.ratio.toFixed(1).replace('.', ',') + ' statt 4,5');
    add([...document.querySelectorAll(FIELDS)].filter(e => seen(e) && !titled(e)), 'Eingabefeld hat keine Beschriftung', 'Eingabefelder haben keine Beschriftung', 'stört', e => quote(e.placeholder || e.name || e.type));
    add([...document.images].filter(i => seen(i) && !i.hasAttribute('alt') && i.getAttribute('role') !== 'presentation'), 'Bild hat keine Beschreibung', 'Bilder haben keine Beschreibung', 'stört', i => quote((i.getAttribute('src') || '').split('/').pop()));
    add([...document.querySelectorAll('div[onclick],span[onclick],li[onclick],img[onclick]')].filter(e => seen(e) && e.tabIndex < 0 && !e.closest('button,a,label')), 'Fläche geht nur mit der Maus', 'Flächen gehen nur mit der Maus', 'stört', e => quote(name(e) || e.tagName.toLowerCase()));
    if (!document.documentElement.lang) out.push({what: 'Der Seite fehlt die Sprache (lang)', level: 'klein'}); if (/user-scalable\\s*=\\s*(no|0)|maximum-scale\\s*=\\s*1(\\.0)?\\b/.test(document.querySelector('meta[name=viewport]')?.content ?? '')) out.push({what: 'Vergrössern mit den Fingern ist gesperrt', level: 'stört'}); if (!document.title.trim()) out.push({what: 'Die Seite hat keinen Titel', level: 'klein'});
    const ids = new Map(); for (const e of document.querySelectorAll('[id]')) ids.set(e.id, (ids.get(e.id) ?? 0) + 1); add([...ids].filter(([, n]) => n > 1), 'Kennung kommt doppelt vor', 'Kennungen kommen doppelt vor', 'klein', ([id]) => quote(id)); return out; };
  R.fields = () => [...document.querySelectorAll(FIELDS)].filter(e => seen(e) && !e.disabled && !e.readOnly && e.tagName !== 'SELECT' && !['date', 'time', 'datetime-local', 'month', 'week', 'color', 'range'].includes(e.type)).slice(0, 12).map((e, i) => { e.dataset.redField = i; const forms = [...document.forms], label = e.labels?.[0]?.innerText || e.getAttribute('aria-label') || e.placeholder || e.name || e.type; return {i, type: e.type, label: label.replace(/\\s+/g, ' ').trim().slice(0, 40), max: e.maxLength > 0 ? e.maxLength : 0, pattern: Boolean(e.pattern), form: e.form ? forms.indexOf(e.form) : -1}; });
  R.field = i => { const e = document.querySelector('[data-red-field="' + i + '"]'); if (!e) return null; e.scrollIntoView({block: 'center', behavior: 'instant'}); e.focus(); if (e.select) e.select(); return document.activeElement === e; };
  R.value = i => document.querySelector('[data-red-field="' + i + '"]')?.value ?? null;
  R.sender = n => { const f = document.forms[n], b = f && [...f.querySelectorAll('button,input[type=submit]')].find(e => e.type === 'submit' && seen(e) && !e.disabled); if (!b) return null; const x = R.list().find(x => x.e === b); return x ? {key: x.key, label: x.label, valid: f.noValidate || f.checkValidity(), method: f.method} : null; };
  R.look = () => { const e = document.activeElement; if (!e || e === document.body) return null; const s = getComputedStyle(e), ring = [s.outlineStyle === 'none' || parseFloat(s.outlineWidth) === 0 ? '' : s.outline, s.boxShadow, s.borderColor, s.backgroundColor, s.textDecorationLine, s.color].join('|'); return {name: name(e) || titled(e) || e.tagName.toLowerCase(), ring}; };
  R.calmLook = () => { const e = document.activeElement; if (!e) return null; const s = () => { const c = getComputedStyle(e); return [c.outlineStyle === 'none' || parseFloat(c.outlineWidth) === 0 ? '' : c.outline, c.boxShadow, c.borderColor, c.backgroundColor, c.textDecorationLine, c.color].join('|'); }; e.blur(); const v = s(); e.focus({focusVisible: true}); return v; };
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

/** Wächst der Speicher, wenn man immer wieder dasselbe tut? Nach jeder Runde wird aufgeräumt und gemessen. Die erste Runde zählt nicht. */
export async function leaks(browser, start, {signal, log = () => {}, rounds = 6, most = 8} = {}) {
  const page = await browser.page(), series = [], pressed = new Set(); await page.ask('HeapProfiler.enable'); await page.ask('Performance.enable'); await page.go(start); await page.run(TOOLS); const items = (await page.run('__red.items()')).filter(i => i.label && !i.submit && !i.blank && !RISKY.test(i.label) && !(i.href && (new URL(i.href, start).origin !== new URL(start).origin || same(i.href).split('#')[0] !== same(start).split('#')[0]))).slice(0, most);
  for (let r = 0; r < rounds && !signal?.aborted; r++) {
    for (const i of items) for (let twice = 0; twice < 2; twice++) { await page.run(TOOLS); const aim = await page.run(`__red.aim(${JSON.stringify(i.key)})`); if (!aim?.free) break; await page.click(aim.x, aim.y); pressed.add(i.label); await page.calm(80, 600); }
    await page.ask('HeapProfiler.collectGarbage'); await page.ask('HeapProfiler.collectGarbage'); const {metrics} = await page.ask('Performance.getMetrics'), m = Object.fromEntries(metrics.map(x => [x.name, x.value])); series.push({heap: m.JSHeapUsedSize, nodes: m.Nodes, listeners: m.JSEventListeners}); log(`Runde ${r + 1}: ${(m.JSHeapUsedSize / 1e6).toFixed(1)} MB, ${m.Nodes} Elemente, ${m.JSEventListeners} Horcher`);
  }
  await page.close(); return {series, pressed: [...pressed]};
}
/** Verdacht nur, wenn ein Wert in jeder Runde wächst und am Ende deutlich höher ist. */
export function judgeLeaks({series}) { const s = series.slice(1), up = (k, least) => s.length > 2 && s.every((x, i) => !i || x[k] > s[i - 1][k]) && s.at(-1)[k] - s[0][k] >= least && s.at(-1)[k] > s[0][k] * 1.05; return {heap: up('heap', 200_000), nodes: up('nodes', 40), listeners: up('listeners', 12)}; }

/** «/», «/index.html» und «/#» sind dieselbe Seite. */
export const same = url => { const u = new URL(url); u.pathname = u.pathname.replace(/\/index\.html?$/i, '/'); return u.href.replace(/#$/, ''); };
/** Was in ein Feld getippt wird. Umlaute, Zeichen und ein HTML-Rest zeigen, ob die App sauber damit umgeht. */
const SAMPLE = {email: 'test@example.com', tel: '+41 44 123 45 67', url: 'https://example.com', number: '42', password: 'Probe-1234', search: 'Zürich'}, MIXED = 'Zoë <i data-red-test>Äpfel</i> & Co';
const middle = list => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
/** Drei Mal frisch laden, ohne Zwischenspeicher. Der mittlere Wert zählt. */
async function clock(page, url) {
  const all = []; await page.ask('Network.setCacheDisabled', {cacheDisabled: true}); for (let i = 0; i < 3; i++) { await page.go('about:blank'); await page.go(url); all.push(await page.run(`(() => { const n = performance.getEntriesByType('navigation')[0], r = performance.getEntriesByType('resource'), p = performance.getEntriesByName('first-contentful-paint')[0]; return {ms: Math.round(n.loadEventEnd || n.domContentLoadedEventEnd), first: Math.round(p?.startTime ?? 0), kb: Math.round((n.transferSize + r.reduce((s, x) => s + x.transferSize, 0)) / 1024), files: r.length + 1}; })()`)); }
  await page.ask('Network.setCacheDisabled', {cacheDisabled: false}); return {ms: middle(all.map(x => x.ms)), first: middle(all.map(x => x.first)), kb: middle(all.map(x => x.kb)), files: all[0].files};
}
/** Langsamer heisst: ein Drittel und mindestens 0,3 Sekunden mehr als sonst. */
export function slower(now, before) { const old = before.slice(-5).map(x => x.ms); if (!now || !old.length) return null; const usual = middle(old); return now.ms > usual * 1.33 && now.ms - usual > 300 ? {usual, now: now.ms} : null; }
export async function walk(browser, start, {signal, log = () => {}, maxClicks = 80, maxPlaces = 10, time = 5 * 60_000, record = false} = {}) {
  const origin = new URL(start).origin, until = Date.now() + time, found = new Map(), photos = [], places = [start], done = new Set(), left = {risky: new Set(), rest: 0}, asked = new Map(); let where = 'Start', clicks = 0, noise = 0, typed = 0, kept = 0, speed = null; const frames = [];
  const add = (what, level, place = where) => { const key = what; if (found.has(key)) found.get(key).where.add(place); else found.set(key, {what, level, where: new Set([place])}); };
  const page = await browser.page(), label = url => { const u = new URL(url); return u.pathname + u.search + u.hash === new URL(start).pathname ? 'Start' : (u.pathname + u.hash).slice(0, 80); };
  await page.ask('Page.addScriptToEvaluateOnNewDocument', {source: `document.documentElement ? ${TOOLS} : addEventListener('DOMContentLoaded', () => ${TOOLS}, {once: true})`});
  page.on((m, p) => {
    if (m === 'Runtime.exceptionThrown') { noise++; const d = p.exceptionDetails; add(`Fehler im Code: ${(d.exception?.description ?? d.text).split('\n')[0].slice(0, 200)}${d.url ? ` (${label(new URL(d.url, start).href)}, Zeile ${d.lineNumber + 1})` : ''}`, 'schlimm'); }
    if (m === 'Runtime.consoleAPICalled' && p.type === 'error') add(`Meldung in der Konsole: ${p.args.map(a => a.value ?? a.description ?? '').join(' ').split('\n')[0].slice(0, 200)}`, 'stört');
    if (m === 'Network.requestWillBeSent') asked.set(p.requestId, p.request.url);
    if (m === 'Network.responseReceived' && p.response.status >= 400 && !/favicon\.ico$/.test(p.response.url)) add(`${p.response.url.replace(origin, '').slice(0, 120)} antwortet mit ${p.response.status}`, p.response.url.startsWith(origin) ? 'schlimm' : 'stört');
    if (m === 'Network.loadingFailed' && !p.canceled && !/ERR_ABORTED|BLOCKED_BY_CLIENT/.test(p.errorText)) add(`${(asked.get(p.requestId) ?? 'Eine Anfrage').replace(origin, '').slice(0, 120)} lädt nicht`, 'stört');
  });
  const load = async url => { await page.go('about:blank'); await page.go(url); await page.run(TOOLS); }, press = async key => { const aim = await page.run(`__red.aim(${JSON.stringify(key)})`); if (aim?.free) await page.click(aim.x, aim.y); return aim; };
  const ok = () => !signal?.aborted && Date.now() < until, shoot = async (text, at = null, ms = 750) => { if (record && frames.length < 45) frames.push({data: await page.photo({format: 'jpeg', quality: 70}), text, at, ms}); };
  // Beim Absenden eines Formulars geht nichts an fremde Server.
  page.on((m, p) => { if (m !== 'Fetch.requestPaused') return; const out = new URL(p.request.url).origin !== origin && !['GET', 'HEAD', 'OPTIONS'].includes(p.request.method); if (out) kept++; (out ? page.ask('Fetch.failRequest', {requestId: p.requestId, errorReason: 'BlockedByClient'}) : page.ask('Fetch.continueRequest', {requestId: p.requestId})).catch(() => {}); });
  const type = async (key, text) => { for (const type of ['keyDown', 'keyUp']) await page.ask('Input.dispatchKeyEvent', {type, key, code: key, windowsVirtualKeyCode: key === 'Tab' ? 9 : 0, text: type === 'keyDown' ? text : undefined}); };
  /** Tippt in jedes Feld und schickt harmlose Formulare ab. */
  async function forms(url) {
    const fields = await page.run('__red.fields()'); if (!fields.length) return; const sent = new Set();
    for (const f of fields) { if (!ok()) return; if (!await page.run(`__red.field(${f.i})`)) { add(`Das Feld «${f.label}» lässt sich nicht anwählen`, 'schlimm'); continue; } const text = (SAMPLE[f.type] ?? (f.pattern ? 'Test' : MIXED)).slice(0, f.max || undefined); await page.ask('Input.insertText', {text}); typed++; await page.calm(60, 800); const now = await page.run(`__red.value(${f.i})`); if (now === '') add(`Das Feld «${f.label}» nimmt keinen Text an`, 'schlimm'); }
    await shoot(`${where}: Felder ausgefüllt`); if (await page.run(`Boolean(document.querySelector('[data-red-test]'))`)) add('Getippter Text wird als HTML eingebaut. So liesse sich fremder Code einschleusen', 'schlimm');
    for (const n of new Set(fields.map(f => f.form).filter(n => n >= 0))) { if (sent.size >= 4 || !ok()) break; const b = await page.run(`__red.sender(${n})`); if (!b) continue; const label = b.label || 'Absenden'; if (RISKY.test(label) || fields.some(f => f.form === n && f.type === 'password')) { left.risky.add(label); continue; } sent.add(n); if (!b.valid) continue;
      const before = await page.run('__red.state()'), errors = noise; let traffic = 0; const count = m => { if (/requestWillBeSent$|javascriptDialogOpening|windowOpen/.test(m)) traffic++; }; page.on(count); await page.ask('Fetch.enable', {patterns: [{urlPattern: '*'}]}); try { const aim = await press(b.key); await new Promise(r => setTimeout(r, 200)); await page.calm(200, 3000); await page.run(TOOLS); await shoot(`${where}: «${label}»`, aim && [aim.x, aim.y]);
        if (await page.run(`Boolean(document.querySelector('[data-red-test]'))`)) add('Getippter Text wird als HTML eingebaut. So liesse sich fremder Code einschleusen', 'schlimm'); if (aim?.free && await page.run('__red.state()') === before && !traffic && noise === errors) add(`«${label}» tut nach dem Ausfüllen nichts`, 'schlimm'); } finally { await page.ask('Fetch.disable').catch(() => {}); }
      if (await page.run('location.href') !== url) break; }
  }
  /** Mit der Tabulator-Taste durch die Seite: Sieht man, wo man ist? */
  async function keys() { const blind = []; let last = null, n = 0; await page.run('document.activeElement?.blur(), scrollTo(0, 0)'); for (; n < 15 && ok(); n++) { await type('Tab', '\t'); const a = await page.run('__red.look()'); if (!a || a.name === last?.name && a.ring === last?.ring) break; last = a; if (await page.run('__red.calmLook()') === a.ring) blind.push(a.name); } if (blind.length) add(`${blind.length} ${blind.length === 1 ? 'Element zeigt' : 'Elemente zeigen'} mit der Tastatur nicht, dass sie gewählt sind, zum Beispiel «${blind[0].slice(0, 40)}»`, 'stört'); }
  if (ok()) { log('Misst die Ladezeit'); speed = await clock(page, start); }
  for (let n = 0; n < places.length && ok(); n++) {
    const url = places[n]; where = label(url); log(`Öffnet ${where}`); await load(url);
    for (const item of await page.run('__red.measure(false)')) add(item.what, item.level); for (const item of await page.run('__red.access()')) add(item.what, item.level); await shoot(`Seite ${where}`, null, 1200);
    photos.push({name: `${where}, Computer`, data: await page.photo()}); await page.size(390, 844, 2, true); await page.calm(200, 1500);
    for (const item of await page.run('__red.measure(true)')) add(item.what, item.level, `${where} am Handy`);
    photos.push({name: `${where}, Handy`, data: await page.photo()}); await page.size(1280, 800);
    // Hat die App ein dunkles Aussehen, muss man auch dort alles lesen können.
    const paint = `(() => { const r = [document.documentElement, document.body].map(e => getComputedStyle(e)); return r.map(s => s.backgroundColor + s.color).join(); })()`, light = await page.run(paint); await page.ask('Emulation.setEmulatedMedia', {features: [{name: 'prefers-color-scheme', value: 'dark'}]}); await page.calm(150, 1200);
    if (await page.run(paint) !== light) { for (const item of await page.run('__red.access()')) if (/Kontrast/.test(item.what)) add(item.what, item.level, `${where}, dunkel`); if (n < 3) photos.push({name: `${where}, dunkel`, data: await page.photo()}); } await page.ask('Emulation.setEmulatedMedia', {features: []});
    await load(url); await keys(); await forms(url); where = label(url); await load(url);
    const queue = (await page.run('__red.items()')).map(x => ({...x, via: []}));
    for (let q = 0; q < queue.length && ok(); q++) {
      const x = queue[q], name = x.label || x.tag.toLowerCase(), id = x.key; if (done.has(id)) continue; done.add(id); if (x.current) continue;
      if (RISKY.test(name)) { left.risky.add(name); continue; }
      if (x.href) { const to = new URL(x.href); if (to.origin !== origin) continue; if (/\.(zip|dmg|pdf|png|jpe?g|mp4|csv|json)$/i.test(to.pathname)) continue; if (x.blank) { if (!places.some(u => same(u) === same(to.href)) && places.length < maxPlaces) places.push(to.href); continue; } }
      if (clicks >= maxClicks) { left.rest++; continue; }
      if (clicks) { await load(url); let lost = false; for (const step of x.via) { if (!(await press(step))?.free) { lost = true; break; } await page.calm(120, 1500); await page.run(TOOLS); } if (lost) continue; }
      const step = [where, ...x.via.map(k => `«${k.split('|')[1]}»`)].join(', dann '), known = new Set((await page.run('__red.items()')).map(i => i.key)); where = step; const before = await page.run('__red.state()'), wasAt = await page.run('location.href'), errors = noise; if (x.submit) await page.ask('Fetch.enable', {patterns: [{urlPattern: '*'}]}); const aim = await press(id); clicks++; log(`Drückt «${name}»`); const spot = aim && [aim.x, aim.y];
      if (!aim) { where = label(url); continue; } if (!aim.free) { add(`«${name}» ist verdeckt von ${aim.by}`, 'schlimm'); where = label(url); continue; }
      let traffic = 0;  const count = m => { if (m === 'Network.requestWillBeSent' || m === 'Page.windowOpen' || m === 'Page.javascriptDialogOpening' || m === 'Page.fileChooserOpened' || m === 'Page.downloadWillBegin') traffic++; }; page.on(count); await new Promise(r => setTimeout(r, 120)); await page.calm(120, 2500);
      try {
        await page.run(TOOLS); await shoot(`Drückt «${name}»`, spot); const now = await page.run('location.href');
        if (now !== wasAt) { if (new URL(now).origin === origin && !places.some(u => same(u) === same(now))) places.length < maxPlaces ? places.push(now) : left.rest++; }
        else if (await page.run('__red.state()') === before && !traffic && noise === errors && !x.submit && !(x.href && new URL(x.href).href === wasAt)) add(`«${name}» tut nichts`, 'schlimm');
        else if (x.via.length < 2) for (const i of await page.run('__red.items()')) if (!known.has(i.key) && !done.has(i.key)) queue.push({...i, via: [...x.via, id]});
      } catch (error) { if (signal?.aborted) throw error; }
      if (x.submit) await page.ask('Fetch.disable').catch(() => {}); where = label(url);
    }
  }
  await page.close(); const rank = {schlimm: 0, stört: 1, klein: 2};
  return {found: [...found.values()].map(f => ({...f, where: [...f.where]})).sort((a, b) => rank[a.level] - rank[b.level]), photos, clicks, typed, kept, speed, frames, urls: [...places], places: places.map(label), risky: [...left.risky], rest: left.rest, late: Date.now() >= until};
}
export function report({found, clicks, places, risky, rest, late, typed = 0, kept = 0, speed, before = [], seen = []}) {
  const sec = ms => `${(ms / 1000).toFixed(1).replace('.', ',')} s`, slow = slower(speed, before);
  const one = (n, a, b) => `${n} ${n === 1 ? a : b}`;
  return [`${one(places.length, 'Seite', 'Seiten')} geöffnet, ${one(clicks, 'Knopf', 'Knöpfe')} gedrückt${typed ? `, ${one(typed, 'Feld', 'Felder')} ausgefüllt` : ''}, ${found.length ? one(found.length, 'Fund', 'Funde') : 'nichts gefunden'}.`, ...(speed ? [`Ladezeit ${sec(speed.ms)}, ${speed.kb} KB in ${one(speed.files, 'Datei', 'Dateien')}.${slow ? ` **Langsamer als sonst:** vorher ${sec(slow.usual)}.` : ''}`] : []), ...(seen.length ? [`Auch in ${seen.join(' und ')} geöffnet.`] : []), ...(found.length ? ['', ...found.slice(0, 40).map(f => `- **${f.level}**: ${f.what}. Ort: ${f.where.slice(0, 3).join('; ')}${f.where.length > 3 ? ` und ${f.where.length - 3} mehr` : ''}`)] : []), '', `Nicht geprüft: ob die Inhalte stimmen${kept ? `, Senden an fremde Server (${kept} zurückgehalten)` : ''}${risky.length ? `, Knöpfe mit Folgen (${risky.slice(0, 8).map(r => `«${r}»`).join(', ')})` : ''}${rest ? `, ${one(rest, 'weiterer Knopf', 'weitere Knöpfe')}` : ''}${late ? ', der Rest nach fünf Minuten' : ''}.`].join('\n');
}
