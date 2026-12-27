/** Für die Handy-Apps: ein Auftrag im Detail und, nur wenn der Besitzer es erlaubt, die Entscheidung darüber. */
import {brief} from './shortcut.mjs';
import {LABEL, testLine} from './hub.mjs';
import {diffOf} from './git.mjs';
/** Macht aus einem Diff Dateien mit lesbaren Zeilen. Lange Dateien werden gekürzt, Bilder nur genannt. */
export function readDiff(text, {files = 40, lines = 160, width = 240} = {}) {
  const all = text.split(/^diff --git /m).slice(1).map(part => {
    const rows = part.split('\n'), to = part.match(/^\+\+\+ (?:"?b\/(.+?)"?|\/dev\/null)\t?$/m)?.[1], from = part.match(/^--- (?:"?a\/(.+?)"?|\/dev\/null)\t?$/m)?.[1], name = to ?? from ?? rows[0].match(/ "?b\/(.+?)"?$/)?.[1] ?? rows[0], start = rows.findIndex(l => l.startsWith('@@')), body = start < 0 ? [] : rows.slice(start).filter(l => /^[-+ @]/.test(l)), plus = body.filter(l => l[0] === '+').length, minus = body.filter(l => l[0] === '-').length;
    return {name, was: /^new file mode/m.test(part) ? 'neu' : /^deleted file mode/m.test(part) ? 'gelöscht' : /^rename from/m.test(part) ? 'umbenannt' : 'geändert', plus, minus, zeilen: body.slice(0, lines).map(l => l[0] === '@' ? {art: '@', text: l.replace(/^@@ -\S+ \+(\d+)\S* @@ ?/, 'Ab Zeile $1  ').trim().slice(0, width)} : {art: l[0], text: l.slice(1, width + 1)}), gekuerzt: body.length > lines};
  }); return {dateien: all.slice(0, files), mehr: Math.max(0, all.length - files)};
}
export const stand = hub => ({...brief(hub), darf: Boolean(hub.config.shortcutApprove)});
export async function detail(hub, id) {
  const t = hub.task(String(id)), may = Boolean(hub.config.shortcutApprove), diff = t.worktree && t.base ? await diffOf(t.worktree, t.base).catch(() => '') : '', short = (v, n) => String(v ?? '').trim().slice(0, n);
  return {id: t.id, titel: t.title, projekt: hub.state.projects.find(p => p.id === t.project)?.name ?? '', status: LABEL[t.status], text: short(t.text, 3000), prozent: Math.round(100 * Math.min(t.step, t.steps.length) / Math.max(1, t.steps.length)), bericht: short(t.out.develop ?? t.out.research, 6000), einfach: short(t.simple?.commit === t.commit ? t.simple?.text : '', 3000), tests: t.steps.includes('test') ? testLine(t) : '', fragen: t.status === 'frage' ? t.questions ?? [] : [], fehler: short(t.error, 600), stand: t.commit ?? '', laeuft: t.status === 'laeuft',
    freigeben: may && t.status === 'freigabe' && !t.proposal && Boolean(t.commit), aendern: may && t.status === 'freigabe' && !t.proposal, antworten: may && t.status === 'frage' && t.asks !== 'quelle', ...readDiff(diff)};
}
/** Heikles bleibt am Rechner: gefundene Schlüssel, viele gelöschte Dateien, rote Tests. */
export async function decide(hub, what, body) {
  const id = String(body.id ?? ''); if (what === 'anhalten') { await hub.stop(id); return {text: 'Der Auftrag ist gestoppt.'}; } if (!hub.config.shortcutApprove) throw Object.assign(new Error('Freigeben vom Handy ist ausgeschaltet. Das änderst du in RED Loop unter Handy'), {status: 403}); const t = hub.task(id);
  if (what === 'verwerfen') { await hub.discard(id, {why: String(body.text ?? '').slice(0, 300)}); return {text: 'Verworfen.'}; }
  if (what === 'freigeben') { if (t.tested === false) throw new Error('Die Tests sind rot. Bitte am Rechner ansehen'); const r = await hub.approve(id, String(body.stand ?? '')); return {text: r?.waiting ? 'Deine Zustimmung ist da. Es braucht noch eine zweite.' : 'Freigegeben.'}; }
  const text = String(body.text ?? '').trim(); if (!text) throw new Error('Bitte schreib etwas'); if (what === 'aendern') { await hub.change(id, text.slice(0, 6000)); return {text: 'Wird geändert.'}; } if (t.asks === 'quelle') throw new Error('Fremde Texte bitte am Rechner ansehen'); await hub.answer(id, text.slice(0, 6000)); return {text: 'Antwort ist da, es geht weiter.'};
}
