import os from 'node:os';
import {spawn} from 'node:child_process';
import {run} from './exec.mjs';

const totals = () => os.cpus().reduce((sum, {times}) => { for (const [k, v] of Object.entries(times)) { sum.all += v; if (k === 'idle') sum.idle += v; } return sum; }, {all: 0, idle: 0});
let last = totals();
export async function measure() {
  const now = totals(), all = now.all - last.all, idle = now.idle - last.idle; last = now;
  let ram = 100 * (1 - os.freemem() / os.totalmem());
  if (process.platform === 'darwin') {
    // os.freemem() zählt auf dem Mac den Cache als belegt und zeigt fast immer rund 99 %.
    const free = (await run('memory_pressure', ['-Q'])).out.match(/free percentage:\s*(\d+)/)?.[1];
    if (free) ram = 100 - Number(free);
  }
  return {cpu: all ? Math.round(100 * (1 - idle / all)) : 0, ram: Math.round(ram), ramTotal: Math.round(os.totalmem() / 2 ** 30), host: os.hostname(), platform: process.platform};
}

/** Hält den Mac wach, solange gearbeitet wird. Bei geschlossenem Deckel hilft das nicht. */
let awake = null;
export function keepAwake(on) {
  if (process.platform !== 'darwin') return;
  if (on && !awake) { awake = spawn('caffeinate', ['-i', '-w', String(process.pid)], {stdio: 'ignore'}); awake.on('error', () => {}); awake.on('exit', () => { awake = null; }); }
  if (!on && awake) { awake.kill(); awake = null; }
}
