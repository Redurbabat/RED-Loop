import {spawn} from 'node:child_process';
import {realpathSync} from 'node:fs';
import path from 'node:path';
import {isWin, killTree, launch} from './windows.mjs';

const running = new Set();
export const killAll = () => { for (const child of running) killTree(child, 'SIGKILL', true); };

/** 0xC0000142: Windows konnte das Programm unter Last gar nicht erst starten, es hat noch nichts getan. */
export const neverRan = result => result.code === 0xC0000142 && !result.out && !result.reason;
/** Wie `once`, startet aber ein Programm nochmals, das Windows schon beim Start abgebrochen hat. */
export async function run(command, args, options = {}, start = once) {
  for (let n = 1; ; n++) {
    const result = await start(command, args, options); if (n === 3 || !neverRan(result) || options.signal?.aborted) return result;
    await new Promise(done => setTimeout(done, 200 * n));
  }
}

/** Git sucht sein Repo sonst in allen Ordnern darüber. Ist etwa der ganze Benutzerordner ein Repo, landete Arbeit im falschen. */
export function gitWall(cwd, env) {
  if (!cwd) return env; let real = path.resolve(cwd); try { real = realpathSync.native(real); } catch { /* Den Ordner gibt es nicht, das meldet der Start selbst. */ }
  return {...env, GIT_CEILING_DIRECTORIES: [path.dirname(real).replaceAll('\\', '/'), env.GIT_CEILING_DIRECTORIES].filter(Boolean).join(path.delimiter)};
}

/** Startet ein Programm in eigener Prozessgruppe, damit Stopp auch Unterprozesse trifft. Wirft nie. */
function once(command, args, {cwd, env = process.env, input, signal, timeout = 60_000, idle = 0, onLine, onInput, maxOutput = 2_000_000} = {}) {
  return new Promise(resolve => {
    let out = '', rest = '', reason = null, timer, hard, still;
    let child; env = gitWall(cwd, env); const start = launch(command, args, env);
    if (!start) return resolve({code: -1, out: '', reason: 'start', error: `${command} ist nicht installiert`});
    try { child = spawn(start.command, start.args, {cwd, env, ...start.options, stdio: ['pipe', 'pipe', 'pipe']}); }
    catch (error) { return resolve({code: -1, out: '', reason: 'start', error: error.message}); }
    running.add(child);
    const stop = why => { reason ??= why; killTree(child, 'SIGTERM'); hard ??= setTimeout(() => { killTree(child, 'SIGKILL'); if (isWin) { child.stdout.destroy(); child.stderr.destroy(); } }, 4000); };
    const abort = () => stop('stopped');
    const finish = result => {
      clearTimeout(timer); clearTimeout(hard); clearTimeout(still); signal?.removeEventListener('abort', abort);
      if (reason && !isWin) killTree(child, 'SIGKILL');
      running.delete(child);
      if (rest) onLine?.(rest);
      resolve(result);
    };
    child.once('error', error => finish({code: -1, out, reason: 'start', error: error.message}));
    child.once('close', code => finish({code: code ?? -1, out, reason}));
    // Kommt lange gar nichts mehr, hängt das Programm. Jedes Lebenszeichen stellt die Uhr zurück.
    const alive = () => { if (!idle) return; clearTimeout(still); still = setTimeout(() => stop('idle'), idle); }; alive();
    const take = chunk => {
      alive();
      out = (out + chunk).slice(-maxOutput);
      if (!onLine) return;
      const lines = (rest + chunk).split('\n'); rest = lines.pop();
      for (const line of lines) if (line.trim()) onLine(line);
    };
    child.stdout.setEncoding('utf8').on('data', take);
    child.stderr.setEncoding('utf8').on('data', take);
    child.stdin.on('error', () => {});
    if (onInput) onInput(text => { if (child.stdin.writable) child.stdin.write(text); }); else child.stdin.end(input ?? '');
    timer = setTimeout(() => stop('timeout'), timeout);
    if (signal?.aborted) abort(); else signal?.addEventListener('abort', abort, {once: true});
  });
}
