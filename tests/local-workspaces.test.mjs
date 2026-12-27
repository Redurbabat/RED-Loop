import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {Store} from '../local/store.mjs';
import {makeAutomation} from '../local/automation.mjs';
import {makeRepositories} from '../local/repositories.mjs';
import {makeWorkspaces} from '../local/workspaces.mjs';

function fixture() {
  const directory=mkdtempSync(join(tmpdir(),'loop-worktrees-')),checkout=join(directory,'checkout');
  mkdirSync(checkout);
  const git=(...args)=>{
    const r=spawnSync('git',['-c','commit.gpgSign=false','-c','core.hooksPath='+join(directory,'disabled-hooks'),...args],{cwd:checkout,encoding:'utf8',windowsHide:true,timeout:15000});
    assert.equal(r.status,0,r.stderr);return r.stdout.trim();
  };
  git('init','-b','main');git('config','user.name','Fixture');git('config','user.email','fixture@example.invalid');
  writeFileSync(join(checkout,'fixture.txt'),'original');git('add','fixture.txt');git('commit','-m','Fixture base');
  const base=git('rev-parse','HEAD'),store=new Store(':memory:'),automation=makeAutomation(store);
  let project=store.create({title:'Isolated work',goal:'Keep main and both agents separate',repository:'owner/project',branch:'codex/owner-plan',tasks:[{key:'a',title:'Agent A',acceptance:'A isolated'},{key:'b',title:'Agent B',acceptance:'B isolated'}]});
  project=automation.configure(project.job.id,{confirmed:true,revision:project.job.revision,provider:'test:fixture'});
  store.action(project.job.id,{revision:project.job.revision,action:'start'});
  const runs=[];
  for(const t of project.tasks){
    const agent=automation.register({confirmed:true,requestId:randomUUID(),name:t.title,role:'backend',provider:'test:fixture'});
    runs.push(automation.enqueue(project.job.id,{confirmed:true,requestId:randomUUID(),revision:store.get(project.job.id).job.revision,taskId:t.id,agentId:agent.id}));
  }
  const repositories=makeRepositories({repositories:{'owner/project':checkout},privateDirectory:join(directory,'private')});
  const workspaces=makeWorkspaces(store,{repositories,directory:join(directory,'worktrees')});
  return {directory,checkout,git,base,store,automation,runs,repositories,workspaces,close(){store.close();rmSync(directory,{recursive:true,force:true});}};
}

test('actual Git worktrees isolate agent branches and preserve main and source files',()=>{
  const f=fixture();
  try{
    const [a,b]=f.runs.map(r=>f.workspaces.create(r.id,{confirmed:true,baseCommit:f.base}));
    assert.notEqual(a.path,b.path);assert.notEqual(a.branch,b.branch);assert.match(a.branch,/^codex\/loop-/);
    writeFileSync(join(a.path,'fixture.txt'),'Agent A only');
    assert.equal(readFileSync(join(b.path,'fixture.txt'),'utf8'),'original');
    assert.equal(readFileSync(join(f.checkout,'fixture.txt'),'utf8'),'original');
    assert.equal(f.git('symbolic-ref','--short','HEAD'),'main');assert.equal(f.git('rev-parse','HEAD'),f.base);
    assert.match(f.workspaces.get(a.run_id).observation.trackedChanges,/fixture.txt/);
    assert.equal(f.workspaces.get(b.run_id).observation.trackedChanges,'');
    assert.equal(f.workspaces.create(a.run_id,{confirmed:true,baseCommit:f.base}).path,a.path);
    assert.equal(f.git('worktree','list','--porcelain').match(/worktree /g).length,3);
  }finally{f.close();}
});

test('worktree base and authorization are immutable; terminal projects cannot create workspaces',()=>{
  const f=fixture();
  try{
    assert.throws(()=>f.workspaces.create(f.runs[0].id,{baseCommit:f.base}),/Freigabe/);
    f.workspaces.create(f.runs[0].id,{confirmed:true,baseCommit:f.base});
    assert.throws(()=>f.workspaces.create(f.runs[0].id,{confirmed:true,baseCommit:'b'.repeat(40)}),/anders/);
    const id=f.runs[1].job_id;
    f.store.action(id,{revision:f.store.get(id).job.revision,action:'stop'});
    assert.throws(()=>f.workspaces.create(f.runs[1].id,{confirmed:true,baseCommit:f.base}),/nicht freigegeben/);
    assert.throws(()=>f.workspaces.create('../outside',{confirmed:true,baseCommit:f.base}),/ungültig/);
  }finally{f.close();}
});

test('interrupted Git preparation is inspected and explicitly reconciled without duplicate execution',()=>{
  const f=fixture();
  try{
    const a=f.workspaces.create(f.runs[0].id,{confirmed:true,baseCommit:f.base});
    f.store.db.prepare("UPDATE loop_workspaces SET state='preparing' WHERE run_id=?").run(a.run_id);
    assert.throws(()=>f.workspaces.create(a.run_id,{confirmed:true,baseCommit:f.base}),/abgleichen/);
    assert.equal(f.git('worktree','list','--porcelain').match(/worktree /g).length,2);
    assert.throws(()=>f.workspaces.reconcile(a.run_id,{}),/Bestätigung/);
    assert.equal(f.workspaces.reconcile(a.run_id,{confirmed:true}).state,'ready');
    assert.ok(f.store.get(f.runs[0].job_id).events.some(e=>e.kind==='workspace_reconciled'));
    f.store.db.prepare("UPDATE loop_workspaces SET state='uncertain' WHERE run_id=?").run(a.run_id);
    writeFileSync(join(a.path,'fixture.txt'),'Unreviewed work');
    assert.throws(()=>f.workspaces.reconcile(a.run_id,{confirmed:true}),/unveränderte/);
  }finally{f.close();}
});

test('missing base commit records uncertainty instead of silently retrying Git work',()=>{
  const f=fixture();
  try{
    const id=f.runs[0].id;
    assert.throws(()=>f.workspaces.create(id,{confirmed:true,baseCommit:'f'.repeat(40)}),/unklar/);
    assert.equal(f.store.db.prepare('SELECT state FROM loop_workspaces WHERE run_id=?').get(id).state,'uncertain');
    assert.throws(()=>f.workspaces.create(id,{confirmed:true,baseCommit:'f'.repeat(40)}),/abgleichen/);
    assert.equal(f.git('worktree','list','--porcelain').match(/worktree /g).length,1);
  }finally{f.close();}
});

test('conditional repository configuration cannot activate new agent-branch executables',()=>{
  const f=fixture();
  try{
    const included=join(f.directory,'conditional.config');
    writeFileSync(included,'[filter "hidden"]\n  smudge = never-run-this\n');
    f.git('config','includeIf.onbranch:codex/*.path',included);
    assert.throws(()=>f.repositories.inspect('owner/project'),/Git-Includes/);
    assert.throws(()=>f.workspaces.create(f.runs[0].id,{confirmed:true,baseCommit:f.base}),/unklar/);
    assert.equal(f.git('worktree','list','--porcelain').match(/worktree /g).length,1);
  }finally{f.close();}
});
