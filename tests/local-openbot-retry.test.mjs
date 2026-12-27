import test from 'node:test';
import assert from 'node:assert/strict';
import {fullJitter,equalJitter,pollJitter} from '../local/retry-wait.mjs';
import {mobileGateway} from '../local/mobile-gateway.mjs';
test('OpenBot MIT jitter port keeps all waits bounded',()=>{
 for(const n of [0,.1,.5,.99,1]){
  assert.ok(fullJitter(1000,n)>=0&&fullJitter(1000,n)<=1000);
  assert.ok(equalJitter(1000,n)>=500&&equalJitter(1000,n)<=1000);
  assert.ok(pollJitter(1000,n)>=750&&pollJitter(1000,n)<=1000);
 }
});
test('gateway retries one failed read but never replays a mutation',async()=>{
 let reads=0,writes=0;
 const gateway=mobileGateway({backendPort:8791,fetcher:async(url,opts)=>{
  if(opts.method==='POST'){writes++;throw Error('network');}
  reads++;if(reads===1)throw Error('network');
  return new Response(JSON.stringify({role:'owner'}),{status:200});
 }});
 try{
  await new Promise(ok=>gateway.listen(0,'127.0.0.1',ok));const root='http://127.0.0.1:'+gateway.address().port;
  const headers={Authorization:'Bearer '+'x'.repeat(64)};
  const r=await fetch(root+'/api/v1/status',{headers});assert.equal(r.status,200);assert.equal(reads,2);
  const p=await fetch(root+'/api/v1/jobs/pause-all',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({confirmed:true})});
  assert.equal(p.status,503);assert.equal(writes,1);
 }finally{gateway.closeAllConnections();await new Promise(ok=>gateway.close(ok));}
});
