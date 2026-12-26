import {spawn} from 'node:child_process';
import {isWin, killTree, launch} from './windows.mjs';

const running = new Set();
export const killAll = () => { for (const child of running) killTree(child, 'SIGKILL', true); };

/** Startet ein Programm in eigener Prozessgruppe, damit Stopp auch Unterprozesse trifft. Wirft nie. */
export function run(command, args, {cwd, env = process.env, input, signal, timeout = 60_000, onLine, maxOutput = 2_000_000} = {}) {
  return new Promise(resolve => {
    let out = '', rest = '', reason = null, timer, hard;
    let child; const start = launch(command, args, env);
    if (!start) return resolve({code: -1, out: '', reason: 'start', error: `${command} ist nicht installiert`});
    try { child = spawn(start.command, start.args, {cwd, env, ...start.options, stdio: ['pipe', 'pipe', 'pipe']}); }
    catch (error) { return resolve({code: -1, out: '', reason: 'start', error: error.message}); }
    running.add(child);
    const stop = why => { reason ??= why; killTree(child, 'SIGTERM'); hard ??= setTimeout(() => { killTree(child, 'SIGKILL'); if (isWin) { child.stdout.destroy(); child.stderr.destroy(); } }, 4000); };
    const abort = () => stop('stopped');
    const finish = result => {
      clearTimeout(timer); clearTimeout(hard); signal?.removeEventListener('abort', abort);
      if (reason && !isWin) killTree(child, 'SIGKILL');
      running.delete(child);
      if (rest) onLine?.(rest);
      resolve(result);
    };
    child.once('error', error => finish({code: -1, out, reason: 'start', error: error.message}));
    child.once('close', code => finish({code: code ?? -1, out, reason}));
    const take = chunk => {
      out = (out + chunk).slice(-maxOutput);
      if (!onLine) return;
      const lines = (rest + chunk).split('\n'); rest = lines.pop();
      for (const line of lines) if (line.trim()) onLine(line);
    };
    child.stdout.setEncoding('utf8').on('data', take);
    child.stderr.setEncoding('utf8').on('data', take);
    child.stdin.on('error', () => {});
    child.stdin.end(input ?? '');
    timer = setTimeout(() => stop('timeout'), timeout);
    if (signal?.aborted) abort(); else signal?.addEventListener('abort', abort, {once: true});
  });
}
