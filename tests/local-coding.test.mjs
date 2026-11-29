import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync,linkSync,symlinkSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {codingFixture,editResponse} from './helpers/local-coding-fixture.mjs';
import {makeRunner} from '../local/runner.mjs';
import {workspaceFiles,sourcePath,sourceHash} from '../local/workspace-files.mjs';
import {Store} from '../local/store.mjs';
import {makeServer} from '../local/server.mjs';
import {providerScope,providerHeld} from '../local/model-capacity.mjs';
import {makeManager} from '../local/manager.mjs';
import {randomUUID} from 'node:crypto';

test('coding runner waits for exact file authority then edits a real isolated worktree and records host evidence',async()=>{
  const f=codingFixture({plan:editResponse});
  const runner=makeRunner({automation:f.automation,provider:f.provider,codingOnly:true,execute:(c,s)=>f.coding.execute(c,s),verify:c=>f.coding.observe(c.id),minFreeMemoryBytes:0});
  try{
    await runner.tick();await runner.drain();assert.equal(f.calls(),0);assert.equal(f.automation.get(f.run.id).attempts,0);
    f.authorize(['fixture.txt','src/new.mjs']);await runner.tick();await runner.drain();
    assert.equal(readFileSync(join(f.workspace.path,'fixture.txt'),'utf8'),'updated');assert.equal(readFileSync(join(f.workspace.path,'src/new.mjs'),'utf8'),'export const answer = 42;\n');
    assert.equal(readFileSync(join(f.checkout,'fixture.txt'),'utf8'),'original');assert.equal(f.git('rev-parse','HEAD'),f.base);assert.equal(f.git('symbolic-ref','--short','HEAD'),'main');
    const run=f.automation.get(f.run.id);assert.equal(run.state,'review');assert.equal(run.reason,'owner_review_required');assert.deepEqual(run.turns[0].observation.tests,[]);assert.deepEqual(run.turns[0].observation.changedFiles,['fixture.txt','src/new.mjs']);
    assert.equal(f.coding.get(f.run.id).sessions[0].external_session_id,'sdk-fixture-1');
    const reopened=new Store(f.db);try{assert.equal(reopened.db.prepare('SELECT state FROM loop_coding_effects').get().state,'applied');}finally{reopened.close();}
    await runner.tick();await runner.drain();assert.equal(f.calls(),1);
  }finally{await runner.stop();f.close();}
});

test('the same applied turn returns its saved result without another model call or file replay',async()=>{
  const f=codingFixture({plan:editResponse});
  try{f.authorize();const claim=f.claim();const result=await f.coding.execute(claim);writeFileSync(join(f.workspace.path,'fixture.txt'),'owner follow-up');assert.deepEqual(await f.coding.execute(claim),result);assert.equal(f.calls(),1);assert.equal(readFileSync(join(f.workspace.path,'fixture.txt'),'utf8'),'owner follow-up');}finally{f.close();}
});

test('owner pause fences a late coding response before it can write files',async()=>{
  let respond;const f=codingFixture({plan:prompt=>new Promise(resolve=>{respond=()=>resolve(editResponse(prompt));})});
  try{
    f.authorize();const claim=f.claim(),pending=f.coding.execute(claim);
    f.store.action(f.run.job_id,{revision:f.store.get(f.run.job_id).job.revision,action:'pause'});respond();
    await assert.rejects(pending,/nicht mehr freigegeben/);assert.equal(readFileSync(join(f.workspace.path,'fixture.txt'),'utf8'),'original');assert.equal(f.coding.get(f.run.id).effects.length,0);assert.equal(f.automation.get(f.run.id).state,'uncertain');
  }finally{f.close();}
});

test('concurrent owner changes and stale hashes are preserved rather than overwritten',async()=>{
  let respond;const f=codingFixture({plan:prompt=>new Promise(resolve=>{respond=()=>resolve(editResponse(prompt));})});
  try{
    f.authorize();const pending=f.coding.execute(f.claim());writeFileSync(join(f.workspace.path,'fixture.txt'),'owner change');respond();
    await assert.rejects(pending,/Quellkontext/);assert.equal(readFileSync(join(f.workspace.path,'fixture.txt'),'utf8'),'owner change');assert.equal(f.coding.get(f.run.id).effects.length,0);
  }finally{f.close();}
});

test('unapproved paths, malformed edits and secret material are rejected before any file change',async()=>{
  for(const mutate of [r=>{r.value.edits[0].path='../outside';},r=>{r.value.edits[0].beforeHash='a'.repeat(64);},r=>{r.value.edits[0].content='-----BEGIN PRIVATE KEY-----';},r=>{r.value.edits.push({...r.value.edits[0]});},r=>{r.value.edits[0].command='touch anything';}]){
    const f=codingFixture({plan:prompt=>{const r=editResponse(prompt);mutate(r);return r;}});
    try{f.authorize();await assert.rejects(f.coding.execute(f.claim()));assert.equal(readFileSync(join(f.workspace.path,'fixture.txt'),'utf8'),'original');assert.equal(f.coding.get(f.run.id).effects.length,0);}finally{f.close();}
  }
});

test('a partial filesystem failure persists uncertainty and never blindly repeats applied files',async()=>{
  let replacements=0;
  const f=codingFixture({plan:editResponse,files:root=>{const access=workspaceFiles(root);return {...access,replace(edit){replacements++;if(replacements===2)throw Error('simulated filesystem failure');return access.replace(edit);}};}});
  try{
    f.authorize(['fixture.txt','new.mjs']);const claim=f.claim();await assert.rejects(f.coding.execute(claim),/keine automatische Wiederholung/);
    assert.equal(readFileSync(join(f.workspace.path,'fixture.txt'),'utf8'),'updated');assert.equal(existsSync(join(f.workspace.path,'new.mjs')),false);assert.equal(f.coding.get(f.run.id).effects[0].state,'uncertain');
    await assert.rejects(f.coding.execute(claim),/Unklare Dateiänderungen/);assert.equal(f.calls(),1);assert.equal(replacements,2);
  }finally{f.close();}
});

test('file boundary rejects traversal, Windows aliases, credentials, binary text, hardlinks and directory links',()=>{
  for(const path of ['../escape','a/../b','/absolute','C:/outside','a\\b','file:stream','a./x','CON.txt','dir/NUL','dir/.env','.git/config','private-key.pem','src/token.txt','node_modules/a.js',''])assert.throws(()=>sourcePath(path));
  const f=codingFixture({plan:editResponse});
  try{
    const access=workspaceFiles(f.workspace.path),external=join(f.directory,'outside');mkdirSync(external);writeFileSync(join(external,'outside.txt'),'external');
    assert.throws(()=>access.read('FIXTURE.txt'),/Gross-/);
    linkSync(join(external,'outside.txt'),join(f.workspace.path,'linked.txt'));assert.throws(()=>access.read('linked.txt'));
    symlinkSync(external,join(f.workspace.path,'linked-dir'),process.platform==='win32'?'junction':'dir');assert.throws(()=>access.read('linked-dir/outside.txt'));
    writeFileSync(join(f.workspace.path,'binary.txt'),Buffer.from([0xff,0x00]));assert.throws(()=>access.read('binary.txt'));
    writeFileSync(join(f.workspace.path,'fixture.txt'),'-----BEGIN PRIVATE KEY-----');assert.throws(()=>f.authorize());
    assert.equal(readFileSync(join(external,'outside.txt'),'utf8'),'external');
  }finally{f.close();}
});

test('SDK coding quota holds and concurrency cover managers and model switches',async()=>{
  const f=codingFixture({plan:editResponse});
  try{
    f.authorize();const claim=f.claim();
    const manager=makeManager(f.store,{inspectRepository:()=>({repository:'owner/project',commit:f.base}),providers:{codex:{plan:()=>{throw Error('Must not start');}}}});
    const input=()=>({confirmed:true,requestId:randomUUID(),title:'Manager',goal:'Plan only',repository:'owner/project',branch:'codex/manager',mode:'codex'});
    await assert.rejects(manager.create(input()),e=>e.status===409&&/beschäftigt/.test(e.message));
    f.automation.failure(claim,'usage_limit');assert.equal(providerScope('codex:other-model'),'codex');assert.equal(providerHeld(f.store.db,'codex:other-model'),true);assert.equal(providerHeld(f.store.db,'claude:other-model'),false);assert.equal(f.automation.get(f.run.id).state,'paused');
    await assert.rejects(manager.create(input()),e=>e.status===429);
  }finally{f.close();}
});

test('coding HTTP authority is owner-only and immutable, with actual scoped loopback requests',async()=>{
  const f=codingFixture({plan:editResponse}),owner='o'.repeat(32),reader='r'.repeat(32),reporter='p'.repeat(32);
  const server=makeServer({store:f.store,automation:f.automation,workspaces:f.workspaces,coding:f.coding,token:owner,readToken:reader,reportToken:reporter});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const url='http://127.0.0.1:'+server.address().port+'/api/v1/runs/'+f.run.id+'/coding';
  const request=(token,body)=>fetch(url,{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(body)});
  const body={confirmed:true,provider:f.provider,readablePaths:['fixture.txt'],editablePaths:['fixture.txt']};
  try{
    for(const token of [reader,reporter])assert.equal((await request(token,body)).status,403);
    assert.equal((await request(owner,{...body,confirmed:false})).status,400);assert.equal((await request(owner,body)).status,201);assert.equal((await request(owner,body)).status,409);
    assert.equal((await fetch(url,{headers:{authorization:'Bearer '+reader}})).status,403);
    const result=await (await fetch(url,{headers:{authorization:'Bearer '+owner}})).json();assert.equal(result.initialHashes['fixture.txt'],sourceHash(Buffer.from('original')));assert.equal(JSON.stringify(result).includes('content'),false);
  }finally{await new Promise(resolve=>server.close(resolve));f.close();}
});
