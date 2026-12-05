import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Store} from '../local/store.mjs';
import {makeAutomation} from '../local/automation.mjs';
import {makeAlwaysOn} from '../local/always-on.mjs';
import {makeManager} from '../local/manager.mjs';
import {makeManagerStaffing} from '../local/manager-staffing.mjs';
import {makeServer} from '../local/server.mjs';

const provider='fixture:staffing';
const plan={summary:'Review selected tasks.',tasks:[
  {key:'architecture',title:'Architecture review',acceptance:'Owner inspects design evidence.',role:'architecture',priority:10,dependencies:[]},
  {key:'backend',title:'Backend review',acceptance:'Owner inspects backend evidence.',role:'backend',priority:20,dependencies:['architecture']},
  {key:'backend2',title:'Second backend review',acceptance:'Owner inspects test evidence.',role:'backend',priority:30,dependencies:['backend']}
]};
async function fixture(enabled=true){
  const store=new Store(':memory:');let now=10000;
  const automation=makeAutomation(store,{clock:()=>now});
  const manager=makeManager(store,{inspectRepository:()=>({repository:'owner/project',commit:'a'.repeat(40)})});
  const p=await manager.create({confirmed:true,requestId:randomUUID(),title:'Staffing',goal:'Review fixture',repository:'owner/project',branch:'codex/staffing',mode:'manual',plan});
  const job=manager.apply(p.id,{confirmed:true}).job.job;
  automation.configure(job.id,{confirmed:true,revision:0,provider,maxRuntimeSeconds:1800});
  const wake=makeAlwaysOn(store,automation,{enabled,provider,clock:()=>now});
  const staffing=makeManagerStaffing(store,{manager,automation,alwaysOn:wake});
  function body(overrides={}){
    const d=store.get(job.id);
    return {confirmed:true,requestId:randomUUID(),revision:d.job.revision,provider,taskIds:d.tasks.map(t=>t.id),intervalSeconds:300,...overrides};
  }
  return {store,manager,automation,wake,staffing,p,job,body,advance:ms=>{now+=ms;},close(){wake.stop();store.close();}};
}
const use=async(fn,enabled=true)=>{const f=await fixture(enabled);try{await fn(f);}finally{f.close();}};
test('staffing creates one persistent agent per plan role without starting job or model work',()=>use(f=>{
  const body=f.body(),team=f.staffing.create(f.p.id,body);
  assert.equal(team.assignments.length,2);
  assert.equal(f.automation.agents().length,2);
  assert.equal(f.wake.list().rules.length,2);
  assert.equal(f.store.get(f.job.id).job.state,'paused');
  assert.equal(f.automation.runs().length,0);
  assert.equal(f.staffing.create(f.p.id,body).teamId,team.teamId);
  assert.equal(f.staffing.get(f.p.id).assignments.find(a=>a.role==='backend').taskIds.length,2);
  assert.throws(()=>f.staffing.create(f.p.id,{...body,taskIds:body.taskIds.slice(0,1)}),/anders/);
  assert.throws(()=>f.staffing.create(f.p.id,f.body()),/bereits eingerichtet/);
}));
test('staffing follows approved dependencies and preserves human review',()=>use(f=>{
  f.staffing.create(f.p.id,f.body());
  f.store.action(f.job.id,{revision:f.store.get(f.job.id).job.revision,action:'start'});
  f.advance(300000);f.wake.tick();
  const first=f.automation.claim(provider,'worker');
  assert.ok(first);
  assert.equal(f.automation.agent(first.agent_id).role,'architecture');
  f.automation.finish(first,{outcome:'review',summary:'Owner review required.'});
  f.advance(300000);f.wake.tick();assert.equal(f.automation.runs().length,1);
  f.store.task(f.job.id,first.task_id,{revision:f.store.get(f.job.id).job.revision,action:'approve',note:'Owner verified evidence.'});
  f.advance(300000);f.wake.tick();
  const next=f.automation.claim(provider,'worker');
  assert.ok(next);assert.equal(f.automation.agent(next.agent_id).role,'backend');
  assert.equal(f.store.get(f.job.id).tasks.find(t=>t.id===next.task_id).task_key,'backend');
}));
test('disabled scheduler rejects staffing without creating agents or rules',()=>use(f=>{
  assert.throws(()=>f.staffing.create(f.p.id,f.body()),/Always-on/);
  assert.equal(f.automation.agents().length,0);
  assert.equal(f.staffing.get(f.p.id),null);
},false));
test('staffing fails closed on missing approval, stale revision or changed task specifications',()=>use(f=>{
  assert.throws(()=>f.staffing.create(f.p.id,f.body({confirmed:false})),/Auswahl/);
  assert.throws(()=>f.staffing.create(f.p.id,f.body({revision:0})),/geändert/);
  f.store.db.prepare('UPDATE tasks SET title=? WHERE job_id=? AND task_key=?').run('Altered task',f.job.id,'architecture');
  assert.throws(()=>f.staffing.create(f.p.id,f.body()),/nicht mehr/);
  assert.equal(f.automation.agents().length,0);
}));
test('partial team creation rolls back agents and rules in one transaction',()=>use(f=>{
  const original=f.wake.create;let calls=0;
  f.wake.create=body=>{if(++calls===2)throw Error('Injected rule failure');return original(body);};
  assert.throws(()=>f.staffing.create(f.p.id,f.body()),/Injected/);
  assert.equal(f.automation.agents().length,0);assert.equal(f.wake.list().rules.length,0);assert.equal(f.staffing.get(f.p.id),null);
}));
test('staffing rejects overlapping existing wake authorization',()=>use(f=>{
  const d=f.store.get(f.job.id),a=f.automation.register({confirmed:true,requestId:randomUUID(),role:'architecture',name:'Existing',provider});
  f.wake.create({confirmed:true,requestId:randomUUID(),jobId:f.job.id,revision:d.job.revision,agentId:a.id,taskIds:[d.tasks[0].id],trigger:'manual'});
  assert.throws(()=>f.staffing.create(f.p.id,f.body()),/bereits eine aktive/);
  assert.equal(f.automation.agents().length,1);
}));
test('HTTP owner creates team, reader and reporter can only inspect',()=>use(async f=>{
  const owner=randomUUID()+randomUUID(),reader=randomUUID()+randomUUID(),reporter=randomUUID()+randomUUID();
  const server=makeServer({store:f.store,token:owner,readToken:reader,reportToken:reporter,manager:f.manager,automation:f.automation,alwaysOn:f.wake});
  try{
    await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
    const url='http://127.0.0.1:'+server.address().port+'/api/v1/manager-plans/'+f.p.id+'/staffing';
    const req=(token,body)=>fetch(url,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
    const body=f.body();assert.equal((await req(reader,body)).status,403);assert.equal((await req(reporter,body)).status,403);
    assert.equal((await req(owner,body)).status,201);
    const result=await req(reader);assert.equal(result.status,200);assert.equal((await result.json()).team.assignments.length,2);
  }finally{server.closeAllConnections();await new Promise(ok=>server.close(ok));}
}));
