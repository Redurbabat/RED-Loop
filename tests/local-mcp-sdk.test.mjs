import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/client';
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio';
import {Store} from '../local/store.mjs';
import {makeServer} from '../local/server.mjs';
import {sdkEnvironment} from '../local/sdk-planners.mjs';

for(const writeEnabled of [false,true])test('official SDK client/server subprocess preserves '+(writeEnabled?'reporter':'read-only')+' scope',{timeout:20000},async()=>{
  const store=new Store(':memory:'),owner='o'.repeat(48),reader='r'.repeat(48),reporter='p'.repeat(48);
  const server=makeServer({store,token:owner,readToken:reader,reportToken:reporter});
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
  const transport=new StdioClientTransport({command:process.execPath,args:[fileURLToPath(new URL('../local/mcp.mjs',import.meta.url))],
    env:{...sdkEnvironment(),RED_LOOP_LOCAL_PORT:String(server.address().port),...(writeEnabled?{RED_LOOP_MCP_WRITE:'1',RED_LOOP_REPORT_TOKEN:reporter}:{RED_LOOP_READ_TOKEN:reader})},stderr:'pipe',maxBufferSize:1024*1024});
  const client=new Client({name:'red-loop-sdk-acceptance',version:'1.0.0'});
  try{
    await client.connect(transport);
    const tools=(await client.listTools()).tools;
    assert.ok(tools.some(t=>t.name==='loop_server_status'));
    assert.ok(tools.some(t=>t.name==='loop_list_always_on'&&t.annotations.readOnlyHint===true));
    const wake=await client.callTool({name:'loop_list_always_on',arguments:{}});
    assert.deepEqual(JSON.parse(wake.content[0].text).rules,[]);
    assert.ok(tools.some(t=>t.name==='loop_get_wake_archive'&&t.annotations.readOnlyHint===true));
    const archive=await client.callTool({name:'loop_get_wake_archive',arguments:{}});
    assert.deepEqual(JSON.parse(archive.content[0].text),{events:[],nextCursor:null,pageSize:200,upperCursor:null});
    const invalidCursor=await client.callTool({name:'loop_get_wake_archive',arguments:{cursor:-1}});
    assert.equal(invalidCursor.isError,true);
    assert.equal(tools.some(t=>t.name==='loop_create_job'),writeEnabled);
    assert.equal(tools.some(t=>t.name==='loop_approve_task'),false);
    const status=await client.callTool({name:'loop_server_status',arguments:{}});
    assert.equal(JSON.parse(status.content[0].text).role,writeEnabled?'reporter':'reader');
    const agents=await client.callTool({name:'loop_list_agents',arguments:{}});
    assert.deepEqual(JSON.parse(agents.content[0].text).agents,[]);
    const invalid=await client.callTool({name:'loop_get_agent',arguments:{agentId:'../../private'}});
    assert.equal(invalid.isError,true);
    if(writeEnabled){
      const missing=await client.callTool({name:'loop_register_chat',arguments:{title:'Bad',url:'https://chatgpt.com/c/12345678',confirmed:false}});
      assert.equal(missing.isError,true);assert.equal(store.chats().length,0);
      const good=await client.callTool({name:'loop_register_chat',arguments:{title:'Fixture',url:'https://chatgpt.com/c/12345678',confirmed:true}});
      assert.notEqual(good.isError,true);assert.equal(store.chats().length,1);
    }
  }finally{await client.close();await transport.close();server.closeAllConnections();await new Promise(ok=>server.close(ok));store.close();}
});
