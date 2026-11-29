import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {Store} from '../../local/store.mjs';
import {makeAutomation} from '../../local/automation.mjs';
import {makeRepositories} from '../../local/repositories.mjs';
import {makeWorkspaces} from '../../local/workspaces.mjs';
import {makeCodingEngine} from '../../local/coding.mjs';

export function codingFixture({plan,files,provider='codex:fixture'}={}){
  const directory=mkdtempSync(join(tmpdir(),'loop-coding-')),checkout=join(directory,'checkout');mkdirSync(checkout);
  const git=(...args)=>{const r=spawnSync('git',['-c','commit.gpgSign=false','-c','core.hooksPath='+join(directory,'disabled-hooks'),...args],{cwd:checkout,encoding:'utf8',windowsHide:true,timeout:15000});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
  git('init','-b','main');git('config','user.name','Fixture');git('config','user.email','fixture@example.invalid');
  writeFileSync(join(checkout,'fixture.txt'),'original');git('add','fixture.txt');git('commit','-m','Fixture base');
  const base=git('rev-parse','HEAD'),db=join(directory,'loop.sqlite'),store=new Store(db),automation=makeAutomation(store);
  let project=store.create({title:'Coding fixture',goal:'Edit authorized source without running commands',repository:'owner/project',branch:'codex/owner-plan',tasks:[{key:'a',title:'Implement fixture',acceptance:'Review actual file changes'}]});
  project=automation.configure(project.job.id,{confirmed:true,revision:project.job.revision,provider});store.action(project.job.id,{revision:project.job.revision,action:'start'});
  const agent=automation.register({confirmed:true,requestId:randomUUID(),name:'Coder',role:'backend',provider});
  const run=automation.enqueue(project.job.id,{confirmed:true,requestId:randomUUID(),revision:store.get(project.job.id).job.revision,taskId:project.tasks[0].id,agentId:agent.id});
  const repositories=makeRepositories({repositories:{'owner/project':checkout},privateDirectory:join(directory,'private')});
  const workspaces=makeWorkspaces(store,{repositories,directory:join(directory,'worktrees')});
  const workspace=workspaces.create(run.id,{confirmed:true,baseCommit:base});
  let calls=0;
  const coding=makeCodingEngine(store,{automation,workspaces,files,providers:{[provider]:{async plan(...args){calls++;return plan(...args);}}}});
  const authorize=(editablePaths=['fixture.txt'],readablePaths=editablePaths)=>coding.configure(run.id,{confirmed:true,provider,editablePaths,readablePaths});
  return {directory,checkout,git,base,db,store,automation,repositories,workspaces,workspace,coding,run,provider,authorize,calls:()=>calls,claim:()=>automation.claim(provider,'coding-fixture',['manual'],{codingOnly:true}),close(){store.close();rmSync(directory,{recursive:true,force:true,maxRetries:5,retryDelay:100});}};
}

export function editResponse(prompt){
  const input=JSON.parse(prompt.slice(prompt.indexOf('\n')+1));
  return {value:{summary:'Source updated; tests have not run.',edits:input.allowedEdits.map(path=>({path,beforeHash:input.source.find(f=>f.path===path).hash,content:path==='fixture.txt'?'updated':'export const answer = 42;\n'}))},sessionId:'sdk-fixture-1',usage:{input_tokens:20,output_tokens:12}};
}
