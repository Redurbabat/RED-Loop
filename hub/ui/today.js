import {isMail} from './hut.js';
/** Heute auf einen Blick, Bericht zum Dauerlauf, Schieber für vorher und nachher und die Neuigkeiten nach einem Update. */
export function wipe({h}, a, b, name) {
  const top = h('img', {src: b, alt: `Nachher, ${name}`}), box = h('div', {className: 'wipe'}, h('img', {src: a, alt: `Vorher, ${name}`}), top, h('i', {'aria-hidden': 'true'}), h('span', {}, 'Vorher'), h('span', {}, 'Nachher')); box.style.setProperty('--at', '50%');
  return h('div', {className: 'wipe-box'}, box, h('input', {type: 'range', min: 0, max: 100, value: 50, 'aria-label': `${name || 'Bild'}: von vorher zu nachher schieben`, oninput: e => box.style.setProperty('--at', `${e.target.value}%`)}));
}
/** Zuerst, was es heisst und was hilft. Die genaue Meldung bleibt darunter. */
export function trouble(h, t) { return t.plain ? h('div', {className: 'problem plain-error'}, h('p', {}, h('strong', {}, t.plain.what)), h('p', {}, t.plain.help), h('details', {}, h('summary', {}, 'Genaue Meldung'), h('p', {className: 'hint'}, t.error))) : h('p', {className: 'problem'}, t.error); }
/** Vor der Freigabe: was geprüft ist und was nicht. Rot heisst: zuerst ansehen. */
export function preflight(h, t, files) {
  const lines = files.reduce((n, f) => n + (f.plus ?? 0) + (f.minus ?? 0), 0), list = [t.tested === true ? ['ok', 'Tests bestanden'] : t.tested === false ? ['bad', 'Tests sind rot'] : ['warn', 'Nicht getestet'], t.secrets?.length ? ['bad', t.secrets.every(isMail) ? 'Deine private E-Mail steht drin' : 'Vielleicht steht ein Schlüssel oder Passwort drin'] : ['ok', 'Kein Schlüssel oder Passwort gefunden'], t.deleted ? ['bad', `Löscht ${t.deleted.n} von ${t.deleted.all} Dateien`] : null, t.touchy?.length ? ['warn', `Heikle Dateien geändert: ${t.touchy.length}`] : ['ok', 'Keine heiklen Dateien'], files.length > 0 && [lines > 800 || files.length > 25 ? 'warn' : 'ok', `${files.length} ${files.length === 1 ? 'Datei' : 'Dateien'} geändert${lines > 800 || files.length > 25 ? '. Das ist viel, schau genau hin' : ''}`], t.second ? [/^\W*LIEBER NICHT/.test(t.second.text) ? 'bad' : /^\W*NACHBESSERN/.test(t.second.text) ? 'warn' : 'ok', 'Zweite Meinung ist da'] : null].filter(Boolean), worst = list.some(x => x[0] === 'bad') ? 'bad' : list.some(x => x[0] === 'warn') ? 'warn' : 'ok';
  return h('section', {className: 'preflight', 'data-t': worst}, h('h2', {}, {ok: 'Bereit zum Freigeben', warn: 'Vor der Freigabe ansehen', bad: 'Achtung vor der Freigabe'}[worst]), h('ul', {}, list.map(([tone, text]) => h('li', {}, h('span', {className: 'lamp', 'data-t': tone}, text)))));
}
/** Zeichen und Farbe eines Projekts. Ohne eigenes Zeichen der erste Buchstabe. */
export function badge(h, p) { return h('span', {className: 'badge', 'data-c': p?.tint || null, 'aria-hidden': 'true'}, p?.sign || (p?.name ?? '?').slice(0, 1).toUpperCase()); }
export function createToday(ctx) {
  const {h, api, act, toast, rich, took, showTask, projectName, now, printOut, everyday, confirmed} = ctx, shot = (t, when, n) => `/api/tasks/${t.id}/shot?when=${when}&n=${n}&v=${t.v}`;
  const pictures = t => { const both = t.after.findIndex(n => t.before.includes(n)); return both >= 0 ? wipe(ctx, shot(t, 'vorher', t.before.indexOf(t.after[both])), shot(t, 'nachher', both), t.after[both]) : t.after.length > 0 && h('img', {className: 'shot', src: shot(t, 'nachher', 0), alt: t.after[0] || 'Bild', loading: 'lazy'}); };
  const TEST = {true: 'Tests grün', false: 'Tests rot'}, card = (t, open = false) => h('li', {className: 'result', 'data-s': t.status}, h('div', {className: 'head'}, h('div', {}, h('h3', {}, t.title), h('p', {className: 'hint'}, [projectName(t.project), TEST[t.tested], t.ms > 0 && took(t.ms)].filter(Boolean).join(' · '))), h('button', {'aria-label': `${t.title} ansehen`, onclick: () => showTask(t.id)}, t.status === 'freigabe' ? 'Freigeben' : t.status === 'frage' ? 'Antworten' : 'Ansehen')), t.error && trouble(h, t), pictures(t), t.what && h('details', {open}, h('summary', {}, 'Was gemacht wurde'), rich(t.what)), t.idea && !now().boot.guest && liking(t));
  /** Der nächste Dauerlauf liest das und richtet sich danach. */
  function liking(t) { const box = h('div', {className: 'row like', role: 'group', 'aria-label': `${t.title} bewerten`}), draw = () => box.replaceChildren(...[['gut', 'Mehr davon'], ['schlecht', 'Lieber nicht']].map(([k, l]) => h('button', {'aria-pressed': String(t.liked === k), onclick: act(async () => { const how = t.liked === k ? null : k; await api('POST', `tasks/${t.id}/gefaellt`, {how}); t.liked = how; draw(); })}, l))); draw(); return box; }

  // ---- Was jetzt sinnvoll ist, Zeitleiste und Woche
  const DO = {antworten: 'Antworten', freigeben: 'Freigeben', ansehen: 'Ansehen', nochmals: 'Ansehen', projekt: 'Projekt öffnen', autostart: 'Einschalten'}, project = id => now().state.projects.find(p => p.id === id), hm = t => new Date(t).toLocaleTimeString('de-CH', {hour: '2-digit', minute: '2-digit'});
  const steps = list => list.length > 0 && h('section', {className: 'stack'}, h('h2', {}, 'Als Nächstes'), h('ol', {className: 'next'}, list.map(x => h('li', {}, badge(h, x.project ? project(x.project) : {name: 'RED Loop'}), h('div', {}, h('strong', {}, x.title), h('p', {className: 'hint'}, `${x.why}.${x.n > 1 ? ` Dazu ${x.n - 1} ähnliche.` : ''}`)), h('button', {'aria-label': `${DO[x.kind]}: ${x.title}`, onclick: () => { if (x.kind === 'autostart') return act(async () => { await api('POST', 'autostart', {on: true}); toast('RED Loop startet jetzt von selbst'); seen = ''; await show(true); })(); if (x.task) return showTask(x.task); location.hash = 'projekte'; ctx.showProject(x.project); }}, DO[x.kind])))));
  function timeline(rows, end) {
    if (!rows.length) return false; const hour = 3_600_000, a = Math.floor(Math.min(...rows.map(r => r.bars[0].from)) / hour) * hour, b = Math.max(a + 2 * hour, Math.min(end, Math.ceil(Math.max(...rows.flatMap(r => r.bars.map(x => x.to))) / hour) * hour)), at = t => `${(t - a) / (b - a) * 100}%`;
    return h('section', {className: 'stack'}, h('h2', {}, 'Zeitleiste'), h('ul', {className: 'timeline'}, rows.map(r => { const track = h('div', {className: 'track', role: 'img', 'aria-label': r.bars.slice(0, 12).map(x => `${x.title}, ${hm(x.from)} bis ${hm(x.to)}`).join('. ')}, r.bars.map(x => { const bar = h('i', {title: `${x.title}, ${hm(x.from)} bis ${hm(x.to)}`, 'data-bad': x.bad ? '1' : null}); bar.style.left = at(x.from); bar.style.width = `max(4px, ${(x.to - x.from) / (b - a) * 100}%)`; return bar; })); return h('li', {}, h('span', {}, badge(h, project(r.project)), projectName(r.project)), track); }), h('li', {className: 'hint scale', 'aria-hidden': 'true'}, h('span', {}), h('div', {}, [a, (a + b) / 2, b].map(t => h('span', {}, hm(t)))))));
  }
  function week(w) {
    if (!w?.last) return false; const rate = x => x.tests ? `${Math.round(x.good / x.tests * 100)} %` : 'keine', rows = [['Fertig geworden', String(w.now.done), String(w.last.done)], ['Fehler', String(w.now.bad), String(w.last.bad)], ['KI-Arbeit', w.now.ms ? took(w.now.ms) : 'keine', w.last.ms ? took(w.last.ms) : 'keine'], ['Tests grün', rate(w.now), rate(w.last)]];
    return h('section', {className: 'stack'}, h('h2', {}, 'Wochenvergleich'), h('table', {className: 'week-table'}, h('thead', {}, h('tr', {}, h('td'), h('th', {scope: 'col'}, 'Letzte 7 Tage'), h('th', {scope: 'col'}, '7 Tage davor'))), h('tbody', {}, rows.map(([l, x, y]) => h('tr', {}, h('th', {scope: 'row'}, l), h('td', {}, x), h('td', {}, y))))));
  }
  function printDay(d, name) { const list = (title, items) => items.length ? [h('h2', {}, title), h('ul', {}, items.map(t => h('li', {}, `${t.title} (${projectName(t.project)})${t.plain ? `: ${t.plain.what}` : t.error ? `: ${t.error}` : ''}`)))] : []; printOut([h('h1', {}, `RED Loop, ${new Date(d.from).toLocaleDateString('de-CH', {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'})}`), ...list('Braucht dich', d.waits), ...list('Nicht geschafft', d.bad), ...list('Fertig', d.done), week(d.weeks)].filter(Boolean), `RED Loop ${name}`); }

  /** Alles, was heute freigegeben wurde, auf einmal zurücknehmen. */
  const turnBack = list => h('div', {className: 'row turn-back'}, h('button', {onclick: act(async () => {
    if (!await confirmed(`${list.length === 1 ? 'Die Freigabe' : `Alle ${list.length} Freigaben`} von heute zurücknehmen? ${list.slice(0, 5).map(t => `«${t.title.slice(0, 60)}»`).join(', ')}${list.length > 5 ? ' und weitere' : ''}. Was schon übernommen ist, nimmt ein neuer Auftrag zurück, und den gibst du frei.`, 'Zurücknehmen')) return;
    const r = await api('POST', 'heute/zurueck', {ids: list.map(t => t.id)}); toast([r.back && `${r.back} zurückgenommen`, r.later && `${r.later} als neuer Auftrag angelegt`, r.failed.length && `${r.failed.length} ging nicht: ${r.failed[0].error}`].filter(Boolean).join('. ')); seen = ''; await show(true);
  })}, list.length === 1 ? 'Freigabe von heute zurücknehmen' : `Alle ${list.length} Freigaben von heute zurücknehmen`));

  // ---- Heute
  const root = h('div', {className: 'stack', hidden: true}); let back = 0, seen = '', timer;
  const number = (n, label, tone) => h('div', {'data-t': n ? tone : null}, h('strong', {}, String(n)), h('span', {}, label));
  async function show(on) {
    clearTimeout(timer); root.hidden = !on; if (!on) return; try {
      const d = await api('GET', `heute?t=${back}`), key = JSON.stringify(d); timer = setTimeout(() => { if (root.offsetParent) show(true); }, 8000); if (key === seen || (seen && root.querySelector('.reminders details[open]'))) return; seen = key;
      const list = (title, items, note) => items.length ? h('section', {className: 'stack'}, h('h2', {}, title), h('ul', {className: 'results'}, items.map(t => card(t)))) : note && h('p', {className: 'hint'}, note), total = d.work.reduce((n, x) => n + x.ms, 0), go = n => act(async () => { back = Math.max(0, back + n); seen = ''; await show(true); });
      root.replaceChildren(...[h('div', {className: 'day-nav'}, h('button', {'aria-label': 'Tag davor', onclick: go(1)}, '‹'), h('h2', {}, back === 0 ? 'Heute' : back === 1 ? 'Gestern' : new Date(d.from).toLocaleDateString('de-CH', {weekday: 'long', day: 'numeric', month: 'long'})), h('button', {'aria-label': 'Tag danach', disabled: back === 0, onclick: go(-1)}, '›'), d.done.length + d.waits.length + d.bad.length > 0 && h('button', {className: 'print', onclick: () => printDay(d, back === 0 ? 'Heute' : 'Tag')}, 'Drucken')),
        h('div', {className: 'numbers'}, number(d.done.length, 'fertig', 'good'), number(d.waits.length, d.waits.length === 1 ? 'wartet auf dich' : 'warten auf dich', 'warn'), number(d.bad.length, 'Fehler', 'bad'), number(d.open, 'offen')),
        steps(d.next), timeline(d.line, d.from + 25 * 3_600_000), total > 0 && h('p', {className: 'hint'}, `KI-Arbeit: ${took(total)}. ${d.work.map(x => `${now().boot.engines[x.engine]?.label ?? x.engine} ${took(x.ms)}`).join(', ')}.${d.tests.all ? ` Tests: ${d.tests.good} von ${d.tests.all} grün.` : ''}`),
        list('Braucht dich', d.waits), list('Nicht geschafft', d.bad), list('Fertig', d.done), back === 0 && d.back.length > 0 && !now().boot.guest && turnBack(d.back), week(d.weeks), back === 0 && !now().boot.guest && everyday.reminders(d.reminders, async () => { seen = ''; await show(true); }), !d.done.length && !d.waits.length && !d.bad.length && h('p', {className: 'hint'}, d.open ? 'Es läuft noch etwas. Fertig ist noch nichts.' : 'An diesem Tag ist nichts passiert.')].filter(Boolean));
    } catch (error) { toast(error.message); }
  }

  // ---- Bericht zum Dauerlauf
  const box = document.querySelector('#shift-box');
  async function report() {
    const r = await api('GET', 'shift/report'); if (!r.tasks) throw new Error('Es gab noch keinen Dauerlauf'); const good = r.tasks.filter(t => ['freigabe', 'fertig'].includes(t.status)), bad = r.tasks.filter(t => !good.includes(t)), waits = good.filter(t => t.status === 'freigabe').length, time = t => new Date(t).toLocaleString('de-CH', {weekday: 'short', hour: '2-digit', minute: '2-digit'});
    box.replaceChildren(h('div', {className: 'head'}, h('h1', {id: 'shift-title'}, 'Bericht zum Dauerlauf'), h('button', {type: 'button', onclick: () => box.close()}, 'Schliessen')), h('div', {className: 'stack report'}, ...[
      h('p', {}, `${projectName(r.project)}, ${time(r.from)} bis ${time(r.ended ?? r.until)}. ${r.ended ? `${r.why}.` : 'Er läuft noch.'}`), h('div', {className: 'numbers'}, number(good.length, 'fertig', 'good'), number(waits, 'zum Freigeben', 'warn'), number(bad.length, 'nicht geschafft', 'bad')),
      good.length > 0 && h('ul', {className: 'results'}, good.map(t => card(t))), bad.length > 0 && h('section', {className: 'stack'}, h('h2', {}, 'Nicht geschafft'), h('ul', {className: 'results'}, bad.map(t => card(t)))), r.notes.length > 0 && h('section', {}, h('h2', {}, 'Hinweise'), h('ul', {className: 'notes'}, r.notes.map(n => h('li', {}, n))))].filter(Boolean))); box.showModal();
  }

  // ---- Übersicht: eine Zeile zum Tag, nach einem Update die Neuigkeiten
  const line = document.querySelector('#today'), fresh = document.querySelector('#whats-new'); let news = null;
  function draw() {
    const {state, boot} = now(), start = new Date().setHours(0, 0, 0, 0), mine = state.tasks.filter(t => t.updated >= start && t.kind !== 'check'), done = mine.filter(t => t.status === 'fertig').length, waits = mine.filter(t => ['freigabe', 'frage'].includes(t.status)).length, bad = mine.filter(t => t.status === 'fehler').length;
    line.hidden = !(done + waits + bad); line.textContent = `Heute: ${[done && `${done} fertig`, waits && `${waits} für dich`, bad && `${bad} Fehler`].filter(Boolean).join(', ')}`; if (news === null && !boot.guest) { news = false; load(); }
  }
  async function load() { try { news = await (await fetch('/neues.json')).json(); const old = localStorage.getItem('neues'); if (!old && !now().state.tasks.length) return localStorage.setItem('neues', news.id); if (old !== news.id) openNews(); } catch { /* dann ohne */ } }
  function openNews(open = false) { if (!news?.items) return; fresh.hidden = false; const read = h('button', {onclick: () => { localStorage.setItem('neues', news.id); fresh.hidden = true; }}, 'Gelesen');
    fresh.replaceChildren(h('details', {className: 'news', open}, h('summary', {}, h('h2', {}, 'Neu in RED Loop'), h('span', {className: 'tally'}, String(news.items.length))), h('ul', {}, news.items.map(([title, text]) => h('li', {}, h('details', {}, h('summary', {}, title), h('p', {className: 'hint'}, text)))))), read); }
  return {root, show, report, draw, openNews: () => { location.hash = 'uebersicht'; openNews(true); }};
}
