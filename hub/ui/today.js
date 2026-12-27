/** Heute auf einen Blick, Bericht zum Dauerlauf, Schieber für vorher und nachher und die Neuigkeiten nach einem Update. */
export function wipe({h}, a, b, name) {
  const top = h('img', {src: b, alt: `Nachher, ${name}`}), box = h('div', {className: 'wipe'}, h('img', {src: a, alt: `Vorher, ${name}`}), top, h('i', {'aria-hidden': 'true'}), h('span', {}, 'Vorher'), h('span', {}, 'Nachher')); box.style.setProperty('--at', '50%');
  return h('div', {className: 'wipe-box'}, box, h('input', {type: 'range', min: 0, max: 100, value: 50, 'aria-label': `${name || 'Bild'}: von vorher zu nachher schieben`, oninput: e => box.style.setProperty('--at', `${e.target.value}%`)}));
}
export function createToday(ctx) {
  const {h, api, act, toast, rich, took, showTask, projectName, now} = ctx, shot = (t, when, n) => `/api/tasks/${t.id}/shot?when=${when}&n=${n}&v=${t.v}`;
  const pictures = t => { const both = t.after.findIndex(n => t.before.includes(n)); return both >= 0 ? wipe(ctx, shot(t, 'vorher', t.before.indexOf(t.after[both])), shot(t, 'nachher', both), t.after[both]) : t.after.length > 0 && h('img', {className: 'shot', src: shot(t, 'nachher', 0), alt: t.after[0] || 'Bild', loading: 'lazy'}); };
  const TEST = {true: 'Tests grün', false: 'Tests rot'}, card = (t, open = false) => h('li', {className: 'result', 'data-s': t.status}, h('div', {className: 'head'}, h('div', {}, h('h3', {}, t.title), h('p', {className: 'hint'}, [projectName(t.project), TEST[t.tested], t.ms > 0 && took(t.ms)].filter(Boolean).join(' · '))), h('button', {'aria-label': `${t.title} ansehen`, onclick: () => showTask(t.id)}, t.status === 'freigabe' ? 'Freigeben' : t.status === 'frage' ? 'Antworten' : 'Ansehen')), t.error && h('p', {className: 'problem'}, t.error), pictures(t), t.what && h('details', {open}, h('summary', {}, 'Was gemacht wurde'), rich(t.what)), t.idea && !now().boot.guest && liking(t));
  /** Der nächste Dauerlauf liest das und richtet sich danach. */
  function liking(t) { const box = h('div', {className: 'row like', role: 'group', 'aria-label': `${t.title} bewerten`}), draw = () => box.replaceChildren(...[['gut', 'Mehr davon'], ['schlecht', 'Lieber nicht']].map(([k, l]) => h('button', {'aria-pressed': String(t.liked === k), onclick: act(async () => { const how = t.liked === k ? null : k; await api('POST', `tasks/${t.id}/gefaellt`, {how}); t.liked = how; draw(); })}, l))); draw(); return box; }

  // ---- Heute
  const root = h('div', {className: 'stack', hidden: true}); let back = 0, seen = '', timer;
  const number = (n, label, tone) => h('div', {'data-t': n ? tone : null}, h('strong', {}, String(n)), h('span', {}, label));
  async function show(on) {
    clearTimeout(timer); root.hidden = !on; if (!on) return; try {
      const d = await api('GET', `heute?t=${back}`), key = JSON.stringify(d); timer = setTimeout(() => { if (root.offsetParent) show(true); }, 8000); if (key === seen) return; seen = key;
      const list = (title, items, note) => items.length ? h('section', {className: 'stack'}, h('h2', {}, title), h('ul', {className: 'results'}, items.map(t => card(t)))) : note && h('p', {className: 'hint'}, note), total = d.work.reduce((n, x) => n + x.ms, 0), go = n => act(async () => { back = Math.max(0, back + n); seen = ''; await show(true); });
      root.replaceChildren(...[h('div', {className: 'day-nav'}, h('button', {'aria-label': 'Tag davor', onclick: go(1)}, '‹'), h('h2', {}, back === 0 ? 'Heute' : back === 1 ? 'Gestern' : new Date(d.from).toLocaleDateString('de-CH', {weekday: 'long', day: 'numeric', month: 'long'})), h('button', {'aria-label': 'Tag danach', disabled: back === 0, onclick: go(-1)}, '›')),
        h('div', {className: 'numbers'}, number(d.done.length, 'fertig', 'good'), number(d.waits.length, d.waits.length === 1 ? 'wartet auf dich' : 'warten auf dich', 'warn'), number(d.bad.length, 'Fehler', 'bad'), number(d.open, 'offen')),
        total > 0 && h('p', {className: 'hint'}, `KI-Arbeit: ${took(total)}. ${d.work.map(x => `${now().boot.engines[x.engine]?.label ?? x.engine} ${took(x.ms)}`).join(', ')}.${d.tests.all ? ` Tests: ${d.tests.good} von ${d.tests.all} grün.` : ''}`),
        list('Braucht dich', d.waits), list('Nicht geschafft', d.bad), list('Fertig', d.done), !d.done.length && !d.waits.length && !d.bad.length && h('p', {className: 'hint'}, d.open ? 'Es läuft noch etwas. Fertig ist noch nichts.' : 'An diesem Tag ist nichts passiert.')].filter(Boolean));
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
  function openNews() { if (!news?.items) return; fresh.hidden = false; fresh.replaceChildren(h('div', {className: 'bar'}, h('h2', {}, 'Neu in RED Loop')), h('ul', {}, news.items.map(([title, text]) => h('li', {}, h('details', {}, h('summary', {}, title), h('p', {className: 'hint'}, text))))), h('div', {className: 'row'}, h('button', {onclick: () => { localStorage.setItem('neues', news.id); fresh.hidden = true; }}, 'Gelesen'))); }
  return {root, show, report, draw, openNews: () => { location.hash = 'uebersicht'; openNews(); }};
}
