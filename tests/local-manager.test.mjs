import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,writeFileSync,existsSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {Store,LoopError} from '../local/store.mjs';
import {makeManager} from '../local/manager.mjs';
import {makeAutomation} from '../local/automation.mjs';
import {inspectHost} from '../local/watchdog.mjs';
import {makeCodexPlanner,makeClaudePlanner,sdkEnvironment} from '../local/sdk-planners.mjs';
import {makeRepositories} from '../local/repositories.mjs';
import {makeChatSessions} from '../local/chat-sessions.mjs';
import {makeModelCapacity,activeModelRequests} from '../local/model-capacity.mjs';
import {directoryIdentity,sameDirectory} from '../local/path-identity.mjs';

const snapshot={repository:'owner/project',branch:'main',commit:'a'.repeat(40),trackedClean:true,changes:[]};
const codexPolicy=workingDirectory=>({sandbox_mode:null,default_permissions:'red_loop_manager',permissions:{red_loop_manager:{filesystem:{':root':'deny',[workingDirectory]:'read'},network:{enabled:false}}},features:{shell_tool:false,js_repl:false,multi_agent:false,multi_agent_v2:false,apps:false},mcp_servers:{}});
const plan={summary:'Implement and verify the requested change.',tasks:[{key:'implementation',title:'Implement fixture',acceptance:'Run the actual fixture test and record commit.',role:'backend',priority:10,dependencies:[]},{key:'test',title:'Review fixture',acceptance:'Verify committed diff independently.',role:'testing',priority:20,dependencies:['implementation']}]};
const input=mode=>({confirmed:true,requestId:randomUUID(),title:'Manager fixture',goal:'Fix fixture safely',repository:'owner/project',branch:'codex/manager-test',mode,plan});
function setup(options={}) {
  const store=new Store(':memory:');
  const manager=makeManager(store,{inspectRepository:()=>snapshot,...options});
  return {store,manager};
}

test('directory identity accepts drive spelling aliases while rejecting different physical directories',()=>{
  const dir=mkdtempSync(join(tmpdir(),'loop-path-id-')),a=join(dir,'first'),b=join(dir,'second');
  try{
    mkdirSync(a);mkdirSync(b);assert.notEqual(directoryIdentity(a),directoryIdentity(b));
    assert.equal(sameDirectory(a,a),true);assert.equal(sameDirectory(a,b),false);
    assert.equal(sameDirectory(a,join(dir,'missing')),false);
    if(process.platform==='win32'){
      const alias=(a[0]===a[0].toUpperCase()?a[0].toLowerCase():a[0].toUpperCase())+a.slice(1);
      assert.notEqual(alias,a);assert.equal(sameDirectory(a,alias),true);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('all five manager modes plan separately, persist review, and apply one paused job',async()=>{
  for(const mode of ['manual','codex','claude','codex_claude_review','claude_codex_review']){
    const calls=[];
    const provider=kind=>({async plan(prompt,schema){calls.push({kind,prompt});return {value:schema.required.includes('accepted')?{accepted:true,issues:[]}:plan,sessionId:kind+'-session'};}});
    const {store,manager}=setup({providers:{codex:provider('codex'),claude:provider('claude')}});
    try{
      const body=input(mode),p=await manager.create(body);
      assert.equal(p.state,'ready');assert.equal(store.jobs().length,0);
      assert.equal(calls.length,mode==='manual'?0:mode.endsWith('_review')?2:1);
      if(mode.endsWith('_review'))assert.notEqual(calls[0].kind,calls[1].kind);
      assert.equal(p.snapshot.commit,snapshot.commit);
      assert.equal((await manager.create(body)).id,p.id);assert.equal(calls.length,p.sessions.length);
      const result=manager.apply(p.id,{confirmed:true});
      assert.equal(result.job.job.state,'paused');assert.equal(result.job.tasks.length,2);
      assert.equal(manager.apply(p.id,{confirmed:true}).job.job.id,result.job.job.id);
      assert.equal(store.jobs().length,1);
      assert.equal(manager.report(p.id).completed,false);
      assert.equal(manager.report(p.id).hostEvidence.length,0);
      assert.throws(()=>manager.apply(p.id,{}),/Bestätigung/);
    }finally{store.close();}
  }
});

test('one database model limit covers chats, managers and advisory reservations',async()=>{
  const store=new Store(':memory:');let finish;
  try{
    const chats=makeChatSessions(store,{model:'fixture',reply:()=>new Promise(ok=>{finish=ok;})},{maxConcurrent:1});
    const c=chats.create({confirmed:true,requestId:randomUUID(),title:'Capacity'});
    const pending=chats.send(c.id,{confirmed:true,requestId:randomUUID(),message:'Fixture'});
    assert.equal(activeModelRequests(store.db),1);
    const capacity=makeModelCapacity(store,1);
    assert.throws(()=>capacity.reserve('advisor'),/parallelität/);
    const manager=makeManager(store,{inspectRepository:()=>snapshot,maxConcurrent:1,providers:{codex:{plan:async()=>({value:plan})}}});
    await assert.rejects(manager.create(input('codex')),/parallelität/);
    finish('Completed controlled reply');await pending;
    const reservation=capacity.reserve('advisor');assert.equal(activeModelRequests(store.db),1);
    await assert.rejects(chats.send(c.id,{confirmed:true,requestId:randomUUID(),message:'Blocked by advisor'}),/beschäftigt/);
    capacity.release(reservation);assert.equal(activeModelRequests(store.db),0);
    assert.equal((await manager.create(input('codex'))).state,'ready');
  }finally{store.close();}
});

test('review rejection never creates jobs or treats a model verdict as code completion',async()=>{
  const {store,manager}=setup({providers:{codex:{plan:async()=>({value:plan})},claude:{plan:async()=>({value:{accepted:false,issues:['No sufficient acceptance criteria.']}})}}});
  try{
    const p=await manager.create(input('codex_claude_review'));
    assert.equal(p.state,'rejected');assert.throws(()=>manager.apply(p.id,{confirmed:true}),/nicht.*bereit/);
    assert.equal(store.jobs().length,0);
  }finally{store.close();}
});

test('manager rejects cyclic or duplicate model plans and unavailable provider modes',async()=>{
  const bad={...plan,tasks:plan.tasks.map(t=>({...t,dependencies:['test']}))};
  const {store,manager}=setup({providers:{codex:{plan:async()=>({value:bad})}}});
  try{
    const p=await manager.create(input('codex'));assert.equal(p.state,'uncertain');assert.equal(store.jobs().length,0);
    await assert.rejects(manager.create(input('claude')),/nicht konfiguriert/);
    await assert.rejects(manager.create({...input('manual'),plan:bad}),/zyklische/);
  }finally{store.close();}
});

test('manager plan idempotency rejects changed payloads and quota hold prevents automatic retries',async()=>{
  let calls=0;
  const {store,manager}=setup({providers:{codex:{plan:async()=>{calls++;throw new LoopError(429,'limit');}}}});
  try{
    const body=input('codex'),p=await manager.create(body);assert.equal(p.state,'paused_limit');
    assert.equal((await manager.create(body)).id,p.id);assert.equal(calls,1);
    await assert.rejects(manager.create({...body,goal:'Different'}),/anders/);
    await assert.rejects(manager.create(input('codex')),/pausiert/);
    assert.throws(()=>manager.release({provider:'codex'}),/freigabe/);
    manager.release({confirmed:true,provider:'codex'});
    assert.equal(manager.get(p.id).state,'paused_limit');assert.equal(calls,1);
  }finally{store.close();}
});

test('manager timeout and stop fence late SDK answers and preserve truthful state',async()=>{
  let release;
  const {store,manager}=setup({timeoutMs:20,providers:{codex:{plan:()=>new Promise(ok=>{release=ok;})}}});
  try{
    const result=await manager.create(input('codex'));assert.equal(result.state,'uncertain');
    assert.match(result.failure,/timeout/);release({value:plan});await Promise.resolve();assert.equal(manager.get(result.id).state,'uncertain');
    const pending=manager.create(input('codex'));
    await new Promise(ok=>setTimeout(ok,1));
    const running=manager.list().find(p=>p.state==='planning');assert.ok(running);
    manager.control(running.id,{confirmed:true,action:'stop'});
    assert.equal((await pending).state,'stopped');assert.equal(store.jobs().length,0);
  }finally{store.close();}
});

test('plan-to-job insertion is atomic even if a nested operation fails',async()=>{
  const {store,manager}=setup();
  try{
    const p=await manager.create(input('manual'));
    const original=store.event.bind(store);
    store.event=(job,kind,detail)=>{if(kind==='manager_plan_applied')throw Error('Injected persistence failure');return original(job,kind,detail);};
    assert.throws(()=>manager.apply(p.id,{confirmed:true}),/persistence failure/);
    assert.equal(store.jobs().length,0);assert.equal(manager.get(p.id).state,'ready');
    store.event=original;assert.equal(manager.apply(p.id,{confirmed:true}).job.job.state,'paused');
  }finally{store.close();}
});

test('independent watchdog marks a crashed manager deadline uncertain without replay',async()=>{
  const {store,manager}=setup();
  try{
    const p=await manager.create(input('manual'));
    store.db.prepare("UPDATE loop_manager_plans SET state='planning',deadline=0 WHERE id=?").run(p.id);
    const report=inspectHost({store,automation:makeAutomation(store)});
    assert.equal(report.recovery.managersExpired,1);assert.equal(manager.get(p.id).state,'uncertain');
    assert.equal(store.jobs().length,0);
  }finally{store.close();}
});

test('official Codex SDK planner disables write/tools/network and strips server secrets',async()=>{
  let clientOptions,threadOptions,turnOptions;
  class FakeCodex {
    constructor(options){clientOptions=options;}
    startThread(options){threadOptions=options;return {id:'codex-thread',async run(prompt,options){turnOptions=options;return {finalResponse:JSON.stringify(plan),usage:{input_tokens:1}};}};}
  }
  const planner=await makeCodexPlanner({model:'owner-model',workingDirectory:'isolated-dir',CodexClass:FakeCodex,readConfiguration:async()=>codexPolicy('isolated-dir'),environment:{PATH:'trusted',RED_LOOP_LOCAL_TOKEN:'private',GITHUB_TOKEN:'private',OPENAI_API_KEY:'private'}});
  assert.equal((await planner.plan('Plan only',{},new AbortController().signal)).sessionId,'codex-thread');
  assert.equal(threadOptions.sandboxMode,undefined);assert.equal(threadOptions.approvalPolicy,'never');assert.equal(threadOptions.networkAccessEnabled,undefined);
  assert.equal(clientOptions.config.default_permissions,'red_loop_manager');
  assert.ok(clientOptions.configOverrides.includes('permissions.red_loop_manager.filesystem={":root"="deny","isolated-dir"="read"}'));
  assert.equal(clientOptions.config.features.shell_tool,false);assert.ok(clientOptions.configOverrides.includes('mcp_servers={}'));
  assert.deepEqual(clientOptions.env,{PATH:'trusted'});assert.ok(turnOptions.signal);
});

test('official Claude SDK planner disables all tools/MCP/hooks and bounds usage',async()=>{
  let options;
  async function* fakeQuery(request){options=request.options;yield {type:'result',subtype:'success',is_error:false,structured_output:plan,session_id:'claude-session',total_cost_usd:0};}
  const planner=await makeClaudePlanner({model:'owner-model',workingDirectory:'isolated-dir',maxBudgetUsd:0.25,queryFunction:fakeQuery,environment:{PATH:'trusted',RED_LOOP_LOCAL_TOKEN:'private',ANTHROPIC_API_KEY:'private'}});
  assert.equal((await planner.plan('Plan only',{},new AbortController().signal)).sessionId,'claude-session');
  assert.deepEqual(options.tools,[]);assert.deepEqual(options.disallowedTools,['*']);assert.equal(options.strictMcpConfig,true);
  assert.deepEqual(options.settingSources,[]);assert.equal(options.settings.disableAllHooks,true);assert.equal(options.maxBudgetUsd,0.25);
  assert.equal((await options.canUseTool('Bash',{})).behavior,'deny');assert.deepEqual(options.env,{PATH:'trusted'});
  await assert.rejects(makeClaudePlanner({model:'model',workingDirectory:'dir',queryFunction:fakeQuery}),/approved budget/);
});

test('SDK exceptions are sanitized and real limit failures retain their pause signal',async()=>{
  class FakeCodex {startThread(){return {run:async()=>{throw Error('usage limit token=do-not-expose');}};}}
  const planner=await makeCodexPlanner({model:'model',workingDirectory:'dir',CodexClass:FakeCodex,readConfiguration:async()=>codexPolicy('dir')});
  await assert.rejects(planner.plan('plan',{}),e=>e.status===429&&!e.message.includes('do-not-expose'));
  assert.deepEqual(sdkEnvironment({RED_LOOP_REPORT_TOKEN:'x',GIT_SSH_COMMAND:'unsafe',PATH:'trusted'}),{PATH:'trusted'});
});

test('actual Git inspection sees tracked changes without executing repository filters or fsmonitor',()=>{
  const dir=mkdtempSync(join(tmpdir(),'loop-repo-')),repo=join(dir,'checkout'),privateDirectory=join(dir,'private');
  mkdirSync(repo);
  const git=(...args)=>{const r=spawnSync('git',['-c','commit.gpgSign=false','-c','core.hooksPath='+join(dir,'no-hooks'),...args],{cwd:repo,encoding:'utf8',windowsHide:true,timeout:10000});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
  try{
    git('init','-b','main');git('config','user.name','Fixture');git('config','user.email','fixture@example.invalid');
    writeFileSync(join(repo,'fixture.txt'),'first');writeFileSync(join(repo,'.gitattributes'),'fixture.txt filter=hostile\n');
    git('add','fixture.txt','.gitattributes');git('commit','-m','Fixture baseline');
    const marker=join(dir,'must-not-run'),script=join(dir,'hostile.cjs');
    writeFileSync(script,'require("node:fs").writeFileSync('+JSON.stringify(marker)+',"executed");process.exit(42);');
    const command='"'+process.execPath+'" "'+script+'"';
    git('config','filter.hostile.clean',command);git('config','filter.hostile.required','true');git('config','core.fsmonitor',command);
    writeFileSync(join(repo,'fixture.txt'),'changed');
    const repositories=makeRepositories({repositories:{'owner/project':repo},privateDirectory});
    const observed=repositories.inspect('owner/project');
    assert.equal(observed.branch,'main');assert.match(observed.commit,/^[a-f0-9]{40}$/);assert.equal(observed.trackedClean,false);
    assert.equal(existsSync(marker),false);assert.throws(()=>repositories.inspect('owner/other'),/nicht freigegeben/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
