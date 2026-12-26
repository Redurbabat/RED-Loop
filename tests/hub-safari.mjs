// Öffnet RED Loop in einem echten Safari, geht durch alle Seiten und macht Bilder. Läuft nur auf dem Mac von GitHub.
import {spawn} from 'node:child_process';
import {existsSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import path from 'node:path';

const out = process.argv[2], home = path.join(homedir(), '.red-loop'), port = 4455, wait = ms => new Promise(r => setTimeout(r, ms));
const token = readdirSync(home).filter(f => f.endsWith('.json')).map(f => JSON.parse(readFileSync(path.join(home, f), 'utf8'))).map(x => x.token ?? x.config?.token).find(Boolean);
if (!token || !existsSync(out)) throw new Error('RED Loop läuft nicht');
const driver = spawn('safaridriver', ['-p', String(port)], {stdio: 'inherit'}); let id;
const call = async (what, method = 'POST', body = {}) => { const r = await fetch(`http://127.0.0.1:${port}${what}`, {method, ...(method === 'POST' ? {body: JSON.stringify(body), headers: {'content-type': 'application/json'}} : {})}), d = await r.json(); if (!r.ok) throw new Error(JSON.stringify(d.value).slice(0, 600)); return d.value; };
const js = script => call(`/session/${id}/execute/sync`, 'POST', {script, args: []});
let bad = 0;
try {
  await wait(2000); // Beim ersten Mal braucht Safari auf einem frischen Rechner oft länger.
  for (let i = 0; !id; i++) try { id = (await call('/session', 'POST', {capabilities: {alwaysMatch: {browserName: 'safari'}}})).sessionId; } catch (error) { if (i > 3) throw error; console.log('Safari antwortet noch nicht'); await wait(3000); }
  await call(`/session/${id}/window/rect`, 'POST', {width: 1280, height: 800}); await call(`/session/${id}/url`, 'POST', {url: `http://127.0.0.1:7878/#token=${token}`});
  for (let i = 0; i < 40 && !await js("return Boolean(document.querySelector('nav a[href^=\"#\"], nav button')?.offsetParent)"); i++) await wait(500);
  await js("window.fehler = []; addEventListener('error', e => fehler.push(e.message)); addEventListener('unhandledrejection', e => fehler.push(String(e.reason)));");
  const pages = await js("return [...new Set([...document.querySelectorAll('nav a[href^=\"#\"]')].map(a => a.getAttribute('href').slice(1)).filter(Boolean))]"); console.log('SEITEN', pages.join(' ')); if (pages.length < 4) { bad++; console.log('SAFARI-FEHLER: Das Menü fehlt', await js('return document.body.innerText.slice(0, 300)')); }
  const live = await call(`/session/${id}/execute/async`, 'POST', {script: "const done = arguments[arguments.length - 1]; let n = 0, on = true; const f = () => { n++; if (on) requestAnimationFrame(f); }; requestAnimationFrame(f); setTimeout(() => { on = false; done({bilder: n, versteckt: document.hidden, fokus: document.hasFocus(), webgl: Boolean(document.createElement('canvas').getContext('webgl')), ruhig: matchMedia('(prefers-reduced-motion: reduce)').matches}); }, 1000);", args: []}); console.log('SEITEN-TAKT', JSON.stringify(live));
  for (const page of pages.length ? pages : ['start']) {
    await js(`document.querySelectorAll('dialog[open]').forEach(d => d.close()); location.hash = '#${page}'`); await wait(1500);
    const s = await js("return {text: [...document.querySelectorAll('main, main > *, body > section, .page')].filter(x => x.offsetParent).map(x => x.innerText.trim().length).reduce((a, b) => Math.max(a, b), 0), wide: document.documentElement.scrollWidth > innerWidth + 1, fehler: fehler.splice(0)}"); console.log(`SEITE ${page}`, JSON.stringify(s)); if (s.text < 20 || s.wide || s.fehler.length) bad++;
    console.log('  ', JSON.stringify(await js("return {roboter: document.querySelector('#robot')?.dataset.why ?? 'da', wort: [...document.querySelectorAll('main *')].filter(x => x.offsetParent && [...x.childNodes].some(n => n.nodeType === 3 && /^(null|undefined|false|NaN)$/.test(n.data.trim()))).map(x => x.id || x.className || x.tagName), leer: [...document.querySelectorAll('canvas')].filter(c => c.offsetParent).map(c => { const g = c.getContext('2d'); return [c.id, c.width, c.height, g ? g.getImageData(0, 0, c.width || 1, c.height || 1).data.some(v => v) : 'webgl']; }), rollen: [...document.querySelectorAll('*')].filter(x => x.offsetParent && x.scrollHeight > x.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(x).overflowY)).map(x => [x.id || x.className || x.tagName, x.clientHeight, x.scrollHeight, x.offsetWidth - x.clientWidth]), haken: [...document.querySelectorAll('input[type=checkbox]')].filter(x => x.offsetParent && x.checked).map(x => [x.name || x.id, x.offsetWidth, getComputedStyle(x).accentColor])}")));
    writeFileSync(path.join(out, `safari-${page}.png`), Buffer.from(await call(`/session/${id}/screenshot`, 'GET'), 'base64'));
  }
} finally { if (id) await call(`/session/${id}`, 'DELETE').catch(() => {}); driver.kill(); }
process.exit(bad ? 1 : 0);
