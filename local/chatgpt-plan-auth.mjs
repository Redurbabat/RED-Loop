import {randomBytes,randomUUID,createHash,createPublicKey,verify} from 'node:crypto';
import {createServer} from 'node:http';
import {readFileSync,writeFileSync,renameSync,mkdirSync,rmSync,statSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';

const issuer='https://auth.openai.com',resource='https://api.openai.com/v1';
const tokenEndpoint=issuer+'/api/accounts/oauth/token';
const requiredScope='chatgpt.tokens.use.direct';
const defaultPath=()=>resolve(process.env.RED_LOOP_CHATGPT_PLAN_FILE??'red-loop-local-data/chatgpt-plan.json');
const random=()=>randomBytes(32).toString('base64url');
const clientValid=x=>typeof x==='string'&&/^oaiapp_[A-Za-z0-9_-]+$/.test(x);
const safeError=message=>new Error(message);
export function readProfile(path=defaultPath()){
 try{
  const st=statSync(path);
  if(!st.isFile()||(process.platform!=='win32'&&(st.mode&0o077)!==0))throw safeError('Unsichere Profildatei.');
  return JSON.parse(readFileSync(path,'utf8'));
 }catch(e){if(e.code==='ENOENT')return null;throw safeError('ChatGPT-Profildatei nicht lesbar oder nicht geschützt.');}
}
export function writeProfile(path,value){
 mkdirSync(dirname(path),{recursive:true,mode:0o700});
 const temp=path+'.'+randomUUID()+'.tmp';
 try{writeFileSync(temp,JSON.stringify(value),{flag:'wx',mode:0o600});renameSync(temp,path);}
 finally{rmSync(temp,{force:true});}
}
export function authorizeAttempt({hostId,clientId,redirectUri}){
 const state=random(),nonce=random(),verifier=random();
 const url=new URL(issuer+'/api/accounts/authorize');
 url.search=new URLSearchParams({client_id:clientId??'dynamic_agent_client',...(!clientId?{agent_name_hint:'RED LOOP'}:{}),ext_agent_host_id:hostId,redirect_uri:redirectUri,response_type:'code',scope:'openid profile email offline_access resource.invoke '+requiredScope,resource,state,nonce,code_challenge_method:'S256',code_challenge:createHash('sha256').update(verifier).digest('base64url')}).toString();
 return {url:url.toString(),state,nonce,verifier,redirectUri,clientId};
}
export function parseCallback(url,attempt){
 const p=url.searchParams;
 if(p.getAll('state').length!==1||p.get('state')!==attempt.state)throw safeError('OAuth-State ungültig.');
 if(p.has('error'))throw safeError('ChatGPT-Anmeldung abgelehnt.');
 const clientId=p.get('client_id')??attempt.clientId;
 if(!clientValid(clientId)||(attempt.clientId&&clientId!==attempt.clientId)||p.getAll('client_id').length>1)throw safeError('OAuth-Client-ID ungültig.');
 const code=p.get('code');
 if(p.getAll('code').length!==1||!code||code.length>8192)throw safeError('OAuth-Code fehlt.');
 return {code,clientId};
}
export function verifyIdentity(jwt,keys,clientId,nonce,clock=Date.now){
 if(typeof jwt!=='string'||jwt.length>32000)throw safeError('ID-Token ungültig.');
 const parts=jwt.split('.');
 if(parts.length!==3||parts.some(p=>!p||!/^[A-Za-z0-9_-]+$/.test(p)))throw safeError('ID-Token ungültig.');
 const h=JSON.parse(Buffer.from(parts[0],'base64url')),p=JSON.parse(Buffer.from(parts[1],'base64url'));
 // Fail closed for unsupported signature algorithms. Never trust token-provided key URLs.
 if(h.alg!=='RS256'||typeof h.kid!=='string'||h.crit||!Array.isArray(keys))throw safeError('ID-Token-Algorithmus nicht unterstützt.');
 const matching=keys.filter(k=>k.kid===h.kid&&k.kty==='RSA'&&(!k.alg||k.alg==='RS256')&&(!k.use||k.use==='sig'));
 if(matching.length!==1||!verify('RSA-SHA256',Buffer.from(parts[0]+'.'+parts[1]),createPublicKey({key:matching[0],format:'jwk'}),Buffer.from(parts[2],'base64url')))throw safeError('ID-Token-Signatur ungültig.');
 const aud=Array.isArray(p.aud)?p.aud:[p.aud],time=Math.floor(clock()/1000);
 if(p.iss!==issuer||!aud.includes(clientId)||(aud.length>1&&p.azp!==clientId)||(p.azp&&p.azp!==clientId)||p.nonce!==nonce||typeof p.sub!=='string'||!p.sub||!Number.isFinite(p.exp)||p.exp<=time||!Number.isFinite(p.iat)||p.iat>time+5||(p.nbf!==undefined&&(!Number.isFinite(p.nbf)||p.nbf>time)))throw safeError('ID-Token-Claims ungültig.');
 return {subject:p.sub,email:typeof p.email==='string'?p.email:null};
}
async function jsonRequest(url,options,fetcher=fetch){
 const response=await fetcher(url,{...options,redirect:'error',signal:AbortSignal.timeout(20000)});
 if(!response.ok)throw safeError('OpenAI-Anfrage fehlgeschlagen (HTTP '+response.status+').');
 const raw=await response.text();if(raw.length>256000)throw safeError('OpenAI-Antwort zu gross.');
 return JSON.parse(raw);
}
const tokenRequest=(params,fetcher)=>jsonRequest(tokenEndpoint,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams(params)},fetcher);
function acceptTokens(value,previous=null){
 const scope=typeof value.scope==='string'?value.scope.split(/\s+/):previous?.scopes??[];
 if(!scope.includes(requiredScope)||typeof value.access_token!=='string'||!value.access_token||String(value.token_type??'').toLowerCase()!=='bearer'||!Number.isFinite(value.expires_in)||value.expires_in<=0||value.expires_in>86400||typeof value.refresh_token!=='string'||!value.refresh_token)throw safeError('ChatGPT-Plan-Freigabe oder gültige Tokens fehlen.');
 return {access_token:value.access_token,refresh_token:value.refresh_token,scopes:scope,expiresAt:Date.now()+value.expires_in*1000};
}
export async function exchangeCode({attempt,callback,previous,hostId},fetcher=fetch){
 const value=await tokenRequest({grant_type:'authorization_code',client_id:callback.clientId,code:callback.code,code_verifier:attempt.verifier,redirect_uri:attempt.redirectUri,resource},fetcher);
 const jwks=await jsonRequest(issuer+'/.well-known/jwks.json',{},fetcher);
 const identity=verifyIdentity(value.id_token,jwks.keys,callback.clientId,attempt.nonce);
 if(previous?.subject&&previous.subject!==identity.subject)throw safeError('Anderes Konto: bestehendes Profil wird nicht überschrieben.');
 return {version:1,hostId,clientId:callback.clientId,...identity,...acceptTokens(value),id_token:value.id_token};
}
export function makeProfileAccess({path=defaultPath(),fetcher=fetch}={}){
 let pending=null;
 const identity=()=>{
  const p=readProfile(path);
  if(!p?.subject||!clientValid(p.clientId)||!p.scopes?.includes(requiredScope))throw safeError('ChatGPT-Plan nicht verbunden.');
  return createHash('sha256').update(p.clientId+'\n'+p.subject).digest('hex');
 };
 async function token(){
  const p=readProfile(path);
  if(!p?.scopes?.includes(requiredScope)||!clientValid(p.clientId)||!p.subject)throw safeError('ChatGPT-Plan nicht verbunden.');
  if(p.expiresAt>Date.now()+60000&&typeof p.access_token==='string'&&p.access_token)return p.access_token;
  if(!pending)pending=(async()=>{
   const value=await tokenRequest({grant_type:'refresh_token',client_id:p.clientId,refresh_token:p.refresh_token,resource},fetcher);
   const next={...p,...acceptTokens(value,p)};
   writeProfile(path,next);return next.access_token;
  })().finally(()=>{pending=null;});
  return pending;
 }
 return {identity,token};
}
export async function login(path=defaultPath()){
 const previous=readProfile(path);
 const hostId=previous?.hostId??'urn:uuid:'+randomUUID();
 // Persist host identifier before starting registration. Preserve a prior verified profile.
 if(!previous)writeProfile(path,{version:1,hostId});
 let attempt,settle;
 const result=new Promise((resolve,reject)=>{settle={resolve,reject};});
 let consumed=false;
 const server=createServer((req,res)=>{
  const url=new URL(req.url,'http://127.0.0.1');
  if(req.method!=='GET'||url.pathname!=='/auth/callback'){res.writeHead(404);res.end();return;}
  if(consumed||!attempt||url.searchParams.get('state')!==attempt.state){res.writeHead(400,{'cache-control':'no-store'});res.end('Invalid or expired callback.');return;}
  consumed=true;
  try{
   const callback=parseCallback(url,attempt);
   res.writeHead(200,{'content-type':'text/plain; charset=utf-8','cache-control':'no-store','referrer-policy':'no-referrer'});
   res.end('Authorization received. Return to RED LOOP to check the result.');
   settle.resolve(callback);
  }catch(e){res.writeHead(400,{'cache-control':'no-store'});res.end('Authorization failed.');settle.reject(e);}
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 attempt=authorizeAttempt({hostId,clientId:previous?.clientId,redirectUri:'http://127.0.0.1:'+server.address().port+'/auth/callback'});
 const timeout=setTimeout(()=>settle.reject(safeError('Anmeldung abgelaufen.')),300000);
 try{
  console.log('Continue with ChatGPT – öffne diese einmalige Anmelde-URL im Browser dieses Computers:\n'+attempt.url);
  const callback=await result;
  // Save the issued registration before exchange so an expired code does not create another registration.
  if(!previous?.clientId)writeProfile(path,{version:1,hostId,clientId:callback.clientId});
  const profile=await exchangeCode({attempt,callback,previous,hostId});
  writeProfile(path,profile);
  console.log('ChatGPT-Plan verbunden. Freigabe und Identität geprüft.');
 }finally{clearTimeout(timeout);server.closeAllConnections();await new Promise(r=>server.close(r));}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const command=process.argv[2];
 try{
  if(command==='login')await login();
  else if(command==='status'){const p=readProfile();console.log(p?.subject?'Profil vorhanden; Live-Zugriff noch nicht geprüft.':'Nicht verbunden.');}
  else throw safeError('Aufruf: node local/chatgpt-plan-auth.mjs login|status');
 }catch{console.error('ChatGPT-Plan-Aktion fehlgeschlagen. Anmeldung, Freigabe und lokale Dateirechte prüfen.');process.exitCode=1;}
}
