import {mkdir, rm, writeFile} from 'node:fs/promises';
import {homedir, totalmem} from 'node:os';
import path from 'node:path';
import {run} from './exec.mjs';
import {canSandbox, profile} from './sandbox.mjs';
import {isWin} from './windows.mjs';
import {winBox} from './winbox.mjs';

/** Kleine Prüfungen wie im Alltag der lokalen KI. Jede wird wirklich ausgeführt, nicht nur gelesen. */
const EXAMS = [
  {name: 'Funktion schreiben', ask: 'Schreibe in JavaScript die Funktion `runde(betrag)`. Sie rundet einen Betrag auf 5 Rappen, also 1.02 auf 1 und 1.03 auf 1.05. Ist der Betrag keine endliche Zahl, wirft sie einen TypeError.', check: `const g=(a,b)=>Math.abs(a-b)<1e-9;if(!g(runde(1.02),1)||!g(runde(1.03),1.05)||!g(runde(0),0)||!g(runde(12.38),12.4))throw 1;for(const x of [NaN,'x',Infinity]){let ok=false;try{runde(x)}catch(e){ok=e instanceof TypeError}if(!ok)throw 2}`},
  {name: 'Fehler finden', ask: 'Diese JavaScript-Funktion soll die Seiten für eine Liste liefern, hat aber Fehler. Gib die ganze richtige Funktion zurück. Seite 1 ist die erste.\n\nfunction seite(liste, nr, gross) {\n  const start = nr * gross;\n  return liste.slice(start, start + gross - 1);\n}', check: `const l=[1,2,3,4,5];if(JSON.stringify([seite(l,1,2),seite(l,2,2),seite(l,3,2)])!=='[[1,2],[3,4],[5]]')throw 1`},
  {name: 'Genau zuhören', ask: 'Schreibe in JavaScript die Funktion `gruppen(liste, feld)`. Sie gibt eine Map zurück: Schlüssel ist der Wert von `feld`, Wert die Liste der Einträge in ursprünglicher Reihenfolge. Fehlt das Feld, gehört der Eintrag zum Schlüssel "ohne". Die übergebene Liste darf sich nicht ändern.', check: `const l=[{a:1,n:1},{n:2},{a:1,n:3},{a:0,n:4}],c=JSON.stringify(l),m=gruppen(l,'a');if(!(m instanceof Map)||m.get(1).length!==2||m.get(1)[1].n!==3||m.get('ohne')?.[0]?.n!==2||m.get(0)?.[0]?.n!==4||JSON.stringify(l)!==c)throw 1`},
];
const codeOf = text => { const clean = text.replace(/<think>[\s\S]*?<\/think>/g, ''), m = [...clean.matchAll(/```(?:\w+)?\n([\s\S]*?)```/g)].map(x => x[1]); return (m.join('\n') || clean).replace(/^export (default )?/gm, ''); };
/** Fremder Code läuft in einem eigenen Prozess ohne Zugriff auf Dateien und Programme und höchstens fünf Sekunden. */
export async function examine(answer, check) { const code = codeOf(answer); if (code.length > 20_000 || /\b(fetch|WebSocket|import|require)\b/.test(code)) return false; return (await run(process.execPath, ['--permission', '--input-type=commonjs', '-e', `${code}\n;(()=>{${check}})();`], {env: {}, timeout: 5000})).code === 0; }
export function suggest(bytes = totalmem()) { const gb = bytes / 2 ** 30; return gb < 12 ? {model: 'qwen2.5-coder:3b', size: '2 GB'} : gb < 23 ? {model: 'qwen2.5-coder:7b', size: '5 GB'} : gb < 31 ? {model: 'qwen2.5-coder:14b', size: '9 GB'} : {model: 'qwen3-coder:30b', size: '19 GB'}; }

export const bench = {
  benchView() { const tip = suggest(); return {...(this.benched ?? {running: false, results: []}), models: this.engines.ollama.models ?? [], chosen: this.config.ollamaModel, tip: {...tip, there: (this.engines.ollama.models ?? []).includes(tip.model)}, ram: Math.round(totalmem() / 2 ** 30)}; },
  /** Vergleicht die geladenen Modelle. Andere Arbeit der lokalen KI wartet solange. */
  startBench() {
    if (this.benched?.running) throw new Error('Der Vergleich läuft schon'); const models = (this.engines.ollama.models ?? []).filter(m => !/embed|bge|minilm/i.test(m)).slice(0, 8); if (!models.length) throw new Error('Ollama läuft nicht oder hat kein Modell'); if ([...this.running.values()].some(r => r.engine === 'ollama' || r.task.kind === 'local')) throw new Error('Ollama arbeitet gerade. Bitte warten, bis der Auftrag fertig ist');
    const stop = new AbortController(), state = this.benched = {running: true, now: '', done: 0, total: models.length * EXAMS.length, results: []}; this.benchStop = () => stop.abort(); this.roaming?.abort.abort();
    this.benchDone = (async () => {
      for (const model of models) { const r = {model, right: 0, of: EXAMS.length, ms: 0, exams: []}; state.results.push(r);
        for (const exam of EXAMS) { if (stop.signal.aborted) return; state.now = `${model}, ${exam.name}`; this.emit('change'); const t = Date.now(), a = await this.runEngine('ollama', {config: {...this.config, ollamaModel: model}, prompt: `${exam.ask}\n\nAntworte nur mit dem Code zwischen \`\`\` und \`\`\`.`, cwd: this.store.home, signal: AbortSignal.any([stop.signal, AbortSignal.timeout(5 * 60_000)]), onActivity() {}}); if (stop.signal.aborted) return; const ok = a.ok && await examine(a.text, exam.check); r.ms += Date.now() - t; r.right += ok ? 1 : 0; r.exams.push({name: exam.name, ok}); state.done++; }
      }
      const best = [...state.results].sort((a, b) => b.right - a.right || a.ms - b.ms)[0]; state.best = best?.right ? best.model : null; this.log('done', state.best ? `Modell-Vergleich: ${state.best} ist am besten` : 'Modell-Vergleich: Kein Modell hat eine Aufgabe geschafft');
    })().catch(error => { state.error = error.message; }).finally(() => { state.running = false; state.now = ''; this.emit('change'); });
  },
  async pickModel(model) { if (!(this.engines.ollama.models ?? []).includes(model)) throw new Error('Dieses Modell ist nicht geladen'); this.config.ollamaModel = model; await this.store.saveConfig(); await this.refreshEngines(); },

  /** Probiert die Sandbox wirklich aus: Darf sie, was sie muss, und nichts, was sie nicht soll? */
  async testSandbox(exec = run, able = canSandbox()) {
    if (!able) throw new Error('Die Sandbox gibt es nur auf Mac und Windows'); const folder = path.join(this.store.home, 'worktrees', 'probe'), outside = path.join(homedir(), `red-loop-probe-${process.pid}`); await mkdir(folder, {recursive: true}); const secret = path.join(this.store.home, 'probe-geheim'); await writeFile(secret, 'x', {mode: 0o600});
    const env = {...process.env, PROBE_OUT: outside, PROBE_SECRET: secret}, inside = async (command, closed = false) => { if (!isWin) return mac(command, closed); const box = await winBox({command, cwd: folder, hubHome: this.store.home, env}); return exec(box.file, box.args, {cwd: folder, timeout: 90_000, env: box.env}); }, mac = (command, closed) => exec('/usr/bin/sandbox-exec', ['-p', profile({closed, worktree: folder, hubHome: this.store.home}), '/bin/sh', '-c', command], {cwd: folder, timeout: 20_000, env}), list = [];
    try {
      const add = async (name, command, want, closed) => { const r = await inside(command, closed); list.push({name, ok: r.reason === null && (r.code === 0) === want}); };
      await add('Im Projekt schreiben geht', 'echo x > probe.txt && cat probe.txt', true); await add('Node startet', `"${process.execPath}" -e 1`, true); await add('Ausserhalb schreiben ist gesperrt', 'echo x > "$PROBE_OUT"', false); await add('Deine Schlüssel sind unlesbar', 'cat "$PROBE_SECRET"', false); if (!isWin) await add('Internet ist gesperrt, wenn du es willst', '/usr/bin/nc -z -G 3 1.1.1.1 443', false, true);
    } finally { await Promise.all([rm(folder, {recursive: true, force: true}), rm(outside, {force: true}), rm(secret, {force: true})]); }
    const ok = list.every(x => x.ok); if (ok && !this.config.sandbox) { this.config.sandbox = true; await this.store.saveConfig(); } if (!ok && this.config.sandbox) this.log('warn', 'Die Sandbox hat den Selbsttest nicht bestanden'); await this.protocol(ok ? 'Sandbox geprüft und eingeschaltet' : 'Sandbox geprüft, Test nicht bestanden'); return {ok, list, on: this.config.sandbox};
  },
};
