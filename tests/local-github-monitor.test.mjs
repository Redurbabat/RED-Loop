import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store,LoopError} from '../local/store.mjs';
import {makeMonitor} from '../local/monitor.mjs';
import {githubRetryAt,observeGithub} from '../local/github.mjs';
import {makeGithubRetryState} from '../local/github-retry-state.mjs';
import {makeServer} from '../local/server.mjs';

const base=Date.UTC(2026,10,1),step=300000;
function job(store,n){
  const d=store.create({title:'Project '+n,goal:'Review source only',repository:'owner/project-'+n,branch:'main',tasks:[{title:'Review',acceptance:'Owner checks evidence'}]});
  return store.action(d.job.id,{revision:d.job.revision,action:'start'}).job;
}
const evidence=now=>({observedAt:new Date(now).toISOString(),sha:'a'.repeat(40),verification:'observed_only'});
function fixture(){const store=new Store(':memory:');let now=base;return {store,clock:()=>now,advance:ms=>{now+=ms;},close:()=>store.close()};}
const response=(status,headers={})=>({ok:false,status,headers:new Headers(headers)});
test('parse GitHub Retry-After seconds and rate-limit reset',()=>{
  assert.equal(githubRetryAt(response(429,{'retry-after':'120'}),base),base+120000);
  assert.equal(githubRetryAt(response(403,{'x-ratelimit-remaining':'0','x-ratelimit-reset':String(base/1000+7200)}),base),base+7200000);
});
test('parse HTTP date, select longest applicable advertised delay',()=>{
  assert.equal(githubRetryAt(response(429,{'retry-after':new Date(base+120000).toUTCString(),'x-ratelimit-remaining':'0','x-ratelimit-reset':String(base/1000+240)}),base),base+240000);
});
test('invalid or expired headers cannot invent a valid retry deadline',()=>{
  for(const value of ['-100','abc','0','1e3',new Date(base-1000).toUTCString()])assert.equal(githubRetryAt(response(429,{'retry-after':value}),base),null);
  assert.equal(githubRetryAt(response(403,{'x-ratelimit-remaining':'10','x-ratelimit-reset':String(base/1000+600)}),base),null);
});
test('permission failure with positive quota is repository-specific',async()=>{
  await assert.rejects(observeGithub({repository:'owner/repo',branch:'main'},{fetcher:async()=>response(403,{'x-ratelimit-remaining':'42'})}),e=>e.status===502&&e.githubStatus===403);
});
test('unknown quota 403 and 429 remain conservative provider-wide failures',async()=>{
  for(const status of [403,429])await assert.rejects(observeGithub({repository:'owner/repo',branch:'main'},{fetcher:async()=>response(status)}),e=>e.status===429&&e.githubStatus===status);
});
test('repository failure does not starve later projects',async()=>{
  const f=fixture();try{
    const a=job(f.store,1),b=job(f.store,2),c=job(f.store,3),calls=[];
    const monitor=makeMonitor({...f,token:'test',observe:async j=>{calls.push(j.id);if(j.id===a.id)throw new LoopError(502,'private failure');return evidence(f.clock());}});
    const result=await monitor.tick();assert.equal(result.checked,2);assert.equal(result.failed,1);
    assert.ok(calls.includes(b.id)&&calls.includes(c.id));assert.equal(monitor.status().retryingJobs,1);
    assert.equal(monitor.status().backoffUntil,null);assert.equal(JSON.stringify(monitor.status()).includes('private failure'),false);
    assert.equal((await monitor.tick()).attempted,0);
  }finally{f.close();}
});
test('per-project exponential retry survives a new monitor and clears on success',async()=>{
  const f=fixture();try{
    const a=job(f.store,1);let failures=2;
    const options={...f,token:'test',observe:async()=>{if(failures-->0)throw new LoopError(502,'failed');return evidence(f.clock());}};
    await makeMonitor(options).tick();
    let m=makeMonitor(options);assert.equal((await m.tick()).attempted,0);
    f.advance(step);assert.equal((await m.tick()).failed,1);
    f.advance(step);assert.equal((await m.tick()).attempted,0);
    f.advance(step);assert.equal((await m.tick()).checked,1);
    assert.equal(m.status().failedJobs,0);assert.equal(f.store.get(a.id).job.github.sha,'a'.repeat(40));
  }finally{f.close();}
});
test('provider-wide rate limit survives closing and reopening the database',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'loop-monitor-')),path=join(dir,'loop.sqlite');
  let store=new Store(path),now=base,calls=0;
  try{
    job(store,1);job(store,2);
    const options=()=>({store,token:'test',clock:()=>now,observe:async()=>{calls++;if(calls===1)throw Object.assign(new LoopError(429,'rate limit'),{retryAt:base+7200000});return evidence(now);}});
    let monitor=makeMonitor(options());assert.equal((await monitor.tick()).attempted,1);
    assert.equal(monitor.status().backoffUntil,new Date(base+7200000).toISOString());
    monitor.stop();store.close();store=null;
    store=new Store(path);monitor=makeMonitor(options());
    now+=3600000;assert.equal((await monitor.tick()).reason,'provider_backoff');assert.equal(calls,1);
    now+=3600000;assert.equal((await monitor.tick()).checked,2);assert.equal(monitor.status().backoffUntil,null);
    assert.equal(monitor.status().lastError,null);
  }finally{store?.close();rmSync(dir,{recursive:true,force:true});}
});
test('authentication failure backs off the entire provider',async()=>{
  const f=fixture();try{
    job(f.store,1);job(f.store,2);
    const m=makeMonitor({...f,token:'test',observe:async()=>{throw Object.assign(new LoopError(502,'unauthorized'),{githubStatus:401});}});
    assert.equal((await m.tick()).attempted,1);
    assert.equal(m.status().backoffUntil,new Date(base+3600000).toISOString());
  }finally{f.close();}
});
test('monitor processes at most three jobs and skips already observed work',async()=>{
  const f=fixture();try{
    for(let i=1;i<=5;i++)job(f.store,i);
    const m=makeMonitor({...f,token:'test',observe:async()=>evidence(f.clock())});
    assert.equal((await m.tick()).checked,3);assert.equal(m.status().dueJobs,2);
    assert.equal((await m.tick()).checked,2);assert.equal(m.status().dueJobs,0);
  }finally{f.close();}
});
test('invalid future observation cannot permanently suppress a due project',async()=>{
  const f=fixture();try{
    const a=job(f.store,1);
    f.store.saveGithub(a.id,a.revision,evidence(base+86400000));
    const m=makeMonitor({...f,token:'test',observe:async()=>evidence(f.clock())});
    assert.equal((await m.tick()).checked,1);
  }finally{f.close();}
});
test('shared manual check is not duplicated and paused in-flight job is not updated',async()=>{
  const f=fixture();try{
    const a=job(f.store,1),activeChecks=new Set([a.id]);
    let release,entered;const started=new Promise(r=>{entered=r;});
    const m=makeMonitor({...f,token:'test',activeChecks,observe:async()=>{entered();await new Promise(r=>{release=r;});return evidence(f.clock());}});
    assert.equal((await m.tick()).attempted,0);activeChecks.delete(a.id);
    const pending=m.tick();await started;
    assert.equal((await m.tick()).skipped,true);
    f.store.action(a.id,{revision:f.store.get(a.id).job.revision,action:'pause'});release();
    assert.equal((await pending).checked,0);assert.equal(activeChecks.size,0);assert.equal(f.store.get(a.id).job.github,null);
  }finally{f.close();}
});
test('startup schedules an immediate observation, stop prevents new work',async()=>{
  const f=fixture();let m;
  try{
    job(f.store,1);let count=0;
    m=makeMonitor({...f,token:'test',observe:async()=>{count++;return evidence(f.clock());}});
    m.start();await m.drain();assert.equal(count,1);
    m.start();assert.equal(count,1);m.stop();assert.equal((await m.tick()).skipped,true);
  }finally{m?.stop();await m?.drain();f.close();}
});

test('manual GitHub checks honor a persisted global cooldown even with auto-monitor disabled',async()=>{
  const f=fixture(),owner='o'.repeat(64);let server;
  try{
    const a=job(f.store,1),b=job(f.store,2),retry=makeGithubRetryState(f.store,{clock:f.clock});let calls=0;
    server=makeServer({store:f.store,token:owner,githubRetry:retry,fetcher:async()=>{calls++;return response(429);}});
    await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
    const check=j=>fetch('http://127.0.0.1:'+server.address().port+'/api/v1/jobs/'+j.id+'/github',{method:'POST',headers:{Authorization:'Bearer '+owner,'Content-Type':'application/json'},body:JSON.stringify({revision:j.revision})});
    assert.equal((await check(a)).status,429);assert.equal(calls,1);
    assert.equal((await check(b)).status,429);assert.equal(calls,1);
    const m=makeMonitor({...f,token:'test',observe:async()=>assert.fail('unexpected provider call')});
    assert.equal((await m.tick()).reason,'provider_backoff');
    f.advance(3600000);
    assert.equal((await check(b)).status,429);assert.equal(calls,2);
  }finally{if(server){server.closeAllConnections();await new Promise(ok=>server.close(ok));}f.close();}
});
test('manual repository-specific cooldown permits different repositories',async()=>{
  const f=fixture();try{
    const a=job(f.store,1),b=job(f.store,2),r=makeGithubRetryState(f.store,{clock:f.clock});
    r.failed(a,Object.assign(new LoopError(502,'missing'),{githubStatus:404}));
    assert.throws(()=>r.allowed(a.id),e=>e.status===429);
    assert.equal(r.allowed(b.id),true);
    f.advance(step);assert.equal(r.allowed(a.id),true);
    r.succeeded(a.id);assert.equal(r.attempts().size,0);
  }finally{f.close();}
});
test('GitHub observation success followed by local storage error is not mislabeled a remote failure',async()=>{
  const f=fixture();try{
    const a=job(f.store,1),save=f.store.saveGithub.bind(f.store);
    f.store.saveGithub=()=>{throw new Error('local store failure');};
    const m=makeMonitor({...f,token:'test',observe:async()=>evidence(f.clock())});
    assert.equal((await m.tick()).reason,'monitor_error');
    assert.equal(m.status().failedJobs,0);
    assert.equal(m.status().lastError.code,500);
    f.store.saveGithub=save;
    assert.equal((await m.tick()).checked,1);
    assert.equal(f.store.get(a.id).job.github.sha,'a'.repeat(40));
  }finally{f.close();}
});
