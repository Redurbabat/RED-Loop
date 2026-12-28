/** Zuklappbare Bereiche für lange Seiten: Titel und Stand sind immer zu sehen, der Rest erst nach einem Klick. */
const open = new Set(), make = (tag, name, ...inner) => { const e = document.createElement(tag); if (name) e.className = name; e.append(...inner); return e; };
/** Macht aus einem Bereich mit Titel eine zuklappbare Zeile. Was offen war, bleibt es auch nach dem Neuzeichnen. */
export function fold(part, key = '') {
  const head = part.querySelector('h2,h3,legend'); if (!head || part.querySelector(':scope>.fold-part')) return part;
  const id = `${key}${head.textContent}`, box = make('details', 'fold-part'), around = head.parentElement; head.remove(); if (around !== part && !around.childNodes.length) around.remove();
  box.append(make('summary', '', make('h3', '', ...head.childNodes), make('span', 'fold-state')), make('div', 'stack', ...part.childNodes)); box.open = open.has(id); box.addEventListener('toggle', () => { box.open ? open.add(id) : open.delete(id); });
  part.classList.remove('stack'); part.append(box); return part;
}
/** Kurzer Stand neben dem Titel. So fällt ein Problem auch zugeklappt auf. */
export function state(node, text = '', tone = '') { const e = node?.closest?.('.fold-part')?.querySelector('.fold-state') ?? node?.querySelector?.('.fold-state'); if (!e) return; if (e.textContent !== text) e.textContent = text; if (tone) e.dataset.t = tone; else delete e.dataset.t; }
export const unfold = node => { for (let e = node; e; e = e.parentElement) if (e.tagName === 'DETAILS') e.open = true; };
/** Klappt auf, was davor zu ist, und rollt hin. */
export function reveal(node) { if (!node) return; const own = node.querySelector?.(':scope>.fold-part'); if (own) own.open = true; unfold(node); (node.closest('.fold-part') ?? node).scrollIntoView({block: 'start', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth'}); }
/** Solange etwas nicht gespeichert ist, bleibt «Speichern» unten im Bild. */
export function watchForm(form) { const on = e => { if (e.target.name) form.dataset.changed = ''; }; form.addEventListener('input', on); form.addEventListener('change', on); return form; }
/* Ein falsches Feld in einem zugeklappten Bereich könnte der Browser sonst nicht zeigen, und «Speichern» täte scheinbar nichts. */
globalThis.document?.addEventListener('invalid', e => unfold(e.target), true);
