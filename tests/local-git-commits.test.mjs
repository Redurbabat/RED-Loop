import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,existsSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {codingFixture,editResponse} from './helpers/local-coding-fixture.mjs';
import {makeGitCommits} from '../local/git-commits.mjs';
import {makeServer} from '../local/server.mjs';
import {Store} from '../local/store.mjs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {sdkEnvironment} from '../local/sdk-planners.mjs';

async function prepared(options={}){
  const f=codingFixture({plan:editResponse});
  try{
    f.authorize(['fixture.txt','src/new.mjs']);const claim=f.claim(),result=await f.coding.execute(claim);f.automation.finish(claim,result,f.coding.observe(f.run.id));
    const commits=makeGitCommits(f.store,{automation:f.automation,workspaces:f.workspaces,coding:f.coding,repositories:f.repositories,directory:join(f.directory,'git-operations'),author:{name:'RED Fixture',email:'fixture@example.invalid'},...options});
    return {...f,commits,body:()=>({confirmed:true,requestId:randomUUID(),expectedHead:f.base,message:'Implement authorized fixture'})};
  }catch(error){f.close();throw error;}
}

test('host creates one actual commit from exact verified files, bypasses executable filters/signers and preserves main',async()=>{
  const f=await prepared();
  try{
    writeFileSync(join(f.workspace.path,'unrelated.txt'),'owner untracked');
    const marker=join(f.directory,'unexpected-program');
    f.git('config','commit.gpgSign','true');f.git('config','gpg.program','node -e require("node:fs").writeFileSync('+JSON.stringify(marker)+',"BAD")');
    f.git('config','filter.hostile.clean','node -e require("node:fs").writeFileSync('+JSON.stringify(marker)+',"BAD")');
    // Attribute changes remain unstaged and outside the selected commit tree.
    writeFileSync(join(f.workspace.path,'.gitattributes'),'*.txt filter=hostile\n');
    const body=f.body(),saved=f.commits.create(f.run.id,body);
    assert.equal(saved.state,'applied');assert.equal(saved.atRecordedCommit,true);assert.match(saved.commit_sha,/^[a-f0-9]{40}$/);assert.notEqual(saved.commit_sha,f.base);
    assert.equal(f.git('rev-list','--parents','-n','1',saved.commit_sha),saved.commit_sha+' '+f.base);
    assert.equal(f.git('show',saved.commit_sha+':fixture.txt'),'updated');assert.equal(f.git('show',saved.commit_sha+':src/new.mjs'),'export const answer = 42;');
    assert.deepEqual(f.git('diff-tree','--no-commit-id','--name-only','-r',saved.commit_sha).split('\n'),['fixture.txt','src/new.mjs']);
    assert.equal(f.git('rev-parse','HEAD'),f.base);assert.equal(f.git('symbolic-ref','--short','HEAD'),'main');assert.equal(readFileSync(join(f.checkout,'fixture.txt'),'utf8'),'original');assert.equal(existsSync(marker),false);
    assert.equal(f.commits.create(f.run.id,body).commit_sha,saved.commit_sha);assert.throws(()=>f.commits.create(f.run.id,{...body,message:'Different'}),/anders gespeichert/);
    assert.equal(f.automation.get(f.run.id).state,'review');assert.deepEqual(saved.tests,[]);
    const other=new Store(f.db);try{assert.equal(other.db.prepare('SELECT commit_sha FROM loop_git_commits').get().commit_sha,saved.commit_sha);}finally{other.close();}
  }finally{f.close();}
});

test('missing authority, stale HEAD, changed content and existing staged work cannot produce a worker commit',async()=>{
  const f=await prepared();
  try{
    const body=f.body();assert.throws(()=>f.commits.create(f.run.id,{...body,confirmed:false}));assert.throws(()=>f.commits.create(f.run.id,{...body,expectedHead:'a'.repeat(40)}),/HEAD/);
    writeFileSync(join(f.workspace.path,'fixture.txt'),'owner edit');assert.throws(()=>f.commits.create(f.run.id,body),/Quelldatei/);assert.equal(f.git('rev-parse',f.workspace.branch),f.base);
    writeFileSync(join(f.workspace.path,'fixture.txt'),'updated');f.git('-C',f.workspace.path,'add','--','src/new.mjs');
    assert.throws(()=>f.commits.create(f.run.id,body),/gestagte/);assert.equal(f.git('-C',f.workspace.path,'diff','--cached','--name-only'),'src/new.mjs');
    assert.equal(f.store.db.prepare('SELECT COUNT(*) AS n FROM loop_git_commits').get().n,0);
  }finally{f.close();}
});

test('interruption after reference update is adopted only by verified explicit reconciliation, never replayed',async()=>{
  const f=await prepared({afterReference(){throw Error('Simulated process interruption after ref side effect');}});
  try{
    const body=f.body();assert.throws(()=>f.commits.create(f.run.id,body),/Commit-Zustand unklar/);
    const interrupted=f.commits.get(f.run.id);assert.equal(interrupted.state,'uncertain');assert.equal(interrupted.observedHead,interrupted.commit_sha);
    assert.throws(()=>f.commits.create(f.run.id,body),/abgleichen/);assert.throws(()=>f.commits.reconcile(f.run.id,{}),/Bestätigung/);
    const recovered=f.commits.reconcile(f.run.id,{confirmed:true});assert.equal(recovered.state,'applied');assert.equal(recovered.commit_sha,interrupted.commit_sha);
    assert.equal(f.git('-C',f.workspace.path,'diff','--cached','--name-only'),'');assert.equal(f.git('rev-list','--count',f.workspace.branch),'2');assert.equal(f.git('rev-parse','main'),f.base);
  }finally{f.close();}
});

test('commit HTTP endpoints require owner scope and do not approve the coding task',async()=>{
  const f=await prepared(),owner='o'.repeat(32),reader='r'.repeat(32),reporter='p'.repeat(32);
  const server=makeServer({store:f.store,automation:f.automation,workspaces:f.workspaces,coding:f.coding,commits:f.commits,token:owner,readToken:reader,reportToken:reporter});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const url='http://127.0.0.1:'+server.address().port+'/api/v1/runs/'+f.run.id+'/commit';
  const request=token=>fetch(url,{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(f.body())});
  try{
    for(const token of [reader,reporter])assert.equal((await request(token)).status,403);
    const response=await request(owner);assert.equal(response.status,200);const result=await response.json();assert.equal(result.state,'applied');
    assert.equal((await fetch(url,{headers:{authorization:'Bearer '+reader}})).status,403);
    assert.equal(f.store.get(f.run.job_id).tasks[0].state,'review');assert.equal(f.store.get(f.run.job_id).tasks[0].approval,null);
  }finally{await new Promise(resolve=>server.close(resolve));f.close();}
});

test('actual abruptly exiting subprocess leaves a durable commit_ready receipt that can be reconciled after restart',async()=>{
  const f=await prepared();
  try{
    const body=f.body();
    const child=spawnSync(process.execPath,[fileURLToPath(new URL('./helpers/local-git-crash.mjs',import.meta.url))],{env:sdkEnvironment(),input:JSON.stringify({db:f.db,checkout:f.checkout,directory:f.directory,runId:f.run.id,body}),encoding:'utf8',windowsHide:true,timeout:60000,maxBuffer:64*1024});
    assert.equal(child.status,77,child.error?.message??child.stderr);
    const saved=f.commits.get(f.run.id);assert.equal(saved.state,'commit_ready');assert.equal(saved.observedHead,saved.commit_sha);
    assert.throws(()=>f.commits.create(f.run.id,body),/abgleichen/);
    const adopted=f.commits.reconcile(f.run.id,{confirmed:true});assert.equal(adopted.state,'applied');assert.equal(adopted.commit_sha,saved.commit_sha);assert.equal(f.git('rev-list','--count',f.workspace.branch),'2');assert.equal(f.git('rev-parse','main'),f.base);
  }finally{f.close();}
});
