import {LoopError} from './store.mjs';
import {makeProfileAccess} from './chatgpt-plan-auth.mjs';

export async function readResponsesStream(body){
 if(!body)throw new LoopError(502,'OpenAI-Antwort fehlt.');
 const reader=body.getReader(),decoder=new TextDecoder();
 let buffer='',answer='',completed=false,total=0;
 function event(block){
  const data=block.split(/\r?\n/).filter(x=>x.startsWith('data:')).map(x=>x.slice(5).trimStart()).join('\n');
  if(!data||data==='[DONE]')return;
  const value=JSON.parse(data);
  if(value.type==='response.output_text.delta'){
   if(typeof value.delta!=='string')throw new LoopError(502,'Ungültiges Antwortformat.');
   answer+=value.delta;
   if(answer.length>16000)throw new LoopError(502,'Antwortlimit erreicht.');
  }else if(value.type==='response.failed'||value.type==='response.incomplete'||value.type==='error'){
   const code=value.response?.error?.code??value.code;
   throw new LoopError(code==='subscription_sharing_usage_limit_exceeded'?429:502,'OpenAI-Anfrage nicht abgeschlossen; kein automatischer Retry.');
  }else if(value.type==='response.completed')completed=true;
 }
 try{
  while(!completed){
   const {done,value}=await reader.read();
   if(done){buffer+=decoder.decode();if(buffer.trim())event(buffer);break;}
   total+=value.byteLength;if(total>2*1024*1024)throw new LoopError(502,'Antwortstream zu gross.');
   buffer+=decoder.decode(value,{stream:true});
   let match;
   while((match=/\r?\n\r?\n/.exec(buffer))){const block=buffer.slice(0,match.index);buffer=buffer.slice(match.index+match[0].length);event(block);if(completed)break;}
  }
  if(!completed||!answer.trim())throw new LoopError(502,'Antwort nicht vollständig abgeschlossen.');
  return answer;
 }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
export function makePlanProvider({model,access=makeProfileAccess(),fetcher=fetch}){
 if(typeof model!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(model))throw new Error('OpenAI-Modell muss ausdrücklich gewählt werden.');
 const identity=access.identity();
 return {kind:'chatgpt_plan',identity,model,async reply(messages,signal){
  if(access.identity()!==identity)throw new LoopError(409,'ChatGPT-Konto geändert; Server neu starten.');
  const token=await access.token();
  if(access.identity()!==identity)throw new LoopError(409,'ChatGPT-Konto geändert.');
  const response=await fetcher('https://api.openai.com/v1/responses',{method:'POST',redirect:'error',signal,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({model,input:messages,store:false,stream:true})});
  if(!response.ok)throw new LoopError(response.status===429?429:502,'OpenAI-Anfrage fehlgeschlagen (HTTP '+response.status+').');
  return readResponsesStream(response.body);
 }};
}
export async function listPlanModels({access=makeProfileAccess(),fetcher=fetch}={}){
 const response=await fetcher('https://api.openai.com/v1/models',{headers:{Authorization:'Bearer '+await access.token()},redirect:'error',signal:AbortSignal.timeout(20000)});
 if(!response.ok)throw new Error('Modellliste nicht verfügbar.');
 const result=await response.json();
 return (Array.isArray(result.models)?result.models:[]).filter(m=>m.visibility==='list'&&typeof m.slug==='string'&&typeof m.display_name==='string').map(m=>({slug:m.slug,name:m.display_name}));
}

if(process.argv[1]&&import.meta.url===(await import('node:url')).pathToFileURL((await import('node:path')).resolve(process.argv[1])).href){
 try{for(const m of await listPlanModels())console.log(m.slug+' — '+m.name);}
 catch{console.error('Modellliste nicht verfügbar; ChatGPT-Plan-Anmeldung prüfen.');process.exitCode=1;}
}
