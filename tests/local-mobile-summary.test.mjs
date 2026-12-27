import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Store} from '../local/store.mjs';
import {makeAutomation} from '../local/automation.mjs';
import {makeServer} from '../local/server.mjs';

test('mobile summary is reader-only and exposes a minimal versioned snapshot',async()=>{
  const store=new Store(':memory:'),owner=randomUUID()+randomUUID(),reader=randomUUID()+randomUUID(),reporter=randomUUID()+randomUUID();
  const automation=makeAutomation(store);
  store.create({title:'Mobile fixture',goal:'PRIVATE_GOAL_FIXTURE',repository:'owner/private-fixture',branch:'main',tasks:[{title:'PRIVATE_TASK_FIXTURE',acceptance:'PRIVATE_ACCEPTANCE_FIXTURE'}]});
  automation.register({confirmed:true,requestId:randomUUID(),name:'PRIVATE_AGENT_FIXTURE',role:'review',provider:'fixture:review'});
  const server=makeServer({store,automation,token:owner,readToken:reader,reportToken:reporter});
  try{
    await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
    const url='http://127.0.0.1:'+server.address().port+'/api/v1/mobile-summary';
    const req=(key,method='GET')=>fetch(url,{method,headers:{...(key?{Authorization:'Bearer '+key}:{}),...(method==='POST'?{'Content-Type':'application/json'}:{})},...(method==='POST'?{body:'{}'}:{})});
    assert.equal((await req(null)).status,401);
    assert.equal((await req(owner)).status,403);
    assert.equal((await req(reporter)).status,403);
    assert.equal((await req(reader,'POST')).status,403);
    const response=await req(reader);
    assert.equal(response.status,200);
    const raw=await response.text(),data=JSON.parse(raw);
    assert.equal(data.service,'red-loop-mobile');assert.equal(data.role,'reader');assert.equal(data.version,1);
    assert.deepEqual(data.projects,[{title:'Mobile fixture',state:'paused',done:0,total:1}]);
    assert.deepEqual(data.agents,{ready:1});
    assert.equal(data.host.state,'unknown');assert.equal(data.alwaysOn.enabled,false);
    for(const value of ['PRIVATE_GOAL_FIXTURE','PRIVATE_TASK_FIXTURE','PRIVATE_ACCEPTANCE_FIXTURE','PRIVATE_AGENT_FIXTURE','owner/private-fixture',owner,reader,reporter])assert.equal(raw.includes(value),false);
  }finally{server.closeAllConnections();await new Promise(ok=>server.close(ok));store.close();}
});
