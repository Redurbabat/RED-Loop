import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Store} from '../local/store.mjs';
import {makeServer} from '../local/server.mjs';
import {mobileGateway} from '../local/mobile-gateway.mjs';
test('mobile gateway isolates reader, owner and other routes',async()=>{
 const store=new Store(':memory:'),owner=randomUUID()+randomUUID(),reader=randomUUID()+randomUUID(),reporter=randomUUID()+randomUUID();
 const id=store.create({title:'Private fixture',goal:'PRIVATE_GOAL',repository:'owner/repo',branch:'main',tasks:[{title:'Check',acceptance:'PRIVATE_ACCEPTANCE'}]}).job.id;
 const backend=makeServer({store,token:owner,readToken:reader,reportToken:reporter});
 await new Promise(ok=>backend.listen(0,'127.0.0.1',ok));
 const gateway=mobileGateway({backendPort:backend.address().port});
 try{
 await new Promise(ok=>gateway.listen(0,'127.0.0.1',ok));const root='http://127.0.0.1:'+gateway.address().port;
 const req=(path,token,body,headers={})=>fetch(root+path,{method:body?'POST':'GET',headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{}),...headers},...(body?{body:JSON.stringify(body)}:{})});
 assert.equal((await req('/mobile')).status,200);
 for(const path of ['/mobile/','/mobile?source=chat','/?source=chat','/mobile.mjs?v=1'])assert.equal((await req(path)).status,200);
 assert.equal((await req('/api/v1/status?x=1',owner)).status,404);
 assert.equal((await req('/api/v1/status')).status,401);
 assert.equal((await req('/api/v1/status',reporter)).status,403);
 assert.deepEqual(await (await req('/api/v1/status',reader)).json(),{role:'reader'});
 assert.equal((await req('/api/v1/mobile-summary',reader)).status,200);
 assert.equal((await req('/api/v1/jobs',reader)).status,403);
 assert.equal((await req('/api/v1/jobs/'+id+'/action',reader,{action:'start',revision:0})).status,403);
 assert.equal((await req('/api/v1/local-chats',owner)).status,404);
 assert.equal((await req('/api/v1/jobs',owner,{title:'not allowed'})).status,404);
 const d=await (await req('/api/v1/jobs/'+id,owner)).text();assert.ok(!d.includes('PRIVATE_GOAL')&&!d.includes('PRIVATE_ACCEPTANCE'));
 const p='/api/v1/jobs/'+id+'/action';
 assert.equal((await req(p,owner,{action:'start',revision:0},{Origin:'https://invalid.example'})).status,403);
 let r=await req(p,owner,{action:'start',revision:0});assert.equal(r.status,200);let j=(await r.json()).job;assert.equal(j.state,'ready');
 assert.equal((await req(p,owner,{action:'pause',revision:0})).status,409);
 r=await req(p,owner,{action:'pause',revision:j.revision});assert.equal(r.status,200);assert.equal((await r.json()).job.state,'paused');
 }finally{gateway.closeAllConnections();await new Promise(ok=>gateway.close(ok));backend.closeAllConnections();await new Promise(ok=>backend.close(ok));store.close();}
});
