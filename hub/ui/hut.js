/** Sicherheit im Fenster: die Spur einer KI, verdächtige Dateien, private Angaben und deine E-Mail. */
const many = (n, a, b) => `${n} ${n === 1 ? a : b}`;
export const isMail = s => s.kind === 'Deine private E-Mail-Adresse';

/** Vor dem Hochladen gefunden: ein Schlüssel oder deine Adresse. Beides braucht einen anderen Rat. */
export function secretBox(h, list) {
  const mail = list.filter(isMail), keys = list.filter(s => !isMail(s)), lines = l => h('ul', {}, l.slice(0, 8).map(s => h('li', {}, `${s.kind} in ${s.file}${s.line ? `, Zeile ${s.line}` : ''}`)));
  return [keys.length > 0 && h('section', {className: 'warnbox'}, h('h2', {}, 'Vermutlich steht hier ein Schlüssel oder Passwort'), lines(keys), h('p', {}, 'Lass ihn entfernen und mach ihn danach beim Anbieter ungültig. Er steckt sonst im Verlauf auf GitHub.')),
    mail.length > 0 && h('section', {className: 'warnbox'}, h('h2', {}, 'Deine private E-Mail würde öffentlich'), lines(mail), h('p', {}, mail.some(s => s.file === 'Commits') ? 'GitHub gibt dir eine versteckte Adresse. Dafür muss das GitHub-Programm (gh) angemeldet sein, und ältere Commits musst du zuerst selbst hochladen oder ändern.' : 'Wer das Projekt sehen kann, sieht auch die Adresse. Lass sie entfernen, wenn sie dort nicht hingehört.'))].filter(Boolean);
}
export const secretAsk = list => list.every(isMail) ? 'Deine private E-Mail-Adresse wird mit hochgeladen. Wer das Projekt sehen kann, sieht sie auch. Wirklich hochladen?' : 'In den Änderungen steht vermutlich ein Schlüssel oder Passwort. Nach dem Hochladen muss man ihn als bekannt ansehen. Wirklich hochladen?';

export function createHut({h, api, act, toast, now}) {
  const names = list => h('ul', {className: 'plain paths'}, list.map(f => h('li', {'data-original': ''}, f)));
  const fold = (title, list, bad) => list.length > 0 && h('details', {className: 'did', 'data-bad': bad ? '' : null}, h('summary', {}, title), names(list));
  /** Was die KI gelesen, geändert und aufgerufen hat, auf einen Blick. */
  function trail(t) {
    const body = h('div', {className: 'stack'}), box = h('details', {className: 'trail', 'data-k': 'spur'}, h('summary', {}, 'Was die KI angefasst hat'), body); let seen = '';
    const load = async () => {
      if (!seen) body.replaceChildren(h('p', {className: 'hint'}, 'Wird geladen')); let d; try { d = await api('GET', `tasks/${t.id}/spur`); } catch (e) { return body.replaceChildren(h('p', {className: 'problem'}, e.message)); } const key = JSON.stringify(d); if (key === seen) return; seen = key;
      const veiled = Object.entries(d.veiled), odd = d.engines.flatMap(e => [...e.touchy, ...e.outside]);
      body.replaceChildren(...[
        !d.engines.length && h('p', {className: 'hint'}, 'Noch hat keine KI etwas angefasst.'),
        odd.length > 0 && h('div', {className: 'warnbox'}, h('h3', {}, 'Schau hier genauer hin'), h('p', {}, 'Diese Dateien liegen ausserhalb des Projekts oder enthalten oft Schlüssel:'), names([...new Set(odd)])),
        ...d.engines.map(e => h('section', {className: 'stack'}, h('h3', {}, e.engine), h('p', {className: 'hint'}, e.online ? 'Was sie liest, geht an den Anbieter im Internet.' : 'Läuft auf deinem Rechner, nichts geht ins Internet.'),
          fold(many(e.read.length, 'Datei gelesen', 'Dateien gelesen'), e.read), fold(many(e.wrote.length, 'Datei geändert', 'Dateien geändert'), e.wrote), e.seek > 0 && h('p', {}, many(e.seek, 'Suche im Projekt', 'Suchen im Projekt')),
          fold(many(e.web.length, 'Suche im Internet', 'Suchen im Internet'), e.web), fold(many(e.net.length, 'Befehl mit einer Adresse im Internet', 'Befehle mit einer Adresse im Internet'), e.net, true), fold(many(e.commands.length, 'Befehl ausgeführt', 'Befehle ausgeführt'), e.commands), fold(many(e.apps.length, 'App benutzt', 'Apps benutzt'), e.apps), fold('Andere Werkzeuge', e.other))),
        fold(`Am Ende geändert: ${many(d.changed.length, 'Datei', 'Dateien')}`, d.changed), d.tests && h('p', {}, 'Tests hat RED Loop selbst ausgeführt: ', h('code', {}, d.tests)),
        veiled.length > 0 && h('p', {}, `Vor dem Senden geschwärzt: ${veiled.map(([k, n]) => `${n} × ${k}`).join(', ')}`),
        h('p', {className: 'hint'}, d.engines.some(e => e.commands.length) ? 'Codex liest auch über Befehle. Solche Dateien stehen bei den Befehlen.' : 'Aufgeschrieben ist, was die KI selbst gemeldet hat.')].filter(Boolean));
    };
    box.ontoggle = () => box.open && load(); return box;
  }
  function tricks(t) {
    if (!t.tricks?.length) return null; return h('section', {className: 'warnbox'}, h('h2', {}, 'Eine Datei will der KI Befehle geben'), h('p', {}, 'Die KI ist gewarnt und soll nichts davon befolgen. Schau selbst hinein, bevor du freigibst.'), h('ul', {className: 'plain finds'}, t.tricks.map(x => h('li', {}, h('strong', {'data-original': ''}, x.file), h('span', {}, x.why.join(' und ')), !now().boot.guest && h('button', {type: 'button', 'aria-label': `${x.file} ist harmlos`, onclick: act(async () => { await api('POST', `tasks/${t.id}/harmlos`, {file: x.file}); toast('Gemerkt, solange sich die Datei nicht ändert'); })}, 'Ist harmlos')))));
  }
  /** Einstellungen: was vor dem Senden und Hochladen geschützt wird. */
  function privacy(root) {
    const s = now().boot.settings, words = h('textarea', {name: 'words', rows: 3, maxLength: 4000, placeholder: 'Eine Zeile pro Name', value: (s.maskWords ?? []).join('\n')}), save = body => act(async () => { Object.assign(s, await api('PUT', 'settings', body())); toast('Gespeichert'); });
    const tick = (key, title, note) => { const box = h('input', {type: 'checkbox', checked: s[key] !== false}); box.onchange = save(() => ({[key]: box.checked})); return h('label', {className: 'check'}, box, h('span', {}, h('strong', {}, title), h('small', {}, note))); };
    root.replaceChildren(h('div', {className: 'head'}, h('div', {}, h('h2', {}, 'Private Angaben'), h('p', {className: 'hint'}, 'Gilt für alle KIs im Internet. KIs auf deinem Rechner bekommen alles.'))), tick('mask', 'Vor dem Senden schwärzen', 'E-Mails, Telefonnummern, IBAN und AHV-Nummern in deinen Texten. In der fertigen Arbeit stehen die echten Angaben. Dateien, die eine KI selbst im Projekt öffnet, sieht sie ungeschwärzt.'),
      h('form', {className: 'stack', onsubmit: save(() => ({maskWords: words.value.split('\n').map(w => w.trim()).filter(Boolean)}))}, h('label', {}, 'Diese Namen auch schwärzen', words), h('div', {className: 'row'}, h('button', {}, 'Namen speichern'))),
      tick('guardMail', 'Meine E-Mail nie hochladen', 'Commits bekommen vor dem Hochladen auf GitHub deine versteckte Adresse. Steht deine E-Mail in einer Datei, hält RED Loop an und fragt.'));
  }
  return {trail, tricks, privacy};
}
