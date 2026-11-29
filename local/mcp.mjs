// Local stdio MCP adapter. It does not expose a remote ChatGPT transport.
import { createInterface } from 'node:readline';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const str={type:'string',minLength:1,maxLength:200};
const id={type:'string',pattern:'^[0-9a-f-]{36}$'};
const rev={type:'integer',minimum:0};
const schema=(properties,required=[])=>({type:'object',properties,required,additionalProperties:false});
const defs=[
 {name:'loop_list_jobs',description:'List local approved or pending RED LOOP jobs. Read only.',inputSchema:schema({}),annotations:{readOnlyHint:true}},
 {name:'loop_get_job',description:'Read job tasks and observed GitHub evidence. Read only.',inputSchema:schema({jobId:id},['jobId']),annotations:{readOnlyHint:true}},
 {name:'loop_list_chats',description:'List manually registered private chat links. Read only.',inputSchema:schema({}),annotations:{readOnlyHint:true}},
 {name:'loop_register_chat',description:'Register a user-provided private ChatGPT conversation URL after explicit consent; never opens or reads the conversation.',inputSchema:schema({title:str,url:{type:'string',maxLength:1000},confirmed:{const:true}},['title','url','confirmed']),annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true}},
 {name:'loop_create_job',description:'Save an approved job in paused state. Does not execute or send chat messages. Obtain explicit user approval before calling.',inputSchema:schema({confirmed:{const:true},requestId:{type:'string',pattern:'^[-A-Za-z0-9_]{8,100}{type:'string',maxLength:12000},repository:str,branch:str,chatId:{anyOf:[id,{type:'null'}]},pr:{type:'integer',minimum:1},tasks:{type:'array',minItems:1,maxItems:500,items:schema({key:str,title:{type:'string',maxLength:500},acceptance:{type:'string',maxLength:2000},priority:{type:'integer',minimum:0,maximum:100},dependencies:{type:'array',maxItems:50,items:str}},['title','acceptance'])}},['confirmed','requestId','title','goal','repository','branch','tasks']),annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true}},
 {name:'loop_report_task',description:'Record an active task report for manual review. Cannot approve tasks or merge changes.',inputSchema:schema({jobId:id,taskId:id,revision:rev,note:{type:'string',minLength:1,maxLength:4000}},['jobId','taskId','revision','note']),annotations:{readOnlyHint:false,destructiveHint:false}},
 {name:'loop_report_blocker',description:'Record a blocker to pause work and request user review.',inputSchema:schema({jobId:id,taskId:id,revision:rev,note:{type:'string',minLength:1,maxLength:4000}},['jobId','taskId','revision','note']),annotations:{readOnlyHint:false,destructiveHint:false}}
];
const validId=x=>typeof x==='string'&&/^[0-9a-f-]{36}$/.test(x);
export function adapter({request,writeEnabled=false}){
 const tools=defs.filter(t=>writeEnabled||t.annotations.readOnlyHint);
 let initialized=false;
 return async msg=>{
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
export function main(){
 const token=process.env.RED_LOOP_LOCAL_TOKEN,port=Number(process.env.RED_LOOP_LOCAL_PORT??8790);
 if(!token||token.length<32||!Number.isInteger(port)||port<1024||port>65535)throw Error('Local token/port missing or invalid');
 const handler=adapter({writeEnabled:process.env.RED_LOOP_MCP_WRITE==='1',request:async(path,body)=>{
  const response=await fetch('http://127.0.0.1:'+port+'/api/v1/'+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error',signal:AbortSignal.timeout(20000)});
  const value=await response.json();if(!response.ok)throw Error(value.error??'Local API failed');return value;
 }});
 const rl=createInterface({input:process.stdin,crlfDelay:Infinity});
 let queue=Promise.resolve();
 rl.on('line',line=>{
  queue=queue.then(async()=>{
   let result;
   try{if(Buffer.byteLength(line)>1024*1024)throw Error();result=await handler(JSON.parse(line));}
   catch{result={jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}};}
   if(result)process.stdout.write(JSON.stringify(result)+'\n');
  });
 });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main();
},title:str,goal:{type:'string',maxLength:12000},repository:str,branch:str,chatId:{anyOf:[id,{type:'null'}]},pr:{type:'integer',minimum:1},tasks:{type:'array',minItems:1,maxItems:500,items:schema({key:str,title:{type:'string',maxLength:500},acceptance:{type:'string',maxLength:2000},priority:{type:'integer',minimum:0,maximum:100},dependencies:{type:'array',maxItems:50,items:str}},['title','acceptance'])}},['confirmed','title','goal','repository','branch','tasks']),annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false}},
 {name:'loop_report_task',description:'Record an active task report for manual review. Cannot approve tasks or merge changes.',inputSchema:schema({jobId:id,taskId:id,revision:rev,note:{type:'string',minLength:1,maxLength:4000}},['jobId','taskId','revision','note']),annotations:{readOnlyHint:false,destructiveHint:false}},
 {name:'loop_report_blocker',description:'Record a blocker to pause work and request user review.',inputSchema:schema({jobId:id,taskId:id,revision:rev,note:{type:'string',minLength:1,maxLength:4000}},['jobId','taskId','revision','note']),annotations:{readOnlyHint:false,destructiveHint:false}}
];
const validId=x=>typeof x==='string'&&/^[0-9a-f-]{36}$/.test(x);
export function adapter({request,writeEnabled=false}){
 const tools=defs.filter(t=>writeEnabled||t.annotations.readOnlyHint);
 let initialized=false;
 return async msg=>{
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
    case 'loop_list_jobs':result=await request('jobs');break;
    case 'loop_list_chats':result=await request('chats');break;
    case 'loop_get_job':if(!validId(a.jobId))throw Error('Invalid job ID');result=await request('jobs/'+a.jobId);break;
    case 'loop_register_chat':if(a.confirmed!==true)throw Error('Explicit user approval required');result=await request('chats',{title:a.title,url:a.url});break;
    case 'loop_create_job':{if(a.confirmed!==true)throw Error('Explicit user approval required');const {confirmed,...body}=a;result=await request('jobs',body);break;}
    case 'loop_report_task':
    case 'loop_report_blocker':if(!validId(a.jobId)||!validId(a.taskId))throw Error('Invalid job or task ID');result=await request('jobs/'+a.jobId+'/tasks/'+a.taskId,{revision:a.revision,note:a.note,action:name==='loop_report_task'?'report':'block'});break;
   }
   return respond({content:[{type:'text',text:JSON.stringify(result)}]});
  }catch(e){return respond({isError:true,content:[{type:'text',text:e.message||'Tool failed'}]});}
 };
}
export function main(){
 const token=process.env.RED_LOOP_LOCAL_TOKEN,port=Number(process.env.RED_LOOP_LOCAL_PORT??8790);
 if(!token||token.length<32||!Number.isInteger(port)||port<1024||port>65535)throw Error('Local token/port missing or invalid');
 const handler=adapter({writeEnabled:process.env.RED_LOOP_MCP_WRITE==='1',request:async(path,body)=>{
  const response=await fetch('http://127.0.0.1:'+port+'/api/v1/'+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error',signal:AbortSignal.timeout(20000)});
  const value=await response.json();if(!response.ok)throw Error(value.error??'Local API failed');return value;
 }});
 const rl=createInterface({input:process.stdin,crlfDelay:Infinity});
 let queue=Promise.resolve();
 rl.on('line',line=>{
  queue=queue.then(async()=>{
   let result;
   try{if(Buffer.byteLength(line)>1024*1024)throw Error();result=await handler(JSON.parse(line));}
   catch{result={jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}};}
   if(result)process.stdout.write(JSON.stringify(result)+'\n');
  });
 });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main();
