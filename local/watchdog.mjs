import {freemem, totalmem, uptime, cpus} from 'node:os';
import {statfsSync, lstatSync} from 'node:fs';
import {resolve, dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {Store} from './store.mjs';
import {makeAutomation} from './automation.mjs';
import {makeHostHealth} from './host-health.mjs';
import {makeDockerRuntime} from './docker-runtime.mjs';
import {makeVerificationRecovery} from './verification.mjs';

export function inspectHost({store, automation, directory = '.', memory = freemem, disk = statfsSync}) {
  const recovery = automation.reconcile();
  let managersExpired=0;
  if(store.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='loop_manager_plans'").get()) {
    managersExpired=store.tx(()=>store.db.prepare("UPDATE loop_manager_plans SET state='uncertain',failure='manager_deadline_requires_reconciliation',updated=? WHERE state IN ('planning','reviewing') AND deadline<=?").run(new Date().toISOString(),Date.now()).changes);
  }
  let reservationsExpired=0;
  if(store.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='loop_model_reservations'").get())reservationsExpired=store.tx(()=>store.db.prepare('DELETE FROM loop_model_reservations WHERE deadline<=?').run(Date.now()).changes);
  const integrity = store.db.prepare('PRAGMA quick_check').all().every(row => Object.values(row)[0] === 'ok');
  let storage = null;
  try { const s = disk(directory); storage = {totalBytes:s.blocks*s.bsize, availableBytes:s.bavail*s.bsize}; } catch { /* Unsupported/missing volume is explicit. */ }
  return {service:'red-loop-watchdog', observedAt:new Date().toISOString(), integrity,
    recovery:{...recovery,managersExpired,reservationsExpired}, memory:{availableBytes:memory(), totalBytes:totalmem()}, storage,
    uptimeSeconds:uptime(), cpuCount:cpus().length, automation:automation.status(),
    externalChecks:{network:'not_observed', githubCI:'see_project_evidence', backup:'not_observed'}};
}

export async function main() {
  if (process.argv.slice(2).some(a => a !== '--once')) throw Error('Usage: node local/watchdog.mjs [--once]');
  const file = resolve(process.env.RED_LOOP_LOCAL_DB ?? 'red-loop-local-data/loop.sqlite');
  // Watchdog must never create a fresh empty database when the service is down.
  if (!lstatSync(file).isFile() || lstatSync(file).isSymbolicLink()) throw Error('Existing regular database required.');
  const store = new Store(file), automation = makeAutomation(store,{maxConcurrent:Number(process.env.RED_LOOP_MAX_CONCURRENT??2),providerConcurrency:Number(process.env.RED_LOOP_PROVIDER_CONCURRENT??1)});
  const hostHealth=makeHostHealth(store);
  const verificationRecovery=process.env.RED_LOOP_VERIFY_IMAGE?makeVerificationRecovery(store,{runtime:makeDockerRuntime({socketPath:process.env.RED_LOOP_DOCKER_SOCKET}),directory:resolve('red-loop-local-data/verification-snapshots')}):null;
  let currentCheck=null,closing=false;
  const inspect = () => {
    if(currentCheck)return currentCheck;
    currentCheck=(async()=>{
    try {
      const verification=await verificationRecovery?.tick();
      const report = inspectHost({store, automation, directory:dirname(file)});
      hostHealth.record(report);
      // Diagnostics are intentionally generic: no tasks, chats or credentials.
      console.log(JSON.stringify({...report,verification:verification??{configured:false}}));
      if (!report.integrity) process.exitCode = 1;
    } catch { console.error('Watchdog inspection failed.'); process.exitCode = 1; }
    finally{currentCheck=null;}
    })();return currentCheck;
  };
  await inspect();
  if (process.argv.includes('--once')) { store.close(); return; }
  const timer = setInterval(inspect, 10000);
  const close = async () => {if(closing)return;closing=true;clearInterval(timer); await currentCheck;store.close();};
  process.once('SIGINT', close); process.once('SIGTERM', close);
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main().catch(()=>{console.error('Watchdog could not start safely.');process.exitCode=1;});
