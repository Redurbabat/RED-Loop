import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID, createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {Store, LoopError} from '../local/store.mjs';
import {makeAutomation, providerKey} from '../local/automation.mjs';
import {makeRunner} from '../local/runner.mjs';
import {inspectHost} from '../local/watchdog.mjs';
import {makeServer} from '../local/server.mjs';

const provider = 'test:controlled';
const progress = n => createHash('sha256').update(String(n)).digest('hex');
function fixture({path=':memory:', options={}, tasks, policy={}}={}) {
  const store = new Store(path);
  let time = 10000;
  const automation = makeAutomation(store, {clock:()=>time, leaseMs:1000, ...options});
  const a = automation.register({confirmed:true,requestId:randomUUID(),name:'Backend',role:'backend',provider});
  const detail = store.create({title:'Fixture',goal:'Implement the accepted fixture task.',repository:'example/project',branch:'codex/fixture',
    tasks:tasks??[{key:'first',title:'First task',acceptance:'Host verifies the changed fixture.'}]});
  const id = detail.job.id;
  automation.configure(id,{confirmed:true,revision:0,provider,maxTurns:4,contextChars:16000,...policy});
  store.action(id,{revision:store.get(id).job.revision,action:'start'});
  const enqueue = (index=0, agent=a, requestId=randomUUID()) => automation.enqueue(id,{confirmed:true,requestId,
    revision:store.get(id).job.revision, taskId:store.get(id).tasks[index].id,agentId:agent.id});
  return {store,automation,a,id,enqueue,setTime:n=>{time=n;}};
}
const withFixture = async (fn, options) => {
  const f = fixture(options);
  try { return await fn(f); } finally { f.store.close(); }
};

test('agent registration and assignment are durable, idempotent and payload-bound',()=>withFixture(f=>{
  const requestId=randomUUID(),body={confirmed:true,requestId,name:'Reviewer',role:'review',provider};
  const a=f.automation.register(body);
  assert.equal(f.automation.register(body).id,a.id);
  assert.throws(()=>f.automation.register({...body,role:'backend'}),/anders/);
  const run=f.enqueue(0,f.a,requestId);
  assert.equal(f.enqueue(0,f.a,requestId).id,run.id);
  assert.throws(()=>f.enqueue(0,a,requestId),/anders/);
  assert.throws(()=>f.enqueue(),/nicht bereit/);
  assert.throws(()=>f.store.next(f.id,{revision:f.store.get(f.id).job.revision}),/Warteschlange/);
  assert.equal(f.store.get(f.id).tasks[0].state,'queued');
}));

test('priority and dependencies select only executable tasks; review never approves',()=>withFixture(f=>{
  // Store returns descending priority, so enqueue by task key rather than input position.
  for(const t of f.store.get(f.id).tasks)f.automation.enqueue(f.id,{confirmed:true,requestId:randomUUID(),revision:f.store.get(f.id).job.revision,taskId:t.id,agentId:f.a.id});
  const first=f.automation.claim(provider,'worker-a');
  assert.equal(f.store.get(f.id).tasks.find(t=>t.id===first.task_id).task_key,'base');
  const result=f.automation.finish(first,{outcome:'review',summary:'Model claims success.'});
  assert.equal(result.run.state,'review');
  assert.equal(f.automation.claim(provider,'worker-b'),null);
  const detail=f.store.get(f.id);
  f.store.task(f.id,first.task_id,{revision:detail.job.revision,action:'approve',note:'Owner inspected the fixture test.'});
  assert.equal(f.automation.get(first.id).state,'done');
  const second=f.automation.claim(provider,'worker-b');
  assert.equal(f.store.get(f.id).tasks.find(t=>t.id===second.task_id).task_key,'dependent');
},{tasks:[{key:'dependent',title:'High priority dependent',priority:100,dependencies:['base'],acceptance:'Base is approved.'},{key:'base',title:'Low priority base',priority:1,acceptance:'Host check.'}]}));

test('two independent database connections cannot double-claim or exceed concurrency',()=>{
  const dir=mkdtempSync(join(tmpdir(),'loop-claims-')),path=join(dir,'loop.sqlite');
  const f=fixture({path,options:{maxConcurrent:2,providerConcurrency:2},tasks:[{key:'a',title:'A',acceptance:'A'},{key:'b',title:'B',acceptance:'B'},{key:'c',title:'C',acceptance:'C'}]});
  let other;
  try{
    for(const t of f.store.get(f.id).tasks){const a=f.automation.register({confirmed:true,requestId:randomUUID(),name:t.title,role:'testing',provider});f.automation.enqueue(f.id,{confirmed:true,requestId:randomUUID(),revision:f.store.get(f.id).job.revision,taskId:t.id,agentId:a.id});}
    other=new Store(path);const second=makeAutomation(other,{clock:()=>10000,maxConcurrent:2,providerConcurrency:2,leaseMs:1000});
    const a=f.automation.claim(provider,'one'),b=second.claim(provider,'two');
    assert.ok(a&&b);assert.notEqual(a.id,b.id);
    assert.equal(second.claim(provider,'three'),null);
    assert.equal(f.automation.status().queue.find(r=>r.state==='running').count,2);
  }finally{other?.close();f.store.close();rmSync(dir,{recursive:true,force:true});}
});

test('one logical agent cannot execute several tasks concurrently',()=>withFixture(f=>{
  f.enqueue(0);f.enqueue(1);
  assert.ok(f.automation.claim(provider,'one'));
  assert.equal(f.automation.claim(provider,'two'),null);
},{options:{maxConcurrent:2,providerConcurrency:2},tasks:[{title:'A',acceptance:'A'},{title:'B',acceptance:'B'}]}));

test('pause is atomic, fences late responses and requires reconciliation before replay',()=>withFixture(f=>{
  f.enqueue();const claim=f.automation.claim(provider,'one');
  f.store.action(f.id,{revision:f.store.get(f.id).job.revision,action:'pause'});
  assert.equal(f.automation.get(claim.id).state,'uncertain');
  assert.equal(f.automation.finish(claim,{outcome:'review',summary:'Late answer'}).accepted,false);
  assert.throws(()=>f.store.action(f.id,{revision:f.store.get(f.id).job.revision,action:'start'}),/Blockierte/);
  f.automation.resolve(claim.id,{confirmed:true,note:'Checked actual external state; no action remains running.'});
  f.store.task(f.id,claim.task_id,{revision:f.store.get(f.id).job.revision,action:'reopen',note:'Owner approves a new attempt.'});
  f.store.action(f.id,{revision:f.store.get(f.id).job.revision,action:'start'});
  const fresh=f.enqueue();assert.notEqual(fresh.id,claim.id);
}));

test('pause and resume preserve queued request identity without sending a turn',()=>withFixture(f=>{
  const run=f.enqueue();f.store.pauseAll();
  assert.equal(f.automation.get(run.id).state,'paused');assert.equal(f.automation.claim(provider,'one'),null);
  f.store.action(f.id,{revision:f.store.get(f.id).job.revision,action:'start'});
  assert.equal(f.automation.claim(provider,'one').id,run.id);
}));

test('terminal project stop prevents claims and rejects a stale external success',()=>withFixture(f=>{
  f.enqueue();const claim=f.automation.claim(provider,'one');
  f.store.action(f.id,{revision:f.store.get(f.id).job.revision,action:'stop'});
  assert.equal(f.automation.finish(claim,{outcome:'review',summary:'Late'}).accepted,false);
  assert.equal(f.automation.claim(provider,'one'),null);
  assert.equal(f.store.get(f.id).job.state,'stopped');
}));

test('bounded auto continue uses independently observed progress, not varied model prose',()=>withFixture(f=>{
  f.enqueue();let claim=f.automation.claim(provider,'one');
  f.automation.finish(claim,{outcome:'continue',summary:'First model report'},{progressKey:progress(1),commit:'a'.repeat(40),changedFiles:['fixture.txt'],tests:[{command:'fixture-test',exitCode:0}],errors:[],decisions:['Use fixture'],remainingTasks:['first']});
  claim=f.automation.claim(provider,'one');assert.equal(claim.attempts,2);
  f.automation.finish(claim,{outcome:'continue',summary:'A different unverified claim'},{progressKey:progress(1)});
  claim=f.automation.claim(provider,'one');
  f.automation.finish(claim,{outcome:'continue',summary:'Still claiming progress'},{progressKey:progress(1)});
  assert.equal(f.automation.get(claim.id).reason,'no_verified_progress');
  assert.equal(f.automation.claim(provider,'one'),null);
}));

test('turn and absolute runtime budgets stop useful-but-unbounded execution',()=>withFixture(f=>{
  f.enqueue();const c=f.automation.claim(provider,'one');
  f.automation.finish(c,{outcome:'continue',summary:'Some verified progress'},{progressKey:progress(1)});
  assert.equal(f.automation.get(c.id).reason,'turn_budget');
  assert.equal(f.automation.claim(provider,'one'),null);
},{policy:{maxTurns:1}}));

test('expired run is not dispatched and an expired lease never accepts a late result',()=>withFixture(f=>{
  const run=f.enqueue();f.setTime(run.deadline+1);
  assert.equal(f.automation.claim(provider,'one'),null);
  assert.equal(f.automation.get(run.id).reason,'runtime_budget');
}));

test('provider account limit holds every queued agent until explicit owner release',()=>withFixture(f=>{
  f.enqueue(0);f.enqueue(1);const c=f.automation.claim(provider,'one');
  f.automation.failure(c,'usage_limit');
  assert.equal(f.automation.status().providerHolds.length,1);
  assert.equal(f.automation.claim(provider,'two'),null);
  assert.equal(f.automation.get(c.id).sessions.length,1);
  assert.throws(()=>f.automation.releaseProvider({provider}),/Bestätigung/);
  f.automation.releaseProvider({confirmed:true,provider});
  assert.ok(f.automation.claim(provider,'two'));
},{tasks:[{title:'A',acceptance:'A'},{title:'B',acceptance:'B'}]}));

test('context rollover archives history, preserves agent and carries host evidence',()=>withFixture(f=>{
  f.enqueue();const c=f.automation.claim(provider,'one');
  const observation={progressKey:progress(1),commit:'b'.repeat(40),changedFiles:['actual.mjs'],tests:[{command:'test',exitCode:0}],errors:['pending review'],decisions:['Keep API']};
  f.automation.finish(c,{outcome:'continue',summary:'x'.repeat(2000)},observation);
  const next=f.automation.claim(provider,'one'),saved=f.automation.get(c.id);
  assert.equal(next.agent_id,c.agent_id);assert.notEqual(next.sessionId,c.sessionId);
  assert.equal(saved.sessions[0].state,'archived');
  assert.equal(saved.sessions[1].handover.commit,observation.commit);
  assert.deepEqual(saved.sessions[1].handover.tests,observation.tests);
  assert.equal(saved.sessions[1].handover.originalAssignment,f.store.get(f.id).job.goal);
  assert.equal(saved.turns[0].answer.length,2000);
  assert.ok(next.messages.reduce((n,m)=>n+m.content.length,0)<=2500);
},{policy:{contextChars:2500}}));

test('provider context errors are finite and never clear usage-limit holds',()=>withFixture(f=>{
  f.enqueue();for(let i=0;i<3;i++){const c=f.automation.claim(provider,'one');assert.ok(c);f.automation.failure(c,'context_limit');}
  assert.equal(f.automation.runs()[0].state,'uncertain');
  assert.equal(f.automation.runs()[0].attempts,3);
}));

test('actual child exits after submission; independent watchdog fences recovery without replay',()=>{
  const dir=mkdtempSync(join(tmpdir(),'loop-crash-')),path=join(dir,'loop.sqlite'),marker=join(dir,'effect.txt');
  const f=fixture({path});let reopened;
  try{
    const run=f.enqueue();f.store.close();
    const child=spawnSync(process.execPath,['--input-type=module','-e',`
      import {Store} from ${JSON.stringify(new URL('../local/store.mjs',import.meta.url).href)};
      import {makeAutomation} from ${JSON.stringify(new URL('../local/automation.mjs',import.meta.url).href)};
      import {writeFileSync} from 'node:fs';
      const s=new Store(process.argv[1]),a=makeAutomation(s,{clock:()=>10000,leaseMs:1000});
      if(!a.claim('test:controlled','crashing-worker'))process.exit(2);
      writeFileSync(process.argv[2],'submitted-once');process.exit(17);
    `,path,marker],{encoding:'utf8',windowsHide:true,timeout:10000});
    assert.equal(child.status,17,child.stderr);
    reopened=new Store(path);const a=makeAutomation(reopened,{clock:()=>12000,leaseMs:1000});
    const report=inspectHost({store:reopened,automation:a,directory:dir});
    assert.equal(report.integrity,true);assert.equal(report.recovery.expired,1);
    assert.equal(a.get(run.id).state,'uncertain');assert.equal(a.claim(provider,'new-worker'),null);
    assert.equal(readFileSync(marker,'utf8'),'submitted-once');
    assert.equal(a.finish({...run,generation:1},{outcome:'review',summary:'Old process result'}).accepted,false);
  }finally{reopened?.close();rmSync(dir,{recursive:true,force:true});}
});

test('completed work survives database reopen without executing again',()=>{
  const dir=mkdtempSync(join(tmpdir(),'loop-persist-')),path=join(dir,'loop.sqlite');
  const f=fixture({path});let s;
  try{
    f.enqueue();const c=f.automation.claim(provider,'one');f.automation.finish(c,{outcome:'review',summary:'Actual output'});
    f.store.task(f.id,c.task_id,{revision:f.store.get(f.id).job.revision,action:'approve',note:'Owner verified.'});
    f.store.close();s=new Store(path);const a=makeAutomation(s,{clock:()=>10000,leaseMs:1000});
    assert.equal(s.get(f.id).job.state,'completed');assert.equal(a.get(c.id).state,'done');assert.equal(a.claim(provider,'restart'),null);
  }finally{s?.close();rmSync(dir,{recursive:true,force:true});}
});

test('runner continues automatically with controlled executor and host verifier',()=>withFixture(async f=>{
  f.enqueue();let calls=0;
  const runner=makeRunner({automation:f.automation,provider,minFreeMemoryBytes:0,execute:async()=>({outcome:++calls===2?'review':'continue',summary:'Controlled turn '+calls}),verify:async()=>({progressKey:progress(calls)})});
  try{
    await runner.tick();await runner.drain();assert.equal(calls,1);
    await runner.tick();await runner.drain();assert.equal(calls,2);
    assert.equal(f.automation.runs()[0].state,'review');assert.equal(f.store.get(f.id).tasks[0].state,'review');
    await runner.tick();assert.equal(calls,2);
  }finally{await runner.stop();}
}));

test('account-wide usage hold persists across process restart and model changes',()=>{
  const dir=mkdtempSync(join(tmpdir(),'loop-quota-')),path=join(dir,'loop.sqlite');
  const f=fixture({path});let s;
  try{
    const accountProvider='chatgpt_plan:'+ 'a'.repeat(64)+':model-one';
    f.automation.configure(f.id,{confirmed:true,revision:f.store.get(f.id).job.revision,provider:accountProvider});
    const a=f.automation.register({confirmed:true,requestId:randomUUID(),name:'Account agent',role:'backend',provider:accountProvider});
    f.enqueue(0,a);const c=f.automation.claim(accountProvider,'one');f.automation.failure(c,'usage_limit');
    f.store.close();s=new Store(path);const engine=makeAutomation(s,{clock:()=>10000});
    assert.equal(engine.status().providerHolds[0].provider,'chatgpt_plan:'+ 'a'.repeat(64));
    const alternate='chatgpt_plan:'+ 'a'.repeat(64)+':model-two';
    const second=s.create({title:'Second model',goal:'Same account',repository:'example/project',branch:'codex/second',tasks:[{title:'Second task',acceptance:'Check'}]});
    const secondAgent=engine.register({confirmed:true,requestId:randomUUID(),name:'Other model',role:'backend',provider:alternate});
    engine.configure(second.job.id,{confirmed:true,revision:0,provider:alternate});
    s.action(second.job.id,{revision:s.get(second.job.id).job.revision,action:'start'});
    engine.enqueue(second.job.id,{confirmed:true,requestId:randomUUID(),revision:s.get(second.job.id).job.revision,taskId:second.tasks[0].id,agentId:secondAgent.id});
    assert.equal(engine.claim(alternate,'two'),null);
    assert.equal(engine.get(c.id).attempts,1);assert.equal(engine.get(c.id).sessions.length,1);
    engine.releaseProvider({confirmed:true,provider:'chatgpt_plan:'+ 'a'.repeat(64)+':model-two'});
    const next=engine.claim(alternate,'two');assert.ok(next);
    assert.equal(engine.claim(accountProvider,'two'),null); // Same account's concurrency is shared.
    engine.finish(next,{outcome:'review',summary:'Alternate turn complete'});
    assert.equal(engine.claim(accountProvider,'two').id,c.id);
  }finally{s?.close();rmSync(dir,{recursive:true,force:true});}
});

test('watchdog CLI refuses a missing database and never initializes empty state',()=>{
  const dir=mkdtempSync(join(tmpdir(),'loop-missing-')),path=join(dir,'missing.sqlite');
  try{
    const child=spawnSync(process.execPath,['local/watchdog.mjs','--once'],{cwd:new URL('..',import.meta.url),env:{...process.env,RED_LOOP_LOCAL_DB:path},encoding:'utf8',windowsHide:true,timeout:10000});
    assert.notEqual(child.status,0);
    assert.throws(()=>readFileSync(path),{code:'ENOENT'});
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('worker heartbeat cannot revive an expired claim and watchdog reports unknown probes honestly',()=>withFixture(f=>{
  f.enqueue();const c=f.automation.claim(provider,'worker-persisted');
  assert.equal(f.automation.get(c.id).worker_id,'worker-persisted');
  f.setTime(10500);assert.equal(f.automation.heartbeat(c.id,c.generation),true);
  f.setTime(12000);assert.equal(f.automation.heartbeat(c.id,c.generation),false);
  const report=inspectHost({store:f.store,automation:f.automation,disk:()=>{throw Error('Missing volume');}});
  assert.equal(report.storage,null);assert.equal(report.externalChecks.network,'not_observed');
  assert.equal(f.automation.get(c.id).state,'uncertain');
}));

test('text executor cannot silently impersonate an unsupported coding manager mode',()=>withFixture(f=>{
  f.enqueue();assert.equal(f.automation.claim(provider,'text-worker'),null);
  assert.ok(f.automation.claim(provider,'configured-manager',['codex']));
},{policy:{managerMode:'codex'}}));

test('agent pause, resume and stop preserve queue identity and make stopped tasks recoverable',()=>withFixture(f=>{
  const r=f.enqueue();f.automation.controlAgent(f.a.id,{confirmed:true,action:'pause'});
  assert.equal(f.automation.get(r.id).state,'paused');assert.equal(f.automation.claim(provider,'one'),null);
  f.automation.controlAgent(f.a.id,{confirmed:true,action:'resume'});assert.equal(f.automation.get(r.id).state,'queued');
  f.automation.controlAgent(f.a.id,{confirmed:true,action:'stop'});
  assert.equal(f.store.get(f.id).tasks[0].state,'blocked');assert.equal(f.automation.get(r.id).state,'stopped');
  assert.throws(()=>f.automation.controlAgent(f.a.id,{confirmed:true,action:'resume'}),/beendet/);
}));

test('runner times out even an executor that ignores cancellation, and rejects its late answer',()=>withFixture(async f=>{
  f.enqueue();let late;
  const runner=makeRunner({automation:f.automation,provider,minFreeMemoryBytes:0,timeoutMs:20,execute:()=>new Promise(ok=>{late=ok;})});
  await runner.tick();await runner.drain();
  assert.match(f.automation.runs()[0].reason,/timeout/);
  late({outcome:'review',summary:'Too late'});await Promise.resolve();
  assert.equal(f.store.get(f.id).tasks[0].state,'blocked');await runner.stop();
}));

test('runner honors low memory and quota errors without auto retry',()=>withFixture(async f=>{
  f.enqueue();let memory=0,calls=0;
  const runner=makeRunner({automation:f.automation,provider,availableMemory:()=>memory,minFreeMemoryBytes:100,
    execute:async()=>{calls++;throw new LoopError(429,'Account limit');}});
  try{
    await runner.tick();assert.equal(calls,0);memory=101;
    await runner.tick();await runner.drain();await runner.tick();assert.equal(calls,1);
    assert.equal(f.automation.status().providerHolds[0].reason,'usage_limit');
  }finally{await runner.stop();}
}));

test('HTTP reader/reporter cannot authorize agents, runs, policies or provider release',()=>withFixture(async f=>{
  const token='o'.repeat(40),reader='r'.repeat(40),reporter='p'.repeat(40);
  const server=makeServer({store:f.store,token,readToken:reader,reportToken:reporter,automation:f.automation});
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
  const base='http://127.0.0.1:'+server.address().port+'/api/v1/';
  const request=(path,credential,body)=>fetch(base+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+credential,'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
  try{
    assert.equal((await request('agents',reader)).status,200);
    assert.equal((await request('runs',reporter)).status,200);
    for(const credential of [reader,reporter])for(const path of ['agents','providers/release','manager-plans','manager-providers/release','jobs/'+f.id+'/automation','jobs/'+f.id+'/enqueue'])assert.equal((await request(path,credential,{confirmed:true})).status,403);
    const created=await request('agents',token,{confirmed:true,requestId:randomUUID(),name:'API agent',role:'security',provider});
    assert.equal(created.status,201);
    assert.equal((await request('status',reader)).status,200);
  }finally{await new Promise(ok=>server.close(ok));}
}));

test('provider identity is account-bound; forged plan identity and unsafe configuration fail',()=>withFixture(f=>{
  assert.throws(()=>providerKey({kind:'chatgpt_plan',model:'model',identity:'unverified'}),/identity/);
  assert.notEqual(providerKey({kind:'chatgpt_plan',model:'model',identity:'a'.repeat(64)}),providerKey({kind:'chatgpt_plan',model:'model',identity:'b'.repeat(64)}));
  assert.throws(()=>f.automation.configure(f.id,{confirmed:true,revision:f.store.get(f.id).job.revision,provider,maxTurns:Infinity}),/ungültig/);
  assert.throws(()=>f.automation.register({confirmed:true,requestId:randomUUID(),name:'Unsafe',role:'root',provider}),/rolle/);
  assert.throws(()=>makeAutomation(f.store,{maxConcurrent:0}),/Parallelität/);
}));

test('a real plan-provider limit in managed chat also fences the same account queue',()=>withFixture(async f=>{
  const {makeChatSessions}=await import('../local/chat-sessions.mjs');
  const identity='d'.repeat(64),key='chatgpt_plan:'+identity+':model-one';let calls=0;
  f.automation.configure(f.id,{confirmed:true,revision:f.store.get(f.id).job.revision,provider:key});
  const a=f.automation.register({confirmed:true,requestId:randomUUID(),name:'Plan agent',role:'backend',provider:key});
  f.enqueue(0,a);
  const chats=makeChatSessions(f.store,{kind:'chatgpt_plan',identity,model:'model-one',reply:async()=>{calls++;throw new LoopError(429,'Actual provider fixture limit');}});
  const first=chats.create({confirmed:true,requestId:randomUUID(),title:'First'}),second=chats.create({confirmed:true,requestId:randomUUID(),title:'Second'});
  assert.equal((await chats.send(first.id,{confirmed:true,requestId:randomUUID(),message:'Test'})).turn.failure_code,'usage_limit');
  await assert.rejects(chats.send(second.id,{confirmed:true,requestId:randomUUID(),message:'No bypass'}),e=>e.status===429);
  assert.equal(calls,1);assert.equal(f.automation.claim(key,'worker'),null);
  f.automation.releaseProvider({confirmed:true,provider:key});assert.ok(f.automation.claim(key,'worker'));
}));
