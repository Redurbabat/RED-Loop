import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {Store} from '../../local/store.mjs';
import {makeAutomation} from '../../local/automation.mjs';
import {makeVerification} from '../../local/verification.mjs';

export const fixtureImage='node@sha256:'+'1'.repeat(64),fixtureImageId='sha256:'+'2'.repeat(64);
export function verificationFixture({runtime={},timeoutMs=30000}={}){
  const directory=mkdtempSync(join(tmpdir(),'loop-verify-')),path=join(directory,'source'),snapshots=join(directory,'snapshots');mkdirSync(path);mkdirSync(join(path,'tests'));
  writeFileSync(join(path,'fixture.txt'),'updated');writeFileSync(join(path,'tests/fixture.test.mjs'),'import {readFileSync} from "node:fs";import assert from "node:assert/strict";assert.equal(readFileSync("fixture.txt","utf8"),"updated");');writeFileSync(join(path,'.env'),'private-not-for-the-container');
  const db=join(directory,'loop.sqlite'),store=new Store(db),automation=makeAutomation(store);
  let project=store.create({title:'Verification',goal:'Use host evidence only',repository:'owner/project',branch:'codex/verification',tasks:[{key:'test',title:'Test fixture',acceptance:'Observe actual container exit'}]});
  project=automation.configure(project.job.id,{confirmed:true,revision:project.job.revision,provider:'fixture:model'});store.action(project.job.id,{revision:project.job.revision,action:'start'});
  const agent=automation.register({confirmed:true,requestId:randomUUID(),name:'Verifier',role:'testing',provider:'fixture:model'});
  const run=automation.enqueue(project.job.id,{confirmed:true,requestId:randomUUID(),revision:store.get(project.job.id).job.revision,taskId:project.tasks[0].id,agentId:agent.id});
  const claim=automation.claim('fixture:model','fixture-worker');automation.finish(claim,{outcome:'review',summary:'Needs actual verification.'});
  const base='a'.repeat(40),workspaces={get:()=>({state:'ready',path,branch:'codex/loop-'+run.id,observation:{commit:base}})},coding={get:()=>({readablePaths:['fixture.txt','tests/fixture.test.mjs']}),status:()=>({enabled:true})};
  const calls=[];const fake={async prepare(){calls.push('prepare');return {imageId:fixtureImageId};},async create(){calls.push('create');return '3'.repeat(64);},async start(){calls.push('start');},async wait(){calls.push('wait');return {exitCode:0,stdout:'fixture passed',stderr:'',oomKilled:false};},async cleanup(){calls.push('cleanup');return {absent:true};},...runtime};
  const verification=makeVerification(store,{automation,workspaces,coding,runtime:fake,directory:snapshots,image:fixtureImage,availableMemory:()=>2*1024**3,timeoutMs});
  return {directory,path,snapshots,db,store,automation,workspaces,coding,run,base,verification,runtime:fake,calls,body:()=>({confirmed:true,requestId:randomUUID(),expectedHead:base,command:['node','--test','tests/fixture.test.mjs']}),close(){store.close();rmSync(directory,{recursive:true,force:true,maxRetries:5,retryDelay:100});}};
}
