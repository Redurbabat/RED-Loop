/** Alltag: Hilfe zu jeder Seite, Erinnerungen und der Selbsttest. */
import {demo} from './demo.js';
import {state} from './falten.js';
const SHOW = {uebersicht: 'auftrag', auftraege: 'freigabe', zusammen: 'agent', whiteboard: 'tafel', projekte: 'projekt', auswertung: 'zahlen', agenten: 'agent', verbindungen: 'suchen', einstellungen: 'suchen'};
const HELP = {
  uebersicht: ['Übersicht', 'Hier gibst du Aufträge und siehst, was gerade läuft.', [['Frage oder Auftrag', '«Frage» antwortet nur. «Auftrag» baut etwas, und du gibst es am Schluss frei.'], ['Wartet auf dich', 'Links oben steht, was dein Ja, eine Antwort oder einen Blick braucht.'], ['Dauerlauf', 'Arbeitet bis zu deiner Uhrzeit selbst weiter. Du findest ihn über die Suche mit «Dauerlauf».']]],
  auftraege: ['Aufträge', 'Alles, was war und kommt, an einem Ort.', [['Heute', 'Was jetzt sinnvoll ist, Zeitleiste, Ergebnisse und Erinnerungen.'], ['Gespräche und Bilder', 'Was die Agenten gesagt und gesehen haben. Im Gespräch kannst du antworten.'], ['Suchen', 'Das Feld oben durchsucht Titel, Berichte und Gespräche.']]],
  zusammen: ['Zusammen', 'Claude und ChatGPT schreiben sich direkt und teilen die Arbeit.', [['Chats wählen', 'Nimm von beiden einen früheren Chat oder beginne neu. Geredet wird in einer Kopie.'], ['Einig oder nicht', 'Sind sie einig, legen sie los. Sind sie uneinig, entscheidest du.'], ['Ins Original', 'Am Schluss bringt ein Klick alles in dein Projekt und in deine Chats.']]],
  whiteboard: ['Whiteboard', 'Hier baust du Abläufe aus Karten: Eine KI arbeitet mit dem Ergebnis der anderen weiter.', [['Karte einfügen', 'Wähle in der Leiste «KI» und schreib den Auftrag hinein. Dazu kommt ein Ordner.'], ['Verbinden', 'Zieh vom Punkt am rechten Rand einer Karte zur nächsten.'], ['Starten', '«Alles starten» lässt den Ablauf laufen. «Vorlagen» gibt dir fertige.']]],
  projekte: ['Projekte', 'Jeder Ordner mit Code, an dem RED Loop arbeiten darf.', [['Hinzufügen', 'Trag den Ordner auf diesem Rechner ein oder lass Projekte suchen.'], ['Testbefehl', 'Mit einem Testbefehl prüft RED Loop jede Änderung selbst.'], ['Rechte', 'Pro Projekt legst du fest, was KIs dort dürfen.']]],
  auswertung: ['Dashboard', 'Zahlen zu Arbeit, Kontingent und Zustand.', [['Zeitraum', 'Oben wählst du Tage und Projekt.'], ['Kontingent', 'Zeigt, wie viel deine KIs noch frei haben.'], ['Anpassen', 'Damit ordnest du die Felder oder blendest sie aus.']]],
  agenten: ['Agenten', 'Welche KI welche Aufgabe übernimmt.', [['Konten', 'Hier meldest du Claude, Codex und Gemini an.'], ['KI wählen', 'Pro Agent wählst du eine feste KI oder «Automatisch».'], ['Lokale KI', 'Läuft auf diesem Rechner und braucht kein Kontingent.']]],
  verbindungen: ['Verbindungen', 'Was RED Loop ausserhalb erreicht.', [['GitHub', 'Repos holen und freigegebene Arbeit hochladen.'], ['Apps', 'Andere Programme, die deine KIs benutzen dürfen.'], ['Skills', 'Anleitungen, nach denen die KIs arbeiten.']]],
  einstellungen: ['Einstellungen', 'Alles, was für ganz RED Loop gilt.', [['Einrichtungs-Check', '«Alles prüfen» zeigt, was noch fehlt, und wie du es behebst.'], ['Von unterwegs', 'Öffnet RED Loop auf deinem Handy, auch ausser Haus.'], ['Ruhezeit', 'In dieser Zeit kommen keine Meldungen. Danach kommen sie gesammelt.']]],
};
/** Schätzt aus dem Text, ob ein Auftrag zu gross, zu ungenau oder klein ist. Im Zweifel sagt es nichts. */
export function weigh(text, kind) {
  text = String(text).trim(); if (!text || !['build', 'design'].includes(kind)) return null; const words = text.split(/\s+/).length, points = text.split('\n').filter(l => /^\s*([-*•]|\d+[.)])\s+\S/.test(l)).length;
  if (points >= 5 || text.length > 1800 || /(^|\s)(von grund auf|komplett neu|alles neu|(die )?ganze app|ganzen app|jede seite|alle seiten)(?=[\s.,!?]|$)/i.test(text)) return 'gross';
  if (words <= 3 || (words <= 7 && /(besser|schöner|cooler|moderner|optimier|professionell)/i.test(text))) return 'ungenau';
  return words <= 16 && !text.includes('\n') && !/(^|\s)(bau|baue|erstell|entwickl|neue[rsn]?)/i.test(text) && /(tippfehler|beschriftung|umbenenn|farbe|abstand|titel|überschrift|text (von|auf|im)|button-?text)/i.test(text) ? 'klein' : null;
}
export function createEveryday({h, api, act, toast, confirmed}, {help, test, real, startTour, stopAll}) {
  function openHelp() {
    const view = location.hash.slice(1).split('=')[0], [title, what, points] = HELP[view] ?? HELP.uebersicht, go = fn => () => { help.close(); fn(); };
    help.replaceChildren(h('div', {className: 'head'}, h('h1', {id: 'help-title'}, title), h('button', {type: 'button', onclick: () => help.close()}, 'Schliessen')), h('div', {className: 'stack'}, h('p', {}, what), demo(h, SHOW[view] ?? SHOW.uebersicht), h('dl', {className: 'help-list'}, points.flatMap(([a, b]) => [h('dt', {}, a), h('dd', {}, b)])), h('div', {className: 'row'}, h('button', {onclick: go(startTour)}, 'Rundgang starten'), h('button', {onclick: go(act(async () => { if (await confirmed('Alle laufenden Aufträge sofort anhalten?', 'Anhalten')) await stopAll(); }))}, 'Not-Stopp')))); help.showModal();
  }
  /** Erinnerungen unter «Heute». Nach jeder Änderung lädt die Seite neu. */
  const local = t => { const d = new Date(t); return new Date(t - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); }, EVERY = {'': 'Einmal', tag: 'Jeden Tag', woche: 'Jede Woche'};
  function reminders(list, again) {
    const next = new Date(); next.setHours(next.getHours() + 1, 0, 0, 0);
    return h('section', {className: 'stack reminders'}, h('h2', {}, 'Erinnerungen'), list.length > 0 && h('ul', {className: 'plain'}, list.map(r => h('li', {}, h('div', {}, h('strong', {}, r.text), h('p', {className: 'hint'}, `${new Date(r.at).toLocaleString('de-CH', {weekday: 'short', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit'})}${r.every ? `, ${{tag: 'jeden Tag', woche: 'jede Woche'}[r.every]}` : ''}`)), h('button', {'aria-label': `${r.text} löschen`, onclick: act(async () => { await api('DELETE', `erinnerungen/${r.id}`); await again(); })}, 'Löschen')))),
      h('details', {}, h('summary', {}, 'Neue Erinnerung'), h('form', {className: 'stack', onsubmit: act(async f => { await api('POST', 'erinnerungen', {text: f.text.value, at: new Date(f.at.value).getTime(), every: f.every.value}); toast('Erinnerung gespeichert'); await again(); })}, h('label', {}, 'Woran?', h('input', {name: 'text', required: true, maxLength: 300, autocomplete: 'off'})), h('div', {className: 'pair'}, h('label', {}, 'Wann?', h('input', {name: 'at', type: 'datetime-local', required: true, value: local(next.getTime())})), h('label', {}, 'Wie oft?', h('select', {name: 'every'}, Object.entries(EVERY).map(([v, l]) => h('option', {value: v}, l))))), h('div', {className: 'row'}, h('button', {className: 'primary'}, 'Speichern')))));
  }
  const STATE = {ok: 'ok', rot: 'bad', aus: 'idle'}, WORD = {ok: 'Geht', rot: 'Geht nicht', aus: 'Nicht getestet'};
  /** Probiert alle Verbindungen wirklich aus. Der Bericht zum Kopieren enthält keine Namen, Adressen oder Schlüssel. */
  async function showTrial() {
    const draw = t => {
      const n = s => t.list.filter(x => x.state === s).length, report = () => [`RED Loop, echter Test vom ${new Date(t.at).toLocaleString('de-CH')}`, t.system, ...['rot', 'ok', 'aus'].flatMap(s => t.list.filter(x => x.state === s).map(x => `${WORD[s]}: ${x.label}, ${x.note}`))].join('\n');
      state(real, t.list && n('rot') ? n('rot') === 1 ? '1 geht nicht' : `${n('rot')} gehen nicht` : '', 'bad');
      real.replaceChildren(...[h('div', {className: 'head'}, h('div', {}, h('p', {className: 'hint'}, 'Fragt jede KI kurz, schickt eine Nachricht an Telegram und Handy und schaltet die Lampe. Das braucht ganz wenig Kontingent.')), h('button', {className: 'primary', onclick: act(async () => { toast('Der Test läuft, höchstens zwei Minuten'); const r = await api('POST', 'echttest', {}); draw(r); toast('Test fertig'); })}, 'Jetzt echt testen')),
        t.list && h('p', {className: 'lamp', 'data-t': n('rot') ? 'bad' : 'ok'}, `${n('ok')} gehen, ${n('rot')} gehen nicht, ${n('aus')} nicht getestet`), t.list && h('ul', {className: 'plain self-test'}, ['rot', 'ok', 'aus'].flatMap(s => t.list.filter(x => x.state === s)).map(x => h('li', {}, h('span', {className: 'lamp', 'data-t': STATE[x.state]}, x.label), h('span', {className: 'trial-note'}, h('span', {className: 'hint'}, x.note), x.state !== 'ok' && h('button', {'aria-label': `${x.label} öffnen`, onclick: () => { location.hash = x.view; }}, 'Öffnen'))))),
        t.list && h('div', {className: 'row'}, h('button', {onclick: act(async () => { await navigator.clipboard.writeText(report()); toast('Bericht kopiert'); })}, 'Bericht kopieren'))].filter(Boolean));
    };
    draw(await api('GET', 'echttest'));
  }
  async function showTest() {
    const draw = t => { state(test, !t.list ? '' : t.list.every(x => x.ok) ? 'In Ordnung' : 'Etwas stimmt nicht', t.list?.some(x => !x.ok) ? 'bad' : ''); test.replaceChildren(...[h('div', {className: 'head'}, h('div', {}, h('p', {className: 'hint'}, 'Jede Nacht um 4 Uhr, sonst beim nächsten Start. Stimmt etwas nicht, bekommst du eine Meldung.')), h('button', {onclick: act(async () => { draw(await api('POST', 'selbsttest', {})); toast('Selbsttest fertig'); })}, 'Jetzt testen')),
      t.list && h('p', {className: 'lamp', 'data-t': t.list.every(x => x.ok) ? 'ok' : 'bad'}, `${t.list.every(x => x.ok) ? 'Alles in Ordnung' : 'Etwas stimmt nicht'}, ${new Date(t.at).toLocaleString('de-CH', {day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit'})}`), t.list && h('ul', {className: 'plain self-test'}, t.list.map(x => h('li', {}, h('span', {className: 'lamp', 'data-t': x.ok ? 'ok' : 'bad'}, x.label), h('span', {className: 'hint'}, x.note))))].filter(Boolean)); };
    draw(await api('GET', 'selbsttest'));
    await showTrial();
  }
  return {openHelp, reminders, showTest};
}
