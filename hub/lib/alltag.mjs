/** Alltag, zweiter Teil: Rückblick, Tippfehler verstehen, Suche über alles, Wichtigkeit und die App vor der Freigabe ausprobieren. */
import {readFileSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {run} from './exec.mjs';
import * as repo from './git.mjs';
import {excerpt} from './order.mjs';

const CLOSED = ['fertig', 'ausgelassen'], TRY = 30 * 60_000, split = q => String(q ?? '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);

// ---- Tippfehler
/** Alltagswörter für Aufträge. Den Rest holt sich die Liste aus den Texten der Oberfläche. */
const BASE = `aber alle allen alles als also andere anderen anders ansicht anzeigen app apps auch auf aufgabe aufteilen aus auswahl auswählen automatisch baue bauen bearbeiten bei beide beiden beim beispiel benutzen benutzer besser beste bestehende bild bilder bis bitte bleiben blau braucht brauche breite button buttons chat chats computer dabei dafür damit danach dann daran darauf darf darüber das dass datei dateien datum dein deine dem den denn der des design deutsch dich die diese diesen dieser dieses dir doch dort drei drücken dunkel dunklen durch dürfen eigene eigenen ein eine einem einen einer eines einfach einfacher einfügen eingabe eingeben eingestellt einmal einstellen einstellung einstellungen endlich entfernen entscheiden erklären erste ersten erstelle erstellen etwas falsch farbe farben fehler fehlt fertig fertige finden foto fotos frage fragen für ganz ganze ganzen geben geeignet gehen geht genau gerade gestalten gewählt gibt gleich gleichzeitig grenze gross grosse grossen grösse grösser grün gut gute guten habe haben halten handy hast hat hätte hell helle hier hinzufügen hoch höhe ich idee ihm ihn ihnen ihr ihre immer inhalt ins internet ist jede jeden jeder jedes jetzt kann kannst karte kein keine keinen klein kleine kleinen kleiner klick klicken knopf knöpfe kommen kommt können könnte könntest konto kopie kopieren kurz laden lang lange langsam lassen laufen leer leicht lesen letzte letzten licht limit links liste listen login löschen machen macht mal man mehr mehrere mein meine meinen mich miteinander mit möchte möglich morgen muss müssen nach nachricht nachrichten name namen natürlich neben nehmen nein neu neue neuen neuer neues nicht nichts noch nochmals nur oben oder öffnen ohne ordner original passt passwort planen platz projekt projekte prüfe prüfen rand rechts reden registrieren richtig rot runde schicken schlecht schnell schneller schön schöner schon schreib schreiben schrift schwarz sehen sehr sein seine seite seiten sich sicher sie sieht sind sofort soll sollen sollte speichern spiel spielen sprache starten startseite statt stehen suche suchen tabelle taste tastatur teil teile teilen test testen text texte titel ton über überall überschrift übersetzen und uns unten unter untereinander update verbessern verbinden verschieben verschwinden verstehen video videos viel viele vielleicht von vor vorher vorschau wählen wann war warten warum was webseite weg wegen weiss weiter welche welchen welcher wenig weniger wenn wer werden wichtig wie wieder will wird wirklich wissen wochen wollen wurde würde zahlen zeigen zeigt zeit zu zuerst zum zur zurück zusammen zusammenarbeiten zwei zwischen direkt arbeiten arbeite arbeit entscheidung nutzer anmelden abmelden konten kalender erinnerung benachrichtigung einkaufsliste notizen rechnung kunden kunde bestellung warenkorb bezahlen adresse telefon nummer menü leiste fenster spalte zeile symbol symbole logo hintergrund abstand animation animationen flüssig ruckelt stürzt abstürzt funktioniert funktionieren funktion funktionen setzen setzt berechnen umbenennen benennen nennen scrollen scrollt gestern abend früh spät sowie sondern trotzdem deshalb solche solcher etwa halb stück gerne gern gestellt gestartet gemacht gesehen gesagt geschrieben beliebig beliebige beliebigen dürfte müsste könne sei seid bin bist`;
const fold = w => w.replaceAll('ae', 'ä').replaceAll('oe', 'ö').replaceAll('ue', 'ü').replaceAll('ß', 'ss');
/** Andere Endung, gleiches Wort: Dann ist es kein Tippfehler. */
const stem = w => w.replace(/(?:enden|ende|end|sten|ste|ten|te|est|et|st|en|em|er|es|e|t)$/, ''), stems = new Set();
let known = null;
function vocabulary() {
  if (known) return known; known = new Map(); const add = (w, n) => { if (w.length > 1) known.set(w, (known.get(w) ?? 0) + n); };
  for (const w of BASE.split(/\s+/)) add(w, 6);
  try { for (const k of Object.keys(JSON.parse(readFileSync(new URL('../sprachen/en.json', import.meta.url), 'utf8')))) if (/[a-zäöü] [a-zäöü]/i.test(k)) for (const w of k.replace(/\{\d+\}/g, ' ').match(/\p{L}+/gu) ?? []) add(w.toLowerCase(), 1); } catch { /* dann nur die Alltagswörter */ }
  for (const w of known.keys()) if (stem(w).length > 3) stems.add(stem(w));
  return known;
}
/** Abstand zweier Wörter: Buchstabe falsch, zu viel, zu wenig oder vertauscht. */
export function apart(a, b, most = 2) {
  if (Math.abs(a.length - b.length) > most) return most + 1; let before = [], last = Array.from({length: b.length + 1}, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const row = [i]; let low = i; for (let j = 1; j <= b.length; j++) { row[j] = Math.min(row[j - 1] + 1, last[j] + 1, last[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1); low = Math.min(low, row[j]); } if (low > most) return most + 1; before = last; last = row; }
  return last[b.length];
}
/** Nur Vorschläge: Was unklar ist, bleibt stehen. Namen, Code, Adressen und Dateien rührt es nicht an. */
export function meant(text, names = []) {
  text = String(text ?? '').slice(0, 6000); const list = vocabulary(), own = new Set(names.flatMap(n => String(n).toLowerCase().match(/\p{L}+/gu) ?? [])), changed = [], seen = new Map();
  const guess = word => {
    const low = word.toLowerCase(); if (list.has(low) || own.has(low)) return null; const f = fold(low); if (f !== low && list.has(f)) return f; if (low.length < 4 || stem(low) !== low && stems.has(stem(low))) return null;
    const max = low.length < 7 ? 1 : 2; let best = null, second = null; for (const [w, n] of list) { if (w.length < 4 || w[0] !== low[0]) continue; const d = apart(low, w, max); if (d > max) continue; const x = {w, d, n: w.length > low.length ? n * 4 : n}; // beim Tippen fehlt öfter etwas, als zu viel da ist
      if (!best || d < best.d || d === best.d && n > best.n) { second = best; best = x; } else if (!second || d < second.d || d === second.d && n > second.n) second = x; }
    // Zwei gleich gute Möglichkeiten: nur nehmen, wenn eine klar häufiger ist.
    return best && (!second || second.d > best.d || best.n >= second.n * 3) ? best.w : null;
  };
  const out = text.replace(/`[^`]*`|```[\s\S]*?```|\S*(?:[/\\@_]|\w\.\w|\d)\S*|\p{L}+(?:-\p{L}+)*/gu, (m, at) => {
    if (!/^\p{L}+$/u.test(m) || /\p{Lu}/u.test(m.slice(1))) return m; const starts = !at || /[.!?\n]\s*$/.test(text.slice(0, at)); if (/^\p{Lu}/u.test(m) && !starts && m.length < 6) return m;
    if (!seen.has(m)) seen.set(m, guess(m)); const w = seen.get(m); if (!w) return m; const next = /^\p{Lu}/u.test(m) ? w[0].toUpperCase() + w.slice(1) : w; if (!changed.some(c => c[0] === m)) changed.push([m, next]); return next;
  });
  return {text: out, words: changed};
}
/** Der Planer sagt in einem Satz, was er verstanden hat. */
export function readMeant(text) { const m = text.match(/^\W*GEMEINT:\s*(.+)$/m); return m ? {meant: m[1].replace(/\*+/g, '').trim().slice(0, 300), text: text.replace(m[0], '').trim()} : null; }

// ---- Wichtigkeit
const BROKEN = /(fehler|absturz|abstürz|stürzt|kaputt|geht nicht|funktioniert nicht|bug|crash|datenverlust|sicherheitsl|passwort)/i;
export function weight(t, all, today) {
  const why = [], waits = all.filter(x => x.id !== t.id && !CLOSED.includes(x.status) && (x.waitsFor === t.id || x.after === t.id || x.inputs?.includes(t.id))).length; let n = 0;
  if (t.due) { const days = Math.round((Date.parse(`${t.due}T12:00`) - Date.parse(`${today}T12:00`)) / 86_400_000); if (days <= 0) { n += 100; why.push('faellig'); } else if (days <= 3) { n += 60 - days * 10; why.push('bald'); } }
  if (t.high) { n += 50; why.push('dringend'); } if (waits) { n += 20 + 10 * Math.min(3, waits); why.push('blockiert'); } if (BROKEN.test(t.text)) { n += 30; why.push('fehler'); } if (t.text.length < 160 && !t.text.includes('\n')) { n += 5; why.push('klein'); }
  return {n, why, waits};
}

export const alltag = {
  // ---- Rückblick
  /** Was seit einem Zeitpunkt passiert ist. Die Sätze macht die Oberfläche. */
  since(at) {
    at = Number(at) || 0; const pick = list => list.sort((a, b) => b.updated - a.updated).map(t => ({id: t.id, title: t.title})), fresh = this.state.tasks.filter(t => t.updated > at && !t.archived);
    return {done: pick(fresh.filter(t => t.status === 'fertig')), waits: pick(fresh.filter(t => ['freigabe', 'frage'].includes(t.status))), bad: pick(fresh.filter(t => t.status === 'fehler')), runs: pick(this.state.tasks.filter(t => t.status === 'laeuft')), talks: (this.state.duos ?? []).filter(d => d.updated > at && ['bereit', 'fertig', 'uneinig'].includes(this.duoPhase(d))).map(d => ({id: d.id, title: d.title}))};
  },
  meantFor(text, project) { const p = this.state.projects.find(x => x.id === project); return meant(text, [...this.state.projects.map(x => x.name), p?.knowledge, p?.rules, ...this.state.labels ?? []].filter(Boolean)); },

  // ---- Suche über alles
  async findAll(query) {
    const words = split(query), out = []; if (!words.length || words.join('').length < 2) return out; const hit = s => { const l = String(s ?? '').toLowerCase(); return words.every(w => l.includes(w)); }, add = (kind, list, most = 6) => out.push(...list.slice(0, most).map(x => ({kind, ...x})));
    const tasks = this.findTasks(query).slice(0, 12), files = Promise.all(this.state.projects.slice(0, 20).map(p => this.findFiles(p, words))), docs = this.findDocs(words, hit), notes = Promise.race([this.notesOn('read') ? this.notesView(String(query).slice(0, 200)).catch(() => null) : null, new Promise(r => setTimeout(r, 2500, null).unref())]);
    add('auftrag', tasks.map(t => ({id: t.id, title: t.title, text: t.text})), 8);
    add('zusammen', (this.state.duos ?? []).filter(d => hit(`${d.title}\n${d.msgs.map(m => m.text).join('\n')}`)).map(d => ({id: d.id, title: d.title, text: excerpt(d.msgs.find(m => m.text.toLowerCase().includes(words[0]))?.text ?? d.title, words)})));
    add('grund', this.findReasons(query).map(r => ({id: r.project, title: r.what, text: r.why})));
    add('gespraech', (await this.findTalks(query, tasks.map(t => t.id))).map(t => ({id: t.id, title: t.title, text: t.text})));
    add('datei', (await files).flat(), 12); add('dokument', await docs); add('notiz', ((await notes)?.found ?? []).map(n => ({id: n.id, title: n.title, text: String(n.text ?? n.excerpt ?? '').slice(0, 160)})));
    add('erinnerung', (this.state.reminders ?? []).filter(r => hit(r.text)).map(r => ({id: r.id, title: r.text})));
    return out;
  },
  /** Zuerst Dateinamen, dann Stellen im Inhalt. Nur was Git kennt, also nichts aus .gitignore. */
  async findFiles(p, words) {
    const git = args => run('git', args, {cwd: p.path, timeout: 4000}).catch(() => ({code: 1, out: ''})), [names, lines] = await Promise.all([git(['ls-files', '-z']), git(['grep', '-I', '-i', '-n', '-z', '-F', '--max-count=2', '--all-match', ...words.flatMap(w => ['-e', w])])]), found = [], text = r => String(r.out ?? '');
    for (const f of names.code === 0 ? text(names).split('\0') : []) if (f && words.every(w => f.toLowerCase().includes(w)) && found.push({id: p.id, file: f, title: f, text: p.name}) >= 4) break;
    for (const l of lines.code === 0 ? text(lines).split('\n') : []) { const [f, n, code] = l.split('\0'); if (code && words.every(w => code.toLowerCase().includes(w)) && !found.some(x => x.file === f) && found.push({id: p.id, file: f, title: `${f}:${n}`, text: `${p.name}: ${excerpt(code.trim().slice(0, 2000), words)}`}) >= 8) break; }
    return found;
  },
  async findDocs(words, hit) {
    const out = []; for (const d of (await this.docList()).slice(0, 60)) { if (hit(d.name)) { out.push({id: d.name, title: d.name}); continue; } if (/\.pdf$/i.test(d.name) || d.size > 2e6) continue; const text = await readFile(path.join(this.docHome(), d.name), 'utf8').catch(() => ''); if (hit(text)) out.push({id: d.name, title: d.name, text: excerpt(text, words)}); }
    return out;
  },

  // ---- Nach Wichtigkeit
  ranked() {
    const d = this.now(), today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, open = this.state.tasks.filter(t => t.status === 'wartet'), list = open.map(t => ({id: t.id, title: t.title, project: t.project, first: t.waitsFor ?? t.after ?? null, at: this.sortKey(t), ...weight(t, this.state.tasks, today)})).sort((a, b) => b.n - a.n || a.at - b.at), done = [];
    // Ein Auftrag kommt nie vor den, auf den er wartet.
    const put = (x, deep = 0) => { if (done.includes(x)) return; const before = deep < 50 && list.find(y => y.id === x.first); if (before) put(before, deep + 1); if (!done.includes(x)) done.push(x); }; for (const x of list) put(x);
    return done.map(({id, title, project, why, waits}) => ({id, title, project, why, waits}));
  },

  // ---- Ausprobieren
  /** Startet die geänderte App aus der Kopie des Auftrags. Dein Projekt und die laufende App bleiben, wie sie sind. */
  async tryOut(id) {
    const task = this.task(id), project = this.project(task.project), all = this.tries ??= new Map(); if (all.has(id)) return this.trying_(all.get(id)); if (task.status !== 'freigabe' || !task.worktree || !task.commit) throw new Error('Ausprobieren geht, sobald der Auftrag auf deine Freigabe wartet'); if (!this.may(task, 'run')) throw new Error('Dieses Projekt darf nichts ausführen. Das änderst du unter Projekte');
    if (all.size >= 3) throw new Error('Es laufen schon drei Proben. Bitte zuerst eine beenden'); const ctrl = new AbortController(), entry = {id, ctrl, url: null, until: this.now().getTime() + TRY}; all.set(id, entry);
    try { entry.site = await this.openSite(task, project, ctrl.signal); if (ctrl.signal.aborted) throw new Error('Gestoppt'); entry.url = entry.site.url; } catch (error) { all.delete(id); throw error; }
    entry.timer = setTimeout(() => this.tryEnd(id), TRY); entry.timer.unref?.(); this.log('info', 'App läuft zum Ausprobieren', task); return this.trying_(entry);
  },
  trying_: x => ({url: x.url, until: x.until}),
  async tryEnd(id) {
    const x = this.tries?.get(id); if (!x) return; this.tries.delete(id); clearTimeout(x.timer); x.ctrl.abort(); await x.site?.stop(); const task = this.state.tasks.find(t => t.id === id);
    // Was die App beim Laufen geschrieben hat, gehört nicht zur Änderung.
    if (task?.worktree && task.status === 'freigabe') await repo.cleanup(task.worktree).catch(() => {});
  },
  tryClock() { for (const id of this.tries?.keys() ?? []) if (this.state.tasks.find(t => t.id === id)?.status !== 'freigabe') this.tryEnd(id); },
};
