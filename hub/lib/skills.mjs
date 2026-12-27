import {createHash} from 'node:crypto';
import {cp, lstat, readFile, readdir, realpath} from 'node:fs/promises';
import {homedir} from 'node:os';
import path from 'node:path';

const MAX = 250, SKIP = new Set(['node_modules', '.git', 'cache']);
export const skillRoots = (home = homedir()) => [['Claude', path.join(home, '.claude/skills')], ['Claude', path.join(home, '.claude/plugins')], ['Codex', path.join(home, '.codex/skills')], ['Agenten', path.join(home, '.agents/skills')]];

/** Kopf einer SKILL.md: nur name und description, auch mehrzeilig. Mehr YAML brauchen wir nicht. */
export function readHead(text) {
  const match = text.replace(/^\uFEFF/, '').match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/); if (!match) return null;
  const field = name => {
    const lines = match[1].split(/\r?\n/), at = lines.findIndex(l => l.startsWith(`${name}:`)); if (at < 0) return '';
    let value = lines[at].slice(name.length + 1).trim(); if (/^[>|][+-]?$/.test(value)) value = '';
    for (let i = at + 1; i < lines.length && (/^\s+\S/.test(lines[i]) || !lines[i].trim()); i++) value += ` ${lines[i].trim()}`;
    value = value.trim(); return /^(["']).*\1$/s.test(value) ? value.slice(1, -1).replaceAll('\\"', '"') : value;
  };
  const name = field('name'); return name ? {name: name.slice(0, 80), does: field('description').slice(0, 1500), body: match[2].trim()} : null;
}

async function scan(root, from, project, found) {
  const look = async (folder, depth) => {
    if (found.size >= MAX) return;
    let entries; try { entries = await readdir(folder, {withFileTypes: true}); } catch { return; }
    if (entries.some(e => e.name === 'SKILL.md' && e.isFile())) {
      const file = path.join(folder, 'SKILL.md'), head = (await lstat(file)).size < 400_000 && readHead(await readFile(file, 'utf8'));
      // Gleicher Name: der erste Fund gilt. Skills eines Projekts zählen nur dort.
      const key = `${project ?? ''}:${head?.name}`; if (head && !found.has(key)) found.set(key, {id: createHash('sha256').update(key).digest('hex').slice(0, 12), name: head.name, does: head.does, from, project, folder});
      return;
    }
    if (depth) for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) if (!SKIP.has(e.name)) { const next = path.join(folder, e.name); if (e.isDirectory() || (e.isSymbolicLink() && depth > 5)) await look(next, depth - 1); }
  };
  await look(root, 7);
}
/** Alle Skills auf diesem Rechner: eigene Ordner, Claude, Codex und die Projekte. */
export async function findSkills({roots = skillRoots(), folders = [], projects = []} = {}) {
  const found = new Map();
  for (const folder of folders) await scan(folder, 'Eigener Ordner', null, found);
  for (const [from, root] of roots) await scan(root, from, null, found);
  for (const p of projects) for (const sub of ['.claude/skills', '.agents/skills', 'skills']) await scan(path.join(p.path, sub), p.name, p.id, found);
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}

const STOP = new Set('aber alle allem allen alles also andere auch beim bitte dann dass dein deine dem den der des dich die dies diese diesem diesen dieser dieses doch durch eine einem einen einer eines etwas fuer ganz gibt haben hier immer jede jeden jeder jetzt kann kein keine koennen machen mache mach mehr mein meine mich mit muss nach neue neuen neuer neues nicht noch nur oben oder ohne schon sehr sein seine sich sind soll sollen ueber und unter viel vom von vor warum was weil welche wenn wenn werden wie will wird wir wollen zum zur zwei about also always and any app apps are artifact ask asks before build can change claude file files for from has have into instead made make makes more never not one only other over page project projekt read request session skill skills some such than that the their them then there these they this tool tools under use used user users uses using want wants what when where whether which with work would you your nutze nutzer nutzt sagt erstelle erstellen aendern geaendert gebaut baue bauen enthaelt ebenso saetzen dingen beispiel verbessern verbessere zeige datei dateien etwas auftrag aufgabe daran damit danach zuerst'.split(' '));
const fold = text => text.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
const words = text => [...new Set((fold(text).match(/[a-z][a-z0-9]{2,}/g) ?? []).filter(w => !STOP.has(w)))];
const stem = w => w.slice(0, Math.max(5, Math.ceil(w.length * .75)));
const alike = (a, b) => a === b || (Math.min(a.length, b.length) >= 5 && (a.startsWith(stem(b)) || b.startsWith(stem(a))));
/** Verwandte Wörter, damit «Handy» auch «mobile» findet. */
const NEAR = [['handy', 'mobile', 'mobil', 'iphone', 'smartphone', 'touch', 'responsive'], ['design', 'oberflaeche', 'aussehen', 'farbe', 'farben', 'huebsch', 'schoen', 'layout', 'knopf', 'button'], ['video', 'videos', 'film', 'clip', 'remotion'], ['animation', 'animationen', 'animiere', 'uebergang', 'uebergaenge', 'bewegung', 'effekt'], ['tabelle', 'excel', 'spreadsheet', 'xlsx'], ['praesentation', 'folien', 'slides', 'powerpoint', 'pptx'], ['test', 'tests', 'testing', 'pruefung'], ['sicherheit', 'security', 'sicherheitsluecke']];
const widen = list => [...new Set(list.flatMap(w => [w, ...(NEAR.find(g => g.some(x => alike(x, w))) ?? [])]))];

/** Wählt die passenden Skills ohne KI: seltene gemeinsame Wörter zählen mehr als häufige. */
export function pickSkills(skills, {text = '', kind = 'build', project = null, without = [], max = 3, marks = {}}) {
  const usable = skills.filter(s => !s.blocked && (!s.project || s.project === project?.id)), asked = words(text.replace(/\S*(?:\/|\w\.\w|\w\()\S*/g, ' ')), home = project ? fold(project.name).replace(/[^a-z0-9]/g, '') : '';
  const terms = usable.map(s => ({name: words(s.name.replace(/[-_]/g, ' ')), does: words(s.does)}));
  const rare = w => { const n = terms.filter(t => t.name.concat(t.does).some(x => alike(x, w))).length; return n ? Math.log(1 + Math.max(20, usable.length) / n) : 0; };
  const names = new Set(usable.map(s => fold(s.name).split(/[-_ ]/)[0]));
  return usable.map((s, i) => {
    const {name, does} = terms[i]; let score = 0, hits = 0;
    // Verwandte Wörter zählen als ein Gedanke, sonst gewinnt, wer viele davon aufzählt.
    for (const w of asked) {
      let best = 0, inName = false;
      for (const x of widen([w])) { const n = name.some(y => alike(y, x)), d = n || does.some(y => alike(y, x)); if (d) { best = Math.max(best, rare(x) * (x === w ? 1 : .8) * (n ? 2.2 : 1)); inName ||= n && (name.some(y => alike(y, w)) || (kind === 'design' ? NEAR[1].includes(x) : !NEAR[1].includes(x))); } }
      if (best) { score += best; hits += inName ? 2 : 1; }
    }
    const first = fold(s.name).split(/[-_ ]/)[0], own = home && (home === first || home.startsWith(first)) && first.length > 3;
    // Ein Skill, der nach einer App heisst, gehört nur zu dieser App.
    const foreign = !own && !s.project && first.length > 3 && usable.filter(x => fold(x.name).startsWith(`${first}-`)).length > 1 && names.has(first) && !fold(text).includes(first);
    if (asked.includes(fold(s.name))) score += 2;
    if (own || s.project) score *= 1.5;
    if (kind === 'design' && (fold(s.name) === 'red-ui' || (own && /design|ui/.test(s.name)))) { score += 9; hits += 2; }
    // Skills, die oft nicht passten, brauchen mehr Treffer.
    score *= marks[s.name]?.factor ?? 1;
    return {id: s.id, name: s.name, score, hits, foreign};
  }).filter(x => !x.foreign && !without.includes(x.id) && x.hits >= 2 && x.score >= 4.5).sort((a, b) => b.score - a.score).filter((x, i, all) => x.score >= all[0].score * .45).slice(0, max).map(({id, name}) => ({id, name}));
}

/** Kopiert den Skill in den Arbeitsordner, damit die KI auch seine Beilagen lesen kann. Verweise nach aussen bleiben draussen. */
export async function loadSkill(skill, target) {
  const root = await realpath(skill.folder), {body} = readHead(await readFile(path.join(root, 'SKILL.md'), 'utf8')) ?? {}; if (body === undefined) throw new Error(`Skill ${skill.name} ist nicht lesbar`);
  let left = 8 * 2 ** 20;
  if (target) await cp(root, target, {recursive: true, filter: async source => { if (SKIP.has(path.basename(source))) return false; const info = await lstat(source); if (info.isDirectory()) return true; if (!info.isFile() || info.size > left) return false; left -= info.size; return true; }});
  return body;
}
