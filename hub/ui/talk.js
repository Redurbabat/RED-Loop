/** Frei sprechen: zuhören, abschicken, vorlesen, wieder zuhören. Zuhören und Vorlesen macht der Browser. */
export function createTalk(button, {api, now, toast, chosen}) {
  const Speech = globalThis.SpeechRecognition ?? globalThis.webkitSpeechRecognition, voice = globalThis.speechSynthesis; let on = false, ear = null, waiting = null, wish = null, quiet = 0;
  button.hidden = !Speech || !voice; if (button.hidden) return {can: false, heard() {}};
  const clean = text => text.replace(/```[\s\S]*?```/g, ' Code steht im Chat. ').replace(/https?:\/\/\S+/g, 'Link').replace(/[*`#_>|]/g, '').replace(/\n+/g, '. ').slice(0, 900);
  /** Liest vor und hört danach wieder zu. Beim Vorlesen ist das Mikrofon aus, sonst hört RED Loop sich selbst. */
  const say = text => { if (!on) return; const u = new SpeechSynthesisUtterance(clean(text)); u.lang = 'de-DE'; let over = false; const next = () => { if (!over) { over = true; listen(); } }; u.onend = u.onerror = next; voice.cancel(); voice.speak(u); };
  function listen() {
    if (!on || ear) return; const me = ear = new Speech(); me.lang = 'de-CH'; me.interimResults = false; me.continuous = false; let got = '', bad = null; button.dataset.s = 'hoert';
    me.onresult = e => { got = [...e.results].map(r => r[0].transcript).join(' ').trim(); }; me.onerror = e => { bad = e.error; };
    me.onend = () => { ear = null; delete button.dataset.s; if (!on) return; if (bad && !['no-speech', 'aborted'].includes(bad)) { stop(); return toast(bad === 'not-allowed' ? 'Das Mikrofon ist gesperrt. Bitte im Browser erlauben' : 'Das Zuhören geht in diesem Browser gerade nicht'); } if (got) { quiet = 0; take(got); } else if (++quiet < 4) setTimeout(listen, 300); else { stop(); toast('Gespräch beendet, weil es still war'); } };
    try { me.start(); } catch { ear = null; stop(); }
  }
  async function take(text) {
    try {
      if (/^(stopp?|ende|tschüss|danke,? das wars?|gespräch beenden)[.!]?$/i.test(text)) { stop(); return toast('Gespräch beendet'); }
      if (wish) { const w = wish; wish = null; if (/^(ja|genau|mach|okay|ok|los|gerne|bitte)\b/i.test(text)) { await api('POST', 'tasks', w); return say('Gut, der Auftrag läuft an.'); } return say('Gut, ich lasse es.'); }
      const order = text.match(/^(?:neuer )?auftrag[:,]?\s+(.{4,})/i); if (order) { const project = chosen(), p = now().state.projects.find(x => x.id === project); if (!p) return say('Bitte wähle zuerst ein Projekt.'); wish = {project, kind: 'build', text: order[1][0].toUpperCase() + order[1].slice(1)}; return say(`Für ${p.name}: ${order[1]}. Soll ich das starten?`); }
      waiting = now().state.chat.at(-1)?.at ?? 0; await api('POST', 'chat', {text, project: chosen() || undefined});
    } catch (error) { waiting = null; say(`Das ging nicht. ${error.message}`); }
  }
  function stop() { on = false; wish = waiting = null; quiet = 0; button.setAttribute('aria-pressed', 'false'); button.setAttribute('aria-label', 'Gespräch führen'); button.title = 'Gespräch führen'; ear?.abort(); voice.cancel(); }
  button.onclick = () => { if (on) return stop(); on = true; button.setAttribute('aria-pressed', 'true'); button.setAttribute('aria-label', 'Gespräch beenden'); button.title = 'Gespräch beenden'; say('Ich höre.'); };
  return {can: true, /** Neue Antwort im Chat? */ heard() { if (waiting === null || !on) return; const {chat, thinking} = now().state, last = chat.at(-1); if (!thinking && last?.who === 'ai' && last.at > waiting) { waiting = null; say(last.text); } }};
}
