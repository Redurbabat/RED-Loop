import { createHash, randomUUID } from 'node:crypto';
import { LoopError } from './store.mjs';
import { providerHeld } from './model-capacity.mjs';

const fail=(status,message)=>{throw new LoopError(status,message);};
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const requestId=value=>typeof value==='string'&&/^[-A-Za-z0-9_]{8,100}$/.test(value);
const int=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const exact=(body,keys)=>body&&typeof body==='object'&&!Array.isArray(body)&&Object.keys(body).every(k=>keys.includes(k));
const triggers=['timer','github_change','github_failure','manual'];
export const WAKE_LIMITS=Object.freeze({rules:500,active:100,events:10000,tasks:20,minIntervalSeconds:300,maxIntervalSeconds:86400,maxLifetimeHours:720,archivePage:200});

function snapshotOf(s,trigger='github_change'){
  if(!s||!/^[a-f0-9]{40}$/i.test(s.sha||'')||s.verification!=='observed_only')return null;
  const order=rows=>rows.map(r=>JSON.stringify(r)).sort();
  const checks=(Array.isArray(s.checks)?s.checks:[]).map(c=>[c.name,c.status,c.conclusion]);
  const statuses=(Array.isArray(s.statuses)?s.statuses:[]).map(c=>[c.name,c.state]);
  const badChecks=checks.filter(c=>c[1]==='completed'&&['failure','timed_out','startup_failure','action_required'].includes(c[2]));
  const badStatuses=statuses.filter(row=>['failure','error'].includes(row[1]));
  const badCombined=['failure','error'].includes(s.combinedStatus)?s.combinedStatus:null;
  const failed=badChecks.length>0||badStatuses.length>0||badCombined!==null;
  const key=trigger==='github_failure'?digest([s.sha,order(badChecks),order(badStatuses),badCombined]):digest([s.sha,order(checks),order(statuses),s.combinedStatus,s.partial,s.pr]);
  return {key,failed};
}
function wakeContext(r,key,at,id,snapshot){
  const result={eventId:id,ruleId:r.id,trigger:r.trigger,recordedAt:new Date(at).toISOString()};
  if(r.trigger==='timer')result.scheduledAt=new Date(Number(key.slice(6))).toISOString();
  if(['github_change','github_failure'].includes(r.trigger)&&snapshotOf(snapshot,r.trigger)){
    const bad=new Set(['failure','error','timed_out','startup_failure','action_required']);
    result.github={verification:'observed_only',sha:snapshot.sha,partial:snapshot.partial===true,observedAt:typeof snapshot.observedAt==='string'?snapshot.observedAt.slice(0,40):null,
      failure:snapshotOf(snapshot,r.trigger).failed,
      failedChecks:(Array.isArray(snapshot.checks)?snapshot.checks:[]).filter(c=>c.status==='completed'&&bad.has(c.conclusion)).slice(0,20).map(c=>({name:String(c.name??'').slice(0,120),conclusion:c.conclusion})),
      failedStatuses:(Array.isArray(snapshot.statuses)?snapshot.statuses:[]).filter(c=>bad.has(c.state)).slice(0,20).map(c=>({name:String(c.name??'').slice(0,120),state:c.state}))};
  }
  return result;

}
const taskSpec=t=>digest([t.id,t.task_key,t.title,t.acceptance,t.priority,t.dependencies]);

// Owner-approved wakeups only enqueue exact existing tasks; the original
// bounded runner, review gate, provider limits and authority remain unchanged.
// Store.tx uses savepoints, so an event and queue insertion commit atomically.
export function makeAlwaysOn(store,automation,{enabled=false,provider=null,providers=provider?[provider]:[],providerGrants={},clock=Date.now,pollMs=5000}={}){
  if(!Array.isArray(providers)||providers.length>8||providers.some(p=>typeof p!=='string'||!p.trim()||p!==p.trim()||p.length>300||/[\u0000-\u001f\u007f]/.test(p))||new Set(providers).size!==providers.length||enabled&&!providers.length)throw Error('Always-on requires explicit text providers.');
  const allowedProviders=new Set(providers);
  if(!providerGrants||typeof providerGrants!=='object'||Array.isArray(providerGrants)||Object.entries(providerGrants).some(([p,g])=>!allowedProviders.has(p)||typeof g!=='string'||!g||g.length>100||/[\x00-\x1f\x7f]/.test(g)))throw Error('Invalid wake provider grants.');
  const grants=new Map(Object.entries(providerGrants));
  const grantFor=p=>grants.get(p)??null;
  if(!int(pollMs,1000,60000))throw Error('Invalid wake poll interval.');
  const db=store.db;
  db.exec(
    'CREATE TABLE IF NOT EXISTS wake_rules ('+
    'id TEXT PRIMARY KEY,request_id TEXT UNIQUE NOT NULL,payload_hash TEXT NOT NULL,'+
    'job_id TEXT NOT NULL REFERENCES jobs(id),agent_id TEXT NOT NULL REFERENCES loop_agents(id),'+
    'trigger TEXT NOT NULL,interval_seconds INTEGER,next_at INTEGER,expires_at INTEGER NOT NULL,'+
    'state TEXT NOT NULL,reason TEXT,scope_hash TEXT NOT NULL,tasks_json TEXT NOT NULL,'+
    'last_snapshot TEXT,version INTEGER NOT NULL DEFAULT 0,created INTEGER NOT NULL,updated INTEGER NOT NULL);'+
    'CREATE TABLE IF NOT EXISTS wake_events ('+
    'id TEXT PRIMARY KEY,rule_id TEXT NOT NULL REFERENCES wake_rules(id),source_key TEXT NOT NULL,'+
    'state TEXT NOT NULL,reason TEXT NOT NULL,task_id TEXT REFERENCES tasks(id),run_id TEXT REFERENCES loop_runs(id),'+
    'created INTEGER NOT NULL,UNIQUE(rule_id,source_key));'+
    'CREATE TABLE IF NOT EXISTS wake_run_context (run_id TEXT PRIMARY KEY REFERENCES loop_runs(id),context TEXT NOT NULL);'+
    'CREATE INDEX IF NOT EXISTS wake_rules_state ON wake_rules(state,next_at);'+
    'CREATE INDEX IF NOT EXISTS wake_events_recent ON wake_events(created);'
  );
  let timer=null,stopped=false,lastError=null,lastTick=null,lastSuccessfulTick=null,failedRuleIds=[],consecutiveFailures=0;
  const active=()=>enabled&&!stopped;
  const rule=id=>db.prepare('SELECT * FROM wake_rules WHERE id=?').get(id)??fail(404,'Always-on-Regel nicht gefunden.');
  const revocableCount=id=>db.prepare("SELECT COUNT(*) AS n FROM wake_events e JOIN loop_runs r ON r.id=e.run_id JOIN wake_run_context c ON c.run_id=r.id WHERE e.rule_id=? AND json_extract(c.context,'$.ruleId')=? AND r.state IN ('queued','paused','running')").get(id,id).n;
  const publicRule=r=>{
    const {payload_hash,scope_hash,tasks_json,last_snapshot,...rest}=r;
    return {...rest,jobTitle:db.prepare('SELECT title FROM jobs WHERE id=?').get(r.job_id)?.title,agentName:automation.agent(r.agent_id).name,provider:automation.agent(r.agent_id).provider,taskIds:JSON.parse(tasks_json).map(t=>t.id),revocableRuns:revocableCount(r.id)};
  };
  const runCount=id=>db.prepare('SELECT COUNT(*) AS n FROM loop_runs WHERE task_id=?').get(id).n;
  const policyFor=id=>db.prepare('SELECT policy FROM loop_policies WHERE job_id=?').get(id)?.policy;
  const scope=(d,a,p)=>digest([d.job.id,d.job.title,d.job.goal,d.job.repository,d.job.branch,d.job.pr,a.id,a.name,a.role,a.provider,p,...(grantFor(a.provider)?[grantFor(a.provider)]:[])]);
  function state(r,next,reason){
    db.prepare('UPDATE wake_rules SET state=?,reason=?,version=version+1,updated=? WHERE id=?').run(next,reason,clock(),r.id);
  }
  function verified(r){
    const detail=store.get(r.job_id),agent=automation.agent(r.agent_id),raw=policyFor(r.job_id);
    const p=raw?JSON.parse(raw):null;
    if(!p||p.managerMode!=='manual'||!allowedProviders.has(agent.provider)||p.provider!==agent.provider||scope(detail,agent,raw)!==r.scope_hash)return null;
    const approved=JSON.parse(r.tasks_json);
    if(approved.some(a=>{const t=detail.tasks.find(t=>t.id===a.id);return !t||taskSpec(t)!==a.spec;}))return null;
    return {detail,agent,approved};
  }
  function expire(r){
    if(['active','paused'].includes(r.state)&&r.expires_at<=clock()){
      state(r,'expired','authorization_expired');
      store.event(r.job_id,'automation_wake_expired','Always-on-Freigabe abgelaufen.');
      return true;
    }
    return false;
  }
  function event(r,key,status,reason,taskId=null,runId=null){
    const id=randomUUID();
    db.prepare('INSERT INTO wake_events(id,rule_id,source_key,state,reason,task_id,run_id,created) VALUES(?,?,?,?,?,?,?,?)').run(id,r.id,key,status,reason,taskId,runId,clock());
    return db.prepare('SELECT * FROM wake_events WHERE id=?').get(id);
  }
  function prior(r,key){return db.prepare('SELECT * FROM wake_events WHERE rule_id=? AND source_key=?').get(r.id,key);}
  function dispatch(r,key){
    const old=prior(r,key);if(old)return old;
    if(db.prepare('SELECT COUNT(*) AS n FROM wake_events').get().n>=WAKE_LIMITS.events){
      state(r,'paused','event_archive_full');
      store.event(r.job_id,'automation_wake_blocked','Always-on-Ereignisarchiv voll.');
      return null;
    }
    const v=verified(r);
    if(!v){
      state(r,'paused','authorization_changed');
      store.event(r.job_id,'automation_wake_blocked','Freigabe geändert; neue Regel erforderlich.');
      return event(r,key,'ignored','authorization_changed');
    }
    const {detail,agent,approved}=v;
    if(['completed','stopped'].includes(detail.job.state)){
      state(r,'exhausted','project_terminal');return event(r,key,'ignored','project_terminal');
    }
    const remaining=detail.tasks.filter(t=>t.state==='pending'&&approved.some(a=>a.id===t.id&&a.runs===runCount(t.id)));
    if(!remaining.length){
      state(r,'exhausted','no_unused_authorized_tasks');return event(r,key,'ignored','no_unused_authorized_tasks');
    }
    if(detail.job.state!=='ready'||agent.state!=='ready')return event(r,key,'ignored','project_or_agent_not_ready');
    if(detail.tasks.some(t=>['queued','active','review'].includes(t.state)))return event(r,key,'ignored','existing_work_or_review');
    if(providerHeld(db,agent.provider))return event(r,key,'ignored','provider_hold');
    const task=remaining.find(t=>t.dependencies.every(dep=>detail.tasks.some(d=>d.task_key===dep&&d.state==='done')));
    if(!task)return event(r,key,'ignored','dependencies_not_approved');
    let run;
    try{
      run=automation.enqueue(r.job_id,{confirmed:true,revision:detail.job.revision,taskId:task.id,agentId:r.agent_id,requestId:'wake-'+randomUUID()});
    }catch(e){if(!(e instanceof LoopError))throw e;return event(r,key,'ignored','queue_rejected');}
    const result=event(r,key,'queued','owner_authorized_task',task.id,run.id);
    db.prepare('INSERT INTO wake_run_context(run_id,context) VALUES(?,?)').run(run.id,JSON.stringify({...wakeContext(r,key,result.created,result.id,detail.job.github),...(grantFor(agent.provider)?{providerGrant:grantFor(agent.provider)}:{})}));
    db.prepare('UPDATE loop_runs SET deadline=MIN(deadline,?) WHERE id=?').run(r.expires_at,run.id);
    store.event(r.job_id,'automation_wake_queued','Always-on: freigegebene Aufgabe eingereiht ('+r.trigger+').');
    if(remaining.length===1)state(r,'exhausted','all_authorized_tasks_dispatched');
    return result;
  }
  function processRule(id){
    return store.tx(()=>{
      const r=rule(id);
      if(r.state!=='active'||expire(r))return null;
      const now=clock();
      if(r.trigger==='timer'){
        if(r.next_at>now)return null;
        // Coalesce downtime into one wake, never a catch-up burst.
        db.prepare('UPDATE wake_rules SET next_at=?,updated=? WHERE id=?').run(now+r.interval_seconds*1000,now,r.id);
        return dispatch(r,'timer:'+r.next_at);
      }
      if(r.trigger==='manual')return null;
      const snap=snapshotOf(store.get(r.job_id).job.github,r.trigger);
      if(!snap||snap.key===r.last_snapshot)return null;
      db.prepare('UPDATE wake_rules SET last_snapshot=?,updated=? WHERE id=?').run(snap.key,now,r.id);
      if(r.last_snapshot===null||(r.trigger==='github_failure'&&!snap.failed))return null;
      const ordinal=db.prepare('SELECT COUNT(*) AS n FROM wake_events WHERE rule_id=?').get(r.id).n;
      return dispatch(r,'github:'+ordinal+':'+snap.key);
    });
  }
  function tick(){
    if(!active())return {processed:0};
    let processed=0,scanError=false;
    const failures=[];
    try{
      const candidates=db.prepare("SELECT id,state FROM wake_rules WHERE state='active' OR (state='paused' AND expires_at<=?) ORDER BY updated,id").all(clock());
      // Each rule has its own transaction. An unexpected failure rolls back
      // only that rule (including any enqueue), leaving other rules eligible.
      for(const candidate of candidates){
        try{
          if(candidate.state==='paused'){
            store.tx(()=>{const r=rule(candidate.id);if(r.state==='paused')expire(r);});
          }else if(processRule(candidate.id))processed++;
        }catch{failures.push(candidate.id);}
      }
    }catch{scanError=true;}
    lastTick=clock();failedRuleIds=failures;
    lastError=scanError?'wake_scheduler_error':failures.length?'wake_rule_error':null;
    if(lastError)consecutiveFailures=Math.min(consecutiveFailures+1,Number.MAX_SAFE_INTEGER);
    else{consecutiveFailures=0;lastSuccessfulTick=lastTick;}
    return {processed,lastError,failedRuleCount:failures.length};
  }
  function schedulerState(){
    if(!active())return 'disabled';
    if(lastTick===null)return 'starting';
    if(clock()<lastTick||clock()-lastTick>Math.max(pollMs*3,15000))return 'stale';
    return lastError?'degraded':'ready';
  }
  function archive(cursor=null){
    if(cursor!==null&&!int(cursor,1,Number.MAX_SAFE_INTEGER))fail(400,'Ungültiger Archiv-Cursor.');
    const limit=WAKE_LIMITS.archivePage;
    const rows=cursor===null
      ?db.prepare('SELECT rowid AS cursor,* FROM wake_events ORDER BY rowid DESC LIMIT ?').all(limit+1)
      :db.prepare('SELECT rowid AS cursor,* FROM wake_events WHERE rowid<? ORDER BY rowid DESC LIMIT ?').all(cursor,limit+1);
    const hasMore=rows.length>limit,page=rows.slice(0,limit);
    return {events:page.map(({cursor,...e})=>e),nextCursor:hasMore?page.at(-1).cursor:null,pageSize:limit,upperCursor:page[0]?.cursor??null};
  }
  const api={
    status:()=>({enabled:active(),provider:providers[0]??null,providers:[...allowedProviders],providerGrants:Object.fromEntries(grants),pollMs,limits:WAKE_LIMITS,lastTick,lastSuccessfulTick,lastError,schedulerState:schedulerState(),failedRuleIds:[...failedRuleIds],consecutiveFailures,eventCount:db.prepare('SELECT COUNT(*) AS n FROM wake_events').get().n,rules:db.prepare('SELECT state,COUNT(*) AS count FROM wake_rules GROUP BY state').all()}),
    list:()=>({rules:db.prepare('SELECT * FROM wake_rules ORDER BY created DESC,id').all().map(publicRule),events:db.prepare('SELECT * FROM wake_events ORDER BY created DESC,rowid DESC LIMIT 100').all(),status:api.status()}),
    archive,
    create(body){
      if(!active())fail(503,'Always-on ist nicht ausdrücklich aktiviert.');
      if(!exact(body,['confirmed','requestId','jobId','revision','agentId','taskIds','trigger','intervalSeconds','expiresInHours'])||
        body.confirmed!==true||!requestId(body.requestId)||!uuid(body.jobId)||!uuid(body.agentId)||!int(body.revision,0,Number.MAX_SAFE_INTEGER)||
        !triggers.includes(body.trigger)||!Array.isArray(body.taskIds)||body.taskIds.length<1||body.taskIds.length>WAKE_LIMITS.tasks||
        body.taskIds.some(id=>!uuid(id))||new Set(body.taskIds).size!==body.taskIds.length)fail(400,'Exakte Aufgaben, Agent, Auslöser und Bestätigung erforderlich.');
      const hours=body.expiresInHours??24,interval=body.trigger==='timer'?(body.intervalSeconds??1200):null;
      if(!int(hours,1,WAKE_LIMITS.maxLifetimeHours)||(body.trigger==='timer'?!int(interval,300,86400):body.intervalSeconds!==undefined))fail(400,'Zeitlimit oder Intervall ungültig.');
      const ids=[...body.taskIds].sort(),payload=digest([body.jobId,body.agentId,ids,body.trigger,interval,hours]);
      return store.tx(()=>{
        const old=db.prepare('SELECT * FROM wake_rules WHERE request_id=?').get(body.requestId);
        if(old){if(old.payload_hash!==payload)fail(409,'Anfrage-ID bereits anders verwendet.');return publicRule(old);}
        if(db.prepare('SELECT COUNT(*) AS n FROM wake_rules').get().n>=WAKE_LIMITS.rules||db.prepare("SELECT COUNT(*) AS n FROM wake_rules WHERE state IN ('active','paused')").get().n>=WAKE_LIMITS.active)fail(409,'Always-on-Regellimit erreicht.');
        const detail=store.check(body.jobId,body.revision),agent=automation.agent(body.agentId),raw=policyFor(body.jobId),p=raw?JSON.parse(raw):null;
        if(!['ready','paused'].includes(detail.job.state)||agent.state!=='ready'||!p||p.managerMode!=='manual'||!allowedProviders.has(agent.provider)||p.provider!==agent.provider)fail(409,'Nur der konfigurierte Text-Runner mit passender manueller Richtlinie ist zulässig.');
        const tasks=ids.map(id=>{
          const t=detail.tasks.find(t=>t.id===id);
          if(!t||t.state!=='pending')fail(409,'Nur offene, exakt ausgewählte Aufgaben freigeben.');
          return {id,spec:taskSpec(t),runs:runCount(id)};
        });
        const now=clock(),id=randomUUID();
        db.prepare("INSERT INTO wake_rules(id,request_id,payload_hash,job_id,agent_id,trigger,interval_seconds,next_at,expires_at,state,scope_hash,tasks_json,last_snapshot,created,updated) VALUES(?,?,?,?,?,?,?,?,?,'active',?,?,?,?,?)")
          .run(id,body.requestId,payload,body.jobId,body.agentId,body.trigger,interval,interval===null?null:now+interval*1000,now+hours*3600000,scope(detail,agent,raw),JSON.stringify(tasks),snapshotOf(detail.job.github,body.trigger)?.key??null,now,now);
        store.event(body.jobId,'automation_wake_created','Always-on-Regel mit expliziter Aufgabenfreigabe gespeichert.');
        return publicRule(rule(id));
      });
    },
    control(id,body){
      if(!exact(body,['confirmed','action','version'])||body.confirmed!==true||!int(body.version,0,Number.MAX_SAFE_INTEGER)||!['pause','resume','stop','revoke'].includes(body.action))fail(400,'Regelaktion und Bestätigung erforderlich.');
      return store.tx(()=>{
        const r=rule(id);
        if(r.version!==body.version)fail(409,'Regel neu laden.');
        if(body.action==='revoke'){
          if(!['active','paused'].includes(r.state)&&revocableCount(r.id)===0)fail(409,'Keine widerrufbare Freigabe vorhanden.');
          const result=automation.revokeWakeRuns(r.id);
          state(r,'stopped','owner_revoke');
          store.event(r.job_id,'automation_wake_control','Always-on-Freigabe widerrufen: '+result.cancelled+' ungestartet beendet, '+result.uncertain+' unklar.');
          return {...publicRule(rule(id)),revocation:result};
        }
        if(expire(r))return publicRule(rule(id));
        if(!['active','paused'].includes(r.state))fail(409,'Regel ist beendet.');
        if(body.action==='resume'){
          if(!active()||!verified(r)||r.reason==='event_archive_full')fail(409,'Neue Freigabe oder Konfiguration erforderlich.');
          const now=clock();
          db.prepare('UPDATE wake_rules SET next_at=?,last_snapshot=? WHERE id=?').run(r.interval_seconds===null?null:now+r.interval_seconds*1000,snapshotOf(store.get(r.job_id).job.github,r.trigger)?.key??null,id);
        }
        state(r,{pause:'paused',resume:'active',stop:'stopped'}[body.action],'owner_'+body.action);
        store.event(r.job_id,'automation_wake_control','Always-on-Regel: '+body.action);
        return publicRule(rule(id));
      });
    },
    signal(id,body){
      if(!exact(body,['confirmed','requestId'])||body.confirmed!==true||!requestId(body.requestId))fail(400,'Bestätigtes Ereignis mit stabiler ID erforderlich.');
      return store.tx(()=>{
        const r=rule(id);
        if(r.trigger!=='manual')fail(409,'Regel erwartet keinen manuellen Auslöser.');
        const key='manual:'+body.requestId,old=prior(r,key);
        if(old)return old;
        if(!active()||r.state!=='active')fail(409,'Regel ist nicht aktiv.');
        if(expire(r))return null;
        return dispatch(r,key);
      });
    },
    tick,
    start(){if(!active()||timer)return;timer=setInterval(tick,pollMs);timer.unref?.();tick();},
    stop(){stopped=true;clearInterval(timer);timer=null;}
  };
  return api;
}
