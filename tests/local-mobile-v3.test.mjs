import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Store} from '../local/store.mjs';
import {makeServer} from '../local/server.mjs';
import {jobActions,statusLabel} from '../local/mobile-model.mjs';
test('mobile controls are owner-only and terminal jobs are immutable in UI',()=>{
 assert.deepEqual(jobActions('owner','paused'),['start','stop']);
 assert.deepEqual(jobActions('owner','ready'),['pause','stop']);
 for(const r of ['reader','reporter',null])assert.deepEqual(jobActions(r,'ready'),[]);
 for(const s of ['completed','stopped','unknown'])assert.deepEqual(jobActions('owner',s),[]);
 assert.equal(statusLabel('paused'),'Pausiert');
});
test('mobile page served, reader cannot mutate, owner can control with current revision',async()=>{
 const store=new Store(':memory:'),owner=randomUUID()+randomUUID(),reader=randomUUID()+randomUUID();
 const created=store.create({title:'Atlas pilot',goal:'Test only',repository:'owner/repo',branch:'main',tasks:[{title:'Analyze',acceptance:'Verified'}]});
 const id=created.job.id;const server=makeServer({store,token:owner,readToken:reader});
 try{
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));const base='http://127.0.0.1:'+server.address().port;
 const req=(path,token,body)=>fetch(base+path,{headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},method:body?'POST':'GET',...(body?{body:JSON.stringify(body)}:{})});
 for(const path of ['/mobile','/mobile.css','/mobile.mjs','/mobile-model.mjs']){const r=await req(path);assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');}
 const page=await (await req('/mobile')).text();assert.match(page,/viewport-fit=cover/);
 const url='/api/v1/jobs/'+id+'/action';
 assert.equal((await req(url,reader,{action:'start',revision:0})).status,403);
 assert.equal((await req(url,null,{action:'start',revision:0})).status,401);
 let r=await req(url,owner,{action:'start',revision:0});assert.equal(r.status,200);let d=await r.json();assert.equal(d.job.state,'ready');
 assert.equal((await req(url,owner,{action:'pause',revision:0})).status,409);
 r=await req(url,owner,{action:'pause',revision:d.job.revision});assert.equal(r.status,200);d=await r.json();assert.equal(d.job.state,'paused');
 r=await req(url,owner,{action:'stop',revision:d.job.revision});assert.equal(r.status,200);assert.equal((await r.json()).job.state,'stopped');
 }finally{server.closeAllConnections();await new Promise(ok=>server.close(ok));store.close();}
});
