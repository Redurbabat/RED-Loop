// Narrow mobile gateway for an existing RED Loop instance. No second database or runner.
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {equalJitter} from './retry-wait.mjs';
const assets=new Map([['/','mobile.html'],['/mobile','mobile.html'],['/mobile.css','mobile.css'],['/mobile.mjs','mobile.mjs'],['/mobile-model.mjs','mobile-model.mjs']]);
const security={'cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','x-frame-options':'DENY','content-security-policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"};
const id='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const detail=new RegExp('^/api/v1/jobs/'+id+'$','i'), action=new RegExp('^/api/v1/jobs/'+id+'/action$','i');
const job=j=>({id:j.id,title:j.title,state:j.state,done:j.done,total:j.total,revision:j.revision});
function send(res,status,data){res.writeHead(status,{...security,'content-type':'application/json; charset=utf-8'});res.end(JSON.stringify(data));}
async function read(req){
 let bytes=0;const chunks=[];
 for await(const chunk of req){bytes+=chunk.length;if(bytes>4096)throw Error('body_limit');chunks.push(chunk);}
 return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
export function mobileGateway({backendPort,allowedHosts=[],fetcher=fetch}){
 if(!Number.isInteger(backendPort)||backendPort<1024||backendPort>65535)throw Error('Invalid backend port');
 const upstream='http://127.0.0.1:'+backendPort;
 async function call(path,auth,body){
  const request=()=>fetcher(upstream+path,{method:body===undefined?'GET':'POST',redirect:'error',signal:AbortSignal.timeout(8000),headers:{Authorization:auth,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
  let r;
  try{r=await request();}catch(error){
   // A read-only transport failure may be retried once. Never retry a mutation or an HTTP error.
   if(body!==undefined)throw error;
   await new Promise(ok=>setTimeout(ok,equalJitter(500)));
   r=await request();
  }
  return {status:r.status,data:await r.json()};
 }
 return createServer(async(req,res)=>{
  try{
   const host=req.headers.host??'';
   if(!/^(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(host)&&!allowedHosts.includes(host))return send(res,403,{error:'Host nicht erlaubt.'});
   if(req.headers.origin&&!['https://'+host,'http://'+host].includes(req.headers.origin))return send(res,403,{error:'Origin nicht erlaubt.'});
   const raw=req.url;
   // Mobile browsers and in-app links may append a slash or tracking query.
   // Normalize only known static pages/assets, never an API route.
   const staticPath=raw.split('?')[0];
   const normalized=staticPath==='/mobile/'?'/mobile':staticPath;
   const path=req.method==='GET'&&assets.has(normalized)?normalized:raw;
   if(req.method==='GET'&&assets.has(path)){
    const name=assets.get(path),type=name.endsWith('.html')?'text/html':name.endsWith('.css')?'text/css':'text/javascript';
    res.writeHead(200,{...security,'content-type':type+'; charset=utf-8'});
    return res.end(readFileSync(new URL('./'+name,import.meta.url)));
   }
   const get=req.method==='GET',post=req.method==='POST';
   if(!(get&&(['/api/v1/status','/api/v1/mobile-summary','/api/v1/jobs','/api/v1/agents'].includes(path)||detail.test(path)))&&!(post&&(action.test(path)||path==='/api/v1/jobs/pause-all')))return send(res,404,{error:'Nicht verfügbar.'});
   const auth=req.headers.authorization??'';
   if(!/^Bearer [^\r\n]{32,512}$/.test(auth))return send(res,401,{error:'Anmeldung erforderlich.'});
   const status=await call('/api/v1/status',auth);
   if(status.status!==200)return send(res,status.status===401?401:503,{error:'Anmeldung oder REDHome nicht verfügbar.'});
   const s=status.data,role=s.role;
   if(!['owner','reader'].includes(role))return send(res,403,{error:'Zugriff nicht erlaubt.'});
   if(path==='/api/v1/status')return send(res,200,{role,...(role==='owner'?{automation:{queue:s.automation?.queue??[]},hostHealth:{state:s.hostHealth?.state??'unknown'}}:{})});
   if(role==='reader'&&path!=='/api/v1/mobile-summary')return send(res,403,{error:'Nur Leseübersicht erlaubt.'});
   if(role==='owner'&&path==='/api/v1/mobile-summary')return send(res,403,{error:'Lesetoken erforderlich.'});
   let body;
   if(post){
    if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']??''))return send(res,415,{error:'JSON erforderlich.'});
    try{body=await read(req);}catch{return send(res,400,{error:'Ungültige Anfrage.'});}
    if(path.endsWith('/pause-all')){if(body?.confirmed!==true)return send(res,400,{error:'Bestätigung erforderlich.'});body={confirmed:true};}
    else{if(!['start','pause','stop'].includes(body?.action)||!Number.isSafeInteger(body?.revision)||body.revision<0)return send(res,400,{error:'Aktion oder Revision ungültig.'});body={action:body.action,revision:body.revision};}
   }
   const result=await call(path,auth,body);
   if(result.status!==200)return send(res,result.status,{error:result.data.error??'Aktion fehlgeschlagen.'});
   const d=result.data;
   if(path==='/api/v1/jobs')return send(res,200,{jobs:d.jobs.map(job)});
   if(path==='/api/v1/agents')return send(res,200,{agents:d.agents.map(a=>({state:a.state}))});
   if(detail.test(path)||action.test(path))return send(res,200,{job:job(d.job),tasks:d.tasks.map(t=>({title:t.title,state:t.state}))});
   if(path.endsWith('/pause-all'))return send(res,200,{paused:d.paused});
   return send(res,200,d);
  }catch{return send(res,503,{error:'REDHome nicht erreichbar.'});}
 });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const port=Number(process.env.RED_LOOP_MOBILE_PORT??8795),backendPort=Number(process.env.RED_LOOP_MOBILE_BACKEND_PORT??8791);
 const allowedHosts=(process.env.RED_LOOP_MOBILE_HOSTS??'').split(',').filter(Boolean);
 if(!Number.isInteger(port)||port<1024||port>65535||port===backendPort)throw Error('Invalid port');
 mobileGateway({backendPort,allowedHosts}).listen(port,'127.0.0.1',()=>console.log('RED Loop Mobile gateway listening on loopback '+port));
}
