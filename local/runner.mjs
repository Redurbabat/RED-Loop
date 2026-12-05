import {randomUUID} from 'node:crypto';
import {freemem} from 'node:os';

// Provider results cannot approve work. A separate host verifier may attach
// observed commits/tests/progress; raw model output is stored for owner review.
export function makeRunner({automation, provider, execute, verify = async () => null,
  concurrency = 2, timeoutMs = 90000, minFreeMemoryBytes = 512 * 1024 * 1024,
  availableMemory = freemem, intervalMs = 1000, workerId = randomUUID(), supportedModes = ['manual'],codingOnly=false,wakeOnly=false,excludeWake=false,wakeGrant=null}) {
  if(codingOnly&&wakeOnly||excludeWake&&wakeOnly||wakeGrant!==null&&(!wakeOnly||typeof wakeGrant!=='string'||!wakeGrant||wakeGrant.length>100))throw Error('Exclusive runner lanes required.');
  if (typeof provider !== 'string' || !provider || typeof execute !== 'function') throw Error('Explicit provider and executor required.');
  if (!Number.isSafeInteger(concurrency) || concurrency < 1 || concurrency > 16 || !Number.isSafeInteger(timeoutMs) || timeoutMs < 10 || timeoutMs > 300000 || !Number.isSafeInteger(intervalMs) || intervalMs < 10 || intervalMs > 60000 || !Number.isSafeInteger(minFreeMemoryBytes) || minFreeMemoryBytes < 0) throw Error('Invalid runner limits.');
  const active = new Map();
  let timer = null, stopped = false, ticking = false, lastError = null;
  async function run(claim, controller) {
    let deadlineTimer;
    const aborted = new Promise((_, reject) => controller.signal.addEventListener('abort', () => reject(Object.assign(new Error('Cancelled'), {code: 'cancelled'})), {once:true}));
    const timed = new Promise((_, reject) => {
      deadlineTimer = setTimeout(() => {
        reject(Object.assign(new Error('Timeout'), {code:'timeout'})); controller.abort();
      }, timeoutMs);
    });
    try {
      const result = await Promise.race([Promise.resolve().then(() => execute(claim, controller.signal)), aborted, timed]);
      const observation = await Promise.race([Promise.resolve().then(() => verify(claim, result, controller.signal)), aborted, timed]);
      automation.finish(claim, result, observation);
    } catch (error) {
      const code = error.status === 429 ? 'usage_limit' : ['context_limit','usage_limit','request_limit','timeout','cancelled'].includes(error.code) ? error.code : 'provider_error';
      automation.failure(claim, code);
      lastError = {code}; // Never log provider exceptions: they may contain secrets.
    } finally { clearTimeout(deadlineTimer); active.delete(claim.id); }
  }
  async function tick() {
    if (stopped || ticking) return;
    ticking = true;
    try {
      automation.reconcile();
      for (const [id, entry] of active) {
        if (!automation.heartbeat(id, entry.claim.generation)) entry.controller.abort();
      }
      if (availableMemory() < minFreeMemoryBytes) return;
      while (!stopped && active.size < concurrency) {
        const claim = automation.claim(provider, workerId, supportedModes,{codingOnly,wakeOnly,excludeWake,wakeGrant});
        if (!claim) break;
        const controller = new AbortController(), entry = {claim, controller, promise:null};
        active.set(claim.id, entry);
        entry.promise = run(claim, controller);
      }
    } catch { lastError = {code:'scheduler_error'}; }
    finally { ticking = false; }
  }
  return {
    tick,
    status: () => ({enabled:!stopped, provider, concurrency, active:active.size, minFreeMemoryBytes, supportedModes, codingOnly, wakeOnly, excludeWake, lastError}),
    start() {
      if (timer || stopped) return;
      timer = setInterval(() => { void tick(); }, intervalMs); timer.unref?.();
      void tick();
    },
    async stop() {
      stopped = true; clearInterval(timer); timer = null;
      const entries = [...active.values()];
      for (const entry of entries) {
        automation.failure(entry.claim, 'worker_shutdown'); entry.controller.abort();
      }
      await Promise.allSettled(entries.map(e => e.promise));
    },
    async drain() { await Promise.allSettled([...active.values()].map(e => e.promise)); }
  };
}

export function makeRunnerGroup(workers) {
  return {
    status:()=>({enabled:workers.some(w=>w.status().enabled),workers:workers.map(w=>w.status())}),
    start(){for(const w of workers)w.start();},
    async stop(){await Promise.allSettled(workers.map(w=>w.stop()));},
    async drain(){await Promise.allSettled(workers.map(w=>w.drain()));}
  };
}
