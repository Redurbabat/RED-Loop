import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Store} from '../local/store.mjs';
import {makeServer} from '../local/server.mjs';
test('RED Memory API permits only owner and requires explicit confirmation',async()=>{
 const store=new Store(':memory:'),owner=randomUUID()+randomUUID(),reader=randomUUID()+randomUUID(),reporter=randomUUID()+randomUUID();
 const id=store.create({title:'Atlas fixture',goal:'Test',repository:'owner/repo',branch:'main',tasks:[{title:'Test',acceptance:'Verified'}]}).job.id;
 const server=makeServer({store,token:owner,readToken:reader,reportToken:reporter});
 try{
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));const base='http://127.0.0.1:'+server.address().port+'/api/v1/jobs/'+id+'/memory';
 const req=(suffix,token,body)=>fetch(base+suffix,{method:body?'POST':'GET',headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 const p={confirmed:true,requestId:randomUUID(),kind:'decision',title:'Atlas',body:'Preserve the original',source:'Owner'};
 assert.equal((await req('',null)).status,401);
 for(const token of [reader,reporter]){assert.equal((await req('',token)).status,403);assert.equal((await req('',token,p)).status,403);}
 assert.equal((await req('',owner,{...p,confirmed:false})).status,400);
 const r=await req('',owner,p);assert.equal(r.status,201);const m=await r.json();
 assert.equal((await (await req('',owner)).json()).entries.length,1);
 assert.equal((await (await req('/search',owner,{query:'original'})).json()).entries[0].id,m.id);
 assert.equal((await req('/'+m.id+'/remove',owner,{confirmed:true,revision:0})).status,200);
 assert.equal((await (await req('',owner)).json()).entries.length,0);
 }finally{server.closeAllConnections();await new Promise(ok=>server.close(ok));store.close();}
});
