import test from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../local/store.mjs';
import {makeMemory} from '../local/memory.mjs';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const createProject=s=>s.create({title:'Fixture',goal:'Local tests',repository:'owner/repo',branch:'main',tasks:[{title:'Test',acceptance:'Verified'}]}).job.id;
const payload=()=>({confirmed:true,requestId:randomUUID(),kind:'lesson',title:'Film audio',body:'Verify original hashes',source:'Human review'});
test('memory persists, deduplicates and is scoped to projects',()=>{
 const root=mkdtempSync(join(tmpdir(),'red-memory-'));let s;
 try{s=new Store(join(root,'test.sqlite'));let m=makeMemory(s),a=createProject(s),b=createProject(s),p=payload();
 const first=m.create(a,p);assert.equal(m.create(a,p).id,first.id);
 assert.throws(()=>m.create(a,{...p,body:'different'}),{status:409});
 assert.equal(m.list(b).length,0);assert.equal(m.search(a,{query:'HASHES'}).length,1);assert.equal(m.search(a,{query:"%' OR 1=1"}).length,0);
 assert.throws(()=>m.remove(b,first.id,{confirmed:true,revision:0}),{status:404});
 s.close();s=null;s=new Store(join(root,'test.sqlite'));m=makeMemory(s);assert.equal(m.list(a)[0].id,first.id);
 assert.throws(()=>m.remove(a,first.id,{confirmed:true,revision:1}),{status:409});
 assert.equal(m.remove(a,first.id,{confirmed:true,revision:0}).deleted,true);assert.equal(m.list(a).length,0);assert.throws(()=>m.create(a,p),{status:404});
 }finally{s?.close();rmSync(root,{recursive:true,force:true});}
});
test('reject unconfirmed or malformed writes and bounded search',()=>{
 const s=new Store(':memory:');try{const m=makeMemory(s),a=createProject(s),p=payload();
 assert.throws(()=>m.create(a,{...p,confirmed:false}),{status:400});assert.throws(()=>m.create(a,{...p,body:'x'.repeat(6001)}),{status:400});
 assert.throws(()=>m.create(a,{...p,kind:'unknown'}),{status:400});assert.throws(()=>m.search(a,{query:'x',limit:51}),{status:400});assert.equal(m.list(a).length,0);
 }finally{s.close();}
});
