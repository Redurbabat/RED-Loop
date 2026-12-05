import {randomUUID,createHash} from 'node:crypto';
import {LoopError} from './store.mjs';
import {activeModelRequests,providerScope,providerHeld} from './model-capacity.mjs';

const fail=(status,message)=>{throw new LoopError(status,message);};
const text=(value,max)=>typeof value==='string'&&value.trim()&&value.length<=max?value.trim():fail(400,'Ungültige Chat-Daten.');
const reqId=value=>{const v=text(value,100);if(!/^[-A-Za-z0-9_]{8,100}$/.test(v))fail(400,'Stabile Anfrage-ID erforderlich.');return v;};
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const now=()=>new Date().toISOString();
export function makeChatProvider({model,fetcher=fetch}){
 if(typeof model!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,127}$/.test(model)||/cloud/i.test(model))throw Error('Ein lokal installiertes Ollama-Modell ist erforderlich.');
 return {kind:'ollama_local',model,async reply(messages,signal){
  const response=await fetcher('http://127.0.0.1:11434/api/chat',{method:'POST',redirect:'error',signal,headers:{'content-type':'application/json'},body:JSON.stringify({model,messages,stream:false,options:{num_ctx:8192,num_predict:1024}})});
  if(!response.ok||!response.body)fail(502,'Lokale KI nicht verfügbar.');
  const reader=response.body.getReader();let count=0;const chunks=[];
  try{while(true){const {done,value}=await reader.read();if(done)break;count+=value.byteLength;if(count>128*1024){await reader.cancel();fail(502,'Antwort zu gross.');}chunks.push(Buffer.from(value));}}finally{reader.releaseLock();}
  const answer=JSON.parse(Buffer.concat(chunks).toString('utf8')).message?.content;
  if(typeof answer!=='string'||!answer.trim()||answer.length>16000)fail(502,'Ungültige Modellantwort.');
  return answer;
 }};
}
export function makeChatSessions(store,provider=null,{maxConcurrent=2}={}){
 if(!Number.isSafeInteger(maxConcurrent)||maxConcurrent<1||maxConcurrent>16)throw Error('Invalid model concurrency.');
 const db=store.db,active=new Map();
 db.exec('CREATE TABLE IF NOT EXISTS loop_provider_holds(provider TEXT PRIMARY KEY,reason TEXT NOT NULL,created INTEGER NOT NULL);');
 const providerKind=provider?.kind??'ollama_local';
 const providerKey=providerKind==='chatgpt_plan'?'chatgpt_plan:'+provider.identity:'ollama_local';
 if(providerKind==='chatgpt_plan'&&!/^[a-f0-9]{64}$/.test(provider.identity??''))throw Error('Verifizierte Kontoidentität erforderlich.');
 db.exec("CREATE TABLE IF NOT EXISTS local_chat_sessions(id TEXT PRIMARY KEY, request_id TEXT UNIQUE NOT NULL, payload_hash TEXT NOT NULL,title TEXT NOT NULL,model TEXT NOT NULL,state TEXT NOT NULL,created TEXT NOT NULL,updated TEXT NOT NULL); CREATE TABLE IF NOT EXISTS local_chat_turns(id TEXT PRIMARY KEY,session_id TEXT NOT NULL REFERENCES local_chat_sessions(id),request_id TEXT NOT NULL,payload_hash TEXT NOT NULL,prompt TEXT NOT NULL,answer TEXT,state TEXT NOT NULL,created TEXT NOT NULL,updated TEXT NOT NULL,UNIQUE(session_id,request_id));");
 if(!db.prepare("PRAGMA table_info(local_chat_sessions)").all().some(c=>c.name==='provider_key'))db.exec("ALTER TABLE local_chat_sessions ADD COLUMN provider_key TEXT NOT NULL DEFAULT 'ollama_local'");
 if(!db.prepare("PRAGMA table_info(local_chat_turns)").all().some(c=>c.name==='failure_code'))db.exec("ALTER TABLE local_chat_turns ADD COLUMN failure_code TEXT");
 // A previous process may have crashed while a model call was in progress. Never replay it.
 db.prepare("UPDATE local_chat_turns SET state='interrupted',updated=? WHERE state='running'").run(now());
 const enabled=()=>{if(!provider)fail(503,'Lokale Chat-Ausführung ist nicht aktiviert.');};
 const row=id=>{const r=db.prepare('SELECT * FROM local_chat_sessions WHERE id=?').get(id);if(!r)fail(404,'Lokaler Chat nicht gefunden.');const {payload_hash,provider_key,...value}=r;return {...value,provider:provider_key.startsWith('chatgpt_plan:')?'chatgpt_plan':'ollama_local'};};
 const get=id=>({...row(id),turns:db.prepare('SELECT id,request_id,prompt,answer,state,failure_code,created,updated FROM local_chat_turns WHERE session_id=? ORDER BY rowid').all(id)});
 const result=(sessionId,turnId)=>{const s=get(sessionId);return {sessionId,turn:s.turns.find(t=>t.id===turnId),provider:s.provider,model:s.model};};
 return {enabled:!!provider,provider:provider?providerKind:null,model:provider?.model??null,get,list:()=>db.prepare('SELECT id FROM local_chat_sessions ORDER BY updated DESC LIMIT 50').all().map(r=>row(r.id)),
  create(body){
   enabled();if(body?.confirmed!==true)fail(400,'Bestätigung erforderlich.');
   const title=text(body.title,200),request=reqId(body.requestId),hash=digest(providerKind==='ollama_local'?{title,model:provider.model}:{title,model:provider.model,providerKey});
   return store.tx(()=>{
    const old=db.prepare('SELECT id,payload_hash FROM local_chat_sessions WHERE request_id=?').get(request);
    if(old){if(old.payload_hash!==hash)fail(409,'Anfrage-ID bereits anders verwendet.');return get(old.id);}
    if(db.prepare('SELECT COUNT(*) AS n FROM local_chat_sessions').get().n>=50)fail(409,'Lokales Chat-Limit erreicht.');
    const id=randomUUID(),t=now();
    db.prepare("INSERT INTO local_chat_sessions(id,request_id,payload_hash,title,model,state,created,updated,provider_key) VALUES(?,?,?,?,?,'ready',?,?,?)").run(id,request,hash,title,provider.model,t,t,providerKey);
    return get(id);
   });
  },
  async send(id,body){
   enabled();if(body?.confirmed!==true)fail(400,'Bestätigung erforderlich.');
   const request=reqId(body.requestId),prompt=text(body.message,6000),hash=digest(prompt);
   const turn=store.tx(()=>{
    const s=row(id);
    const old=db.prepare('SELECT id,payload_hash FROM local_chat_turns WHERE session_id=? AND request_id=?').get(id,request);
    if(old){if(old.payload_hash!==hash)fail(409,'Anfrage-ID bereits anders verwendet.');return {id:old.id,existing:true};}
    if(s.state!=='ready'||s.model!==provider.model||db.prepare('SELECT provider_key FROM local_chat_sessions WHERE id=?').get(id).provider_key!==providerKey)fail(409,'Chat pausiert, Anbieter, Konto oder Modell geändert.');
    if(providerHeld(db,providerKey))fail(429,'Anbieter wegen Nutzungslimit pausiert; Owner-Freigabe erforderlich.');
    if(active.size>=2||activeModelRequests(db)>=maxConcurrent||active.has(id)||db.prepare("SELECT id FROM local_chat_turns WHERE session_id=? AND state='running'").get(id))fail(409,'Lokale KI beschäftigt.');
    if(db.prepare('SELECT COUNT(*) AS n FROM local_chat_turns WHERE session_id=?').get(id).n>=20)fail(409,'Chat-Limit erreicht.');
    const history=db.prepare("SELECT prompt,answer FROM local_chat_turns WHERE session_id=? AND state='completed' ORDER BY rowid").all(id);
    const messages=history.flatMap(t=>[{role:'user',content:t.prompt},{role:'assistant',content:t.answer}]);
    messages.push({role:'user',content:prompt});
    if(messages.reduce((n,m)=>n+m.content.length,0)>20000)fail(409,'Kontextlimit erreicht. Neuen lokalen Chat erstellen.');
    const turnId=randomUUID(),t=now();
    db.prepare("INSERT INTO local_chat_turns(id,session_id,request_id,payload_hash,prompt,state,created,updated) VALUES(?,?,?,?,?,'running',?,?)").run(turnId,id,request,hash,prompt,t,t);
    db.prepare('UPDATE local_chat_sessions SET updated=? WHERE id=?').run(t,id);
    return {id:turnId,messages};
   });
   if(turn.existing)return result(id,turn.id);
   const controller=new AbortController();active.set(id,controller);
   try{
    const answer=await provider.reply(turn.messages,AbortSignal.any([controller.signal,AbortSignal.timeout(90000)]));
    if(!controller.signal.aborted&&typeof answer==='string'&&answer.trim()&&answer.length<=16000)db.prepare("UPDATE local_chat_turns SET state='completed',answer=?,updated=? WHERE id=? AND state='running'").run(answer,now(),turn.id);
    else db.prepare("UPDATE local_chat_turns SET state='interrupted',updated=? WHERE id=? AND state='running'").run(now(),turn.id);
   }catch(error){
     const code=error instanceof LoopError&&error.status===429?'usage_limit':controller.signal.aborted?'cancelled':'provider_error';
     store.tx(()=>{
       const changed=db.prepare("UPDATE local_chat_turns SET state='interrupted',failure_code=?,updated=? WHERE id=? AND state='running'").run(code,now(),turn.id).changes;
       if(changed&&code==='usage_limit'){
         db.prepare("UPDATE local_chat_sessions SET state='paused',updated=? WHERE id=?").run(now(),id);
         db.prepare('INSERT INTO loop_provider_holds VALUES(?,?,?) ON CONFLICT(provider) DO UPDATE SET reason=excluded.reason,created=excluded.created').run(providerScope(providerKey),code,Date.now());
       }
     });
   }
   finally{active.delete(id);}
   return result(id,turn.id);
  },
  action(id,body){
   if(body?.confirmed!==true||!['pause','resume'].includes(body.action))fail(400,'Ungültige Chat-Aktion.');
   const s=store.tx(()=>{
    row(id);db.prepare('UPDATE local_chat_sessions SET state=?,updated=? WHERE id=?').run(body.action==='pause'?'paused':'ready',now(),id);
    if(body.action==='pause')db.prepare("UPDATE local_chat_turns SET state='interrupted',updated=? WHERE session_id=? AND state='running'").run(now(),id);
    return get(id);
   });
   if(body.action==='pause')active.get(id)?.abort();
   return s;
  }
 };
}
