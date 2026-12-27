import {KINDS} from './roles.mjs';
import {LABEL} from './hub.mjs';

/** Zugang für Kurzbefehle, Siri, Widget und die iPhone-App: Stand lesen, Auftrag geben, anhalten. Freigeben geht nur über handy.mjs und nur, wenn der Besitzer es erlaubt hat. */
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`, OWN = ['build', 'design', 'research', 'local', 'video', 'goal'];
export function brief(hub) {
  const {tasks, paused} = hub.state, by = (...s) => tasks.filter(t => s.includes(t.status)), run = by('laeuft'), wait = by('freigabe', 'frage'), bad = by('fehler'), queue = by('wartet', 'limit', 'pausiert'), name = t => hub.state.projects.find(p => p.id === t.project)?.name ?? '';
  const says = [paused ? 'RED Loop macht Pause.' : run.length ? `${count(run.length, 'Auftrag läuft', 'Aufträge laufen')}: ${run.map(t => t.title).join(', ')}.` : 'Gerade läuft nichts.', wait.length && `${count(wait.length, 'Auftrag wartet', 'Aufträge warten')} auf dich.`, bad.length && `${count(bad.length, 'Auftrag hat', 'Aufträge haben')} einen Fehler.`, !wait.length && !bad.length && !run.length && 'Alles in Ordnung.'].filter(Boolean).join(' ');
  const main = [...run, ...wait, ...bad, ...queue].slice(0, 5).map(t => ({id: t.id, titel: t.title, projekt: name(t), status: LABEL[t.status], art: t.status, prozent: Math.round(100 * Math.min(t.step, t.steps.length) / Math.max(1, t.steps.length))}));
  const use = Object.entries(hub.engines).filter(([, e]) => e.ready && typeof e.usage?.utilization === 'number' && !(e.usage.resetsAt < Date.now())).map(([, e]) => e.usage.utilization);
  return {text: says, pause: paused, laufen: run.length, warten: wait.length, fehler: bad.length, schlange: queue.length, kontingent: use.length ? Math.round(100 * Math.max(...use)) : null, auftraege: main, projekte: hub.state.projects.map(p => ({name: p.name, tests: p.health ? p.health.ok ? 'grün' : 'rot' : null}))};
}
const plain = s => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
/** Findet das Projekt, auch wenn Siri «red bit» statt «RED-Bit» versteht. */
export function findProject(projects, wanted, text) {
  if (!projects.length) throw new Error('Noch kein Projekt eingetragen'); const key = plain(String(wanted ?? ''));
  if (key) { const hit = projects.find(p => plain(p.name) === key) ?? projects.filter(p => plain(p.name).includes(key)); if (Array.isArray(hit) ? hit.length === 1 : hit) return Array.isArray(hit) ? hit[0] : hit; throw new Error(`Ich finde kein eindeutiges Projekt «${String(wanted).slice(0, 60)}». Es gibt: ${projects.map(p => p.name).join(', ')}`); }
  if (projects.length === 1) return projects[0]; const said = plain(text), named = projects.filter(p => plain(p.name).length > 2 && said.includes(plain(p.name))); if (named.length === 1) return named[0];
  throw new Error(`Für welches Projekt? Es gibt: ${projects.map(p => p.name).join(', ')}`);
}
export async function order(hub, body, source = 'kurzbefehl') {
  const text = String(body.text ?? '').trim(); if (!text) throw new Error('Bitte sag, was gebaut werden soll'); const kind = body.art || 'build'; if (!OWN.includes(kind) || !Object.hasOwn(KINDS, kind)) throw new Error('Unbekannte Art');
  if (hub.state.tasks.filter(t => t.source === source && ['wartet', 'laeuft', 'limit', 'freigabe', 'frage'].includes(t.status)).length >= 20) throw new Error('Es sind schon 20 Aufträge vom Handy offen');
  const project = findProject(hub.state.projects, body.projekt, text), task = await hub.addTask({project: project.id, text, kind, night: body.nachts === true, source, images: Array.isArray(body.bilder) ? body.bilder : []}); return {id: task.id, text: `Auftrag für ${project.name} ist angelegt.`};
}
