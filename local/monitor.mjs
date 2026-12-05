import { observeGithub } from './github.mjs';
import {makeGithubRetryState} from './github-retry-state.mjs';

const MAX_BATCH=3;
const timestamp=value=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0?new Date(value).toISOString():null;

// Only read GitHub. Persist retry state in the existing local SQLite database:
// one inaccessible repository must not starve unrelated ready jobs, and a
// restart must not erase a provider-wide rate-limit cooldown.
export function makeMonitor({store,token,fetcher,intervalSeconds=300,activeChecks=new Set(),clock=Date.now,observe=observeGithub}){
  if(!token)throw Error('Automatische GitHub-Prüfungen benötigen einen Read-only-Token.');
  if(!Number.isInteger(intervalSeconds)||intervalSeconds<300||intervalSeconds>86400)throw Error('Intervall 300–86400 Sekunden erforderlich.');
  const intervalMs=intervalSeconds*1000;
  const retry=makeGithubRetryState(store,{clock,intervalSeconds});
  const {throttle,attempts}=retry;
  let timer=null,running=false,stopped=false,lastTick=null,lastSuccess=null,schedulerError=null;
  const due=(job,now)=>{
    const at=Date.parse(job.github?.observedAt??'');
    return !Number.isFinite(at)||at>now+60000||now-at>=intervalMs;
  };
  async function tick(){
    if(stopped||running)return {skipped:true};
    const now=clock(),global=throttle();
    if(global&&now<global.retry_at)return {skipped:true,reason:'provider_backoff'};
    running=true;let checked=0,attempted=0,failedCount=0;
    try{
      const retries=attempts();
      const jobs=store.monitorJobs().filter(j=>due(j,now)&&!activeChecks.has(j.id)&&(retries.get(j.id)?.retry_at??0)<=now).slice(0,MAX_BATCH);
      for(const job of jobs){
        if(stopped||activeChecks.size>=MAX_BATCH)break;
        // Recheck persisted cooldown before each request: an overlapping
        // owner-triggered check may have just received a provider limit.
        try{retry.allowed(job.id);}catch(e){if(e.status===429)continue;throw e;}
        activeChecks.add(job.id);attempted++;
        try{
          let snapshot;
          try{snapshot=await observe(job,{token,fetcher});}
          catch(e){
            if(stopped)break;
            failedCount++;
            if(retry.failed(job,e))break;
            continue;
          }
          if(stopped)break;
          retry.succeeded(job.id);
          lastSuccess=clock();
          const latest=store.get(job.id).job;
          if(latest.state==='ready'&&latest.revision===job.revision){store.saveGithub(job.id,job.revision,snapshot);checked++;}
        }finally{activeChecks.delete(job.id);}
      }
      schedulerError=null;
      return {checked,attempted,failed:failedCount};
    }catch{
      schedulerError={at:timestamp(clock()),code:500};
      return {checked,attempted,failed:failedCount,reason:'monitor_error'};
    }finally{lastTick=clock();running=false;}
  }
  function status(){
    const now=clock(),global=throttle(),ready=store.monitorJobs(),retries=attempts();
    const pending=ready.map(j=>retries.get(j.id)).filter(Boolean);
    const last=[...pending,...(global?[global]:[])].sort((a,b)=>b.attempted_at-a.attempted_at)[0];
    return {enabled:!stopped,intervalSeconds,running,lastError:schedulerError??(last?{at:timestamp(last.attempted_at),code:last.last_code}:null),backoffUntil:global&&global.retry_at>now?timestamp(global.retry_at):null,
      lastTick:timestamp(lastTick),lastSuccess:timestamp(lastSuccess),readyJobs:ready.length,dueJobs:ready.filter(j=>due(j,now)).length,retryingJobs:pending.filter(r=>r.retry_at>now).length,failedJobs:pending.length,maxBatch:MAX_BATCH};
  }
  function launch(){void tick().catch(()=>{schedulerError={at:timestamp(clock()),code:500};});}
  return {tick,status,start(){if(timer||stopped)return;timer=setInterval(launch,intervalMs);timer.unref?.();launch();},stop(){stopped=true;clearInterval(timer);timer=null;},async drain(){while(running)await new Promise(r=>setTimeout(r,25));}};
}
