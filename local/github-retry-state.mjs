import {LoopError} from './store.mjs';
const MAX_RETRY_MS=7*86400000;
const codeOf=e=>Number.isInteger(e?.githubStatus)&&e.githubStatus>=400&&e.githubStatus<=599?e.githubStatus:Number.isInteger(e?.status)&&e.status>=400&&e.status<=599?e.status:500;
export function makeGithubRetryState(store,{clock=Date.now,intervalSeconds=300}={}){
  if(!Number.isInteger(intervalSeconds)||intervalSeconds<300||intervalSeconds>86400)throw Error('Invalid GitHub retry interval.');
  const db=store.db,intervalMs=intervalSeconds*1000;
  db.exec("CREATE TABLE IF NOT EXISTS loop_monitor_attempts(job_id TEXT PRIMARY KEY REFERENCES jobs(id),failures INTEGER NOT NULL,retry_at INTEGER NOT NULL,last_code INTEGER NOT NULL,attempted_at INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS loop_monitor_throttle(singleton INTEGER PRIMARY KEY CHECK(singleton=1),retry_at INTEGER NOT NULL,last_code INTEGER NOT NULL,attempted_at INTEGER NOT NULL)");
  const throttle=()=>db.prepare('SELECT * FROM loop_monitor_throttle WHERE singleton=1').get();
  const attempts=()=>new Map(db.prepare('SELECT * FROM loop_monitor_attempts').all().map(r=>[r.job_id,r]));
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
  function succeeded(jobId){
    return store.tx(()=>{
      db.prepare('DELETE FROM loop_monitor_attempts WHERE job_id=?').run(jobId);
      db.prepare('DELETE FROM loop_monitor_throttle WHERE singleton=1 AND retry_at<=?').run(clock());
    });
  }
  function allowed(jobId){
    const now=clock(),global=throttle();
    if(global&&global.retry_at>now)throw new LoopError(429,'GitHub-Anbieterpause aktiv bis '+new Date(global.retry_at).toISOString()+'.');
    const row=db.prepare('SELECT retry_at FROM loop_monitor_attempts WHERE job_id=?').get(jobId);
    if(row&&row.retry_at>now)throw new LoopError(429,'GitHub-Prüfung dieses Auftrags pausiert bis '+new Date(row.retry_at).toISOString()+'.');
    return true;
  }
  return {throttle,attempts,failed,succeeded,allowed};
}
