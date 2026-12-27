import {randomUUID,createHash} from 'node:crypto';
import {LoopError,chatUrl} from './store.mjs';
const fail=(status,message)=>{throw new LoopError(status,message);};
const str=(x,max)=>typeof x==='string'&&x.trim()&&x.length<=max?x.trim():fail(400,'Ungültige Chat-Anfrage.');
const stamp=()=>new Date().toISOString();
export function initHandoffs(db){
 db.exec("CREATE TABLE IF NOT EXISTS chat_handoffs(id TEXT PRIMARY KEY,request_id TEXT UNIQUE NOT NULL,payload_hash TEXT NOT NULL,kind TEXT NOT NULL,chat_id TEXT REFERENCES chats(id),title TEXT NOT NULL,message TEXT NOT NULL,state TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 0,created TEXT NOT NULL,updated TEXT NOT NULL)");
}
export function handoffs(store){
 const db=store.db;
 const get=id=>{
  const h=db.prepare('SELECT h.*,c.url AS chat_url FROM chat_handoffs h LEFT JOIN chats c ON h.chat_id=c.id WHERE h.id=?').get(id);
  if(!h)fail(404,'Chat-Anfrage nicht gefunden.');
  const {payload_hash,...row}=h;
  return {...row,delivery:'manual_only',target_url:row.chat_url??'https://chatgpt.com/'};
 };
 return {
  get,
  list:()=>db.prepare('SELECT id FROM chat_handoffs ORDER BY created DESC LIMIT 100').all().map(r=>get(r.id)),
  create(input){
   if(!input||input.confirmed!==true)fail(400,'Auftrag muss bestätigt sein.');
   const kind=input.kind;
   if(!['new','message','continue'].includes(kind))fail(400,'Unbekannte Chat-Aktion.');
   const requestId=str(input.requestId,100);
   if(!/^[-A-Za-z0-9_]{8,100}$/.test(requestId))fail(400,'Stabile Anfrage-ID erforderlich.');
   const title=str(input.title,200),message=str(input.message??(kind==='continue'?'Weiter mit den offenen Aufgaben. Prüfe den Stand und erfinde keine Ergebnisse.':''),12000);
   const chatId=kind==='new'?null:input.chatId;
   if(kind!=='new'&&(typeof chatId!=='string'||!db.prepare('SELECT id FROM chats WHERE id=?').get(chatId)))fail(400,'Registrierter Zielchat erforderlich.');
   if(kind==='new'&&input.chatId!=null)fail(400,'Neuer Chat darf keine bestehende Chat-ID haben.');
   const hash=createHash('sha256').update(JSON.stringify({kind,title,message,chatId})).digest('hex');
   return store.tx(()=>{
    const prior=db.prepare('SELECT id,payload_hash FROM chat_handoffs WHERE request_id=?').get(requestId);
    if(prior){if(prior.payload_hash!==hash)fail(409,'Anfrage-ID bereits anders verwendet.');return get(prior.id);}
    if(db.prepare('SELECT count(*) AS n FROM chat_handoffs').get().n>=1000)fail(409,'Chat-Anfragelimit erreicht.');
    const id=randomUUID(),time=stamp();
    db.prepare("INSERT INTO chat_handoffs(id,request_id,payload_hash,kind,chat_id,title,message,state,created,updated) VALUES(?,?,?,?,?,?,?,'pending',?,?)").run(id,requestId,hash,kind,chatId,title,message,time,time);
    return get(id);
   });
  },
  action(id,input){
   return store.tx(()=>{
    const old=get(id);
    if(old.revision!==input?.revision)fail(409,'Anfrage wurde geändert.');
    if(old.state!=='pending'||!['cancel','acknowledge'].includes(input.action)||input.confirmed!==true)fail(409,'Unzulässige Aktion.');
    let linked=old.chat_id;
    if(input.action==='acknowledge'&&old.kind==='new'){
     const url=chatUrl(input.url);
     const existing=db.prepare('SELECT id FROM chats WHERE url=?').get(url);
     if(existing)linked=existing.id;
     else{
      if(db.prepare('SELECT COUNT(*) AS n FROM chats').get().n>=200)fail(409,'Chat-Limit erreicht.');
      linked=randomUUID();
      db.prepare('INSERT INTO chats VALUES(?,?,?,?)').run(linked,url,old.title,stamp());
     }
    }
    db.prepare('UPDATE chat_handoffs SET state=?,chat_id=?,revision=revision+1,updated=? WHERE id=?').run(input.action==='cancel'?'cancelled':'user_reported_sent',linked,stamp(),id);
    return get(id);
   });
  }
 };
}
