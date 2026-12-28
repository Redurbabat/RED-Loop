/** Andere Sprachen. Die App bleibt auf Deutsch geschrieben, übersetzt wird, was auf dem Bildschirm landet. Lädt nur, wenn eine andere Sprache gewählt ist. */
const PLACE = {en: 'en-GB', tr: 'tr-TR', fr: 'fr-CH'};
const SKIP = 'pre,code,textarea,script,style,[data-original],.log,.diff,#chat [data-w]', ATTRS = ['aria-label', 'title', 'placeholder', 'label', 'alt', 'data-label'];
/** Bleibt ein Stück deutsch, soll nicht ein halber Satz auf Englisch dastehen. */
const GERMAN = /\b(?:der|die|das|den|dem|ist|sind|nicht|und|für|mit|diesem|dieser|kein|keine|dürfen|im|zu|Lösung)\b/;
/** Baut aus der Liste einen Übersetzer. Zuerst der ganze Satz, dann Sätze mit Lücken, zuletzt Stück für Stück. */
export function translator(list) {
  const exact = new Map(Object.entries(list).filter(([k]) => !/\{\d+\}/.test(k))), holes = Object.entries(list).filter(([k, v]) => /\{\d+\}/.test(k) && k.replace(/\{\d+\}|[^\p{L}]/gu, '').length > 2 && k !== v).map(([k, v]) => { const order = []; return {size: k.replace(/\{\d+\}/g, '').length, test: new RegExp(`^${k.split(/(\{\d+\})/).map(p => /^\{\d+\}$/.test(p) ? (order.push(p), '(.*?)') : p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('')}$`, 'su'), order, to: v}; }).sort((a, b) => b.size - a.size), known = new Map();
  const say = (text, deep = 0) => {
    const core = text.replace(/\s+/g, ' ').trim(); if (core.length < 2 || !/\p{L}/u.test(core)) return text; const wrap = t => text.match(/^\s*/)[0] + t + text.match(/\s*$/)[0]; if (exact.has(core)) return wrap(exact.get(core)); if (known.has(core)) return wrap(known.get(core)); let out = null;
    if (deep < 4) {
      // Sätze mit wenig eigenem Text, etwa «{0} von {1}», passen fast überall. Darum erst nach dem Zerlegen.
      const fill = list => { for (const x of list) { const m = core.length >= x.size && core.match(x.test); if (!m) continue; const parts = x.order.map((_, i) => say(m[i + 1] ?? '', deep + 1)); if (x.size < 12 && parts.some((p, i) => p === m[i + 1] && GERMAN.test(p))) continue; return x.to.replace(/\{\d+\}/g, p => parts[x.order.indexOf(p)] ?? ''); } return null; }; out = fill(holes.filter(x => x.size >= 12));
      if (out === null) for (const cut of ['. ', '; ', ', ', ': ']) if (core.includes(cut)) { const parts = core.split(cut), next = parts.map((p, i) => cut === '. ' && i < parts.length - 1 && exact.has(`${p}.`) ? exact.get(`${p}.`).replace(/\.$/, '') : say(p, deep + 1)); if (next.some((p, i) => p !== parts[i])) { out = next.join(cut); break; } }
      out ??= fill(holes.filter(x => x.size < 12));
    }
    if (known.size > 5000) known.clear(); known.set(core, out ?? core); return out === null ? text : wrap(out);
  }; return say;
}
/** Fehlt ein Text in der gewählten Sprache, kommt er auf Englisch, nicht auf Deutsch. */
export async function startLanguage(lang) {
  const load = l => fetch(`/${l}.json`).then(r => { if (!r.ok) throw new Error(`${l}.json fehlt`); return r.json(); }), [en, own] = await Promise.all([load('en'), lang === 'en' ? {} : load(lang)]), say = translator({...en, ...own}), root = document.documentElement; root.lang = lang;
  for (const [proto, names] of [[Date.prototype, ['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString']], [Number.prototype, ['toLocaleString']]]) for (const n of names) { const old = proto[n]; proto[n] = function (wanted, ...rest) { return old.call(this, /^de/.test(wanted ?? '') ? PLACE[lang] : wanted, ...rest); }; }
  const text = node => { if (node.parentElement?.closest(SKIP) && !node.parentElement.closest('#chat [data-w]>small')) return; const next = say(node.data); if (next !== node.data) node.data = next; }, attrs = el => { for (const a of ATTRS) { const old = el.getAttribute(a); if (old) { const next = say(old); if (next !== old) el.setAttribute(a, next); } } };
  const all = at => { if (at.nodeType === 3) return text(at); if (at.nodeType !== 1) return; attrs(at); const walk = document.createTreeWalker(at, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT); while (walk.nextNode()) walk.currentNode.nodeType === 3 ? text(walk.currentNode) : attrs(walk.currentNode); };
  all(document.body); new MutationObserver(list => { for (const m of list) if (m.type === 'childList') m.addedNodes.forEach(all); else if (m.type === 'characterData') text(m.target); else attrs(m.target); }).observe(document.body, {subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS});
}
