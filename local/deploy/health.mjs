import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

// Read-only authenticated probe. Never print credentials, URLs with secrets, or chat data.
export async function checkHost({port=8790,token,fetcher=fetch}={}){
 if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Invalid local port.');
 if(typeof token!=='string'||token.length<32||token.length>512||/[\r\n]/.test(token))throw Error('A private read token is required.');
 const response=await fetcher('http://127.0.0.1:'+port+'/api/v1/status',{
  redirect:'error',signal:AbortSignal.timeout(5000),headers:{authorization:'Bearer '+token}
 });
 if(!response.ok)throw Error('Local status request failed: HTTP '+response.status);
 const value=await response.json();
 if(value.service!=='red-loop-local'||value.role!=='reader'||value.version!==1)throw Error('Unexpected service or credential scope.');
 return {service:value.service,reachable:true,role:value.role,provider:value.localChats?.provider??null,model:value.localChats?.model??null,modelConfigured:value.localChats?.enabled===true,githubConfigured:value.githubConfigured===true,alwaysOnEnabled:value.alwaysOn?.enabled===true,wakeProvidersConfigured:Array.isArray(value.alwaysOn?.providers)?value.alwaysOn.providers.length:0,watchdogState:value.hostHealth?.state??'unknown'};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{
  const status=await checkHost({port:Number(process.env.RED_LOOP_LOCAL_PORT??8790),token:process.env.RED_LOOP_READ_TOKEN});
  console.log(JSON.stringify(status,null,2));
 }catch{console.error('RED LOOP health check failed. Check service, port and private reader configuration.');process.exitCode=1;}
}
