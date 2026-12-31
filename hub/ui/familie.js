/** «Meine Apps»: jede App mit Stand und Starten, die drei wichtigsten Aufgaben, ein gemeinsames Design, Videos über Nacht und Dokumentationen. */
import {badge} from './today.js';
const many = (n, a, b) => `${n} ${n === 1 ? a : b}`;
const SPR = {de: 'Deutsch', en: 'Englisch', es: 'Spanisch', fr: 'Französisch', it: 'Italienisch', pt: 'Portugiesisch', nl: 'Niederländisch', pl: 'Polnisch', tr: 'Türkisch', ar: 'Arabisch', hi: 'Hindi', id: 'Indonesisch', ja: 'Japanisch', ko: 'Koreanisch', ru: 'Russisch', da: 'Dänisch', sv: 'Schwedisch', no: 'Norwegisch'};
const STAND = {fehlt: 'Fehlt noch', neu_machen: 'Neu machen', technik_fehler: 'Technische Fehler', abgegeben: 'Abgegeben', technisch_fertig: 'Technisch fertig', inhaltlich_geprueft: 'Inhaltlich geprüft', rechte_geklaert: 'Rechte geklärt', wartet_auf_red: 'Wartet auf dich', freigegeben: 'Von dir freigegeben'};
const TONE = {fehlt: 'none', neu_machen: 'old', technik_fehler: 'bad', abgegeben: 'ok', technisch_fertig: 'ok', inhaltlich_geprueft: 'ok', rechte_geklaert: 'ok', wartet_auf_red: 'old', freigegeben: 'ok'};
const JOB = {wartet: 'Wartet', nacht: 'Heute Nacht', zeit: 'Geplant', laeuft: 'Läuft', fertig: 'Fertig', fehler: 'Fehler', gestoppt: 'Gestoppt', pausiert: 'Pausiert', limit: 'Limit erreicht'};
const STIMME = [['dateien', 'Liegt in den Testdateien'], ['supertonic', 'Supertonic, lokal'], ['gemini-charon', 'Gemini TTS, Charon (Internet)']], PROFIL = [['standard', 'Wie in RED Loop eingestellt'], ['lokal', 'Nur lokal'], ['gemini', 'Gemini (Internet)']], WO = {lokal: 'Lokal', cloud: 'Internet'};
const COLORS = [['grund', 'Hintergrund'], ['karte', 'Karten'], ['text', 'Text'], ['leise', 'Leiser Text'], ['farbe', 'Hauptfarbe'], ['aufFarbe', 'Text auf der Hauptfarbe']], MODES = [['hell', 'Hell'], ['dunkel', 'Dunkel']];

export function createFamily(box, {h, api, act, toast, ago, showTask, now, isFar, light, openProject}) {
  let data = null, seen = '', timer = null, open = false, dirty = false, asked = false, draft = null, preview = null; const busy = new Map();
  const load = async () => { if (asked) return; asked = true; try { data = await api('GET', 'familie'); } finally { asked = false; } draw(); };
  const project = id => now().state.projects.find(p => p.id === id) ?? {id, name: '?'};
  const start = p => act(async () => { busy.set(p.id, 'Startet'); draw(true); try { await api('POST', 'familie/start', {id: p.id}); toast(`${p.name} läuft`); } finally { busy.delete(p.id); await load().catch(() => {}); draw(true); } });
  const stop = p => act(async () => { await api('POST', 'familie/start', {id: p.id, on: false}); toast(`${p.name} ist beendet`); await load(); });
  const near = !isFar && ['127.0.0.1', 'localhost'].includes(location.hostname);
  /** Die App läuft unter dem anderen Namen dieses Rechners, sonst bekäme sie die Anmeldung von RED Loop mit. */
  const other = url => { const u = new URL(url); if (['127.0.0.1', 'localhost'].includes(u.hostname)) u.hostname = location.hostname === 'localhost' ? '127.0.0.1' : 'localhost'; return u.href; };
  const goes = {live: x => openProject(x.project), projekt: x => openProject(x.project), agenten: () => { location.hash = 'agenten'; }, auftrag: x => showTask(x.task), tests: x => act(async () => { const t = await api('POST', 'familie/tests', {id: x.project}); toast('Auftrag angelegt'); showTask(t.id); })()};
  const says = {live: 'Ansehen', projekt: 'Projekt öffnen', agenten: 'Ansehen', auftrag: 'Ansehen', tests: 'Reparieren lassen'};

  function top() {
    const testable = now().state.projects.some(p => p.test);
    return h('section', {className: 'stack'}, h('div', {className: 'row app-row'}, h('h2', {className: 'grow'}, 'Das Wichtigste'), testable && h('button', {type: 'button', 'data-key': 'all', disabled: data.testing, onclick: act(async () => { const {n} = await api('POST', 'familie/pruefen'); toast(`${many(n, 'App wird', 'Apps werden')} getestet. Danach kommt der Bericht`); await load(); })}, data.testing ? 'Tests laufen' : 'Alle prüfen')),
      data.top.length ? h('ol', {className: 'next'}, data.top.map(x => h('li', {}, badge(h, project(x.project)), h('div', {}, h('strong', {}, x.title), h('p', {className: 'hint'}, x.why)), h('button', {type: 'button', 'data-key': `top-${x.project}-${x.kind}`, 'aria-label': `${says[x.kind]}: ${x.title}`, onclick: () => goes[x.kind](x)}, says[x.kind])))) : h('p', {className: 'hint'}, 'Gerade nichts. Alles, was RED Loop messen kann, ist in Ordnung.'));
  }
  function tile(a) {
    const p = project(a.id), [tone, text] = light(p), wait = busy.get(a.id), facts = [a.at && `Geändert ${ago(a.at)}`, a.busy && many(a.busy, 'offener Auftrag', 'offene Aufträge')].filter(Boolean).join(', ');
    return h('li', {className: 'app-tile'},
      a.shot && h('div', {className: 'app-pic'}, h('img', {src: `/api/tasks/${a.shot.task}/shot?when=nachher&n=0`, alt: `${p.name}, zuletzt gesehen`, loading: 'lazy', onerror: e => e.target.parentNode.remove()})),
      h('div', {className: 'stack'}, h('h3', {}, badge(h, p), h('span', {}, p.name)), h('div', {className: 'app-state'}, h('span', {className: 'lamp', 'data-t': a.there ? tone : 'bad'}, a.there ? text : 'Ordner fehlt'), a.live && h('span', {className: 'lamp', 'data-t': a.live.ok === false ? 'bad' : a.live.ok ? 'ok' : 'none'}, a.live.ok === false ? 'Live-Seite gestört' : a.live.ok ? 'Live-Seite geht' : 'Live-Seite noch nicht geprüft'), a.waits > 0 && h('span', {className: 'lamp', 'data-t': 'old'}, a.waits === 1 ? '1 wartet auf dich' : `${a.waits} warten auf dich`)), facts && h('p', {className: 'hint'}, facts),
        h('div', {className: 'row'},
          a.run ? near ? h('a', {className: 'button primary', href: other(a.run), target: '_blank', rel: 'noopener noreferrer', 'data-key': `run-${a.id}`}, 'Öffnen') : h('span', {className: 'hint'}, 'Läuft. Öffnen geht nur am Rechner.') : a.web && a.may && h('button', {type: 'button', 'data-key': `run-${a.id}`, disabled: Boolean(wait) || a.run === '', 'aria-label': `${p.name} starten`, onclick: start(p)}, wait || a.run === '' ? 'Startet' : 'Starten'),
          a.run && h('button', {type: 'button', 'data-key': `stop-${a.id}`, 'aria-label': `${p.name} beenden`, onclick: stop(p)}, 'Beenden'),
          a.live && h('a', {className: 'button', href: a.live.url, target: '_blank', rel: 'noopener noreferrer', 'aria-label': `Live-Seite von ${p.name}`}, 'Live-Seite'),
          h('button', {type: 'button', 'data-key': `go-${a.id}`, 'aria-label': `${p.name} öffnen`, onclick: () => openProject(a.id)}, 'Projekt')),
        a.there && !a.web && h('p', {className: 'hint'}, 'Starten geht von hier nur bei Web-Apps.')));
  }
  function film() {
    const a = data.atlas; if (!a) return null; const ready = !a.missing.length, projects = now().state.projects;
    const go = night => act(async () => { const text = box.querySelector('[name=film]').value.trim(), t = await api('POST', 'tasks', {project: box.querySelector('[name=film-project]')?.value ?? projects[0].id, kind: 'atlas', night, text}); toast(night ? 'Das Video entsteht heute Nacht' : 'Das Video entsteht jetzt'); await load(); if (!night) showTask(t.id); });
    return h('section', {className: 'stack block', 'data-k': 'film'}, h('div', {}, h('h2', {}, 'Video über Nacht'), h('p', {className: 'hint'}, 'Eine KI baut im RED Atlas Studio das nächste offene Video fertig: Szenen, Stimme, Musik und Schnitt. Freigeben und posten kannst nur du.')),
      !ready ? h('div', {className: 'row app-row'}, h('p', {className: 'hint grow'}, 'Dafür darf die KI im Studio Aufträge nehmen, Szenen rechnen und schneiden.'), h('button', {type: 'button', className: 'primary', 'data-key': 'atlas', onclick: act(async () => { await api('POST', 'familie/atlas'); toast('Erlaubt'); await load(); })}, 'Erlauben'))
      : a.task ? h('div', {className: 'row app-row'}, h('p', {className: 'grow'}, 'Ein Video ist schon in Arbeit oder eingeplant.'), h('button', {type: 'button', 'data-key': 'film-task', onclick: () => showTask(a.task)}, 'Ansehen'))
      : h('div', {className: 'stack'}, h('label', {}, 'Wunsch oder neue Idee (freiwillig)', h('textarea', {name: 'film', rows: 2, maxLength: 2000, placeholder: 'Leer: das nächste offene Video im Studio'})), h('p', {className: 'hint'}, 'Eine neue Idee kommt auf die Ideenliste. Ein Video daraus gibt es erst, wenn du den Text im Studio freigegeben hast.'), h('div', {className: 'row'}, h('button', {type: 'button', className: 'primary', 'data-key': 'film-night', onclick: go(true)}, 'Heute Nacht bauen'), h('button', {type: 'button', 'data-key': 'film-now', onclick: go(false)}, 'Jetzt bauen'))));
  }
  /** Dokumentation erstellen: Formular, Vorschau ohne Rechnen, dann jetzt oder heute Nacht. Der Entwurf bleibt beim Neuzeichnen. */
  function doku() {
    const a = data.doku; if (!a) return null;
    const head = h('div', {}, h('h2', {}, 'Dokumentation erstellen'), h('p', {className: 'hint'}, 'Ein Film in mehreren Sprachen im RED Atlas Studio. RED Loop plant und steuert, das Studio hält Szenen, Quellen und Fassungen. Prüfen und freigeben kannst nur du.'));
    const part = (...x) => h('section', {className: 'stack block', 'data-k': 'doku'}, head, ...x);
    if (a.alt.length) return part(h('p', {className: 'problem'}, `Diese Version von RED Atlas Studio ist zu alt. Es fehlt: ${a.alt.join(', ')}`), jobs(a.jobs));
    if (a.missing.length) return part(h('p', {className: 'hint'}, 'Dafür darf RED Loop im Studio diese Werkzeuge neu benutzen:'), h('ul', {className: 'doku-tools'}, a.neu.map(t => h('li', {}, h('code', {}, t)))), h('div', {className: 'row'}, h('button', {type: 'button', className: 'primary', 'data-key': 'doku-allow', onclick: act(async () => { await api('POST', 'familie/doku/erlauben'); toast('Erlaubt'); await load(); })}, 'Erlauben')), jobs(a.jobs));
    const v = draft ?? {kanal: a.kanaele[0] ?? '', film: '', titel: '', thema: '', laenge: '60', format: '16:9', basis: 'de', weitere: ['en', 'es'], stimme: 'dateien', profil: 'standard', budget: '', medien: ''};
    const opt = (list, value) => list.map(([k, label]) => h('option', {value: k, selected: k === value}, label)), langs = Object.entries(SPR);
    const form = h('form', {className: 'stack', 'data-k': 'doku-form', oninput: e => { draft = readDoku(e.currentTarget); if (preview) { preview = null; e.currentTarget.parentNode.querySelector('.doku-plan')?.remove(); } }, onsubmit: e => e.preventDefault()},
      h('div', {className: 'doku-grid'},
        h('label', {}, 'Kanal im Studio', h('input', {name: 'doku-kanal', value: v.kanal, maxLength: 80, required: true, list: 'doku-kanaele', autocomplete: 'off', spellcheck: false})),
        h('label', {}, 'Vorhandener Film (freiwillig)', h('input', {name: 'doku-film', value: v.film, maxLength: 40, placeholder: 'Film-ID aus dem Studio', spellcheck: false})),
        h('label', {}, 'Titel', h('input', {name: 'doku-titel', value: v.titel, maxLength: 90, placeholder: 'Zum Beispiel: Tunnel im Eis, Teil 1'})),
        h('label', {}, 'Länge in Sekunden', h('input', {type: 'number', name: 'doku-laenge', value: v.laenge, min: 5, max: 7200, step: 1, required: true})),
        h('label', {}, 'Format', h('select', {name: 'doku-format'}, opt([['16:9', 'Quer 16:9'], ['9:16', 'Hoch 9:16'], ['1:1', 'Quadrat 1:1']], v.format))),
        h('label', {}, 'Hauptsprache', h('select', {name: 'doku-basis'}, opt(langs, v.basis))),
        h('label', {}, 'Stimme', h('select', {name: 'doku-stimme'}, opt(STIMME, v.stimme))),
        h('label', {}, 'Modellprofil', h('select', {name: 'doku-profil'}, opt(PROFIL, v.profil))),
        h('label', {}, 'Budget in Franken (freiwillig)', h('input', {type: 'number', name: 'doku-budget', value: v.budget, min: 0, max: 10000, step: 1})),
        h('label', {}, 'Startzeit (freiwillig)', h('input', {type: 'datetime-local', name: 'doku-start', value: v.start ?? '', step: 60, 'data-key': 'doku-start'}))),
      h('datalist', {id: 'doku-kanaele'}, a.kanaele.map(k => h('option', {value: k}))),
      h('label', {}, 'Thema (freiwillig)', h('textarea', {name: 'doku-thema', rows: 2, maxLength: 400, value: v.thema, placeholder: 'Worum es geht und für wen'})),
      h('fieldset', {className: 'plain-set'}, h('legend', {}, 'Weitere Sprachen'), h('div', {className: 'doku-langs'}, langs.map(([k, name]) => h('label', {className: 'check'}, h('input', {type: 'checkbox', name: 'doku-weitere', value: k, checked: v.weitere.includes(k), 'data-key': `doku-l-${k}`}), h('span', {}, name))))),
      h('label', {}, 'Ordner mit Testdateien (freiwillig)', h('input', {name: 'doku-medien', value: v.medien, maxLength: 500, placeholder: 'Leer: Eine KI stellt die Fassungen her', spellcheck: false})),
      h('p', {className: 'hint'}, 'Mit Ordner: je Sprache eine MP4, ein Ton und Untertitel, zum Beispiel de.mp4, de.m4a und de.srt. Sie gelten als simuliert. Ohne Ordner stellt eine KI die Fassungen her.'),
      h('div', {className: 'row'}, h('button', {type: 'button', 'data-key': 'doku-plan', onclick: send('plan')}, 'Nur planen'), h('button', {type: 'button', className: 'primary', 'data-key': 'doku-now', onclick: send('now')}, 'Jetzt starten'), h('button', {type: 'button', 'data-key': 'doku-night', onclick: send('night')}, 'Heute Nacht'), h('button', {type: 'button', 'data-key': 'doku-zeit', onclick: send('zeit')}, 'Zur Startzeit')),
      h('p', {className: 'hint'}, 'Gab es diesen Auftrag schon, legt RED Loop keinen zweiten Film an. Ein abgebrochener Auftrag macht bei der offenen Sprache weiter.'));
    return part(form, preview && plan(preview), jobs(a.jobs));
  }
  function readDoku(f) {
    const x = n => f.elements[`doku-${n}`]?.value ?? '';
    return {kanal: x('kanal'), film: x('film'), titel: x('titel'), thema: x('thema'), laenge: x('laenge'), format: x('format'), basis: x('basis'), weitere: [...f.querySelectorAll('[name=doku-weitere]:checked')].map(c => c.value), stimme: x('stimme'), profil: x('profil'), budget: x('budget'), medien: x('medien'), start: x('start')};
  }
  function send(mode) {
    return act(async () => {
      const f = box.querySelector('[data-k=doku-form]'), {start, ...body} = {...readDoku(f), project: now().state.projects[0]?.id}; draft = readDoku(f);
      if (mode === 'plan') { preview = await api('POST', 'familie/doku/plan', body); draw(true); box.querySelector('.doku-plan')?.focus(); return; }
      if (mode === 'zeit' && !start) { f.elements['doku-start']?.focus(); throw new Error('Bitte zuerst eine Startzeit wählen'); }
      const r = await api('POST', 'familie/doku', {...body, night: mode === 'night', ...(mode === 'zeit' ? {start} : {})});
      toast(r.schon ? 'Dieser Auftrag ist schon da' : r.weiter ? 'Der frühere Auftrag macht bei der offenen Sprache weiter' : r.film ? 'Derselbe Film wie beim letzten Mal. Fertige Sprachen bleiben' : mode === 'night' ? 'Die Dokumentation entsteht heute Nacht' : mode === 'zeit' ? 'Die Dokumentation startet zur Startzeit' : 'Die Dokumentation entsteht jetzt'); draft = null; preview = null; await load(); if (mode === 'now') showTask(r.id);
    });
  }
  function plan(p) {
    const row = (k, val) => h('li', {}, h('strong', {}, k), ' ', val), list = (title, items) => items.length > 0 && h('div', {className: 'stack'}, h('h3', {}, title), h('ul', {}, items.map(t => h('li', {}, t))));
    return h('div', {className: 'doku-plan', tabIndex: -1, 'aria-live': 'polite'}, h('h3', {}, 'Vorschau'),
      p.simuliert && h('p', {className: 'doku-sim'}, 'Simuliert: Testdateien, kein echtes Ergebnis'),
      h('ul', {className: 'plain doku-facts'}, row('Kanal', p.ziel.kanal), row('Film', p.ziel.film ?? (p.ziel.titel || '–')), row('Sprachen', p.sprachen.map(l => l.toUpperCase()).join(', ')), row('Aufwand', p.aufwand), row('Kosten', p.kosten), p.budget !== null && row('Budget', `${p.budget} Franken`)),
      p.stop.length > 0 && h('div', {className: 'warnbox'}, h('strong', {}, 'Vor dem Start fehlt noch'), h('ul', {}, p.stop.map(t => h('li', {}, t)))),
      list('Zugriffe', p.zugriffe.map(z => `${WO[z.wo] ?? z.wo}: ${z.was}. ${z.text}`)), list('Fehlt', p.fehlt), list('Hinweise', p.hinweise),
      p.ok && h('p', {className: 'hint'}, 'Das war nur die Vorschau. Gerechnet wird erst mit «Jetzt starten» oder «Heute Nacht».'));
  }
  function jobs(list) {
    return list.length > 0 && h('div', {className: 'stack'}, h('h3', {}, 'Letzte Dokumentationen'), h('ul', {className: 'plain doku-jobs'}, list.map(j => h('li', {},
      h('div', {className: 'row app-row'}, h('strong', {className: 'grow'}, j.title), j.simuliert && h('span', {className: 'doku-sim'}, 'Simuliert'), h('span', {className: 'lamp', 'data-t': j.status === 'fehler' ? 'bad' : j.status === 'fertig' ? 'ok' : j.status === 'laeuft' ? 'run' : 'none'}, JOB[j.status === 'wartet' && j.start ? 'zeit' : j.status === 'wartet' && j.night ? 'nacht' : j.status] ?? j.status), h('button', {type: 'button', 'data-key': `doku-job-${j.id}`, 'aria-label': `Auftrag ansehen: ${j.title}`, onclick: () => showTask(j.id)}, 'Ansehen')),
      h('ul', {className: 'plain doku-state'}, j.sprachen.map(s => h('li', {className: 'lamp', 'data-t': TONE[s.status] ?? 'none'}, `${s.sprache.toUpperCase()}: ${STAND[s.status] ?? s.status}`))),
      j.error && h('p', {className: 'problem'}, j.error), j.naechster && h('p', {className: 'hint'}, `Nächster Schritt: ${j.naechster}`)))));
  }
  function design() {
    const look = data.look, set = (el, o) => { for (const [k, v] of Object.entries(o)) el.style.setProperty(k, v); return el; };
    const read = f => ({...Object.fromEntries(MODES.map(([m]) => [m, Object.fromEntries(COLORS.map(([k]) => [k, f.elements[`${m}-${k}`].value]))])), ecken: Number(f.elements.ecken.value), abstand: Number(f.elements.abstand.value), schrift: f.elements.schrift.value, regeln: f.elements.regeln.value});
    const sample = m => h('div', {className: 'look-sample', 'data-m': m}, h('div', {}, h('strong', {}, 'So sieht es aus'), h('p', {}, 'Ein leiser Satz darunter.'), h('span', {}, 'Knopf'))), paint = f => { const l = read(f); for (const s of f.querySelectorAll('.look-sample')) set(s, {...Object.fromEntries(COLORS.map(([k]) => [`--l-${k}`, l[s.dataset.m][k]])), '--l-r': `${l.ecken}px`, '--l-s': `${l.abstand}px`, '--l-f': l.schrift}); };
    const form = h('form', {className: 'stack', oninput: e => { dirty = true; paint(e.target.form); }, onsubmit: act(async f => { const r = await api('PUT', 'familie/design', read(f)); dirty = false; toast(r.pale.length ? 'Gespeichert. Einiges ist noch zu blass' : 'Design gespeichert'); await load(); })},
      h('div', {className: 'look-modes'}, MODES.map(([m, name]) => h('fieldset', {}, h('legend', {}, name), h('div', {className: 'look-colors'}, COLORS.map(([k, label]) => h('label', {}, h('input', {type: 'color', name: `${m}-${k}`, value: look[m][k]}), h('span', {}, label)))), sample(m)))),
      data.pale.length > 0 && h('div', {className: 'warnbox'}, h('strong', {}, 'Zu blass zum Lesen'), h('ul', {}, data.pale.map(x => h('li', {}, `${x.mode === 'hell' ? 'Hell' : 'Dunkel'}: ${x.what}, ${String(x.value).replace('.', ',')} zu 1. Nötig sind 4,5 zu 1.`)))),
      h('div', {className: 'pair'}, h('label', {}, 'Ecken in Pixeln', h('input', {type: 'number', name: 'ecken', min: 0, max: 40, value: look.ecken, required: true})), h('label', {}, 'Abstand in Pixeln', h('input', {type: 'number', name: 'abstand', min: 2, max: 16, value: look.abstand, required: true}))),
      h('label', {}, 'Schrift', h('input', {name: 'schrift', value: look.schrift, maxLength: 120, required: true, spellcheck: false})),
      h('label', {}, 'Weitere Regeln (freiwillig)', h('textarea', {name: 'regeln', rows: 3, maxLength: 3000, value: look.regeln, placeholder: '- Pro Ansicht nur ein roter Knopf\n- Texte kurz und auf Deutsch'})),
      h('div', {className: 'row'}, h('button', {className: 'primary', 'data-key': 'look-save'}, 'Speichern'), h('button', {type: 'button', 'data-key': 'look-copy', onclick: act(async () => { await navigator.clipboard.writeText(data.css); toast('Kopiert'); })}, 'Als CSS kopieren')));
    paint(form);
    const uses = h('fieldset', {className: 'plain-set'}, h('legend', {}, 'Diese Apps benutzen es'), h('p', {className: 'hint'}, 'Jede KI, die dort etwas gestaltet, bekommt diese Werte. «Angleichen» baut die App einmal darauf um, du gibst es frei.'), h('ul', {className: 'plain look-apps'}, data.apps.map(a => h('li', {}, h('label', {className: 'check'}, h('input', {type: 'checkbox', 'data-key': `look-${a.id}`, checked: a.look, onchange: e => { const on = e.target.checked; act(async () => { await api('PUT', `projects/${a.id}`, {look: on ? 'an' : ''}); await load(); })(); }}), h('span', {}, project(a.id).name)), a.look && h('button', {type: 'button', 'data-key': `fit-${a.id}`, 'aria-label': `${project(a.id).name} angleichen`, onclick: act(async () => { const t = await api('POST', 'familie/angleichen', {id: a.id}); toast('Auftrag angelegt'); showTask(t.id); })}, 'Angleichen')))));
    return h('details', {className: 'block look-fold', open: box.querySelector('.look-fold')?.open ?? false}, h('summary', {}, h('h2', {}, 'Gemeinsames Design'), h('span', {className: 'hint'}, 'Eine Farbwelt für alle deine Apps')), h('div', {className: 'stack'}, form, uses));
  }
  function draw(force = false) {
    if (!open || !data) return; const state = now().state, key = JSON.stringify([data, [...busy], state.projects.map(p => [p.id, p.name, p.sign, p.tint, light(p)])]); if (!force && key === seen) return;
    // Wer gerade tippt oder Farben wählt, verliert nichts.
    const at = box.contains(document.activeElement) ? document.activeElement : null; if (dirty || at?.tagName === 'TEXTAREA' || at?.tagName === 'INPUT' && at.type !== 'checkbox') return; seen = key;
    const focus = at?.dataset.key, text = box.querySelector('[name=film]')?.value;
    box.replaceChildren(...[h('div', {className: 'head'}, h('h1', {}, 'Meine Apps'), h('a', {className: 'button', href: '#projekte'}, 'Projekte')),
      ...(data.apps.length ? [top(), h('ul', {className: 'app-tiles'}, data.apps.map(tile)), film(), doku(), design()] : [h('p', {className: 'hint'}, 'Noch keine App eingetragen.'), h('a', {className: 'button primary', href: '#projekte'}, 'Projekt hinzufügen')])].filter(Boolean));
    if (text) box.querySelector('[name=film]') && (box.querySelector('[name=film]').value = text); if (focus) box.querySelector(`[data-key="${CSS.escape(focus)}"]`)?.focus();
  }
  return {show(on) { open = on; clearInterval(timer); if (!on) { dirty = false; seen = ''; return; } load().catch(e => box.replaceChildren(h('h1', {}, 'Meine Apps'), h('p', {className: 'problem'}, e.message))); timer = setInterval(() => { if (!document.hidden) load().catch(() => {}); }, 6000); }, draw: () => draw()};
}
