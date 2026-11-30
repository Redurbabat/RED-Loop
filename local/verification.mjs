import {randomUUID} from 'node:crypto';
import {mkdirSync,writeFileSync,chmodSync,lstatSync,rmSync,readdirSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import {freemem} from 'node:os';
import {LoopError} from './store.mjs';
import {directoryIdentity} from './path-identity.mjs';
import {workspaceFiles,sourceHash} from './workspace-files.mjs';
import {pinnedImage,verificationFingerprint} from './docker-runtime.mjs';

const fail=(status,message)=>{throw new LoopError(status,message);};
const sha=value=>typeof value==='string'&&/^[a-f0-9]{40}$/.test(value);
export function initVerifications(db){
  db.exec("CREATE TABLE IF NOT EXISTS loop_verifications(id TEXT PRIMARY KEY,request_id TEXT UNIQUE NOT NULL,payload_hash TEXT NOT NULL,run_id TEXT NOT NULL REFERENCES loop_runs(id),state TEXT NOT NULL,image_ref TEXT NOT NULL,image_id TEXT,container_id TEXT,name TEXT UNIQUE NOT NULL,snapshot TEXT NOT NULL,source_hash TEXT NOT NULL,command TEXT NOT NULL,commit_sha TEXT NOT NULL,deadline INTEGER NOT NULL,result TEXT,error TEXT,cleanup_pending INTEGER NOT NULL DEFAULT 1,created TEXT NOT NULL); CREATE UNIQUE INDEX IF NOT EXISTS loop_verification_active ON loop_verifications(run_id) WHERE state IN ('preparing','running');");
}
const decode=row=>({...row,command:JSON.parse(row.command),result:row.result?JSON.parse(row.result):null});
function safeSnapshotRoot(directory){
  mkdirSync(directory,{recursive:true,mode:0o700});const identity=directoryIdentity(directory);
  if(process.platform!=='win32'&&(lstatSync(directory).mode&0o077))throw Error('Private verification root required.');
  return ()=>{if(directoryIdentity(directory)!==identity)fail(409,'Verifikationsverzeichnis ersetzt.');};
}
function removeSnapshot(directory,row){
  const target=resolve(directory,row.id);
  if(target!==row.snapshot||dirname(target)!==resolve(directory)||!/^[a-f0-9-]{36}$/.test(row.id))fail(409,'Snapshot-Zuordnung nicht prüfbar.');
  // All directories/files here were created by the service. Never delete a
  // worktree, source path, configured repository or an arbitrary DB path.
  if(!readdirSync(directory).includes(row.id))return;
  if(lstatSync(target).isSymbolicLink()||!lstatSync(target).isDirectory())fail(409,'Snapshot-Verzeichnis nicht prüfbar.');
  // Read-only snapshot directories must be writable for owned cleanup on POSIX.
  const unlock=path=>{for(const entry of readdirSync(path,{withFileTypes:true})){if(entry.isSymbolicLink())fail(409,'Snapshot enthält Link.');if(entry.isDirectory())unlock(join(path,entry.name));else chmodSync(join(path,entry.name),0o600);}chmodSync(path,0o700);};
  unlock(target);rmSync(target,{recursive:true,force:false,maxRetries:5,retryDelay:100});
}

// Also used by the independent watchdog: it never starts or repeats a command.
export function makeVerificationRecovery(store,{runtime,directory,clock=Date.now}={}){
  if(!runtime||typeof directory!=='string')throw Error('Explicit runtime and private snapshot directory required.');
  directory=resolve(directory);const checkRoot=safeSnapshotRoot(directory);initVerifications(store.db);
  let tail=Promise.resolve();
  async function inspect({all=false}={}){
    checkRoot();let cleaned=0,uncertain=0;
    const rows=store.db.prepare("SELECT v.* FROM loop_verifications v JOIN loop_runs r ON r.id=v.run_id JOIN jobs j ON j.id=r.job_id WHERE v.cleanup_pending=1 AND (v.state NOT IN ('preparing','running') OR v.deadline<=? OR j.state!='ready') ORDER BY v.created LIMIT 20").all(all?Number.MAX_SAFE_INTEGER:clock());
    for(const raw of rows){
      const row=decode(raw);
      try{
        if((await runtime.cleanup(row))?.absent===true){
          checkRoot();removeSnapshot(directory,row);
          store.db.prepare("UPDATE loop_verifications SET cleanup_pending=0,error=CASE WHEN state IN ('preparing','running') THEN COALESCE(error,'watchdog_cleanup') ELSE error END,state=CASE WHEN state IN ('preparing','running') THEN 'cancelled' ELSE state END WHERE id=?").run(row.id);cleaned++;
        }else uncertain++;
      }catch{store.db.prepare("UPDATE loop_verifications SET state=CASE WHEN state='finished' THEN state ELSE 'uncertain' END,error='cleanup_unverified' WHERE id=? AND cleanup_pending=1").run(row.id);uncertain++;}
    }
    return {cleaned,uncertain};
  }
  return {tick(options){const next=tail.then(()=>inspect(options));tail=next.catch(()=>{});return next;}};
}

export function makeVerification(store,{automation,workspaces,coding,runtime,directory,image,clock=Date.now,availableMemory=freemem,timeoutMs=30000}={}){
  if(!automation||!workspaces||!coding||!runtime||typeof directory!=='string'||!pinnedImage(image)||!Number.isInteger(timeoutMs)||timeoutMs<1000||timeoutMs>300000)throw Error('Explicit verification dependencies, pinned image and bounded timeout required.');
  directory=resolve(directory);const checkRoot=safeSnapshotRoot(directory);initVerifications(store.db);
  const db=store.db,active=new Map(),recovery=makeVerificationRecovery(store,{runtime,directory,clock});
  const record=id=>decode(db.prepare('SELECT * FROM loop_verifications WHERE id=?').get(id)??fail(404,'Verifikation nicht gefunden.'));
  function context(runId){const run=automation.get(runId),job=store.get(run.job_id).job,w=workspaces.get(runId),p=coding.get(runId);if(w.state!=='ready')fail(409,'Worktree nicht bereit.');return {run,job,w,p};}
  function snapshot(context){return workspaceFiles(context.w.path).snapshot(context.p.readablePaths);}
  function authorized(runId){const c=db.prepare('SELECT r.state AS run_state,j.state AS job_state,a.state AS agent_state FROM loop_runs r JOIN jobs j ON j.id=r.job_id JOIN loop_agents a ON a.id=r.agent_id WHERE r.id=?').get(runId);if(!c||c.job_state!=='ready'||c.run_state!=='review'||c.agent_state!=='ready')fail(409,'Verifikation nicht mehr freigegeben.');}
  function currentSource(row){try{return sourceHash(verificationFingerprint(snapshot(context(row.run_id))))===row.source_hash;}catch{return false;}}
  function writeSnapshot(path,files){
    checkRoot();mkdirSync(path,{mode:0o700});
    for(const file of files){if(file.content===null)continue;const target=join(path,...file.path.split('/'));mkdirSync(dirname(target),{recursive:true,mode:0o700});writeFileSync(target,file.content,{encoding:'utf8',flag:'wx',mode:0o444});}
    const seal=dir=>{for(const e of readdirSync(dir,{withFileTypes:true}))if(e.isDirectory())seal(join(dir,e.name));chmodSync(dir,0o555);};seal(path);
  }
  const api={
    status:()=>({enabled:true,runtime:process.platform==='win32'?'local_docker_desktop':'local_linux_docker',hostPlatform:process.platform,containerPlatform:'linux',image,active:active.size,network:false}),
    get(id){const r=record(id);return {...r,snapshot:undefined,validForCurrentSource:currentSource(r)};},
    list(runId){automation.get(runId);return db.prepare('SELECT id FROM loop_verifications WHERE run_id=? ORDER BY created DESC').all(runId).map(row=>api.get(row.id));},
    dashboardEvidence(jobId){
      const row=db.prepare(`SELECT v.run_id,v.source_hash,v.state,v.error,v.commit_sha,v.result,v.created,v.command
        FROM loop_verifications v JOIN loop_runs r ON r.id=v.run_id
        WHERE r.job_id=? ORDER BY v.created DESC,v.rowid DESC LIMIT 1`).get(jobId);
      if(!row)return null;
      const result=row.result?JSON.parse(row.result):null;
      const command=JSON.parse(row.command);
      const scope=command[1]==='--test'?(command.length===2?'test_discovery':'test_arguments'):'node_command';
      return {
        state:row.state,reason:row.error==='timeout'?'timeout':null,commit:row.commit_sha,createdAt:row.created,scope,
        currentSource:row.state==='finished'?currentSource(row):null,
        result:result&&{passed:result.passed,exitCode:result.exitCode,host:result.hostPlatform,container:result.containerPlatform}
      };
    },
    async create(runId,body){
      if(body?.confirmed!==true||typeof body.requestId!=='string'||!/^[a-f0-9-]{36}$/.test(body.requestId)||!sha(body.expectedHead)||!Array.isArray(body.command)||body.command[0]!=='node'||body.command.length<2||body.command.length>64||body.command.some(v=>typeof v!=='string'||v.length>4096||/[\x00-\x1f\x7f]/.test(v)))fail(400,'Bestätigung, Auftrags-ID, HEAD und begrenzter Node-Befehl erforderlich.');
      const payload=sourceHash(JSON.stringify({runId,expectedHead:body.expectedHead,command:body.command,image}));
      const old=db.prepare('SELECT * FROM loop_verifications WHERE request_id=?').get(body.requestId);
      if(old){if(old.payload_hash!==payload||old.run_id!==runId)fail(409,'Verifikationsauftrag bereits anders gespeichert.');return api.get(old.id);}
      if(active.size||db.prepare("SELECT id FROM loop_verifications WHERE state IN ('preparing','running') OR (cleanup_pending=1 AND state!='finished')").get())fail(409,'Verifikation läuft bereits; alte Ausführung zuerst prüfen.');
      if(availableMemory()<1024*1024*1024)fail(409,'Zu wenig freier Arbeitsspeicher.');
      if(db.prepare('SELECT COUNT(*) AS n FROM loop_verifications').get().n>=1000)fail(409,'Verifikationsarchiv voll.');
      authorized(runId);const c=context(runId);if(c.w.observation.commit!==body.expectedHead)fail(409,'Verifikations-HEAD stimmt nicht überein.');
      const source=snapshot(c);if(!source.some(f=>f.content!==null))fail(400,'Keine freigegebenen Quelldateien.');
      const id=randomUUID(),name='red-loop-verify-'+id,path=join(directory,id),deadline=clock()+timeoutMs;
      db.prepare("INSERT INTO loop_verifications(id,request_id,payload_hash,run_id,state,image_ref,name,snapshot,source_hash,command,commit_sha,deadline,created) VALUES(?,?,?,?,'preparing',?,?,?,?,?,?,?,?)").run(id,body.requestId,payload,runId,image,name,path,sourceHash(verificationFingerprint(source)),JSON.stringify(body.command),body.expectedHead,deadline,new Date(clock()).toISOString());
      const controller=new AbortController();let timer,poll,reason=null;active.set(id,controller);
      const cancel=code=>{reason??=code;controller.abort();};
      const bounded=fn=>new Promise((resolve,reject)=>{
        const abort=()=>reject(Object.assign(new Error('Cancelled'),{code:'cancelled'}));
        if(controller.signal.aborted){abort();return;}
        controller.signal.addEventListener('abort',abort,{once:true});
        Promise.resolve().then(fn).then(value=>{controller.signal.removeEventListener('abort',abort);resolve(value);},error=>{controller.signal.removeEventListener('abort',abort);reject(error);});
      });
      timer=setTimeout(()=>cancel('timeout'),timeoutMs);
      poll=setInterval(()=>{try{authorized(runId);if(clock()>=deadline)cancel('timeout');}catch{cancel('owner_pause_or_stop');}},250);
      store.event(c.run.job_id,'verification_requested',id);
      try{
        writeSnapshot(path,source);
        const prepared=await bounded(()=>runtime.prepare(image,controller.signal));
        db.prepare('UPDATE loop_verifications SET image_id=? WHERE id=?').run(prepared.imageId,id);
        authorized(runId);if(controller.signal.aborted)throw Error('Cancelled');
        const containerId=await bounded(()=>runtime.create(record(id),body.command,controller.signal));
        db.prepare('UPDATE loop_verifications SET container_id=? WHERE id=?').run(containerId,id);
        authorized(runId);if(controller.signal.aborted)throw Error('Cancelled');
        // Persist running intent before requesting the external start.
        db.prepare("UPDATE loop_verifications SET state='running' WHERE id=?").run(id);
        await bounded(()=>runtime.start(record(id),controller.signal));
        const result=await bounded(()=>runtime.wait(record(id),controller.signal,Math.max(1,deadline-clock())));
        authorized(runId);if(controller.signal.aborted||clock()>=deadline)throw Error('Cancelled');
        if(!result||!Number.isInteger(result.exitCode)||typeof result.stdout!=='string'||typeof result.stderr!=='string'||Buffer.byteLength(result.stdout)+Buffer.byteLength(result.stderr)>128*1024)throw Error('Invalid runtime result');
        const row=record(id),valid=currentSource(row),value={exitCode:result.exitCode,passed:result.exitCode===0&&result.oomKilled!==true&&valid,sourceMatches:valid,oomKilled:result.oomKilled===true,stdout:result.stdout,stderr:result.stderr,hostPlatform:process.platform,containerPlatform:'linux',observedAt:new Date(clock()).toISOString(),evidence:'host_container_exit_and_source_hashes'};
        db.prepare("UPDATE loop_verifications SET state='finished',result=? WHERE id=?").run(JSON.stringify(value),id);store.event(c.run.job_id,'verification_finished',id);
      }catch(error){
        if(error.code==='runtime_timeout'||clock()>=deadline)reason??='timeout';
        const wasStopped=record(id).state==='cancelled';
        const code=reason??(wasStopped?'owner_stop':['runtime_output_limit','runtime_limits_unavailable','invalid_image','container_identity_unverified'].includes(error.code)?error.code:'runtime_unavailable');
        db.prepare("UPDATE loop_verifications SET state=?,error=? WHERE id=?").run(reason||wasStopped?'cancelled':'uncertain',code,id);store.event(c.run.job_id,'verification_interrupted',id);
      }finally{
        clearTimeout(timer);clearInterval(poll);active.delete(id);
        await recovery.tick();
      }
      return api.get(id);
    },
    async stop(id,body){
      if(body?.confirmed!==true)fail(400,'Bestätigung erforderlich.');record(id);active.get(id)?.abort();
      db.prepare("UPDATE loop_verifications SET state=CASE WHEN state='finished' THEN state ELSE 'cancelled' END,deadline=0,error=CASE WHEN state='finished' THEN error ELSE 'owner_stop' END WHERE id=?").run(id);
      await recovery.tick();return api.get(id);
    },
    recover:()=>recovery.tick(),
    async shutdown(){for(const controller of active.values())controller.abort();await recovery.tick({all:true});}
  };
  return api;
}
