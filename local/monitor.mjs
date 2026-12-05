import { observeGithub } from './github.mjs';

const MAX_BATCH=3, MAX_RETRY_MS=7*86400000;
const timestamp=value=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0?new Date(value).toISOString():null;
const codeOf=e=>Number.isInteger(e?.githubStatus)&&e.githubStatus>=400&&e.githubStatus<=599?e.githubStatus:Number.isInteger(e?.status)&&e.status>=400&&e.status<=599?e.status:500;

// Only read GitHub. Persist retry state in the existing local SQLite database:
// one inaccessible repository must not starve unrelated ready jobs, and a
// restart must not erase a provider-wide rate-limit cooldown.
export function makeMonitor({store,token,fetcher,intervalSeconds=300,activeChecks=new Set(),clock=Date.now,observe=observeGithub}){
  if(!token)throw Error('Automatische GitHub-Prüfungen benötigen einen Read-only-Token.');
  if(!Number.isInteger(intervalSeconds)||intervalSeconds<300||intervalSeconds>86400)throw Error('Intervall 300–86400 Sekunden erforderlich.');
  const db=store.db, intervalMs=intervalSeconds*1000;
  db.exec("CREATE TABLE IF NOT EXISTS loop_monitor_attempts(job_id TEXT PRIMARY KEY REFERENCES jobs(id),failures INTEGER NOT NULL,retry_at INTEGER NOT NULL,last_code INTEGER NOT NULL,attempted_at INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS loop_monitor_throttle(singleton INTEGER PRIMARY KEY CHECK(singleton=1),retry_at INTEGER NOT NULL,last_code INTEGER NOT NULL,attempted_at INTEGER NOT NULL)");
  let timer=null,running=false,stopped=false,lastTick=null,lastSuccess=null,schedulerError=null;
  const throttle=()=>db.prepare('SELECT * FROM loop_monitor_throttle WHERE singleton=1').get();
  const attempts=()=>new Map(db.prepare('SELECT * FROM loop_monitor_attempts').all().map(r=>[r.job_id,r]));
  const due=(job,now)=>{
    const at=Date.parse(job.github?.observedAt??'');
    return !Number.isFinite(at)||at>now+60000||now-at>=intervalMs;
  };
  const retryAt=(e,now,delay)=>Math.max(now+delay,Number.isSafeInteger(e?.retryAt)&&e.retryAt>now?Math.min(e.retryAt,now+MAX_RETRY_MS):0);
  function failed(job,error){
    const now=clock(),code=codeOf(error);
    return store.tx(()=>{
      if(error?.status===429||error?.githubStatus===401||error?.status===401){
        const next=retryAt(error,now,3600000);
        db.prepare('INSERT INTO loop_monitor_throttle VALUES(1,?,?,?) ON CONFLICT(singleton) DO UPDATE SET retry_at=MAX(loop_monitor_throttle.retry_at,excluded.retry_at),last_code=excluded.last_code,attempted_at=excluded.attempted_at').run(next,code,now);
        return true;
      }
      const old=db.prepare('SELECT failures FROM loop_monitor_attempts WHERE job_id=?').get(job.id);
      const count=Math.min((old?.failures??0)+1,16);
      const delay=Math.min(86400000,intervalMs*2**Math.min(count-1,8));
      const next=retryAt(error,now,delay);
      db.prepare('INSERT INTO loop_monitor_attempts VALUES(?,?,?,?,?) ON CONFLICT(job_id) DO UPDATE SET failures=excluded.failures,retry_at=excluded.retry_at,last_code=excluded.last_code,attempted_at=excluded.attempted_at').run(job.id,count,next,code,now);
      return false;
    });
  }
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
        activeChecks.add(job.id);attempted++;
        try{
          const snapshot=await observe(job,{token,fetcher});
          if(stopped)break;
          const latest=store.get(job.id).job;
          if(latest.state==='ready'&&latest.revision===job.revision){store.saveGithub(job.id,job.revision,snapshot);checked++;}
          store.tx(()=>{
            db.prepare('DELETE FROM loop_monitor_attempts WHERE job_id=?').run(job.id);
            db.prepare('DELETE FROM loop_monitor_throttle WHERE singleton=1 AND retry_at<=?').run(clock());
          });
          lastSuccess=clock();
        }catch(e){
          if(stopped)break;
          failedCount++;
          if(failed(job,e))break;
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
