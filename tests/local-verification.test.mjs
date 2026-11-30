import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {containerSpec,assertContainer,decodeDockerLog,pinnedImage,makeDockerRuntime,verificationLimits,windowsMountSources} from '../local/docker-runtime.mjs';
import {makeVerificationRecovery} from '../local/verification.mjs';
import {verificationFixture,fixtureImageId} from './helpers/local-verification-fixture.mjs';
import {Store} from '../local/store.mjs';
import {makeServer} from '../local/server.mjs';

test('Linux container boundary fixes authority, isolation and resource limits and rejects weakened inspection evidence',()=>{
  const receipt={id:randomUUID(),run_id:randomUUID(),name:'',image_id:fixtureImageId,snapshot:process.cwd(),command:['node','--test','fixture.mjs']};receipt.name='red-loop-verify-'+receipt.id;
  const spec=containerSpec({imageId:receipt.image_id,snapshot:receipt.snapshot,id:receipt.id,runId:receipt.run_id,command:['node','--test','fixture.mjs']});
  assert.equal(spec.HostConfig.Memory,512*1024**2);assert.equal(spec.HostConfig.NetworkMode,'none');assert.equal(spec.User,'65534:65534');assert.equal(spec.HostConfig.ReadonlyRootfs,true);assert.equal(spec.HostConfig.Mounts.length,1);assert.equal(spec.HostConfig.Mounts[0].ReadOnly,true);
  const info={Id:'3'.repeat(64),Name:'/'+receipt.name,Image:receipt.image_id,Config:spec,HostConfig:spec.HostConfig,State:{Status:'created'},Mounts:[{Type:'bind',Source:receipt.snapshot,Destination:'/work',RW:false}]};
  assert.equal(assertContainer(receipt,info,{beforeStart:true}),info);
  for(const mutate of [i=>{i.HostConfig.NetworkMode='host';},i=>{i.HostConfig.ReadonlyRootfs=false;},i=>{i.HostConfig.Memory=0;},i=>{i.HostConfig.PidMode='host';},i=>{i.HostConfig.CapAdd=['SYS_ADMIN'];},i=>{i.Config.Labels['red-loop.run']=randomUUID();},i=>{i.Mounts[0].RW=true;},i=>{i.Mounts.push({Type:'bind',Source:'/var/run/docker.sock',Destination:'/daemon',RW:true});},i=>{i.HostConfig.SecurityOpt=['seccomp=unconfined'];},i=>{i.HostConfig.UsernsMode='host';},i=>{i.HostConfig.LogConfig.Config.compress='true';}]){
    const value=structuredClone(info);mutate(value);assert.throws(()=>assertContainer(receipt,value),e=>e.code==='container_identity_unverified');
  }
  assert.equal(pinnedImage('node:22'),false);assert.equal(pinnedImage('https://example.invalid@sha256:'+'1'.repeat(64)),false);
  assert.throws(()=>makeDockerRuntime({socketPath:'https://remote.invalid'}));
});

function frame(stream,data){const b=Buffer.from(data),header=Buffer.alloc(8);header[0]=stream;header.writeUInt32BE(b.length,4);return Buffer.concat([header,b]);}
test('Docker multiplexed logs preserve split UTF-8 streams and enforce framing and output bounds',()=>{
  const utf8=Buffer.from('✓');const value=decodeDockerLog(Buffer.concat([frame(1,utf8.subarray(0,1)),frame(2,'warning'),frame(1,utf8.subarray(1))]));assert.deepEqual(value,{stdout:'✓',stderr:'warning'});
  assert.throws(()=>decodeDockerLog(Buffer.from([1,2,3])));assert.throws(()=>decodeDockerLog(frame(3,'unexpected')));assert.throws(()=>decodeDockerLog(frame(1,Buffer.alloc(verificationLimits.output+1))),e=>e.code==='runtime_output_limit');
});

test('Windows Desktop path mapping accepts only the exact private snapshot and rejects UNC/device/stream paths',()=>{
  const path='C:\\Users\\Fixture User\\private\\snapshot';
  const sources=windowsMountSources(path);assert.ok(sources.includes('/run/desktop/mnt/host/c/Users/Fixture User/private/snapshot'));assert.ok(sources.includes('/host_mnt/c/Users/Fixture User/private/snapshot'));assert.ok(!sources.includes('/run/desktop/mnt/host/c/Users/Fixture User/private'));
  for(const bad of ['\\\\remote\\share\\snapshot','\\\\?\\C:\\snapshot','C:\\snapshot:stream','/tmp/snapshot'])assert.throws(()=>windowsMountSources(bad));
  if(process.platform==='win32')for(const pipe of ['\\\\remote\\pipe\\docker_engine','\\\\.\\pipe\\unrelated_service','tcp://localhost:2375'])assert.throws(()=>makeDockerRuntime({socketPath:pipe}));
});

test('verification snapshots exact source only, persists evidence and never replays an idempotent request',async()=>{
  let copied;
  const f=verificationFixture({runtime:{async create(row){copied=row.snapshot;assert.equal(readFileSync(join(copied,'fixture.txt'),'utf8'),'updated');for(const name of ['.env','.git','loop.sqlite'])assert.equal(existsSync(join(copied,name)),false);return '3'.repeat(64);}}});
  try{
    const body=f.body(),result=await f.verification.create(f.run.id,body);assert.equal(result.state,'finished');assert.equal(result.result.passed,true);assert.equal(result.validForCurrentSource,true);assert.equal(result.error,null);assert.equal(result.cleanup_pending,0);assert.equal(result.snapshot,undefined);assert.equal(existsSync(copied),false);assert.equal(f.automation.get(f.run.id).state,'review');
    const again=await f.verification.create(f.run.id,body);assert.equal(again.id,result.id);assert.equal(f.calls.filter(v=>v==='start').length,1);
    await assert.rejects(f.verification.create(f.run.id,{...body,command:['node','-e','process.exit(0)']}),e=>e.status===409);
    const other=new Store(f.db);try{assert.equal(JSON.parse(other.db.prepare('SELECT result FROM loop_verifications').get().result).exitCode,0);}finally{other.close();}
    writeFileSync(join(f.path,'fixture.txt'),'owner change');assert.equal(f.verification.get(result.id).validForCurrentSource,false);
  }finally{f.close();}
});

test('failed commands and source changes during execution cannot become passing evidence',async()=>{
  for(const stale of [false,true]){
    let f;f=verificationFixture({runtime:{async wait(){if(stale)writeFileSync(join(f.path,'fixture.txt'),'changed during test');return {exitCode:stale?0:1,stdout:'model claims success',stderr:'observed failure'};}}});
    try{const result=await f.verification.create(f.run.id,f.body());assert.equal(result.state,'finished');assert.equal(result.result.passed,false);assert.equal(result.result.exitCode,stale?0:1);assert.equal(result.validForCurrentSource,!stale);}finally{f.close();}
  }
});

test('deadline and owner pause fence results even if the runtime ignores cancellation',async()=>{
  for(const pause of [false,true]){
    let started;const ready=new Promise(resolve=>{started=resolve;});
    const f=verificationFixture({timeoutMs:1000,runtime:{wait(){started();return new Promise(()=>{});}}});
    try{
      const pending=f.verification.create(f.run.id,f.body());await ready;
      if(pause)f.store.action(f.run.job_id,{revision:f.store.get(f.run.job_id).job.revision,action:'pause'});
      const result=await pending;assert.equal(result.state,'cancelled');assert.equal(result.error,pause?'owner_pause_or_stop':'timeout');assert.equal(result.result,null);assert.equal(result.cleanup_pending,0);assert.equal(f.calls.includes('cleanup'),true);
    }finally{f.close();}
  }
});

test('ambiguous runtime failure is sanitized, blocks new work and is cleaned by an independent DB observer',async()=>{
  const f=verificationFixture({runtime:{async start(){throw Error('private token must never be exposed');},async cleanup(){throw Error('daemon unavailable');}}});
  try{
    const body=f.body(),result=await f.verification.create(f.run.id,body);assert.equal(result.state,'uncertain');assert.equal(result.cleanup_pending,1);assert.equal(JSON.stringify(result).includes('private token'),false);
    await assert.rejects(f.verification.create(f.run.id,f.body()),e=>e.status===409);assert.equal((await f.verification.create(f.run.id,body)).id,result.id);
    const other=new Store(f.db);let cleaned;
    try{const recovery=makeVerificationRecovery(other,{directory:f.snapshots,runtime:{async cleanup(row){cleaned=row;return {absent:true};}}});assert.deepEqual(await recovery.tick(),{cleaned:1,uncertain:0});}finally{other.close();}
    assert.equal(cleaned.container_id,'3'.repeat(64));assert.equal(cleaned.name,'red-loop-verify-'+result.id);assert.equal(f.verification.get(result.id).cleanup_pending,0);
  }finally{f.close();}
});

test('verification HTTP commands and logs require owner authority and never approve the task',async()=>{
  const f=verificationFixture(),owner='o'.repeat(32),reader='r'.repeat(32),reporter='p'.repeat(32);
  const server=makeServer({store:f.store,automation:f.automation,workspaces:f.workspaces,coding:f.coding,verification:f.verification,token:owner,readToken:reader,reportToken:reporter});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port,uri=base+'/api/v1/runs/'+f.run.id+'/verifications';
  const request=(token,body)=>fetch(uri,{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(body)});
  try{
    for(const token of [reader,reporter])assert.equal((await request(token,f.body())).status,403);
    assert.equal((await request(owner,{...f.body(),command:['bash','-c','anything']})).status,400);
    assert.equal((await request(owner,{...f.body(),expectedHead:'b'.repeat(40)})).status,409);
    const response=await request(owner,f.body());assert.equal(response.status,201);const result=await response.json();assert.equal(result.result.passed,true);
    assert.equal((await fetch(base+'/api/v1/verifications/'+result.id,{headers:{authorization:'Bearer '+reader}})).status,403);
    assert.equal((await fetch(uri,{headers:{authorization:'Bearer '+owner}})).status,200);assert.equal(f.store.get(f.run.job_id).tasks[0].approval,null);
    const detail=token=>fetch(base+'/api/v1/jobs/'+f.run.job_id,{headers:{authorization:'Bearer '+token}}).then(r=>r.json());
    for(const token of [reader,reporter])assert.equal((await detail(token)).localVerification,undefined);
    const evidence=(await detail(owner)).localVerification;
    assert.equal(evidence.commit,result.commit_sha);
    assert.deepEqual(evidence.result,{passed:true,exitCode:0,host:process.platform,container:'linux'});
    assert.equal(evidence.currentSource,true);
    assert.equal(evidence.snapshot,undefined);
    assert.equal(evidence.command,undefined);
    writeFileSync(join(f.path,'fixture.txt'),'changed after test');
    assert.equal((await detail(owner)).localVerification.currentSource,false);
  }finally{await new Promise(resolve=>server.close(resolve));f.close();}
});
