import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../local/store.mjs';
import {makeAutomation} from '../local/automation.mjs';
import {makeAlwaysOn} from '../local/always-on.mjs';
import {makeServer} from '../local/server.mjs';

const provider='test:controlled';
function fixture(path=':memory:',enabled=true){
  const store=new Store(path);let now=100000;const clock=()=>now;
  const automation=makeAutomation(store,{clock});
  const agent=automation.register({confirmed:true,requestId:randomUUID(),name:'Backend',role:'backend',provider});
  const job=store.create({title:'Fixture',goal:'Review approved work.',repository:'example/project',branch:'feature/fixture',tasks:[
    {key:'base',title:'Base',acceptance:'Review base.'},{key:'next',title:'Next',acceptance:'Review next.',dependencies:['base']}
  ]}).job;
  automation.configure(job.id,{confirmed:true,revision:0,provider});
  store.action(job.id,{revision:store.get(job.id).job.revision,action:'start'});
  const wake=makeAlwaysOn(store,automation,{clock,enabled,provider});
  function create(trigger='timer',overrides={}){
    const d=store.get(job.id);
    return wake.create({confirmed:true,requestId:randomUUID(),jobId:job.id,revision:d.job.revision,agentId:agent.id,taskIds:d.tasks.map(t=>t.id),trigger,...(trigger==='timer'?{intervalSeconds:300}:{}),...overrides});
  }
  function approve(run){
    const c=automation.claim(provider,'test-worker');assert.equal(c.id,run.id);
    automation.finish(c,{outcome:'review',summary:'Owner must verify.'});
    store.task(job.id,c.task_id,{action:'approve',revision:store.get(job.id).job.revision,note:'Owner inspected actual result.'});
  }
  return {store,automation,agent,job,wake,create,approve,clock,advance:ms=>{now+=ms;}};
}
const withFixture=(fn,enabled=true)=>{const f=fixture(':memory:',enabled);try{return fn(f);}finally{f.wake.stop();f.store.close();}};
const github=(char,conclusion='success')=>({sha:char.repeat(40),verification:'observed_only',observedAt:new Date().toISOString(),checks:[{name:'CI',status:'completed',conclusion}],statuses:[],combinedStatus:conclusion==='failure'?'failure':'success',partial:false,pr:null});
const observe=(f,s)=>f.store.saveGithub(f.job.id,f.store.get(f.job.id).job.revision,s);

test('feature disabled without explicit opt-in',()=>withFixture(f=>{
  assert.throws(()=>f.create(),/nicht ausdrücklich aktiviert/);assert.equal(f.wake.tick().processed,0);assert.equal(f.automation.runs().length,0);
},false));
test('timer coalesces downtime and waits for owner approval',()=>withFixture(f=>{
  const r=f.create();f.wake.tick();assert.equal(f.automation.runs().length,0);
  f.advance(900000);f.wake.tick();f.wake.tick();assert.equal(f.automation.runs().length,1);assert.equal(f.wake.list().events.length,1);
  f.advance(300000);f.wake.tick();assert.equal(f.automation.runs().length,1);assert.equal(f.wake.list().events[0].reason,'existing_work_or_review');
  f.approve(f.automation.runs()[0]);f.advance(300000);f.wake.tick();assert.equal(f.automation.runs().length,2);
  assert.equal(f.wake.list().rules.find(x=>x.id===r.id).state,'exhausted');
  f.advance(3000000);f.wake.tick();assert.equal(f.automation.runs().length,2);
}));
test('manual signal is idempotent and cannot bypass project pause',()=>withFixture(f=>{
  const r=f.create('manual'),id=randomUUID();f.store.pauseAll();
  const ignored=f.wake.signal(r.id,{confirmed:true,requestId:id});assert.equal(ignored.reason,'project_or_agent_not_ready');
  f.store.action(f.job.id,{revision:f.store.get(f.job.id).job.revision,action:'start'});
  assert.equal(f.wake.signal(r.id,{confirmed:true,requestId:id}).id,ignored.id);
  const requestId=randomUUID(),queued=f.wake.signal(r.id,{confirmed:true,requestId});
  assert.equal(queued.state,'queued');assert.equal(f.wake.signal(r.id,{confirmed:true,requestId}).id,queued.id);assert.equal(f.automation.runs().length,1);
}));
test('GitHub failure establishes baseline and ignores timestamp-only updates',()=>withFixture(f=>{
  f.create('github_failure');observe(f,github('a','failure'));f.wake.tick();
  observe(f,{...github('a','failure'),observedAt:'2026-12-04T00:00:00Z'});f.wake.tick();assert.equal(f.automation.runs().length,0);
  observe(f,github('b','success'));f.wake.tick();assert.equal(f.automation.runs().length,0);
  observe(f,github('b','failure'));f.wake.tick();f.wake.tick();assert.equal(f.automation.runs().length,1);assert.equal(f.wake.list().events.length,1);
}));
test('changed policy invalidates earlier authorization',()=>withFixture(f=>{
  const r=f.create('manual');f.automation.configure(f.job.id,{confirmed:true,revision:f.store.get(f.job.id).job.revision,provider,maxTurns:2});
  assert.equal(f.wake.signal(r.id,{confirmed:true,requestId:randomUUID()}).reason,'authorization_changed');assert.equal(f.automation.runs().length,0);assert.equal(f.wake.list().rules[0].state,'paused');
}));
test('pause, resume, expiry and optimistic version checks',()=>withFixture(f=>{
  let r=f.create('timer',{expiresInHours:1});
  r=f.wake.control(r.id,{confirmed:true,action:'pause',version:r.version});assert.throws(()=>f.wake.control(r.id,{confirmed:true,action:'resume',version:0}),/neu laden/);
  f.advance(600000);f.wake.tick();assert.equal(f.automation.runs().length,0);
  r=f.wake.control(r.id,{confirmed:true,action:'resume',version:r.version});f.wake.tick();assert.equal(f.automation.runs().length,0);
  f.advance(3600000);f.wake.tick();assert.equal(f.wake.list().rules[0].state,'expired');assert.equal(f.automation.runs().length,0);
}));
test('two SQLite connections and restart cannot replay a due timer',()=>{
  const dir=mkdtempSync(join(tmpdir(),'loop-wake-')),path=join(dir,'db.sqlite'),f=fixture(path);let other;
  try{
    f.create();f.advance(300000);other=new Store(path);
    const a=makeAutomation(other,{clock:f.clock}),w=makeAlwaysOn(other,a,{enabled:true,provider,clock:f.clock});
    f.wake.tick();w.tick();assert.equal(a.runs().length,1);assert.equal(w.list().events.length,1);
    w.stop();other.close();other=null;other=new Store(path);
    const reopened=makeAlwaysOn(other,makeAutomation(other,{clock:f.clock}),{enabled:true,provider,clock:f.clock});
    reopened.tick();assert.equal(reopened.list().events.length,1);reopened.stop();
  }finally{other?.close();f.wake.stop();f.store.close();rmSync(dir,{recursive:true,force:true});}
});
test('overlapping rule cannot run the same task twice',()=>withFixture(f=>{
  const first=f.create('manual'),second=f.create('manual');f.wake.signal(first.id,{confirmed:true,requestId:randomUUID()});
  const run=f.automation.runs()[0];f.approve(run);
  const queued=f.wake.signal(second.id,{confirmed:true,requestId:randomUUID()});assert.notEqual(queued.task_id,run.task_id);assert.equal(f.automation.runs().length,2);
}));

test('HTTP exposes read-only status and rejects non-owner mutations',async()=>{
  const f=fixture(),owner='o'.repeat(64),reader='r'.repeat(64),reporter='p'.repeat(64);
  const server=makeServer({store:f.store,token:owner,readToken:reader,reportToken:reporter,automation:f.automation,alwaysOn:f.wake});
  try{
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const base='http://127.0.0.1:'+server.address().port+'/api/v1/';
    const request=(route,token,body)=>fetch(base+route,{method:body===undefined?'GET':'POST',headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
    const detail=f.store.get(f.job.id);
    const body={confirmed:true,requestId:randomUUID(),jobId:f.job.id,revision:detail.job.revision,agentId:f.agent.id,taskIds:[detail.tasks[0].id],trigger:'manual'};
    assert.equal((await request('always-on',null)).status,401);
    assert.equal((await request('always-on',reader)).status,200);
    assert.equal((await request('always-on',reporter,body)).status,403);
    assert.equal((await request('always-on',reader,body)).status,403);
    const response=await request('always-on',owner,body);assert.equal(response.status,201);
    const rule=await response.json(),signal={confirmed:true,requestId:randomUUID()};
    assert.equal((await request('always-on/'+rule.id+'/signal',reporter,signal)).status,403);
    assert.equal((await request('always-on/'+rule.id+'/signal',reader,signal)).status,403);
    assert.equal((await request('always-on/'+rule.id+'/signal',owner,signal)).status,200);
    const status=await (await request('always-on',reader)).json();
    assert.equal(status.events.length,1);assert.equal(status.rules[0].jobTitle,'Fixture');
  }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));f.wake.stop();f.store.close();}
});

test('provider hold does not consume an authorized task or enqueue model work',()=>withFixture(f=>{
  const r=f.create('manual');
  f.store.db.prepare('INSERT INTO loop_provider_holds VALUES(?,?,?)').run(provider,'usage_limit',f.clock());
  assert.equal(f.wake.signal(r.id,{confirmed:true,requestId:randomUUID()}).reason,'provider_hold');
  assert.equal(f.automation.runs().length,0);
  f.automation.releaseProvider({confirmed:true,provider});
  assert.equal(f.wake.signal(r.id,{confirmed:true,requestId:randomUUID()}).state,'queued');
  assert.equal(f.automation.runs().length,1);
}));
test('failure trigger ignores unrelated successful checks and hands durable evidence to the agent',()=>withFixture(f=>{
  const r=f.create('github_failure');
  observe(f,github('a','success'));f.wake.tick();
  observe(f,github('a','failure'));f.wake.tick();
  const first=f.automation.runs()[0],claim=f.automation.claim(provider,'test-worker');
  assert.equal(claim.id,first.id);
  const handover=f.automation.get(first.id).sessions[0].handover;
  assert.equal(handover.wakeEvent.ruleId,r.id);
  assert.equal(handover.wakeEvent.github.sha,'a'.repeat(40));
  assert.equal(handover.wakeEvent.github.verification,'observed_only');
  assert.equal(handover.wakeEvent.github.failedChecks[0].name,'CI');
  f.automation.finish(claim,{outcome:'review',summary:'Needs owner review.'});
  f.store.task(f.job.id,claim.task_id,{action:'approve',revision:f.store.get(f.job.id).job.revision,note:'Checked evidence.'});
  const s=github('a','failure');
  observe(f,{...s,checks:[...s.checks,{name:'Other',status:'completed',conclusion:'success'}]});f.wake.tick();
  assert.equal(f.automation.runs().length,1);
  observe(f,github('b','failure'));f.wake.tick();
  assert.equal(f.automation.runs().length,2);
}));
test('run deadline cannot extend beyond the rule authorization expiry',()=>withFixture(f=>{
  const r=f.create('manual',{expiresInHours:1});
  f.advance(3599000);
  const event=f.wake.signal(r.id,{confirmed:true,requestId:randomUUID()});
  const run=f.automation.get(event.run_id);
  assert.equal(run.deadline,r.expires_at);
  f.advance(1001);
  assert.equal(f.automation.claim(provider,'late-worker'),null);
  assert.equal(f.automation.get(run.id).state,'blocked');
}));

test('multiple explicitly configured providers remain bound to exact agent and policy',()=>withFixture(f=>{
  const other='claude:wake:owner-model';
  const wake=makeAlwaysOn(f.store,f.automation,{enabled:true,providers:[provider,other],clock:f.clock});
  assert.deepEqual(wake.status().providers,[provider,other]);
  const agent=f.automation.register({confirmed:true,requestId:randomUUID(),name:'Claude reviewer',role:'review',provider:other});
  f.automation.configure(f.job.id,{confirmed:true,revision:f.store.get(f.job.id).job.revision,provider:other});
  const d=f.store.get(f.job.id),body={confirmed:true,requestId:randomUUID(),jobId:f.job.id,revision:d.job.revision,agentId:f.agent.id,taskIds:[d.tasks[0].id],trigger:'manual'};
  assert.throws(()=>wake.create(body),/passender manueller Richtlinie/);
  const r=wake.create({...body,agentId:agent.id});assert.equal(r.provider,other);
  assert.equal(wake.signal(r.id,{confirmed:true,requestId:randomUUID()}).state,'queued');
  assert.equal(f.automation.claim(provider,'wrong-worker'),null);
  assert.ok(f.automation.claim(other,'wake-worker',['manual'],{wakeOnly:true}));
  wake.stop();
}));
test('wake-only claim rejects ordinary manual queued work',()=>withFixture(f=>{
  const d=f.store.get(f.job.id);
  const task=d.tasks.find(t=>t.task_key==='base');
  const r=f.automation.enqueue(f.job.id,{confirmed:true,revision:d.job.revision,taskId:task.id,agentId:f.agent.id,requestId:randomUUID()});
  assert.equal(f.automation.claim(provider,'wake-worker',['manual'],{wakeOnly:true}),null);
  assert.equal(f.automation.claim(provider,'normal-worker').id,r.id);
}));
test('disabled wake SDK provider does not keep authorizing new dispatch',()=>withFixture(f=>{
  const r=f.create('manual');
  const wake=makeAlwaysOn(f.store,f.automation,{enabled:true,providers:['codex:wake:model'],clock:f.clock});
  assert.equal(wake.signal(r.id,{confirmed:true,requestId:randomUUID()}).reason,'authorization_changed');
  assert.equal(f.automation.runs().length,0);wake.stop();
}));

test('disabled always-on lane cannot claim previously queued wake work',()=>withFixture(f=>{
  const r=f.create('manual'),e=f.wake.signal(r.id,{confirmed:true,requestId:randomUUID()});
  assert.equal(f.automation.claim(provider,'disabled-wake',['manual'],{excludeWake:true}),null);
  assert.equal(f.automation.get(e.run_id).state,'queued');
  assert.equal(f.automation.claim(provider,'enabled-wake').id,e.run_id);
}));
test('normal work remains claimable when the wake lane is disabled',()=>withFixture(f=>{
  const d=f.store.get(f.job.id),t=d.tasks.find(t=>t.task_key==='base');
  const r=f.automation.enqueue(f.job.id,{confirmed:true,revision:d.job.revision,taskId:t.id,agentId:f.agent.id,requestId:randomUUID()});
  assert.equal(f.automation.claim(provider,'manual-only',['manual'],{excludeWake:true}).id,r.id);
}));
test('grant change invalidates an undispatched rule',()=>withFixture(f=>{
  const w=makeAlwaysOn(f.store,f.automation,{enabled:true,provider,providerGrants:{[provider]:'budget-1'},clock:f.clock});
  const d=f.store.get(f.job.id),r=w.create({confirmed:true,requestId:randomUUID(),jobId:f.job.id,agentId:f.agent.id,revision:d.job.revision,taskIds:[d.tasks[0].id],trigger:'manual'});
  const changed=makeAlwaysOn(f.store,f.automation,{enabled:true,provider,providerGrants:{[provider]:'budget-2'},clock:f.clock});
  assert.equal(changed.signal(r.id,{confirmed:true,requestId:randomUUID()}).reason,'authorization_changed');
  assert.equal(f.automation.runs().length,0);w.stop();changed.stop();
}));
test('queued wake work cannot run with a changed SDK grant',()=>withFixture(f=>{
  const w=makeAlwaysOn(f.store,f.automation,{enabled:true,provider,providerGrants:{[provider]:'budget-1'},clock:f.clock});
  const d=f.store.get(f.job.id),r=w.create({confirmed:true,requestId:randomUUID(),jobId:f.job.id,agentId:f.agent.id,revision:d.job.revision,taskIds:[d.tasks[0].id],trigger:'manual'});
  const e=w.signal(r.id,{confirmed:true,requestId:randomUUID()});
  assert.equal(f.automation.claim(provider,'sdk-worker',['manual'],{wakeOnly:true,wakeGrant:'budget-2'}),null);
  assert.equal(f.automation.get(e.run_id).reason,'wake_provider_grant_changed');
  assert.equal(f.automation.get(e.run_id).state,'blocked');w.stop();
}));
test('matching SDK grant permits the original bounded review',()=>withFixture(f=>{
  const w=makeAlwaysOn(f.store,f.automation,{enabled:true,provider,providerGrants:{[provider]:'budget-1'},clock:f.clock});
  const d=f.store.get(f.job.id),r=w.create({confirmed:true,requestId:randomUUID(),jobId:f.job.id,agentId:f.agent.id,revision:d.job.revision,taskIds:[d.tasks[0].id],trigger:'manual'});
  const e=w.signal(r.id,{confirmed:true,requestId:randomUUID()});
  assert.equal(f.automation.claim(provider,'sdk-worker',['manual'],{wakeOnly:true,wakeGrant:'budget-1'}).id,e.run_id);w.stop();
}));
test('invalid provider grants and conflicting worker modes fail closed',()=>withFixture(f=>{
  assert.throws(()=>makeAlwaysOn(f.store,f.automation,{enabled:true,provider,providerGrants:{other:'bad'}}),/Invalid wake provider grants/);
  assert.throws(()=>f.automation.claim(provider,'worker',['manual'],{wakeOnly:true,excludeWake:true}),/exklusiv/);
  assert.throws(()=>f.automation.claim(provider,'worker',['manual'],{wakeGrant:'not-a-wake-worker'}),/exklusiv/);
}));
test('execution policy can be read but not changed by reader/reporter credentials',async()=>{
  const f=fixture(),owner='o'.repeat(64),reader='r'.repeat(64),reporter='p'.repeat(64);
  const server=makeServer({store:f.store,token:owner,readToken:reader,reportToken:reporter,automation:f.automation,alwaysOn:f.wake});
  try{
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const url='http://127.0.0.1:'+server.address().port+'/api/v1/jobs/'+f.job.id+'/automation';
    for(const token of [owner,reader,reporter]){
      const res=await fetch(url,{headers:{Authorization:'Bearer '+token}});
      assert.equal(res.status,200);
      const data=await res.json();assert.equal(data.policy.provider,provider);assert.equal(data.job.id,f.job.id);
    }
    assert.equal((await fetch(url)).status,401);
    for(const token of [reader,reporter]){
      const res=await fetch(url,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:'{}'});
      assert.equal(res.status,403);
    }
  }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));f.wake.stop();f.store.close();}
});

test('scheduler rolls back a failed rule and continues processing unrelated rules',()=>withFixture(f=>{
  const first=f.create();
  const other=f.store.create({title:'Independent job',goal:'Review independent work',repository:'example/other',branch:'main',tasks:[{key:'base',title:'Review',acceptance:'Owner checks'}]}).job;
  f.automation.configure(other.id,{confirmed:true,revision:0,provider});
  f.store.action(other.id,{revision:f.store.get(other.id).job.revision,action:'start'});
  const d=f.store.get(other.id);
  f.wake.create({confirmed:true,requestId:randomUUID(),jobId:other.id,revision:d.job.revision,agentId:f.agent.id,taskIds:[d.tasks[0].id],trigger:'timer',intervalSeconds:300});
  const get=f.store.get.bind(f.store);
  f.store.get=id=>{if(id===f.job.id)throw Error('synthetic rule failure');return get(id);};
  f.advance(300000);const result=f.wake.tick();
  assert.equal(result.processed,1);assert.equal(result.failedRuleCount,1);
  assert.equal(f.wake.status().schedulerState,'degraded');assert.deepEqual(f.wake.status().failedRuleIds,[first.id]);
  assert.equal(f.automation.runs().length,1);assert.equal(f.automation.runs()[0].job_id,other.id);
  assert.equal(f.store.db.prepare('SELECT next_at FROM wake_rules WHERE id=?').get(first.id).next_at,first.next_at);
  f.store.get=get;
  f.wake.tick();assert.equal(f.wake.status().schedulerState,'ready');assert.equal(f.wake.status().consecutiveFailures,0);
  assert.equal(f.automation.runs().length,2);
}));
test('scheduler health distinguishes starting, fresh, stale and disabled',()=>withFixture(f=>{
  assert.equal(f.wake.status().schedulerState,'starting');
  f.wake.tick();assert.equal(f.wake.status().schedulerState,'ready');
  assert.equal(f.wake.status().lastSuccessfulTick,f.clock());
  f.advance(15001);assert.equal(f.wake.status().schedulerState,'stale');
  f.wake.tick();assert.equal(f.wake.status().schedulerState,'ready');
  f.wake.stop();assert.equal(f.wake.status().schedulerState,'disabled');
}));
function seedEvents(f,count){
  const rule=f.create('manual');
  f.store.tx(()=>{
    const insert=f.store.db.prepare("INSERT INTO wake_events(id,rule_id,source_key,state,reason,created) VALUES(?,?,?,'ignored','fixture',?)");
    for(let i=0;i<count;i++)insert.run(randomUUID(),rule.id,'fixture-'+i,f.clock());
  });
  return rule;
}
test('archive cursor pagination includes every retained event even with identical timestamps',()=>withFixture(f=>{
  seedEvents(f,205);
  const first=f.wake.archive(),second=f.wake.archive(first.nextCursor);
  assert.equal(first.events.length,200);assert.equal(second.events.length,5);
  assert.equal(second.nextCursor,null);assert.equal(new Set([...first.events,...second.events].map(e=>e.id)).size,205);
  assert.equal(f.wake.status().eventCount,205);
}));
test('archive continuation excludes events inserted after the first page',()=>withFixture(f=>{
  const r=seedEvents(f,201),first=f.wake.archive();
  f.store.db.prepare("INSERT INTO wake_events(id,rule_id,source_key,state,reason,created) VALUES(?,?,?,'ignored','fixture',?)").run('late-event',r.id,'late',f.clock());
  const second=f.wake.archive(first.nextCursor);
  assert.equal(first.events.length+second.events.length,201);
  assert.equal(second.nextCursor,null);assert.ok(!second.events.some(e=>e.id==='late-event'));
  assert.equal(f.wake.status().eventCount,202);
}));
test('empty archive and invalid cursors are explicit',()=>withFixture(f=>{
  assert.deepEqual(f.wake.archive(),{events:[],nextCursor:null,pageSize:200,upperCursor:null});
  for(const cursor of [0,-1,1.5,Infinity,Number.MAX_SAFE_INTEGER+1,'5'])assert.throws(()=>f.wake.archive(cursor),e=>e.status===400);
}));
test('archive endpoint is authenticated and read-only for reporter/reader',async()=>{
  const f=fixture(),owner='o'.repeat(64),reader='r'.repeat(64),reporter='p'.repeat(64);let server;
  try{
    seedEvents(f,201);server=makeServer({store:f.store,token:owner,readToken:reader,reportToken:reporter,automation:f.automation,alwaysOn:f.wake});
    await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
    const url='http://127.0.0.1:'+server.address().port+'/api/v1/always-on/archive';
    assert.equal((await fetch(url)).status,401);
    for(const token of [reader,reporter,owner]){
      const headers={Authorization:'Bearer '+token};
      const first=await (await fetch(url,{headers})).json();
      assert.equal(first.events.length,200);
      const second=await (await fetch(url+'/'+first.nextCursor,{headers})).json();
      assert.equal(second.events.length,1);assert.equal(second.nextCursor,null);
    }
    assert.equal((await fetch(url,{method:'POST',headers:{Authorization:'Bearer '+reader,'Content-Type':'application/json'},body:'{}'})).status,403);
    assert.equal((await fetch(url+'/9999999999999999',{headers:{Authorization:'Bearer '+owner}})).status,400);
  }finally{if(server){server.closeAllConnections();await new Promise(ok=>server.close(ok));}f.wake.stop();f.store.close();}
});

test('revoke on exhausted rule cancels unstarted work without erasing history',()=>withFixture(f=>{
  const base=f.store.get(f.job.id).tasks.find(t=>t.task_key==='base');
  const r=f.create('manual',{taskIds:[base.id]});
  const queued=f.wake.signal(r.id,{confirmed:true,requestId:randomUUID()});
  const exhausted=f.wake.list().rules.find(x=>x.id===r.id);
  assert.equal(exhausted.state,'exhausted');assert.equal(exhausted.revocableRuns,1);
  const revoked=f.wake.control(r.id,{confirmed:true,version:exhausted.version,action:'revoke'});
  assert.equal(revoked.state,'stopped');assert.deepEqual(revoked.revocation,{cancelled:1,uncertain:0});
  assert.equal(f.automation.get(queued.run_id).state,'stopped');
  assert.equal(f.store.get(f.job.id).tasks.find(t=>t.id===base.id).state,'pending');
  assert.equal(f.automation.claim(provider,'after-revoke'),null);
  assert.equal(f.wake.list().events[0].run_id,queued.run_id);
  assert.equal(revoked.revocableRuns,0);
  assert.throws(()=>f.wake.signal(r.id,{confirmed:true,requestId:randomUUID()}),/nicht aktiv/);
}));
test('revoke fences a running claim and requires explicit reconciliation',()=>withFixture(f=>{
  const r=f.create('manual');
  const e=f.wake.signal(r.id,{confirmed:true,requestId:randomUUID()});
  const claim=f.automation.claim(provider,'before-revoke');assert.equal(claim.id,e.run_id);
  const current=f.wake.list().rules.find(x=>x.id===r.id);
  const revoked=f.wake.control(r.id,{confirmed:true,version:current.version,action:'revoke'});
  assert.deepEqual(revoked.revocation,{cancelled:0,uncertain:1});
  assert.equal(f.automation.get(claim.id).state,'uncertain');
  assert.equal(f.automation.finish(claim,{outcome:'review',summary:'Late model result'}).accepted,false);
  assert.equal(f.automation.heartbeat(claim.id,claim.generation),false);
  assert.equal(f.store.get(f.job.id).tasks.find(t=>t.id===claim.task_id).state,'blocked');
  assert.equal(f.automation.claim(provider,'after-revoke'),null);
}));
test('revoke preserves already reviewed results and unrelated manual work',()=>withFixture(f=>{
  const r=f.create('manual');
  const e=f.wake.signal(r.id,{confirmed:true,requestId:randomUUID()});
  f.approve(f.automation.get(e.run_id));
  const detail=f.store.get(f.job.id);
  const next=detail.tasks.find(t=>t.task_key==='next');
  const manual=f.automation.enqueue(f.job.id,{confirmed:true,revision:detail.job.revision,taskId:next.id,agentId:f.agent.id,requestId:randomUUID()});
  const current=f.wake.list().rules.find(x=>x.id===r.id);
  const revoked=f.wake.control(r.id,{confirmed:true,version:current.version,action:'revoke'});
  assert.deepEqual(revoked.revocation,{cancelled:0,uncertain:0});
  assert.equal(f.automation.get(e.run_id).state,'done');
  assert.equal(f.automation.get(manual.id).state,'queued');
  assert.equal(f.automation.claim(provider,'manual-worker').id,manual.id);
}));
test('paused project remains paused when unstarted wake authorization is revoked',()=>withFixture(f=>{
  const r=f.create('manual');
  const e=f.wake.signal(r.id,{confirmed:true,requestId:randomUUID()});
  f.store.pauseAll();
  const current=f.wake.list().rules.find(x=>x.id===r.id);
  const revoked=f.wake.control(r.id,{confirmed:true,version:current.version,action:'revoke'});
  assert.equal(revoked.revocation.cancelled,1);
  assert.equal(f.store.get(f.job.id).job.state,'paused');
  assert.equal(f.automation.get(e.run_id).state,'stopped');
  f.store.action(f.job.id,{revision:f.store.get(f.job.id).job.revision,action:'start'});
  assert.equal(f.automation.claim(provider,'after-resume'),null);
}));
test('revoke also works with expired rule and a previously claimed provider hold',()=>withFixture(f=>{
  const r=f.create('manual',{expiresInHours:1});
  const e=f.wake.signal(r.id,{confirmed:true,requestId:randomUUID()});
  const claim=f.automation.claim(provider,'held-worker');
  f.automation.failure(claim,'usage_limit');
  f.advance(3600001);f.wake.tick();
  const expired=f.wake.list().rules.find(x=>x.id===r.id);assert.equal(expired.state,'expired');
  const revoked=f.wake.control(r.id,{confirmed:true,version:expired.version,action:'revoke'});
  assert.equal(revoked.revocation.uncertain,1);
  f.automation.releaseProvider({confirmed:true,provider});
  assert.equal(f.automation.get(e.run_id).state,'uncertain');
  assert.equal(f.automation.claim(provider,'released-worker'),null);
}));
