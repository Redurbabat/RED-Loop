// Local stdio MCP adapter. It does not expose a remote ChatGPT transport.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const str={type:'string',minLength:1,maxLength:200};
const id={type:'string',pattern:'^[0-9a-f-]{36}$'};
const rev={type:'integer',minimum:0};
const schema=(properties,required=[])=>({type:'object',properties,required,additionalProperties:false});
const defs=[
 {name:'loop_server_status',description:'Read observed local server, queue, manager and provider-hold status.',inputSchema:schema({}),annotations:{readOnlyHint:true}},
 {name:'loop_list_agents',description:'List persistent RED LOOP agents and their configured roles.',inputSchema:schema({}),annotations:{readOnlyHint:true}},
 {name:'loop_get_agent',description:'Read a registered RED LOOP agent by durable ID.',inputSchema:schema({agentId:id},['agentId']),annotations:{readOnlyHint:true}},
 {name:'loop_get_progress',description:'Read actual stored task states and observed GitHub evidence; model reports do not certify completion.',inputSchema:schema({jobId:id},['jobId']),annotations:{readOnlyHint:true}},
 {name:'loop_get_logs',description:'Read bounded project audit events; contains private project data.',inputSchema:schema({jobId:id},['jobId']),annotations:{readOnlyHint:true}},
 {name:'loop_get_host_health',description:'Read independent watchdog observations and bounded recent history. A stale or absent observation is not a healthy server.',inputSchema:schema({}),annotations:{readOnlyHint:true}},
 {name:'loop_get_wake_archive',description:'Read one page of retained wake audit events. Pass nextCursor to retrieve older entries. No rule activation or write.',inputSchema:schema({cursor:{type:'integer',minimum:1,maximum:9007199254740991}}),annotations:{readOnlyHint:true}},
 {name:'loop_list_always_on',description:'Read owner-authorized wake rules and durable event decisions. Does not create or activate rules.',inputSchema:schema({}),annotations:{readOnlyHint:true}},
 {name:'loop_get_notifications',description:'Read persisted local notification inbox. Does not claim push delivery.',inputSchema:schema({}),annotations:{readOnlyHint:true}},
 {name:'loop_list_local_chats',description:'List independent RED LOOP managed sessions, not ChatGPT account conversations.',inputSchema:schema({}),annotations:{readOnlyHint:true}},
 {name:'loop_get_local_chat',description:'Read a local session and its model replies.',inputSchema:schema({chatId:id},['chatId']),annotations:{readOnlyHint:true}},
 {name:'loop_create_local_chat',description:'Create an independent RED LOOP chat with the owner-configured model provider (Ollama or authorized ChatGPT plan). No ChatGPT account conversation is created.',inputSchema:schema({confirmed:{const:true},requestId:str,title:str},['confirmed','requestId','title']),annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true}},
 {name:'loop_send_local_message',description:'Execute one message using the configured RED LOOP provider, with stored history and bounded context. Use a stable requestId for retries.',inputSchema:schema({confirmed:{const:true},requestId:str,chatId:id,message:{type:'string',maxLength:6000}},['confirmed','requestId','chatId','message']),annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true}},
 {name:'loop_continue_local_chat',description:'Execute exactly one continuation in a managed RED LOOP chat; no unbounded automatic loop.',inputSchema:schema({confirmed:{const:true},requestId:str,chatId:id,message:{type:'string',maxLength:6000}},['confirmed','requestId','chatId']),annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true}},
 {name:'loop_control_local_chat',description:'Pause or resume a managed RED LOOP chat. Pause cancels the current model request locally; never controls external ChatGPT.',inputSchema:schema({confirmed:{const:true},chatId:id,action:{enum:['pause','resume']}},['confirmed','chatId','action']),annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true}},
 {name:'loop_list_chat_actions',description:'List prepared normal ChatGPT chat actions and their actual handoff state. No conversation scraping.',inputSchema:schema({}),annotations:{readOnlyHint:true}},
 {name:'loop_get_chat_action',description:'Read a prepared chat action. User-reported sent is not independently verified.',inputSchema:schema({actionId:id},['actionId']),annotations:{readOnlyHint:true}},
 {name:'loop_prepare_new_chat',description:'Queue a new normal ChatGPT chat and initial message for manual owner delivery. Does not create an external chat.',inputSchema:schema({confirmed:{const:true},requestId:str,title:str,message:{type:'string',maxLength:12000}},['confirmed','requestId','title','message']),annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true}},
 {name:'loop_prepare_message',description:'Queue a message for a registered normal ChatGPT chat. Owner must send manually.',inputSchema:schema({confirmed:{const:true},requestId:str,chatId:id,title:str,message:{type:'string',maxLength:12000}},['confirmed','requestId','chatId','title','message']),annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true}},
 {name:'loop_prepare_continue',description:'Queue a continuation for a registered normal ChatGPT chat. No automatic send.',inputSchema:schema({confirmed:{const:true},requestId:str,chatId:id,title:str,message:{type:'string',maxLength:12000}},['confirmed','requestId','chatId','title']),annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true}},
 {name:'loop_list_jobs',description:'List local approved or pending RED LOOP jobs. Read only.',inputSchema:schema({}),annotations:{readOnlyHint:true}},
 {name:'loop_get_job',description:'Read job tasks and observed GitHub evidence. Read only.',inputSchema:schema({jobId:id},['jobId']),annotations:{readOnlyHint:true}},
 {name:'loop_list_chats',description:'List manually registered private chat links. Read only.',inputSchema:schema({}),annotations:{readOnlyHint:true}},
 {name:'loop_register_chat',description:'Register a user-provided private ChatGPT conversation URL after explicit consent; never opens or reads the conversation.',inputSchema:schema({title:str,url:{type:'string',maxLength:1000},confirmed:{const:true}},['title','url','confirmed']),annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true}},
 {name:'loop_create_job',description:'Save an approved job in paused state. Does not execute or send chat messages. Obtain explicit user approval before calling.',inputSchema:schema({confirmed:{const:true},requestId:{type:'string',pattern:'^[-A-Za-z0-9_]{8,100}$'},title:str,goal:{type:'string',maxLength:12000},repository:str,branch:str,chatId:{anyOf:[id,{type:'null'}]},pr:{type:'integer',minimum:1},tasks:{type:'array',minItems:1,maxItems:500,items:schema({key:str,title:{type:'string',maxLength:500},acceptance:{type:'string',maxLength:2000},priority:{type:'integer',minimum:0,maximum:100},dependencies:{type:'array',maxItems:50,items:str}},['title','acceptance'])}},['confirmed','requestId','title','goal','repository','branch','tasks']),annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true}},
 {name:'loop_report_task',description:'Record an active task report for manual review. Cannot approve tasks or merge changes.',inputSchema:schema({jobId:id,taskId:id,revision:rev,note:{type:'string',minLength:1,maxLength:4000}},['jobId','taskId','revision','note']),annotations:{readOnlyHint:false,destructiveHint:false}},
 {name:'loop_report_blocker',description:'Record a blocker to pause work and request user review.',inputSchema:schema({jobId:id,taskId:id,revision:rev,note:{type:'string',minLength:1,maxLength:4000}},['jobId','taskId','revision','note']),annotations:{readOnlyHint:false,destructiveHint:false}}
];
const validId=x=>typeof x==='string'&&/^[0-9a-f-]{36}$/.test(x);
export function adapter({request:sendRequest,writeEnabled=false}){
 const tools=defs.filter(t=>writeEnabled||t.annotations.readOnlyHint);
 let initialized=false;
 return async (msg,signal)=>{
  const request=(path,body)=>sendRequest(path,body,signal);
  if(!msg||msg.jsonrpc!=='2.0'||typeof msg.method!=='string')return {jsonrpc:'2.0',id:msg?.id??null,error:{code:-32600,message:'Invalid request'}};
  const respond=(result,error)=>Object.hasOwn(msg,'id')?{jsonrpc:'2.0',id:msg.id,...(error?{error}:{result})}:null;
  if(msg.method==='initialize'){
   const supported=['2024-11-05','2025-03-26','2025-06-18','2025-11-25'];
   const requested=msg.params?.protocolVersion;
   return respond({protocolVersion:supported.includes(requested)?requested:'2025-11-25',capabilities:{tools:{}},serverInfo:{name:'red-loop-local',version:'1.0.0'}});
  }
  if(msg.method==='notifications/initialized'){initialized=true;return null;}
  if(msg.method==='ping')return respond({});
  if(!initialized)return respond(null,{code:-32002,message:'Initialize first'});
  if(msg.method==='tools/list')return respond({tools});
  if(msg.method!=='tools/call')return respond(null,{code:-32601,message:'Method not found'});
  try{
   const name=msg.params?.name,a=msg.params?.arguments??{};
   if(!tools.some(t=>t.name===name)||!a||typeof a!=='object'||Array.isArray(a))throw Error('Unknown tool or invalid arguments');
   let result;
   switch(name){
    case 'loop_server_status':result=await request('status');break;
    case 'loop_list_agents':result=await request('agents');break;
    case 'loop_get_agent':if(!validId(a.agentId))throw Error('Invalid agent ID');result=await request('agents/'+a.agentId);break;
    case 'loop_get_progress':if(!validId(a.jobId))throw Error('Invalid job ID');result=await request('jobs/'+a.jobId);break;
    case 'loop_get_logs':if(!validId(a.jobId))throw Error('Invalid job ID');result={events:(await request('jobs/'+a.jobId)).events};break;
    case 'loop_get_notifications':result=await request('events');break;
    case 'loop_list_always_on':result=await request('always-on');break;
    case 'loop_get_wake_archive':if(a.cursor!==undefined&&(!Number.isSafeInteger(a.cursor)||a.cursor<1))throw Error('Invalid archive cursor');result=await request('always-on/archive'+(a.cursor===undefined?'':'/'+a.cursor));break;
    case 'loop_get_host_health':result=await request('host-health');break;
    case 'loop_list_local_chats':result=await request('local-chats');break;
    case 'loop_get_local_chat':if(!validId(a.chatId))throw Error('Invalid local chat ID');result=await request('local-chats/'+a.chatId);break;
    case 'loop_create_local_chat':if(a.confirmed!==true)throw Error('Explicit user approval required');result=await request('local-chats',{confirmed:true,requestId:a.requestId,title:a.title});break;
    case 'loop_send_local_message':
    case 'loop_continue_local_chat':if(a.confirmed!==true||!validId(a.chatId))throw Error('Invalid local chat or missing approval');result=await request('local-chats/'+a.chatId+'/send',{confirmed:true,requestId:a.requestId,message:a.message??(name==='loop_continue_local_chat'?'Weiter mit den offenen Aufgaben.':'')});break;
    case 'loop_control_local_chat':if(a.confirmed!==true||!validId(a.chatId))throw Error('Invalid local chat or missing approval');result=await request('local-chats/'+a.chatId+'/action',{confirmed:true,action:a.action});break;
    case 'loop_list_chat_actions':result=await request('chat-actions');break;
    case 'loop_get_chat_action':if(!validId(a.actionId))throw Error('Invalid action ID');result=await request('chat-actions/'+a.actionId);break;
    case 'loop_prepare_new_chat':
    case 'loop_prepare_message':
    case 'loop_prepare_continue':{
     if(a.confirmed!==true)throw Error('Explicit user approval required');
     const kind={loop_prepare_new_chat:'new',loop_prepare_message:'message',loop_prepare_continue:'continue'}[name];
     result=await request('chat-actions',{confirmed:true,kind,requestId:a.requestId,title:a.title,chatId:a.chatId,message:a.message});break;
    }
    case 'loop_list_jobs':result=await request('jobs');break;
    case 'loop_list_chats':result=await request('chats');break;
    case 'loop_get_job':if(!validId(a.jobId))throw Error('Invalid job ID');result=await request('jobs/'+a.jobId);break;
    case 'loop_register_chat':if(a.confirmed!==true)throw Error('Explicit user approval required');result=await request('chats',{title:a.title,url:a.url});break;
    case 'loop_create_job':{if(a.confirmed!==true)throw Error('Explicit user approval required');if(typeof a.requestId!=='string'||!/^[-A-Za-z0-9_]{8,100}$/.test(a.requestId))throw Error('Stable requestId required');const {confirmed,...body}=a;result=await request('jobs',body);break;}
    case 'loop_report_task':
    case 'loop_report_blocker':if(!validId(a.jobId)||!validId(a.taskId))throw Error('Invalid job or task ID');result=await request('jobs/'+a.jobId+'/tasks/'+a.taskId,{revision:a.revision,note:a.note,action:name==='loop_report_task'?'report':'block'});break;
   }
   return respond({content:[{type:'text',text:JSON.stringify(result)}]});
  }catch(e){return respond({isError:true,content:[{type:'text',text:e.message||'Tool failed'}]});}
 };
}
export async function mcpFactory({request,writeEnabled=false}) {
 const {McpServer,fromJsonSchema}=await import('@modelcontextprotocol/server');
 return ()=>{
  const handler=adapter({request,writeEnabled});
  void handler({jsonrpc:'2.0',method:'notifications/initialized'});
  const server=new McpServer({name:'red-loop-local',version:'1.1.0'});
  for(const tool of defs.filter(t=>writeEnabled||t.annotations.readOnlyHint)) {
   server.registerTool(tool.name,{description:tool.description,inputSchema:fromJsonSchema(tool.inputSchema),annotations:tool.annotations},async(args,ctx)=>{
    const response=await handler({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:tool.name,arguments:args}},ctx.signal);
    return response.result;
   });
  }
  return server;
 };
}
export async function main(){
 const writeEnabled=process.env.RED_LOOP_MCP_WRITE==='1';
 const token=writeEnabled?process.env.RED_LOOP_REPORT_TOKEN:process.env.RED_LOOP_READ_TOKEN,port=Number(process.env.RED_LOOP_LOCAL_PORT??8790);
 if(!token||token.length<32||!Number.isInteger(port)||port<1024||port>65535)throw Error('Local token/port missing or invalid');
 const factory=await mcpFactory({writeEnabled,request:async(path,body,signal)=>{
  const timeout=AbortSignal.timeout(path.endsWith('/send')?110000:20000);
  const response=await fetch('http://127.0.0.1:'+port+'/api/v1/'+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error',signal:signal?AbortSignal.any([signal,timeout]):timeout});
  const value=await response.json();if(!response.ok)throw Error(value.error??'Local API failed');return value;
 }});
 const {serveStdio,StdioServerTransport}=await import('@modelcontextprotocol/server/stdio');
 return serveStdio(factory,{transport:new StdioServerTransport(process.stdin,process.stdout,{maxBufferSize:1024*1024}),onerror:()=>console.error('MCP transport error.')});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(()=>{console.error('MCP startup failed.');process.exitCode=1;});
