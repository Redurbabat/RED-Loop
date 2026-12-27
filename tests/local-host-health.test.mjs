import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../local/store.mjs';
import {makeHostHealth,assessHostHealth,HOST_HEALTH_LIMITS} from '../local/host-health.mjs';
import {makeServer} from '../local/server.mjs';
import {checkHost} from '../local/deploy/health.mjs';

const G=1024**3,base=Date.UTC(2026,10,1);
const report=(at,overrides={})=>({service:'red-loop-watchdog',observedAt:new Date(at).toISOString(),integrity:true,memory:{availableBytes:4*G,totalBytes:8*G},storage:{availableBytes:20*G,totalBytes:100*G},uptimeSeconds:120,cpuCount:4,recovery:{expired:0,managersExpired:1,reservationsExpired:2},...overrides});
function fixture(fn){const store=new Store(':memory:');try{return fn(store);}finally{store.close();}}
test('no watchdog report is unknown, not healthy',()=>fixture(s=>assert.deepEqual(makeHostHealth(s,{clock:()=>base}).status(),{state:'unknown',ageMs:null,alerts:['watchdog_not_observed'],latest:null})));
test('fresh report has observed health and age',()=>fixture(s=>{
  const h=makeHostHealth(s,{clock:()=>base}),v=h.record(report(base-1000));
  assert.equal(v.state,'healthy');assert.equal(v.ageMs,1000);assert.equal(v.latest.cpuCount,4);
}));
test('SQLite integrity failure is critical',()=>assert.equal(assessHostHealth(report(base,{integrity:false}),base).state,'critical'));
test('low memory warning',()=>assert.deepEqual(assessHostHealth(report(base,{memory:{availableBytes:128*1024**2,totalBytes:8*G}}),base).alerts,['low_memory']));
test('low disk warning',()=>assert.deepEqual(assessHostHealth(report(base,{storage:{availableBytes:G,totalBytes:100*G}}),base).alerts,['low_disk']));
test('unobserved metrics do not become healthy',()=>assert.deepEqual(assessHostHealth(report(base,{memory:null,storage:null}),base).alerts,['memory_not_observed','disk_not_observed']));
test('old report cannot appear as current health',()=>{
  assert.equal(assessHostHealth(report(base),base+HOST_HEALTH_LIMITS.staleMs+1).state,'stale');
  assert.equal(assessHostHealth(report(base),base+HOST_HEALTH_LIMITS.staleMs).state,'healthy');
});
test('future timestamp and invalid persisted clock',()=>fixture(s=>{
  const h=makeHostHealth(s,{clock:()=>base});assert.throws(()=>h.record(report(base+6000)),/timestamp/);
  assert.equal(assessHostHealth(report(base+6000),base).state,'unknown');
}));
test('invalid observations rejected',()=>fixture(s=>{
  const h=makeHostHealth(s,{clock:()=>base});assert.throws(()=>h.record(report(base,{integrity:null})),/Invalid watchdog/);
  assert.throws(()=>h.record(report(base,{service:'model'})),/Invalid watchdog/);
}));
test('invalid byte counts remain unknown',()=>fixture(s=>{
  const h=makeHostHealth(s,{clock:()=>base}),v=h.record(report(base,{memory:{availableBytes:9*G,totalBytes:8*G},storage:{availableBytes:-1,totalBytes:100*G}}));
  assert.equal(v.latest.memory,null);assert.equal(v.latest.storage,null);assert.equal(v.state,'warning');
}));
test('older observation never overwrites newer minute sample',()=>fixture(s=>{
  const h=makeHostHealth(s,{clock:()=>base+20000});h.record(report(base+15000,{cpuCount:8}));h.record(report(base+10000,{cpuCount:2}));
  assert.equal(h.status().latest.cpuCount,8);assert.equal(h.history().samples.length,1);
}));
test('sanitize private data and external verification claims',()=>fixture(s=>{
  const h=makeHostHealth(s,{clock:()=>base}),v=h.record(report(base,{token:'never-store-secret',task:'private-task',automation:{credentials:'never-store'},externalChecks:{network:'passed',backup:'passed'}})).latest;
  assert.equal(JSON.stringify(v).includes('never-store'),false);assert.equal(JSON.stringify(v).includes('private-task'),false);
  assert.deepEqual(v.externalChecks,{network:'not_observed',githubCI:'see_project_evidence',backup:'not_observed'});
}));
test('history retention and API sample bounds',()=>fixture(s=>{
  let time=base;const h=makeHostHealth(s,{clock:()=>time});
  for(let i=0;i<HOST_HEALTH_LIMITS.historyMinutes+5;i++){time=base+i*60000;h.record(report(time));}
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM loop_host_health').get().n,HOST_HEALTH_LIMITS.historyMinutes);
  const samples=h.history().samples;assert.equal(samples.length,HOST_HEALTH_LIMITS.apiSamples);
  assert.equal(samples.at(-1).observedAt,new Date(time).toISOString());assert.ok(samples[0].observedAt<samples.at(-1).observedAt);
}));
test('watchdog evidence persists across SQLite connections',()=>{
  const dir=mkdtempSync(join(tmpdir(),'loop-health-')),path=join(dir,'loop.sqlite');let a,b;
  try{a=new Store(path);makeHostHealth(a,{clock:()=>base}).record(report(base));a.close();a=null;
    b=new Store(path);const h=makeHostHealth(b,{clock:()=>base+1000});assert.equal(h.status().latest.integrity,true);assert.equal(h.status().ageMs,1000);
  }finally{a?.close();b?.close();rmSync(dir,{recursive:true,force:true});}
});
test('read-only HTTP and health probe expose observations without write access',async()=>{
  const store=new Store(':memory:'),h=makeHostHealth(store,{clock:()=>base}),owner='o'.repeat(64),reader='r'.repeat(64),reporter='p'.repeat(64);
  h.record(report(base));const server=makeServer({store,token:owner,readToken:reader,reportToken:reporter,hostHealth:h});
  try{
    await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
    const port=server.address().port,url='http://127.0.0.1:'+port+'/api/v1/host-health';assert.equal((await fetch(url)).status,401);
    for(const token of [owner,reader,reporter]){const r=await fetch(url,{headers:{Authorization:'Bearer '+token}});assert.equal(r.status,200);assert.equal((await r.json()).latest.integrity,true);}
    const denied=await fetch(url,{method:'POST',headers:{Authorization:'Bearer '+reporter,'Content-Type':'application/json'},body:'{}'});assert.equal(denied.status,403);
    assert.equal((await checkHost({port,token:reader})).watchdogState,'healthy');
  }finally{server.closeAllConnections();await new Promise(ok=>server.close(ok));store.close();}
});
