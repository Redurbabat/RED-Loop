import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {inflateRawSync} from 'node:zlib';
import {settle, setup, tempDir} from './mac-hub-helfer.mjs';
import {findChrome} from '../hub/lib/chrome.mjs';
import {cues, ico, joinWav, pptx, readSrt, readWav, spread, srt, twoLines, zip} from '../hub/lib/pack.mjs';
import {letterMail, readDeck, speak} from '../hub/lib/press.mjs';

const chrome = findChrome() ? false : 'kein Chrome', isWin = process.platform === 'win32';
/** Liest ein ZIP über sein Verzeichnis, wie es andere Programme tun. */
const unzip = b => { let at = b.readUInt32LE(b.length - 6); const out = {}; for (let n = b.readUInt16LE(b.length - 12); n--;) { const len = b.readUInt16LE(at + 28), name = b.toString('utf8', at + 46, at + 46 + len), from = b.readUInt32LE(at + 42), data = b.subarray(from + 30 + b.readUInt16LE(from + 26), from + 30 + b.readUInt16LE(from + 26) + b.readUInt32LE(at + 20)); out[name] = b.readUInt16LE(at + 10) ? inflateRawSync(data) : data; at += 46 + len; } return out; };
const wav = (seconds, rate = 8000) => { const data = Buffer.alloc(seconds * rate * 2), h = Buffer.alloc(44); h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(data.length, 40); return Buffer.concat([h, data]); };
const says = answer => async () => ({ok: true, text: `Hier:\n\`\`\`json\n${JSON.stringify(typeof answer === 'function' ? answer() : answer)}\n\`\`\``}), out = (hub, task, name) => readFileSync(path.join(hub.store.home, 'ergebnisse', task.id, name)), names = t => t.files.map(f => f.name).sort();
const go = async (hub, p, kind, text) => settle(hub, (await hub.addTask({project: p.id, kind, ...(text ? {text} : {})})).id, 'fertig', 'fehler');

test('Packen: ZIP, Symbol, Untertitel und Ton', () => {
  const z = unzip(zip([['ä/a.txt', 'x'.repeat(5000)], ['b.png', Buffer.from([1, 2])]])); assert.equal(z['ä/a.txt'].length, 5000); assert.deepEqual([...z['b.png']], [1, 2]); const i = ico([{size: 16, data: Buffer.from('eins')}, {size: 256, data: Buffer.from('zwei')}]); assert.equal(i[6], 16); assert.equal(i[22], 0); assert.equal(i.toString('latin1', i.readUInt32LE(34)), 'zwei');
  const c = cues('Es kostet 3.50 Franken. Danach geht es weiter, und zwar mit einem Satz, der viel zu lang für eine einzige Einblendung ist. Ja?'); assert.equal(c[0], 'Es kostet 3.50 Franken.'); assert.ok(c.every(x => x.length <= 84)); assert.equal(c.at(-1), 'Ja?'); assert.ok(twoLines(c[1]).split('\n').every(l => l.length <= 46));
  const j = joinWav([wav(1), wav(2)], .5); assert.deepEqual(j.times, [[0, 1], [1.5, 3.5]]); assert.equal(readWav(j.wav).seconds, 3.5); const s = spread(['Eins.', 'Zwei.'], j.times); assert.match(srt(s), /2\n00:00:01,500 --> 00:00:03,500\nZwei\./); assert.deepEqual(readSrt(srt(s)), s); assert.throws(() => joinWav([wav(1), wav(1, 16000)]), /verschiedene/);
  const d = letterMail({subject: 'Grüsse\r\nBcc: x@y', title: 'T', intro: 'I', items: [], closing: 'C'}, '<b>ü</b>'); assert.ok(!/^Bcc/m.test(d)); assert.match(d, /multipart\/alternative/); assert.ok(d.includes(Buffer.from('<b>ü</b>').toString('base64')));
});

test('Präsentation: PowerPoint, HTML, PDF und falsche Antworten', async t => {
  let n = 0; const good = {title: 'Red & <Co>', color: '#ffee00', slides: [{title: 'Start', gross: true, text: 'Hallo'}, {title: 'Punkte', points: ['Eins </script>', 'Zwei'], note: 'Sprich langsam'}]}, {hub, p} = await setup(t, says(() => n++ ? good : {slides: []}), {files: {'index.html': '<h1>App</h1>'}});
  const a = await go(hub, p, 'deck'); assert.equal(a.status, 'fertig', a.error); assert.equal(n, 2); assert.ok(names(a).includes('praesentation.pptx')); if (!chrome) assert.equal(out(hub, a, 'praesentation.pdf').toString('latin1', 0, 5), '%PDF-');
  const z = unzip(out(hub, a, 'praesentation.pptx')); assert.match(String(z['ppt/slides/slide2.xml']), /Eins &lt;\/script&gt;/); assert.match(String(z['ppt/notesSlides/notesSlide2.xml']), /Sprich langsam/); assert.match(String(z['ppt/slides/slide1.xml']), /val="16161a"/); assert.ok(!String(out(hub, a, 'praesentation.html')).includes('Eins </script>')); const types = String(z['[Content_Types].xml']); for (const m of types.matchAll(/PartName="\/([^"]+)"/g)) assert.ok(z[m[1]], m[1]);
  assert.equal(readDeck('kein json', []), null); assert.ok(pptx(readDeck(JSON.stringify(good), [])).length > 3000);
});

test('Untertitel: aus Text, aus einem Video, übersetzt', async t => {
  const {hub, p} = await setup(t, says({texte: ['Hello.', 'Bye.']}), {files: {'film.mp4': 'kein echtes Video'}}); hub.hear = async () => '1\r\n00:00:00,000 --> 00:00:01,500\r\nHallo.\r\n\r\n2\r\n00:00:02,000 --> 00:00:03,000\r\nTschüss.\r\n';
  const a = await go(hub, p, 'subs', 'film.mp4 auf Englisch'); assert.equal(a.status, 'fertig', a.error); assert.match(String(out(hub, a, 'film.en.srt')), /00:00:02,000 --> 00:00:03,000\nBye\./); assert.match(String(out(hub, a, 'film.vtt')), /^WEBVTT/); const b = await go(hub, p, 'subs', 'Ein Satz. Noch ein Satz.'); assert.match(String(out(hub, b, 'untertitel.srt')), /Noch ein Satz\./); const c = await go(hub, p, 'subs', '../../etc/x.srt'); assert.match(c.error, /gibt es im Projekt nicht/);
});

test('Stimme: wörtlicher Text, Zeiten passen zum Ton', async t => {
  const {hub, p} = await setup(t, says({text: 'nie'})), said = []; hub.speak = async (s, lang) => { said.push([s, lang]); return wav(1); }; const a = await go(hub, p, 'voice', 'Wörtlich: Hallo zusammen. Das ist Redion.'); assert.equal(a.status, 'fertig', a.error); assert.deepEqual(said, [['Hallo zusammen.', 'de'], ['Das ist Redion.', 'de']]); assert.match(String(out(hub, a, 'stimme.srt')), /00:00:01,350 --> 00:00:02,350\nDas ist Redion\./); assert.ok(Math.abs(readWav(out(hub, a, 'stimme.wav')).seconds - 2.35) < .001);
});
test('Stimme des Rechners spricht wirklich', {skip: process.platform === 'linux' ? 'nur Mac und Windows' : false}, async t => {
  const dir = tempDir('stimme'), w = readWav(await speak("Guten Tag, das ist $HOME und 'RED Loop'.", 'de', path.join(dir, 'a.wav'))); assert.ok(w.seconds > .8 && w.data.some(b => b > 8 && b < 248), `${w.seconds} Sekunden, ${w.bits} Bit`);
});

test('Beiträge, Logo und Pressemappe', {skip: chrome}, async t => {
  let n = 0; const post = x => ({headline: 'Neu: Suche', alt: 'Bild', bild: 1, x, instagram: 'i', linkedin: 'l', tiktok: 't'}), {hub, p} = await setup(t, says(() => ({color: '#0a7f5a', posts: [post(n++ ? 'kurz' : 'x'.repeat(281))]})), {files: {'index.html': '<h1>App</h1>', 'assets/logo.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><circle cx="50" cy="50" r="40" fill="#0a7f5a"/></svg>'}});
  const a = await go(hub, p, 'social'); assert.equal(a.status, 'fertig', a.error); assert.equal(n, 2); const img = out(hub, a, 'beitrag-1-hochformat.png'); assert.deepEqual([img.readUInt32BE(16), img.readUInt32BE(20)], [1080, 1920]);
  const l = await go(hub, p, 'logo'); assert.equal(l.status, 'fertig', l.error); const z = unzip(out(hub, l, 'logo-paket.zip')); assert.ok(z['web/favicon.ico'] && z['logo/weiss.png'] && z['android/ic_launcher_foreground.png']); assert.equal(z['apple/app-icon-1024.png'].readUInt32BE(16), 1024); assert.match(l.out.research, /#0?0?(00|11)7755|#00775[05]|#117755/i);
  hub.do_snap = async task => { task.photos = []; return null; }; hub.do_storetext = async task => { task.store = {name: 'Redion'}; return null; }; hub.runEngine = says({de: {titel: 'Redion ist da', text: 'Text', kurz: 'k', lang: 'l'}, en: {titel: 'Redion is here', text: 'Text'}, fakten: [['Preis', ''], ['Plattform', 'iPhone']], fragen: []}); const m = await go(hub, p, 'press'); assert.equal(m.status, 'fertig', m.error); const k = unzip(out(hub, m, 'pressemappe.zip')); assert.ok(k['logo.svg'] && k['press-release-english.txt']); assert.match(String(k['fakten.txt']), /Plattform: iPhone/); assert.ok(!/Preis/.test(k['fakten.txt']));
});

test('Newsletter und Hilfe: fremder Text wird nie zu HTML', async t => {
  const {hub, p} = await setup(t, says({subject: 'Neu', preview: '', title: '<b>T</b>', intro: 'I', items: [{title: 'A', text: 'B'}], link: {text: 'Los', url: 'javascript:alert(1)'}, closing: 'C', color: 'rot'})); const a = await go(hub, p, 'letter'); assert.equal(a.status, 'fertig', a.error); const html = String(out(hub, a, 'newsletter.html')); assert.ok(!html.includes('<b>T') && !html.includes('javascript:')); assert.match(html, /ABMELDE-LINK/); assert.ok(names(a).includes('newsletter.eml'));
  hub.runEngine = says({name: 'R', groups: [{title: 'Start', items: [{q: 'Wie?', a: '<img onerror=x>'}, {q: '', a: 'x'}]}]}); const h = await go(hub, p, 'help'); assert.match(h.out.research, /^1 Frage in 1 Gruppe/); assert.match(String(out(hub, h, 'hilfe.html')), /&lt;img onerror/);
});

test('Anleitung aus Klick-Tests', {skip: chrome}, async t => {
  const {hub, p} = await setup(t, says({}), {files: {'index.html': '<!doctype html><title>x</title><label>Name <input id="t"></label><button onclick="o.textContent=\'Hallo \'+t.value">Los</button><p id="o"></p>'}}); const bad = await go(hub, p, 'guide'); assert.match(bad.error, /Klick-Test/);
  hub.state.flows = [{id: 'abababab', project: p.id, name: 'Gruss', steps: [{do: 'type', label: 'Name', nth: 0, text: 'Zoë'}, {do: 'click', key: 'button|Los|0', label: 'Los'}, {do: 'see', text: 'Hallo Zoë'}]}]; const a = await go(hub, p, 'guide'); assert.equal(a.status, 'fertig', a.error); assert.deepEqual(names(a), ['anleitung.html', 'anleitung.pdf', 'anleitung.zip']); const html = String(out(hub, a, 'anleitung.html')); assert.equal(html.match(/data:image\/jpeg/g).length, 3); assert.match(html, /left:[\d.]+%/); assert.match(a.out.research, /2\. Klick auf «Los»/);
});

test('Bewertungen beantworten: nur auf Knopfdruck, jede nur einmal', async t => {
  const {hub, p} = await setup(t, says({antworten: ['Danke.', 'Das ist behoben.']})), sent = []; await hub.updateProject(p.id, {storeId: '1234567890'}); hub.config.apple = {key: 'x', keyId: 'k', issuer: 'i'}; const r = (id, rating) => ({id, attributes: {rating, title: 'T', body: 'Text'}}); hub.appleAsk = async (route, body) => { if (body) { sent.push(body.data); return {}; } return {data: [r('gut-1', 5), r('schlecht-1', 1)]}; };
  const a = await go(hub, p, 'replies'); assert.equal(a.status, 'fertig', a.error); assert.deepEqual(a.replies.map(x => x.stars), [1, 5]); assert.equal(sent.length, 0); await assert.rejects(hub.sendReply(a.id, {review: 'fremd', text: 'x'}), /gibt es hier nicht/); await hub.sendReply(a.id, {review: 'schlecht-1', text: ' Neu. '}); assert.equal(sent[0].attributes.responseBody, 'Neu.'); assert.equal(sent[0].relationships.review.data.id, 'schlecht-1'); await assert.rejects(hub.sendReply(a.id, {review: 'schlecht-1', text: 'x'}), /schon geantwortet/);
});
