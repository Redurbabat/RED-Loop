/** Geführte Einrichtung und Knöpfe zum Installieren. Beide benutzen dieselbe Prüfliste wie der Einrichtungs-Check. */
export function createSetup(dialog, {h, api, act, toast, addProject, now, confirmed, account}) {
  let poll = 0;
  /** Zeigt den Stand einer Installation und ruft danach `done` auf. */
  async function watch(box, done) {
    clearTimeout(poll); const {job} = await api('GET', 'setup'); if (!box.isConnected) return; if (!job) return done?.();
    box.replaceChildren(...[h('p', {className: 'lamp', 'data-t': job.error ? 'bad' : job.running ? 'work' : 'ok', role: 'status'}, `${job.label}: ${job.error ?? (job.running ? 'Wird installiert' : job.line)}`), job.running && h('p', {className: 'hint one-line'}, job.line), job.note && h('p', {className: 'hint'}, job.note), job.running && h('div', {className: 'row'}, h('button', {type: 'button', onclick: act(async () => { await api('POST', 'setup/stop', {}); })}, 'Abbrechen'))].filter(Boolean));
    if (job.running) poll = setTimeout(() => watch(box, done).catch(() => {}), 1200); else if (!job.error) { await new Promise(r => setTimeout(r, 900)); done?.(); }
  }
  /** Der passende Knopf zu einem Punkt der Liste. `again` lädt die Liste neu. */
  function fixer(x, again) {
    if (x.ok) return null; const box = h('div', {className: 'fixing'});
    if (x.form === 'git') return h('form', {className: 'fixing stack', onsubmit: act(async f => { await api('POST', 'setup/git', {name: f.elements.name.value, mail: f.elements.mail.value}); toast('Gespeichert'); await again(); })}, h('label', {}, 'Dein Name', h('input', {name: 'name', required: true, maxLength: 100, autocomplete: 'name'})), h('label', {}, 'E-Mail', h('input', {name: 'mail', type: 'email', required: true, autocomplete: 'email'})), h('p', {className: 'hint'}, 'Beides steht in jeder gespeicherten Änderung, auch auf GitHub.'), h('div', {className: 'row'}, h('button', {}, 'Speichern')));
    if (x.install) box.append(h('button', {type: 'button', 'aria-label': `${x.label} installieren`, onclick: act(async () => { if (!await confirmed(`${x.label} jetzt auf dem Rechner installieren, auf dem RED Loop läuft?${x.command ? ` Ausgeführt wird: ${x.command}` : ''}`, 'Installieren')) return; await api('POST', 'setup/install', {id: x.install}); await watch(box, again); })}, 'Installieren'));
    else if (x.login) box.append(h('button', {type: 'button', 'aria-label': `Bei ${x.label} anmelden`, onclick: act(async () => { if (x.login.startsWith('claude')) await account().open(x.login); else await api('POST', 'setup/login', {id: x.login}); box.replaceChildren(h('p', {className: 'hint', role: 'status'}, x.login.startsWith('claude') ? 'Melde dich im geöffneten Fenster an.' : 'Ein Fenster hat sich auf dem Rechner geöffnet. Melde dich dort an.'), h('div', {className: 'row'}, h('button', {type: 'button', onclick: act(again)}, 'Ich bin angemeldet'))); })}, 'Anmelden'));
    return box.children.length ? box : null;
  }

  const STEPS = [
    {title: 'Grundlagen', text: 'Diese Programme braucht RED Loop auf jeden Fall.', pick: x => /^(Node\.js|Git|Shell von Git|Git-Name)$/.test(x.label), ready: list => list.every(x => x.ok)},
    {title: 'Deine KIs', text: 'Eine genügt: Claude oder Codex. Mit beiden kontrolliert die eine die andere. Ollama ist gratis und läuft auf deinem Rechner.', pick: x => /^(Claude|Codex|Ollama)/.test(x.label), ready: list => list.some(x => x.ok && !/^Ollama/.test(x.label))},
    {title: 'Dein erstes Projekt', text: 'Ein Ordner mit einem Git-Projekt. RED Loop arbeitet immer in einer Kopie und ändert dort nichts ohne deine Freigabe.', project: true},
    {title: 'Fertig', text: 'Alles bereit. Gib auf der Übersicht deinen ersten Auftrag ein, zum Beispiel: «Schau dir das Projekt an und sag mir, was man verbessern könnte.»', end: true},
  ];
  let at = 0;
  async function draw() {
    const step = STEPS[at], body = h('div', {className: 'stack setup-body'}, h('p', {className: 'hint', role: 'status'}, 'Wird geprüft')), next = h('button', {type: 'button', className: 'primary', onclick: act(async () => { if (step.end) return finish(); at++; await draw(); })}, step.end ? 'Los gehts' : 'Weiter');
    dialog.replaceChildren(h('div', {className: 'setup-head'}, h('p', {className: 'hint'}, `Schritt ${at + 1} von ${STEPS.length}`), h('div', {className: 'setup-bar', 'aria-hidden': 'true'}, STEPS.map((_, i) => h('i', {'data-on': i <= at ? '' : null}))), h('h2', {id: 'setup-title'}, step.title), h('p', {}, step.text)), body, h('footer', {}, !step.end && h('button', {type: 'button', onclick: finish}, 'Später'), at > 0 && h('button', {type: 'button', onclick: act(async () => { at--; await draw(); })}, 'Zurück'), next)); next.focus();
    if (step.pick) {
      const list = (await api('GET', 'check')).list.filter(step.pick), good = step.ready(list); if (!body.isConnected) return;
      body.replaceChildren(h('ul', {className: 'setup-list'}, list.map(x => h('li', {'data-s': x.ok ? 'ok' : 'opt'}, h('div', {}, h('strong', {}, x.label), h('span', {}, x.note), !x.ok && !x.install && !x.login && !x.form && x.fix && h('span', {}, x.fix)), fixer(x, draw)))), h('p', {className: good ? 'lamp' : 'hint', 'data-t': good ? 'ok' : null}, good ? 'Das passt' : at === 0 ? 'Behebe zuerst die offenen Punkte.' : 'Noch keine KI bereit, die Code schreiben kann.'), h('div', {className: 'row'}, h('button', {type: 'button', onclick: act(draw)}, 'Nochmals prüfen')));
      next.textContent = good ? 'Weiter' : 'Trotzdem weiter'; next.classList.toggle('primary', good);
    } else if (step.project) {
      const have = now().state.projects, list = h('ul', {className: 'setup-list'}), add = async path => { const p = await api('POST', 'projects', {path}); addProject(p); toast(`${p.name} ist eingetragen`); at++; await draw(); };
      body.replaceChildren(...[have.length > 0 && h('p', {className: 'lamp', 'data-t': 'ok'}, `Schon eingetragen: ${have.map(p => p.name).join(', ')}`), h('form', {className: 'stack', onsubmit: act(f => add(f.elements.path.value.trim()))}, h('label', {}, 'Ordner', h('input', {name: 'path', required: true, spellcheck: false, autocomplete: 'off', placeholder: now().boot.settings.win ? 'C:\\Users\\name\\Developer\\MeineApp' : '/Users/name/Developer/MeineApp'})), h('div', {className: 'row'}, h('button', {}, 'Hinzufügen'), h('button', {type: 'button', onclick: act(async () => { const {found} = await api('GET', 'repos/find'); list.replaceChildren(...(found.length ? found.map(p => h('li', {}, h('div', {}, h('strong', {}, p.split(/[\\/]/).at(-1)), h('span', {className: 'path'}, p)), h('div', {className: 'fixing'}, h('button', {type: 'button', 'aria-label': `${p} wählen`, onclick: act(() => add(p))}, 'Wählen')))) : [h('li', {className: 'hint'}, 'Keine Git-Projekte in den üblichen Ordnern gefunden.')])); })}, 'Projekte suchen'))), list].filter(Boolean));
      next.textContent = have.length ? 'Weiter' : 'Überspringen'; next.classList.toggle('primary', have.length > 0);
    } else body.replaceChildren(h('ul', {className: 'plain'}, h('li', {}, 'iPhone, Telegram und Red Home richtest du unter Einstellungen und Verbindungen ein.'), h('li', {}, 'Trage beim Projekt einen Testbefehl ein. Dann prüft RED Loop jede Änderung selbst.')));
  }
  function finish() { localStorage.setItem('eingerichtet', '1'); clearTimeout(poll); dialog.close(); if (STEPS[at].end) location.hash = 'uebersicht'; }
  dialog.addEventListener('close', () => { localStorage.setItem('eingerichtet', '1'); clearTimeout(poll); });
  return {fixer, open: act(async () => { at = 0; if (!dialog.open) dialog.showModal(); await draw(); })};
}
