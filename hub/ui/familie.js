/** «Meine Apps»: jede App mit Stand und Starten, die drei wichtigsten Aufgaben, ein gemeinsames Design und Videos über Nacht. */
import {badge} from './today.js';
const many = (n, a, b) => `${n} ${n === 1 ? a : b}`;
const COLORS = [['grund', 'Hintergrund'], ['karte', 'Karten'], ['text', 'Text'], ['leise', 'Leiser Text'], ['farbe', 'Hauptfarbe'], ['aufFarbe', 'Text auf der Hauptfarbe']], MODES = [['hell', 'Hell'], ['dunkel', 'Dunkel']];

export function createFamily(box, {h, api, act, toast, ago, showTask, now, isFar, light, openProject}) {
  let data = null, seen = '', timer = null, open = false, dirty = false, asked = false; const busy = new Map();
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
      ...(data.apps.length ? [top(), h('ul', {className: 'app-tiles'}, data.apps.map(tile)), film(), design()] : [h('p', {className: 'hint'}, 'Noch keine App eingetragen.'), h('a', {className: 'button primary', href: '#projekte'}, 'Projekt hinzufügen')])].filter(Boolean));
    if (text) box.querySelector('[name=film]') && (box.querySelector('[name=film]').value = text); if (focus) box.querySelector(`[data-key="${CSS.escape(focus)}"]`)?.focus();
  }
  return {show(on) { open = on; clearInterval(timer); if (!on) { dirty = false; seen = ''; return; } load().catch(e => box.replaceChildren(h('h1', {}, 'Meine Apps'), h('p', {className: 'problem'}, e.message))); timer = setInterval(() => { if (!document.hidden) load().catch(() => {}); }, 6000); }, draw: () => draw()};
}
