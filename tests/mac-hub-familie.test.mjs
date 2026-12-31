import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {LOOK, channelsOf, contrast, fitArgs, lookCss, newFilms, pale, readCues, readDoku, readLook, readStart} from '../hub/lib/familie.mjs';
import {app, clear, good, setup, settle, tempDir, until} from './mac-hub-helfer.mjs';

test('Gemeinsames Design: Farben werden geprüft, Blasses fällt auf, nur eingeschaltete Apps bekommen es', async t => {
  assert.equal(Math.round(contrast('#000000', '#ffffff')), 21); assert.deepEqual(pale(LOOK), []); const faint = structuredClone(LOOK); faint.hell.leise = '#cccccc'; assert.deepEqual(pale(faint).map(x => x.what), ['Leiser Text auf Hintergrund', 'Leiser Text auf Karten']);
  for (const bad of [{...LOOK, schrift: 'x;} body{'}, {...LOOK, ecken: 99}, {...LOOK, abstand: '4px'}, {...LOOK, hell: {...LOOK.hell, farbe: 'red'}}, {}]) assert.throws(() => readLook(bad)); assert.match(lookCss(readLook(LOOK)), /--accent: #b81f40;[^]*prefers-color-scheme: dark/);
  const seen = [], {hub, p} = await setup(t, async (id, o) => { seen.push(o.prompt); return good(id, o); }); await assert.rejects(async () => hub.lookTask(p.id), /zuerst ein/);
  const a = await hub.addTask({text: 'Knopf grösser', project: p.id, kind: 'design'}); await settle(hub, a.id, 'freigabe'); assert.ok(seen.every(s => !s.includes('GEMEINSAMES DESIGN')));
  seen.length = 0; await hub.updateProject(p.id, {look: 'an'}); await hub.saveLook({...LOOK, regeln: 'Nur ein roter Knopf'}); const b = await hub.lookTask(p.id); await settle(hub, b.id, 'freigabe'); assert.ok(seen.some(s => /GEMEINSAMES DESIGN[^]*--accent: #b81f40[^]*Nur ein roter Knopf/.test(s))); assert.equal((await hub.family()).apps[0].look, true);
});

test('Meine Apps: starten aus dem eigenen Ordner, nur einmal, und sauber beenden', async t => {
  const {hub, p, root} = await setup(t, good, {files: {'index.html': '<!doctype html><title>Eigene App</title><h1>Hallo</h1>'}}); t.after(() => hub.appStopAll());
  let a = (await hub.family()).apps[0]; assert.equal(a.web, true); assert.equal(a.run, null); assert.ok(a.at > 0); const {url} = await hub.appStart(p.id); assert.match(await (await fetch(url)).text(), /Eigene App/); assert.equal((await hub.appStart(p.id)).url, url); assert.equal((await hub.family()).apps[0].run, url);
  await hub.appStop(p.id); await assert.rejects(fetch(url)); assert.equal((await hub.family()).apps[0].run, null);
  writeFileSync(path.join(root, 'start.mjs'), "import http from 'node:http';http.createServer((q,r)=>r.end('Befehl')).listen(process.env.PORT,'localhost')"); await hub.updateProject(p.id, {serve: 'node start.mjs'}); const x = await hub.appStart(p.id); assert.equal(await (await fetch(x.url)).text(), 'Befehl'); await hub.appStop(p.id); await assert.rejects(fetch(x.url));
  await hub.updateProject(p.id, {serve: 'node -e "process.exit(3)"'}); await assert.rejects(hub.appStart(p.id), /beendet/); assert.equal(hub.homes.size, 0);
  await hub.updateProject(p.id, {rights: {run: false}}); await assert.rejects(hub.appStart(p.id), /nichts ausführen/); a = (await hub.family()).apps[0]; assert.equal(a.may, false);
});

test('Jede Woche: zuerst alle Tests, dann ein Bericht mit den drei wichtigsten Aufgaben', async t => {
  let time = new Date(2026, 0, 4, 17, 59); const {hub, p, dir} = await setup(t, good, {files: {'a.js': 'export const a = 1;\n', 'index.html': '<h1>x</h1>'}, config: {weekly: {enabled: true, day: 0, time: '18:00'}, monthly: false}}); hub.now = () => time;
  await hub.updateProject(p.id, {test: 'node -e "process.exit(1)"'}); const q = await hub.addProject({path: app(dir, 'zweite')}); await hub.updateProject(q.id, {test: ''}); const told = []; hub.notify = async text => { if (/^Wochenbericht/.test(text)) told.push(text); };
  await hub.clockwork(); assert.equal(told.length, 0); time = new Date(2026, 0, 4, 18, 1); await hub.clockwork(); assert.equal(hub.state.weekRun.ids.length, 1); assert.equal(told.length, 0, 'wartet auf die Tests'); hub.tick(); await until(() => hub.state.tasks.find(x => x.kind === 'check')?.status === 'fehler' && !hub.running.size, 'Test rot');
  await hub.clockwork(); assert.equal(told.length, 1); assert.match(told[0], /2 wichtigsten Aufgaben:\n1\. app: Rote Tests reparieren\. [^]*2\. zweite: Testbefehl eintragen/); assert.equal(hub.state.weekRun, null); await hub.clockwork(); assert.equal(told.length, 1);
  const now = time.getTime(); hub.state.live = {[q.id]: {url: 'https://x.example', down: now, list: [], at: now}}; hub.shieldSeen = {at: 1, projects: {[q.id]: {holes: [{name: 'x', level: 4}], secrets: []}}}; assert.deepEqual((await hub.weekTop()).map(x => [x.kind, x.project]), [['live', q.id], ['tests', p.id], ['projekt', q.id]]);
  hub.state.paused = true; const {id} = await hub.repairTests(p.id); assert.equal((await hub.repairTests(p.id)).id, id); assert.ok(!(await hub.weekTop()).some(x => x.kind === 'tests')); await assert.rejects(hub.repairTests(q.id), /keine Tests rot/);
  // Bleibt ein Test hängen oder ist alles pausiert, kommt der Bericht nach drei Stunden trotzdem.
  hub.state.weekRun = {at: now, ids: [id]}; await hub.weekEnd(); assert.equal(told.length, 1); time = new Date(now + 3 * 3_600_000 + 1); await hub.weekEnd(); assert.equal(told.length, 2);
});

test('Video über Nacht: nur mit erlaubten Werkzeugen, und fertig ist es erst, wenn es im Studio liegt', async t => {
  const names = ['uebersicht', 'auftrag_nehmen', 'arbeit_melden', 'szene_rechnen', 'studio_einstellen', 'video_schneiden', 'etwas_loeschen'], list = names.map(name => ({name, label: name, does: '', reads: name === 'uebersicht'})); let view = {offene_auftraege: [{id: 'v1'}], alle_videos: [{id: 'v1', titel: 'Regenschirm', status: 'auftrag'}, {id: 'v0', titel: 'Alt', status: 'freigabe'}]}, build = false; const seen = [];
  const {hub, p} = await setup(t, async (id, o) => { seen.push(o); if (build) view = {offene_auftraege: [], alle_videos: [{id: 'v1', titel: 'Regenschirm', status: 'freigabe'}, {id: 'v0', titel: 'Alt', status: 'freigabe'}]}; return {ok: true, text: 'Alles gerechnet.'}; });
  const run = async () => { const x = await hub.addTask({project: p.id, kind: 'atlas'}); return settle(hub, x.id, 'fertig', 'fehler'); }; assert.match((await run()).error, /Verbinde zuerst/); assert.equal((await hub.family()).atlas, null); await assert.rejects(hub.atlasAllow(), /Verbinde/);
  hub.config.apps.push({id: 'aaaa1111', name: 'RED Atlas Studio', type: 'command', command: 'gibt-es-nicht', list, reads: ['uebersicht'], tools: ['uebersicht']}); hub.openAtlas = async () => ({ask: async (m, {name}) => { assert.equal(name, 'uebersicht'); return {content: [{type: 'text', text: JSON.stringify(view)}]}; }, end: async () => {}});
  assert.match((await run()).error, /Erlaube zuerst/); assert.ok((await hub.family()).atlas.missing.includes('szene_rechnen')); await hub.atlasAllow(); assert.deepEqual(hub.config.apps[0].tools, names.slice(0, 6)); assert.deepEqual((await hub.family()).atlas.missing, []);
  const bad = await run(); assert.match(bad.error, /kein neues fertiges Video/); assert.match(bad.out.research, /Alles gerechnet/); assert.match(seen.at(-1).prompt, /Freigeben und posten darfst du nie/); assert.equal(seen.at(-1).write, false); assert.ok(seen.at(-1).mcp.tools.some(x => x.endsWith('__szene_rechnen')) && !seen.at(-1).mcp.tools.some(x => /loeschen/.test(x)));
  build = true; const ok = await run(); assert.equal(ok.status, 'fertig'); assert.match(ok.out.research, /^Fertig im Studio: «Regenschirm»\./); assert.deepEqual(newFilms(view, view), []);
});

/** Nachgebautes RED Atlas Studio mit den Doku-Werkzeugen. Hält Filme, Szenen, Fassungen und den Lauf je Film wie das echte. Alles simuliert, nichts wird gerechnet. */
function fakeAtlas({old = false} = {}) {
  const schema = (props, required = []) => ({type: 'object', properties: Object.fromEntries(props.map(p => [p, {}])), required});
  const tools = [
    ['uebersicht', []], ['kanaele_zeigen', []], ['auftrag_nehmen', ['id', 'wer', 'auftrag'], ['id']], ['arbeit_melden', ['id', 'text', 'auftrag', 'version'], ['id', 'text']], ['szene_rechnen', ['id']], ['video_schneiden', ['id']], ['etwas_loeschen', ['id']],
    ['doku_anlegen', ['kanal', 'titel', 'thema', 'laenge', 'format', 'basissprache', 'sprachen', ...(old ? [] : ['auftrag'])], ['kanal', 'titel']], ['szenen_setzen', ['id', 'szenen'], ['id', 'szenen']], ['beleg_dazu', ['id', 'art']],
    ['sprachfassung_abgeben', ['id', ...(old ? [] : ['sprache']), 'bild', 'ton', 'untertitel', 'simuliert', 'stimme'], ['id', 'bild', 'ton', 'untertitel']], ['doku_stand', ['id'], ['id']],
  ].map(([name, props, required]) => ({name, inputSchema: schema(props, required)}));
  const s = {films: {}, n: 0, calls: [], stored: 0, meldungen: 0, failEn: false};
  const film = id => s.films[id] ?? (() => { throw new Error(`Den Film ${id} gibt es nicht`); })();
  const stand = v => ({video: {id: v.id, kanal: v.kanal, rev: v.rev, lauf: v.lauf}, szenen: v.szenen, sprachen: v.sprachen, fassungen: v.sprachen.map(l => v.fassungen[l] ? {sprache: l, status: 'technisch_fertig', text: 'Technisch fertig.', simuliert: v.fassungen[l].simuliert} : {sprache: l, status: 'fehlt', text: 'Noch keine Fassung.'}), naechster_schritt: 'RED prüft Inhalt und Rechte im Studio.'});
  const does = {
    uebersicht: () => ({offene_auftraege: [], alle_videos: Object.values(s.films).map(v => ({id: v.id, kanal: v.kanal, status: 'auftrag'}))}),
    kanaele_zeigen: () => ({kanaele: [{id: 'k1', name: 'Geschichte'}]}),
    doku_anlegen: a => {
      if (!['k1', 'Geschichte'].includes(a.kanal)) throw new Error(`Den Kanal ${a.kanal} gibt es nicht`);
      const da = Object.values(s.films).find(v => v.auftrag && v.auftrag === a.auftrag && v.kanal === a.kanal); if (da) return {id: da.id, neu: false};
      const id = `v${++s.n}`; s.films[id] = {id, kanal: a.kanal, auftrag: a.auftrag, rev: 1, szenen: [], fassungen: {}, sprachen: [a.basissprache, ...a.sprachen], lauf: null}; return {id, neu: true};
    },
    auftrag_nehmen: a => { const v = film(a.id); if (v.lauf && v.lauf !== a.auftrag) throw new Error(`Für dieses Video läuft schon Auftrag ${v.lauf}. Kein zweiter Lauf.`); const was = v.lauf ? 'schon' : 'neu'; v.lauf = a.auftrag; return {lauf: was}; },
    arbeit_melden: a => { const v = film(a.id); if (a.version !== v.rev) throw new Error('Veraltete Version'); s.meldungen++; return {ok: true}; },
    szenen_setzen: a => { const v = film(a.id); v.szenen = a.szenen; v.rev++; return {szenen: v.szenen.length}; },
    sprachfassung_abgeben: a => {
      const v = film(a.id), key = [a.sprache, ...[a.bild, a.ton, a.untertitel].map(f => readFileSync(f, 'utf8'))].join('|');
      if (s.failEn && a.sprache === 'en') { s.failEn = false; throw new Error('Verbindung mitten in Englisch abgebrochen'); }
      if (v.fassungen[a.sprache]?.key === key) return {schon_da: true, zustand: {status: 'technisch_fertig', text: 'Technisch fertig.'}};
      v.fassungen[a.sprache] = {key, simuliert: a.simuliert === true}; v.rev++; s.stored++; return {schon_da: false, zustand: {status: 'technisch_fertig', text: 'Technisch fertig.'}};
    },
    doku_stand: a => stand(film(a.id)),
  };
  s.list = tools.map(t => ({name: t.name, label: t.name, does: '', reads: ['uebersicht', 'kanaele_zeigen', 'doku_stand'].includes(t.name)}));
  s.line = {tools, end: async () => {}, ask: async (method, {name, arguments: a}) => {
    assert.equal(method, 'tools/call'); const known = tools.find(t => t.name === name); assert.ok(known, name);
    for (const k of Object.keys(a)) assert.ok(k in known.inputSchema.properties, `${name} bekam ${k}, das nicht im Schema steht`); s.calls.push([name, a]);
    if (name === 'sprachfassung_abgeben' && s.failEn && a.sprache === 'en') return does[name](a);
    try { return {content: [{type: 'text', text: JSON.stringify(does[name](a))}]}; } catch (error) { return {isError: true, content: [{type: 'text', text: error.message}]}; }
  }};
  return s;
}
function probe(dir) {
  const folder = path.join(dir, 'probe'); mkdirSync(folder);
  for (const [l, text] of [['de', 'Wo ist der Fluss?'], ['en', 'Where is the river?'], ['es', '¿Dónde está el río?']]) {
    writeFileSync(path.join(folder, `${l}.mp4`), `bild-${l}`); writeFileSync(path.join(folder, `${l}.m4a`), `ton-${l}`);
    writeFileSync(path.join(folder, `${l}.srt`), `1\n00:00:00,000 --> 00:00:07,500\n${text}\n\n2\n00:00:07,500 --> 00:00:15,000\nTeil 2: ${text}\n`);
  }
  return folder;
}

test('Dokumentation erstellen: Formular, Schema und Kanäle werden geprüft', () => {
  const d = readDoku({kanal: ' Geschichte ', titel: 'Tunnel', laenge: '15', weitere: ['es', 'de', 'en']}); assert.deepEqual([d.kanal, d.laenge, d.basis, d.weitere, d.stimme, d.profil, d.budget], ['Geschichte', 15, 'de', ['en', 'es'], 'dateien', 'standard', null]);
  for (const bad of [{}, {kanal: 'k'}, {kanal: 'k', titel: 't', laenge: 2}, {kanal: 'k', titel: 't', format: '4:3'}, {kanal: 'k', titel: 't', weitere: ['xx']}, {kanal: 'k', titel: 't', stimme: 'fremd'}, {kanal: 'k', titel: 't', medien: 'relativ/ordner'}, {kanal: 'k', titel: 't', budget: -1}, {kanal: 'k', film: '../x'}]) assert.throws(() => readDoku(bad));
  assert.deepEqual(channelsOf({kanaele: [{id: 'k1', name: 'Geschichte'}, 'Natur']}), ['k1', 'Geschichte', 'Natur']); assert.deepEqual(channelsOf({alle_videos: [{kanal: 'a'}, {kanal: 'a'}]}), ['a']); assert.equal(channelsOf({}), null);
  const tool = {name: 'x', inputSchema: {properties: {id: {}, sprache: {}}, required: ['id']}}; assert.deepEqual(fitArgs(tool, {id: 'v1', video: 'v1', sprache: 'en', leer: ''}), {id: 'v1', sprache: 'en'}); assert.throws(() => fitArgs(tool, {video: 'v1'}), /verlangt id/);
  assert.deepEqual(readCues('1\r\n00:00:01,000 --> 00:00:02,500\r\nHallo\r\nWelt\r\n\r\nWEBVTT kaputt\n\n00:03.000 --> 00:04.000\nZwei'), [{a: 1, b: 2.5, t: 'Hallo Welt'}, {a: 3, b: 4, t: 'Zwei'}]);
});

test('Dokumentation erstellen: nur planen rechnet nichts, drei Sprachen, Abbruch in Englisch, kein zweiter Lauf', async t => {
  const {hub, p, dir} = await setup(t, async () => ({ok: true, text: 'Die KI hätte hier gearbeitet.'})), medien = probe(dir), atlas = fakeAtlas();
  const form = {project: p.id, kanal: 'Geschichte', titel: 'Tunnel im Eis, Probe', thema: '15-Sekunden-Test', laenge: 15, format: '16:9', basis: 'de', weitere: ['en', 'es'], stimme: 'dateien', profil: 'standard', medien};
  assert.equal((await hub.dokuPlan(form)).ok, false); await assert.rejects(hub.dokuStart(form), /Verbinde zuerst/); assert.equal((await hub.family()).doku, null);
  hub.config.apps.push({id: 'aaaa1111', name: 'RED Atlas Studio', type: 'command', command: 'gibt-es-nicht', list: atlas.list, reads: ['uebersicht', 'kanaele_zeigen', 'doku_stand'], tools: ['uebersicht', 'kanaele_zeigen', 'doku_stand']}); hub.openAtlas = async () => atlas.line;
  let plan = await hub.dokuPlan(form); assert.equal(plan.ok, false); assert.match(plan.stop.join(), /Erlaube zuerst die Werkzeuge für Dokumentationen/);
  let info = (await hub.family()).doku; assert.ok(info.neu.includes('sprachfassung_abgeben') && info.missing.includes('doku_anlegen')); assert.deepEqual(info.alt, []); assert.deepEqual(info.kanaele, ['k1', 'Geschichte']);
  await hub.dokuAllow(); assert.ok(!hub.config.apps[0].tools.includes('etwas_loeschen') && !hub.config.apps[0].tools.includes('szene_rechnen')); assert.deepEqual((await hub.family()).doku.missing, []);

  // Nur planen: keine Aufträge, kein Schreiben im Studio, ehrliche Kosten
  const before = hub.state.tasks.length; plan = await hub.dokuPlan(form);
  assert.equal(plan.ok, true, plan.stop.join()); assert.deepEqual(plan.sprachen, ['de', 'en', 'es']); assert.equal(plan.simuliert, true); assert.equal(plan.kosten, 'keine, alles lokal'); assert.ok(plan.zugriffe.every(z => z.wo === 'lokal')); assert.deepEqual(plan.fehlt, []);
  assert.equal(hub.state.tasks.length, before); assert.ok(!atlas.calls.some(([n]) => !['uebersicht', 'kanaele_zeigen'].includes(n)), 'Planen schreibt nichts ins Studio');
  const cloud = await hub.dokuPlan({...form, medien: '', stimme: 'gemini-charon', budget: 20}); assert.equal(cloud.ok, false); assert.match(cloud.stop.join(), /Gemini TTS: Einrichtung nötig/); assert.equal(cloud.kosten, 'unbekannt'); assert.ok(cloud.zugriffe.some(z => z.wo === 'cloud')); assert.match(cloud.hinweise.join(), /Kosten sind unbekannt/);
  assert.match((await hub.dokuPlan({...form, medien: '', profil: 'lokal'})).stop.join(), /noch nicht getestet/);
  // Falscher Kanal
  assert.match((await hub.dokuPlan({...form, kanal: 'Fremd'})).stop.join(), /Den Kanal «Fremd» gibt es im Studio nicht/); await assert.rejects(hub.dokuStart({...form, kanal: 'Fremd'}), /gibt es im Studio nicht/);

  // Zwei Klicks, ein Auftrag. Die Verbindung bricht mitten in Englisch ab.
  atlas.failEn = true; const [a, b] = await Promise.all([hub.dokuStart(form), hub.dokuStart(form)]); assert.equal(a.id, b.id); assert.equal(hub.state.tasks.filter(x => x.kind === 'doku').length, 1);
  let task = await settle(hub, a.id, 'fertig', 'fehler'); assert.equal(task.status, 'fehler'); assert.match(task.error, /mitten in Englisch/);
  const sent = l => atlas.calls.filter(([n, x]) => n === 'sprachfassung_abgeben' && x.sprache === l).length;
  assert.equal(task.out.doku.sprachen.de.status, 'technisch_fertig'); assert.equal(task.out.doku.sprachen.es.status, 'fehlt'); assert.equal(sent('de'), 1); assert.equal(sent('es'), 0);
  info = (await hub.family()).doku; assert.deepEqual(info.jobs[0].sprachen.map(x => [x.sprache, x.status]), [['de', 'technisch_fertig'], ['en', 'fehlt'], ['es', 'fehlt']]); assert.equal(info.jobs[0].simuliert, true);

  // Neustart: Deutsch bleibt, es geht bei Englisch weiter. Derselbe Film, derselbe Lauf.
  await hub.resume(a.id); task = await settle(hub, a.id, 'fertig', 'fehler'); assert.equal(task.status, 'fertig', task.error);
  assert.equal(sent('de'), 1); assert.equal(sent('en'), 2); assert.equal(sent('es'), 1); assert.equal(atlas.stored, 3); assert.equal(Object.keys(atlas.films).length, 1);
  assert.deepEqual(Object.entries(task.out.doku.sprachen).map(([l, x]) => [l, x.status, x.simuliert]), [['de', 'technisch_fertig', true], ['en', 'technisch_fertig', true], ['es', 'technisch_fertig', true]]);
  assert.ok(atlas.calls.filter(([n]) => ['doku_anlegen', 'auftrag_nehmen', 'arbeit_melden'].includes(n)).every(([, x]) => x.auftrag === `loop-${a.id}`)); assert.equal(atlas.calls.filter(([n]) => n === 'doku_anlegen').length, 1); assert.ok(atlas.meldungen >= 3, 'meldet mit der neuesten Version');
  const v = atlas.films.v1; assert.equal(v.szenen.length, 2); assert.equal(v.szenen[0].text.es, '¿Dónde está el río?'); assert.match(v.szenen[0].hinweis, /Simuliert/);
  assert.match(task.out.research, /^SIMULIERT: Testdaten, kein echtes Ergebnis\./); assert.match(task.out.research, /DE: technisch fertig, simuliert/); assert.match(task.out.research, /Prüfen und freigeben kannst nur du/); assert.doesNotMatch(task.out.research, /live|von RED freigegeben/i);

  // Ein zweiter gleicher Lauf erkennt alles und legt nichts neu ab
  const again = await hub.dokuStart({...form, film: 'v1'}); assert.notEqual(again.id, a.id); const second = await settle(hub, again.id, 'fertig', 'fehler'); assert.equal(second.status, 'fertig', second.error);
  assert.equal(atlas.stored, 3); assert.equal(Object.keys(atlas.films).length, 1); assert.ok(Object.values(second.out.doku.sprachen).every(x => x.schon)); assert.match(second.out.research, /war schon da/);
  // Ein anderer Auftrag mit offener Sprache bekommt keinen zweiten Lauf
  atlas.films.v1.sprachen.push('fr'); const other = await hub.dokuStart({...form, film: 'v1', weitere: ['en', 'es', 'fr']}); const third = await settle(hub, other.id, 'fertig', 'fehler'); assert.equal(third.status, 'fehler'); assert.match(third.error, /Kein zweiter Lauf/); assert.equal(atlas.stored, 3);
});

test('Dokumentation erstellen: dasselbe Formular ohne Film-ID gibt keinen zweiten Film, und die Startzeit wartet', async t => {
  const {hub, p, dir} = await setup(t, async () => ({ok: true, text: 'x'})), medien = probe(dir), atlas = fakeAtlas();
  hub.config.apps.push({id: 'cccc3333', name: 'RED Atlas Studio', type: 'command', command: 'gibt-es-nicht', list: atlas.list, reads: [], tools: []}); hub.openAtlas = async () => atlas.line; await hub.dokuAllow();
  const form = {project: p.id, kanal: 'Geschichte', titel: 'Tunnel im Eis, Probe', laenge: 15, weitere: ['en', 'es'], medien}, sent = l => atlas.calls.filter(([n, x]) => n === 'sprachfassung_abgeben' && x.sprache === l).length;
  // Abbruch in Englisch. Danach klickt jemand nochmals «Jetzt starten» statt «Nochmals versuchen».
  atlas.failEn = true; const first = await hub.dokuStart(form); let task = await settle(hub, first.id, 'fertig', 'fehler'); assert.equal(task.status, 'fehler');
  const again = await hub.dokuStart(form); assert.equal(again.id, first.id); assert.equal(again.weiter, true); task = await settle(hub, first.id, 'fertig', 'fehler'); assert.equal(task.status, 'fertig', task.error);
  assert.equal(hub.state.tasks.filter(x => x.kind === 'doku').length, 1); assert.equal(Object.keys(atlas.films).length, 1); assert.equal(sent('de'), 1); assert.equal(sent('es'), 1);
  // Der erste ist fertig. Ein zweiter gleicher Lauf nimmt denselben Film und dieselbe Auftrags-ID und legt nichts neu ab.
  const third = await hub.dokuStart(form); assert.notEqual(third.id, first.id); assert.equal(third.film, 'v1'); const next = await settle(hub, third.id, 'fertig', 'fehler'); assert.equal(next.status, 'fertig', next.error);
  assert.equal(next.doku.auftrag, `loop-${first.id}`); assert.equal(next.out.doku.film, 'v1'); assert.equal(Object.keys(atlas.films).length, 1); assert.equal(atlas.calls.filter(([n]) => n === 'doku_anlegen').length, 1); assert.equal(atlas.stored, 3);
  assert.ok(Object.values(next.out.doku.sprachen).every(x => x.schon)); assert.match(next.out.research, /war schon da/);
  // Eine Auftrags-ID aus dem Formular wird nie übernommen
  assert.equal(readDoku({...form, auftrag: 'loop-fremd'}).auftrag, undefined);

  // Freie Startzeit: in der Vergangenheit oder kaputt nicht, sonst wartet der Auftrag bis dahin.
  const pad = n => String(n).padStart(2, '0'), local = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`, later = {...form, titel: 'Später'};
  assert.equal(readStart('', 0), null); for (const bad of ['morgen', '2027-01-02 06:30', 42]) assert.throws(() => readStart(bad, 0), /Startzeit/);
  await assert.rejects(hub.dokuStart(later, {start: '2000-01-01T10:00'}), /Vergangenheit/); await assert.rejects(hub.dokuStart(later, {start: local(new Date(Date.now() + 40 * 86_400_000))}), /31 Tage/);
  const planned = await hub.dokuStart(later, {start: local(new Date(Date.now() + 2 * 3_600_000))}), wait = hub.state.tasks.find(x => x.id === planned.id);
  assert.ok(wait.startAt > Date.now()); assert.match(hub.waitReason(wait), /^Startet am .+ um \d\d:\d\d$/); hub.tick(); assert.equal(wait.status, 'wartet'); assert.equal((await hub.family()).doku.jobs[0].start, wait.startAt);
  wait.startAt = Date.now() - 1; hub.tick(); const done = await settle(hub, planned.id, 'fertig', 'fehler'); assert.equal(done.status, 'fertig', done.error); assert.equal(Object.keys(atlas.films).length, 2);
});

test('Dokumentation erstellen: eine alte Atlas-Version wird abgewiesen', async t => {
  const {hub, p, dir} = await setup(t, async () => ({ok: true, text: 'x'})), atlas = fakeAtlas({old: true}), medien = probe(dir);
  hub.config.apps.push({id: 'bbbb2222', name: 'RED Atlas Studio', type: 'command', command: 'gibt-es-nicht', list: atlas.list, reads: [], tools: []}); hub.openAtlas = async () => atlas.line; await hub.dokuAllow();
  const x = await hub.dokuStart({project: p.id, kanal: 'Geschichte', titel: 'Alt', laenge: 15, weitere: ['en'], medien}), task = await settle(hub, x.id, 'fertig', 'fehler');
  assert.equal(task.status, 'fehler'); assert.match(task.error, /zu alt/); assert.ok(!atlas.calls.some(([n]) => ['doku_anlegen', 'sprachfassung_abgeben'].includes(n)));
  const none = fakeAtlas(); none.list = none.list.filter(x => !x.name.startsWith('doku_')); hub.config.apps[0].list = none.list; const info = (await hub.family()).doku; assert.deepEqual(info.alt, ['doku_anlegen', 'doku_stand']); assert.match((await hub.dokuPlan({kanal: 'Geschichte', titel: 'Alt'})).stop.join(), /zu alt/);
});
