// RED Memory v1: local, owner-curated, project-scoped knowledge; no automatic model injection.
import {randomUUID,createHash} from 'node:crypto';
import {LoopError} from './store.mjs';
const fail=(status,message)=>{throw new LoopError(status,message)};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const kinds=new Set(['decision','fact','lesson','preference']);
const clean=(v,max)=>{if(typeof v!=='string'||!v.trim()||v.length>max||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v))fail(400,'Invalid memory text');return v.trim()};
function object(v){if(!v||typeof v!=='object'||Array.isArray(v))fail(400,'JSON object required');}
function requireId(v){if(typeof v!=='string'||!uuid.test(v))fail(400,'Invalid ID');}
function confirmed(v){object(v);if(v.confirmed!==true)fail(400,'Owner confirmation required');}
export function makeMemory(store){
 const db=store.db;
 db.exec(`CREATE TABLE IF NOT EXISTS red_memory_v1(id TEXT PRIMARY KEY,job_id TEXT NOT NULL REFERENCES jobs(id),kind TEXT NOT NULL,title TEXT NOT NULL,body TEXT NOT NULL,source TEXT NOT NULL,created TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS red_memory_requests_v1(job_id TEXT NOT NULL,request_id TEXT NOT NULL,hash TEXT NOT NULL,memory_id TEXT NOT NULL,PRIMARY KEY(job_id,request_id));
 CREATE INDEX IF NOT EXISTS red_memory_project_v1 ON red_memory_v1(job_id,created);`);
 function project(id){requireId(id);if(!db.prepare('SELECT 1 FROM jobs WHERE id=?').get(id))fail(404,'Unknown project');}
 function entry(jobId,id){requireId(id);const r=db.prepare('SELECT * FROM red_memory_v1 WHERE job_id=? AND id=?').get(jobId,id);if(!r)fail(404,'Memory not found');return r;}
 function normalize(v){
  if(!kinds.has(v.kind))fail(400,'Unknown memory kind');
  return {kind:v.kind,title:clean(v.title,200),body:clean(v.body,6000),source:clean(v.source,400)};
 }
 return {
  list(jobId){project(jobId);return db.prepare('SELECT * FROM red_memory_v1 WHERE job_id=? ORDER BY created DESC,id').all(jobId);},
  create(jobId,v){
   project(jobId);confirmed(v);const data=normalize(v);
   if(typeof v.requestId!=='string'||!/^[-A-Za-z0-9_]{8,100}$/.test(v.requestId))fail(400,'Stable request ID required');
   const hash=createHash('sha256').update(JSON.stringify(data)).digest('hex');
   return store.tx(()=>{
    const prior=db.prepare('SELECT * FROM red_memory_requests_v1 WHERE job_id=? AND request_id=?').get(jobId,v.requestId);
    if(prior){if(prior.hash!==hash)fail(409,'Conflicting request ID');return entry(jobId,prior.memory_id);}
    if(db.prepare('SELECT count(*) n FROM red_memory_v1 WHERE job_id=?').get(jobId).n>=200)fail(409,'Project memory limit reached');
    if(db.prepare('SELECT count(*) n FROM red_memory_requests_v1').get().n>=20000)fail(409,'Memory request limit reached');
    const id=randomUUID();
    db.prepare('INSERT INTO red_memory_v1(id,job_id,kind,title,body,source,created) VALUES(?,?,?,?,?,?,?)').run(id,jobId,data.kind,data.title,data.body,data.source,new Date().toISOString());
    db.prepare('INSERT INTO red_memory_requests_v1 VALUES(?,?,?,?)').run(jobId,v.requestId,hash,id);
    return entry(jobId,id);
   });
  },
  search(jobId,v){
   project(jobId);object(v);const q=clean(v.query,200).toLowerCase();
   // A literal substring query, not user-controlled SQL or FTS syntax.
   const limit=v.limit??20;if(!Number.isSafeInteger(limit)||limit<1||limit>50)fail(400,'Invalid limit');
   return this.list(jobId).filter(r=>(r.title+' '+r.body+' '+r.source).toLowerCase().includes(q)).slice(0,limit);
  },
  remove(jobId,id,v){
   project(jobId);confirmed(v);
   return store.tx(()=>{const r=entry(jobId,id);if(v.revision!==r.revision)fail(409,'Stale revision');
    db.prepare('DELETE FROM red_memory_v1 WHERE job_id=? AND id=?').run(jobId,id);
    // Retain only the non-content request hash and UUID; retries cannot resurrect deleted content.
    return {deleted:true,id};});
  }
 };
}
