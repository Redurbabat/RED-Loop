/** Bessere KI-Arbeit im Fenster: wer was am besten kann, Entwurf anklicken, einzelne Stellen behalten, Übriggebliebenes und Tempo. */
const sec = ms => `${(ms / 1000).toFixed(1).replace('.', ',')} s`, many = (n, a, b) => `${n} ${n === 1 ? a : b}`, long = ms => ms < 90_000 ? `${Math.max(1, Math.round(ms / 1000))} s` : `${Math.round(ms / 60_000)} min`;
const sized = (el, key, value) => { el.style.setProperty(key, value); return el; };
export const dropped = new Map();
export const cutAt = l => l.match(/^@@ [^@]+ @@/)?.[0] ?? '';

/** Pro Art der Arbeit, wie gut jede KI hier war. */
export function abilityBlock({h, api, act}, id, block) {
  const box = h('div', {className: 'stack'}, h('p', {className: 'hint'}, 'Wird berechnet'));
  api('GET', `projects/${id}/koennen`).then(d => box.replaceChildren(...[
    !d.kinds.length && h('p', {className: 'hint'}, 'Noch keine bewerteten Aufträge. Jede Freigabe und jeder Änderungswunsch zählt.'),
    ...d.kinds.map(k => h('section', {className: 'able'}, h('h3', {}, k.label), h('ul', {className: 'plain'}, k.list.map(r => h('li', {'data-best': k.best === r.engine ? '' : null}, h('strong', {}, r.label), h('span', {className: 'meter', 'aria-hidden': 'true'}, sized(h('i'), 'width', `${r.score}%`)), h('span', {}, `${r.score} %`), h('span', {className: 'hint'}, `${r.first} von ${r.n} gleich gut${r.ms ? `, meist ${long(r.ms)}` : ''}`)))),
      h('p', {className: 'hint'}, k.best ? `Hier am besten: ${k.list.find(r => r.engine === k.best).label}.` : k.close ? 'Etwa gleich gut.' : 'Für einen Vergleich braucht es je drei Aufträge von zwei KIs.'))),
    d.faults.length > 0 && faultList(h, d.faults),
    d.kinds.length > 0 && h('p', {className: 'hint'}, d.auto ? 'RED Loop wählt danach selbst.' : 'Unter Agenten kannst du «Wer es am besten kann» wählen. Dann entscheidet RED Loop danach.')].filter(Boolean))).catch(e => box.replaceChildren(h('p', {className: 'hint'}, e.message)));
  return block('Welche KI kann hier was?', 'Gemessen an deinen Freigaben in diesem Projekt, nicht an Werbung.', box);
}
/** Was einer KI öfter misslingt. Sie bekommt es vor der Arbeit gesagt. */
export function faultList(h, list) { return h('section', {className: 'faults'}, h('h3', {}, 'Häufige Fehler'), h('p', {className: 'hint'}, 'Das sagt RED Loop der KI vor jeder Arbeit, damit es nicht nochmals passiert.'), h('ul', {className: 'plain finds'}, list.flatMap(e => e.list.map(f => h('li', {}, h('strong', {}, e.label), h('span', {}, f.what), h('span', {className: 'hint'}, `${f.n}-mal`)))))); }

/** Ladezeit der App über die Zeit, eine Säule pro Messung. */
export function paceBlock({h}, p, block) {
  const list = (p.speed ?? []).slice(-20); if (list.length < 2) return null; const top = Math.max(...list.map(x => x.ms)), old = [...list.slice(0, -1)].map(x => x.ms).sort((a, b) => a - b), usual = old[Math.floor(old.length / 2)], now = list.at(-1).ms, slow = now > usual * 1.33 && now - usual > 300;
  return block('Tempo', 'So lange braucht die App, bis sie da ist. Gemessen bei jedem Durchklicken.', h('div', {className: 'pace', role: 'img', 'aria-label': `Zuletzt ${sec(now)}, sonst ${sec(usual)}`}, list.map((x, i) => sized(h('i', {'data-bad': slow && i === list.length - 1 ? '' : null, title: `${sec(x.ms)}, ${new Date(x.at).toLocaleDateString('de-CH')}`}), 'height', `${Math.max(4, Math.round(x.ms / top * 100))}%`))), h('p', {className: slow ? 'problem' : 'hint'}, slow ? `Langsamer geworden: ${sec(now)} statt sonst ${sec(usual)}` : `Zuletzt ${sec(now)}, sonst ${sec(usual)}`));
}

export function createBetter({h, api, act, toast, showTask, box: dialog}) {
  /** Der Entwurf läuft abgeschottet: Er sieht weder RED Loop noch das Internet. */
  function mock(t) {
    if (t.kind !== 'mock' || t.status !== 'fertig' || !t.files?.length) return null; const src = `/api/tasks/${t.id}/entwurf`, frame = h('iframe', {src, title: 'Klickbarer Entwurf', sandbox: 'allow-scripts', className: 'mock', 'data-size': innerWidth < 700 ? 'handy' : 'breit'}), sizes = h('div', {className: 'seg', role: 'group', 'aria-label': 'Grösse'}, [['handy', 'Handy'], ['breit', 'Computer']].map(([k, name]) => h('button', {type: 'button', 'aria-pressed': String(frame.dataset.size === k), onclick: e => { frame.dataset.size = k; for (const b of sizes.children) b.setAttribute('aria-pressed', String(b === e.currentTarget)); }}, name)));
    const go = build => act(async f => { const text = (f?.elements?.text ?? dialog().querySelector('.mock-wish textarea')).value.trim(), r = await api('POST', `tasks/${t.id}/entwurf`, {text, build}); toast(build ? 'Wird nach diesem Entwurf gebaut' : 'Ein neuer Entwurf entsteht'); showTask(r.id, true); });
    return h('section', {className: 'stack'}, h('div', {className: 'row'}, h('h2', {className: 'grow'}, 'Ausprobieren'), sizes), h('div', {className: 'mock-box'}, frame), h('form', {className: 'stack mock-wish', onsubmit: go(false)}, h('label', {}, 'Was soll anders sein? (freiwillig)', h('textarea', {name: 'text', rows: 2, maxLength: 5000})), h('div', {className: 'row'}, h('button', {}, 'Entwurf ändern'), h('button', {type: 'button', className: 'primary', onclick: go(true)}, 'So bauen'))));
  }
  /** Was nach der Änderung übrig blieb oder nicht mehr stimmt. */
  function after(t) {
    if (t.status !== 'freigabe') return null; const go = what => act(async () => { await api('POST', `tasks/${t.id}/aufraeumen`, {what}); toast('Wird erledigt und danach nochmals geprüft'); dialog().close(); });
    return [t.pace?.vorher && t.pace?.nachher && Math.max(t.pace.vorher, t.pace.nachher) >= 100 && h('p', {className: t.pace.slow ? 'problem' : 'hint'}, `Ladezeit: vorher ${sec(t.pace.vorher)}, nachher ${sec(t.pace.nachher)}${t.pace.slow ? '. Das ist deutlich langsamer' : ''}`),
      t.stale?.length > 0 && h('section', {className: 'askbox'}, h('h2', {}, 'Die Anleitung stimmt nicht mehr'), h('p', {className: 'hint'}, 'Das steht noch in der Anleitung, im Code gibt es das nicht mehr:'), h('ul', {className: 'plain finds'}, t.stale.map(s => h('li', {}, h('strong', {'data-original': ''}, s.word), h('span', {className: 'path'}, `${s.file}, Zeile ${s.line}`)))), h('div', {className: 'row'}, h('button', {type: 'button', 'data-key': 'stale', onclick: go('anleitung')}, 'Anleitung nachführen'))),
      t.leftover?.length > 0 && h('section', {className: 'askbox'}, h('h2', {}, 'Wird jetzt vermutlich nicht mehr gebraucht'), h('ul', {className: 'plain finds'}, t.leftover.map(x => h('li', {}, h('strong', {'data-original': ''}, x.name), h('span', {className: 'path'}, `${x.file}, Zeile ${x.line}`)))), h('div', {className: 'row'}, h('button', {type: 'button', 'data-key': 'left', onclick: go('uebrig')}, 'Prüfen und entfernen')))];
  }
  /** Leiste über den Änderungen: Häkchen weg heisst, diese Stelle kommt nicht mit. */
  function bar(t, redraw) {
    if (t.status !== 'freigabe' || t.diffCut || !['build', 'design', 'local', 'copy', 'translate', 'merge', 'update'].includes(t.kind)) return null; const drop = dropped.get(t.id);
    if (!drop) return h('div', {className: 'row pick-bar'}, h('p', {className: 'hint grow'}, 'Du willst nur einen Teil davon?'), h('button', {type: 'button', 'data-key': 'pick', onclick: () => { dropped.set(t.id, new Map()); redraw(); }}, 'Stellen auswählen'));
    return h('div', {className: 'row pick-bar', 'data-on': ''}, h('p', {className: 'grow', role: 'status'}, drop.size ? `${many(drop.size, 'Stelle fällt', 'Stellen fallen')} weg` : 'Nimm das Häkchen weg, wo etwas nicht mitkommen soll.'), h('button', {type: 'button', onclick: () => { dropped.delete(t.id); redraw(); }}, 'Abbrechen'), h('button', {type: 'button', className: 'primary', disabled: !drop.size, onclick: act(async () => { await api('POST', `tasks/${t.id}/teile`, {commit: t.commit, drop: [...drop.values()]}); dropped.delete(t.id); toast('Der Rest wird nochmals getestet'); dialog().close(); })}, 'Nur Rest behalten'));
  }
  /** Ein Häkchen vor einer Stelle oder einer ganzen Datei. */
  function tick(id, path, at, redraw) {
    const drop = dropped.get(id); if (!drop) return null; const key = `${path}\n${at}`, all = drop.has(`${path}\n*`);
    return h('label', {className: 'check part-tick'}, h('input', {type: 'checkbox', checked: !drop.has(key) && !all, disabled: at !== '*' && all, onchange: e => { if (e.target.checked) drop.delete(key); else { if (at === '*') for (const k of [...drop.keys()]) if (k.startsWith(`${path}\n`)) drop.delete(k); drop.set(key, {path, at}); } redraw(); }}), h('span', {}, at === '*' ? 'Ganze Datei behalten' : 'Behalten'));
  }
  return {mock, after, bar, tick};
}
