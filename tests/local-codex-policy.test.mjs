import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {PassThrough,Writable} from 'node:stream';
import {readCodexConfig,assertCodexManagerPolicy} from '../local/codex-policy.mjs';
import {makeCodexPlanner} from '../local/sdk-planners.mjs';
import {makeManager} from '../local/manager.mjs';
import {Store} from '../local/store.mjs';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,mkdirSync} from 'node:fs';
import {rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {sdkEnvironment} from '../local/sdk-planners.mjs';

const policy=()=>({default_permissions:'red_loop_manager',sandbox_mode:null,permissions:{red_loop_manager:{filesystem:{glob_scan_max_depth:null,':root':'deny','isolated-dir':'read'},network:{enabled:false},credentials:null}},features:{shell_tool:false,js_repl:false,multi_agent:false,multi_agent_v2:false,apps:false},mcp_servers:{}});

test('effective policy must deny root; legacy modes, extra paths, inherited profiles and MCP fail closed',()=>{
  assert.equal(assertCodexManagerPolicy(policy(),'isolated-dir'),true);
  for(const mutate of [p=>{p.sandbox_mode='workspace-write';},p=>{p.permissions.red_loop_manager.filesystem['/private']='read';},p=>{p.permissions.red_loop_manager.filesystem.glob_scan_max_depth=5;},p=>{p.permissions.red_loop_manager.credentials={inherit:true};},p=>{p.permissions.red_loop_manager.extends=':workspace';},p=>{p.mcp_servers.remote={url:'https://example.invalid'};},p=>{p.permissions.red_loop_manager.network.enabled=true;},p=>{p.features.shell_tool=true;}]){
    const p=policy();mutate(p);assert.throws(()=>assertCodexManagerPolicy(p,'isolated-dir'),e=>e.status===503&&e.code==='policy_unverified');
  }
});

test('legacy configuration blocks planning before any SDK thread/model is started',async()=>{
  let starts=0,reads=0;
  class FakeCodex{startThread(){starts++;throw Error('Must not start');}}
  const provider=await makeCodexPlanner({model:'fixture',workingDirectory:'isolated-dir',CodexClass:FakeCodex,readConfiguration:async()=>{reads++;return {...policy(),sandbox_mode:'workspace-write'};}});
  const store=new Store(':memory:');
  try{
    const manager=makeManager(store,{providers:{codex:provider},inspectRepository:()=>({repository:'owner/project',commit:'a'.repeat(40)})});
    const result=await manager.create({confirmed:true,requestId:randomUUID(),title:'Policy fixture',goal:'Plan only',repository:'owner/project',branch:'codex/policy',mode:'codex'});
    assert.equal(result.state,'blocked_configuration');assert.equal(result.failure,'policy_unverified');assert.equal(reads,1);assert.equal(starts,0);assert.equal(store.jobs().length,0);
  }finally{store.close();}
});

function fakeProcess(onMessage,{closeDelay=0,neverClose=false}={}) {
  const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();child.killed=false;
  child.kill=()=>{child.killed=true;if(!neverClose){const close=()=>{child.closed=true;child.emit('close',0);};if(closeDelay)setTimeout(close,closeDelay);else queueMicrotask(close);}return true;};
  child.stdin=new Writable({write(chunk,_,done){try{onMessage(JSON.parse(chunk.toString('utf8')),child);done();}catch(error){done(error);}}});
  return child;
}

test('official policy RPC sends only initialize/config-read and refuses server action requests',async()=>{
  const sent=[];let launch;
  const child=fakeProcess((message,c)=>{
    sent.push(message);
    if(message.id===1)queueMicrotask(()=>c.stdout.write(JSON.stringify({id:1,result:{}})+'\n'));
    if(message.id===2)queueMicrotask(()=>{
      c.stdout.write(JSON.stringify({id:91,method:'item/commandExecution/requestApproval',params:{command:'must-not-run'}})+'\n');
      c.stdout.write(JSON.stringify({id:2,result:{config:policy()}})+'\n');
    });
  });
  const result=await readCodexConfig({environment:{PATH:'fixture'},workingDirectory:'isolated-dir',configOverrides:['default_permissions="red_loop_manager"'],spawnProcess:(command,args,options)=>{launch={command,args,options};return child;}});
  assert.equal(result.default_permissions,'red_loop_manager');assert.equal(child.killed,true);
  assert.deepEqual(sent.filter(m=>m.method).map(m=>m.method),['initialize','initialized','config/read']);
  assert.equal(sent.find(m=>m.id===91).error.code,-32601);
  assert.equal(launch.options.windowsHide,true);assert.equal(launch.options.env.RED_LOOP_LOCAL_TOKEN,undefined);
  assert.ok(launch.args.includes('app-server'));assert.ok(launch.args.includes('stdio://'));
});

test('policy probe timeout and cancellation terminate the child and expose no raw config/errors',async()=>{
  let child=fakeProcess(()=>{});
  await assert.rejects(readCodexConfig({workingDirectory:'isolated-dir',environment:{},configOverrides:[],timeoutMs:15,spawnProcess:()=>child}),e=>e.status===503&&e.code==='policy_unavailable');
  assert.equal(child.killed,true);
  child=fakeProcess(()=>{});const controller=new AbortController();
  const pending=readCodexConfig({workingDirectory:'isolated-dir',environment:{},configOverrides:[],signal:controller.signal,spawnProcess:()=>child});
  child.stderr.write('private token must not be returned');controller.abort();
  await assert.rejects(pending,e=>e.status===503&&!e.message.includes('private token'));
  assert.equal(child.killed,true);
});

test('pinned official CLI returns effective restricted config without auth, model request or user config writes',{timeout:20000},async()=>{
  const directory=mkdtempSync(join(tmpdir(),'loop-config-rpc-')),home=join(directory,'cli-home'),workingDirectory=join(directory,'plan');
  mkdirSync(home);mkdirSync(workingDirectory);
  const expected=policy();expected.permissions.red_loop_manager.filesystem={':root':'deny',[workingDirectory]:'read'};
  const configOverrides=['default_permissions="red_loop_manager"','mcp_servers={}','apps={}',
    'permissions.red_loop_manager.filesystem={":root"="deny",'+JSON.stringify(workingDirectory)+'="read"}',
    'permissions.red_loop_manager.network.enabled=false',...Object.entries(expected.features).map(([key,value])=>'features.'+key+'='+JSON.stringify(value))];
  try{
    const config=await readCodexConfig({environment:{...sdkEnvironment(),CODEX_HOME:home},configOverrides,workingDirectory});
    assert.equal(assertCodexManagerPolicy(config,workingDirectory),true);
    // Async on purpose: rmSync does not retry EBUSY inside nested folders, and Windows
    // keeps the exiting CLI's home locked for a moment.
  }finally{await rm(directory,{recursive:true,force:true,maxRetries:20,retryDelay:100});}
});

function successfulFake(options){
  return fakeProcess((message,c)=>{
    if(message.id===1)queueMicrotask(()=>c.stdout.write(JSON.stringify({id:1,result:{}})+'\n'));
    if(message.id===2)queueMicrotask(()=>c.stdout.write(JSON.stringify({id:2,result:{config:policy()}})+'\n'));
  },options);
}
test('Codex policy probe resolves only after the CLI closes its handles',async()=>{
  const child=successfulFake({closeDelay:30});
  const result=await readCodexConfig({workingDirectory:'isolated-dir',environment:{},configOverrides:[],spawnProcess:()=>child});
  assert.equal(result.default_permissions,'red_loop_manager');
  assert.equal(child.killed,true);assert.equal(child.closed,true);
});
test('Codex policy probe fails closed when CLI cleanup cannot be confirmed',async()=>{
  const child=successfulFake({neverClose:true});
  await assert.rejects(readCodexConfig({workingDirectory:'isolated-dir',environment:{},configOverrides:[],spawnProcess:()=>child,cleanupTimeoutMs:30}),e=>e.status===503&&e.code==='policy_unavailable');
  assert.equal(child.killed,true);
});
test('cancellation during CLI cleanup does not authorize an SDK thread',async()=>{
  const child=successfulFake({closeDelay:50}),controller=new AbortController();
  const pending=readCodexConfig({workingDirectory:'isolated-dir',environment:{},configOverrides:[],spawnProcess:()=>child,signal:controller.signal});
  const killed=child.kill.bind(child);
  child.kill=()=>{const result=killed();controller.abort();return result;};
  await assert.rejects(pending,e=>e.status===503&&e.code==='policy_unavailable');
  assert.equal(child.closed,true);
});
