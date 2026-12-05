import {createHash,randomUUID} from 'node:crypto';
import {LoopError} from './store.mjs';
import {agentRoles} from './automation.mjs';
import {WAKE_LIMITS} from './always-on.mjs';

const fail=(status,message)=>{throw new LoopError(status,message);};
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const int=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const request=v=>typeof v==='string'&&/^[-A-Za-z0-9_]{8,100}$/.test(v);
const fields=['confirmed','requestId','revision','provider','taskIds','intervalSeconds','expiresInHours'];

// Deterministic staffing of an already applied, owner-reviewed plan. No
// model-generated permissions, external calls, implicit job start or coding
// rights. All agents and bounded wake rules share one SQLite transaction.
export function makeManagerStaffing(store,{manager,automation,alwaysOn}){
  const db=store.db;
  db.exec('CREATE TABLE IF NOT EXISTS loop_manager_staffing (plan_id TEXT PRIMARY KEY REFERENCES loop_manager_plans(id),request_id TEXT UNIQUE NOT NULL,payload_hash TEXT NOT NULL,team_id TEXT UNIQUE NOT NULL,result TEXT NOT NULL);');
  function get(id){
    manager.get(id);
    const row=db.prepare('SELECT result FROM loop_manager_staffing WHERE plan_id=?').get(id);
    if(!row)return null;
    const team=JSON.parse(row.result),rules=new Map(alwaysOn.list().rules.map(r=>[r.id,r]));
    return {...team,assignments:team.assignments.map(a=>({...a,agent:automation.agent(a.agentId),rules:a.ruleIds.map(id=>rules.get(id)??null)}))};
  }
  function create(id,body){
    if(!body||Array.isArray(body)||typeof body!=='object'||Object.keys(body).some(k=>!fields.includes(k))||
       body.confirmed!==true||!request(body.requestId)||!int(body.revision,0,Number.MAX_SAFE_INTEGER)||
       typeof body.provider!=='string'||!body.provider.trim()||body.provider.length>300||
       !Array.isArray(body.taskIds)||body.taskIds.length<1||body.taskIds.length>50||
       body.taskIds.some(t=>!uuid(t))||new Set(body.taskIds).size!==body.taskIds.length)fail(400,'Bestätigte Auswahl konkreter Planaufgaben erforderlich.');
    const interval=body.intervalSeconds??1200,hours=body.expiresInHours??24,ids=[...body.taskIds].sort();
    if(!int(interval,WAKE_LIMITS.minIntervalSeconds,WAKE_LIMITS.maxIntervalSeconds)||!int(hours,1,WAKE_LIMITS.maxLifetimeHours))fail(400,'Ungültige Laufzeit oder Intervall.');
    const hash=digest([id,body.provider,ids,interval,hours]);
    return store.tx(()=>{
      const prior=db.prepare('SELECT plan_id,payload_hash FROM loop_manager_staffing WHERE request_id=?').get(body.requestId);
      if(prior){
        if(prior.plan_id!==id||prior.payload_hash!==hash)fail(409,'Anfrage-ID bereits anders verwendet.');
        return get(id);
      }
      if(db.prepare('SELECT plan_id FROM loop_manager_staffing WHERE plan_id=?').get(id))fail(409,'Team bereits eingerichtet. Bestehende Regeln einzeln verwalten.');
      const plan=manager.get(id);
      if(plan.state!=='applied'||!plan.job_id)fail(409,'Plan zuerst prüfen und übernehmen.');
      const detail=store.check(plan.job_id,body.revision),policy=automation.getPolicy(plan.job_id),status=alwaysOn.status();
      if(!status.enabled||!status.providers.includes(body.provider)||!policy||policy.managerMode!=='manual'||policy.provider!==body.provider)fail(409,'Passende Always-on-Ausführungsrichtlinie und Anbieter erforderlich.');
      if(!['paused','ready'].includes(detail.job.state))fail(409,'Auftrag nicht bereit.');
      const selected=new Set(ids),groups=new Map();
      for(const id of ids){
        const task=detail.tasks.find(t=>t.id===id);
        const role=db.prepare('SELECT role FROM loop_task_roles WHERE task_id=?').get(id)?.role;
        if(!task||task.state!=='pending'||!agentRoles.includes(role))fail(409,'Nur offene Aufgaben mit gespeicherter Planrolle freigeben.');
        const planTask=plan.plan.tasks.find(t=>t.key===task.task_key);
        if(!planTask||planTask.role!==role||planTask.title!==task.title||planTask.acceptance!==task.acceptance||
           planTask.priority!==task.priority||digest(planTask.dependencies)!==digest(task.dependencies))fail(409,'Aufgabe stimmt nicht mehr mit dem übernommenen Plan überein.');
        if(!groups.has(role))groups.set(role,[]);
        groups.get(role).push(id);
      }
      for(const r of alwaysOn.list().rules){
        if(r.job_id===detail.job.id&&['active','paused'].includes(r.state)&&r.taskIds.some(id=>selected.has(id)))fail(409,'Aufgabe besitzt bereits eine aktive Always-on-Freigabe.');
      }
      const teamId=randomUUID(),assignments=[];
      for(const [role,taskIds] of groups){
        const agent=automation.register({confirmed:true,requestId:'team-'+teamId+'-'+role,name:'Team '+teamId.slice(0,8)+' '+role,role,provider:body.provider});
        const ruleIds=[];
        for(let offset=0;offset<taskIds.length;offset+=WAKE_LIMITS.tasks){
          const rule=alwaysOn.create({confirmed:true,requestId:'team-'+teamId+'-'+role+'-'+offset,jobId:detail.job.id,revision:detail.job.revision,agentId:agent.id,taskIds:taskIds.slice(offset,offset+WAKE_LIMITS.tasks),trigger:'timer',intervalSeconds:interval,expiresInHours:hours});
          ruleIds.push(rule.id);
        }
        assignments.push({role,agentId:agent.id,taskIds,ruleIds});
      }
      const team={teamId,planId:id,jobId:detail.job.id,provider:body.provider,taskIds:ids,assignments,createdAt:new Date().toISOString(),mode:'bounded_review_only'};
      db.prepare('INSERT INTO loop_manager_staffing VALUES(?,?,?,?,?)').run(id,body.requestId,hash,teamId,JSON.stringify(team));
      store.event(detail.job.id,'automation_team_staffed','Manager-Team eingerichtet; '+assignments.length+' Rollen, '+ids.length+' freigegebene Aufgaben. Kein automatischer Projektstart.');
      return get(id);
    });
  }
  return {get,create};
}
