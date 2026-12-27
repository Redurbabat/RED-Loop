import {mkdirSync,mkdtempSync,rmSync,lstatSync} from 'node:fs';
import {join} from 'node:path';
import {LoopError} from './store.mjs';
import {directoryIdentity} from './path-identity.mjs';
import {sourceHash,workspaceFiles} from './workspace-files.mjs';

const fail=(status,message)=>{throw new LoopError(status,message);};
const sha=value=>typeof value==='string'&&/^[a-f0-9]{40}$/.test(value);
export function makeGitCommits(store,{automation,workspaces,coding,repositories,directory,author,afterReference}={}){
  if(!automation||!workspaces||!coding||!repositories||typeof directory!=='string'||typeof author?.name!=='string'||!author.name.trim()||author.name.length>100||/[<>\r\n\x00-\x1f\x7f]/.test(author.name)||typeof author.email!=='string'||author.email.length>200||/[\x00-\x20\x7f<>]/.test(author.email)||!/^\S+@[^<>\s]+$/.test(author.email))throw Error('Explicit verified workspaces and owner-configured Git identity required.');
  mkdirSync(directory,{recursive:true,mode:0o700});const root=directoryIdentity(directory);
  if(process.platform!=='win32'&&(lstatSync(directory).mode&0o077))throw Error('Private Git operation directory required.');
  const db=store.db;
  db.exec('CREATE TABLE IF NOT EXISTS loop_git_commits(run_id TEXT PRIMARY KEY REFERENCES loop_runs(id),request_id TEXT UNIQUE NOT NULL,payload_hash TEXT NOT NULL,state TEXT NOT NULL,parent_commit TEXT NOT NULL,tree TEXT,commit_sha TEXT,message TEXT NOT NULL,author_name TEXT NOT NULL,author_email TEXT NOT NULL,manifest TEXT NOT NULL,created TEXT NOT NULL);');
  const record=id=>db.prepare('SELECT * FROM loop_git_commits WHERE run_id=?').get(id)??fail(404,'Kein gespeicherter Git-Commit.');
  function scope(id){const w=workspaces.get(id);if(w.state!=='ready'||!/^codex\/loop-[a-f0-9-]{36}$/.test(w.branch))fail(409,'Keine freigegebene Agentenbranch.');return w;}
  const git=(w,args,options)=>repositories.git(w.repository,['-C',w.path,...args],options);
  function verifyObject(w,row){
    if(!sha(row.commit_sha)||!sha(row.tree)||git(w,['rev-parse',row.commit_sha+'^{tree}']).trim()!==row.tree||git(w,['rev-list','--parents','-n','1',row.commit_sha]).trim()!==row.commit_sha+' '+row.parent_commit)fail(409,'Commit-Objekt oder Elternbezug nicht prüfbar.');
    for(const file of JSON.parse(row.manifest))if(sourceHash(Buffer.from(git(w,['cat-file','blob',row.commit_sha+':'+file.path])))!==file.afterHash)fail(409,'Commit-Datei stimmt nicht mit geprüftem Quelltext überein.');
  }
  const api={
    get(id){const row=record(id),w=scope(id);if(row.commit_sha)verifyObject(w,row);return {...row,manifest:JSON.parse(row.manifest),observedHead:w.observation.commit,branch:w.branch,atRecordedCommit:w.observation.commit===row.commit_sha,verification:row.commit_sha?'host_git_object_and_parent':'no_commit_object_recorded',tests:[]};},
    create(id,body){
      if(body?.confirmed!==true||typeof body.requestId!=='string'||!/^[a-f0-9-]{36}$/.test(body.requestId)||!sha(body.expectedHead)||typeof body.message!=='string'||!body.message.trim()||body.message.length>4000||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(body.message))fail(400,'Bestätigung, Auftrags-ID, exakter HEAD und Commit-Nachricht erforderlich.');
      const payload=sourceHash(JSON.stringify({id,expectedHead:body.expectedHead,message:body.message,author}));
      const old=db.prepare('SELECT * FROM loop_git_commits WHERE run_id=? OR request_id=?').get(id,body.requestId);
      if(old){if(old.run_id!==id||old.request_id!==body.requestId||old.payload_hash!==payload)fail(409,'Commit-Auftrag ist bereits anders gespeichert.');if(old.state==='applied')return api.get(id);fail(409,'Unklaren Commit zuerst mit dem tatsächlichen Git-Zustand abgleichen.');}
      const run=automation.get(id),{job}=store.get(run.job_id),w=scope(id);
      if(run.state!=='review'||job.state!=='ready'||w.observation.commit!==body.expectedHead)fail(409,'Ausführung, Auftrag oder HEAD nicht für Commit freigegeben.');
      if(git(w,['diff','--cached','--name-only','-z']))fail(409,'Bereits gestagte Änderungen werden nicht überschrieben.');
      const effects=coding.get(id).effects;
      if(!effects.length||effects.some(e=>e.state!=='applied'))fail(409,'Keine eindeutig angewendete Coding-Änderung.');
      const manifest=effects.at(-1).manifest;
      if(!manifest.length)fail(409,'Keine Coding-Dateiänderungen vorhanden.');
      const access=workspaceFiles(w.path),contents=manifest.map(file=>{const value=access.read(file.path);if(value.hash!==file.afterHash||value.content===null)fail(409,'Quelldatei nach Coding-Prüfung verändert.');return {...file,content:value.content};});
      if(directoryIdentity(directory)!==root)fail(409,'Git-Operationsverzeichnis wurde ersetzt.');
      db.prepare("INSERT INTO loop_git_commits VALUES(?,?,?,'preparing',?,NULL,NULL,?,?,?,?,?)").run(id,body.requestId,payload,body.expectedHead,body.message,author.name,author.email,JSON.stringify(manifest),new Date().toISOString());
      const temporary=mkdtempSync(join(directory,'commit-')),indexFile=join(temporary,'index');
      try{
        const indexGit=args=>git(w,args,{indexFile});
        indexGit(['read-tree',body.expectedHead]);
        for(const file of contents){
          const entry=git(w,['ls-tree',body.expectedHead,'--',file.path]).trim();
          const mode=entry?entry.split(' ')[0]:'100644';if(!['100644','100755'].includes(mode))fail(409,'Nur reguläre Quelldateien committen.');
          const blob=git(w,['hash-object','-w','--stdin'],{input:file.content}).trim();if(!sha(blob))fail(409,'Git-Dateiobjekt nicht prüfbar.');
          indexGit(['update-index','--add','--cacheinfo',mode+','+blob+','+file.path]);
        }
        const tree=indexGit(['write-tree']).trim();
        if(!sha(tree)||tree===git(w,['rev-parse',body.expectedHead+'^{tree}']).trim())fail(409,'Git-Baum enthält keine Änderung.');
        const commit=git(w,['-c','user.name='+author.name,'-c','user.email='+author.email,'-c','commit.gpgSign=false','commit-tree','--no-gpg-sign',tree,'-p',body.expectedHead,'-m',body.message]).trim();
        if(!sha(commit))fail(409,'Commit-ID nicht prüfbar.');
        db.prepare("UPDATE loop_git_commits SET tree=?,commit_sha=?,state='commit_ready' WHERE run_id=?").run(tree,commit,id);
        verifyObject(w,record(id));
        // No model-selected refs, checkout, reset, hooks, signing programs or push.
        if(git(w,['diff','--cached','--name-only','-z']))fail(409,'Git-Index wurde zwischenzeitlich verändert.');
        for(const file of contents)if(access.read(file.path).hash!==file.afterHash)fail(409,'Quelltext vor Branch-Aktualisierung verändert.');
        git(w,['update-ref','--no-deref','refs/heads/'+w.branch,commit,body.expectedHead]);
        afterReference?.();
        git(w,['read-tree',commit]);
        db.prepare("UPDATE loop_git_commits SET state='applied' WHERE run_id=?").run(id);store.event(run.job_id,'coding_commit_created',commit);
        return api.get(id);
      }catch{
        db.prepare("UPDATE loop_git_commits SET state='uncertain' WHERE run_id=?").run(id);
        fail(409,'Commit-Zustand unklar; keine automatische Wiederholung oder Veröffentlichung.');
      }finally{rmSync(temporary,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
    },
    reconcile(id,body){
      if(body?.confirmed!==true)fail(400,'Bestätigung erforderlich.');
      const row=record(id),w=scope(id);
      if(!['uncertain','commit_ready'].includes(row.state)||!row.commit_sha||w.observation.commit!==row.commit_sha)fail(409,'Gespeicherter Commit ist nicht als tatsächlicher Branch-HEAD nachweisbar.');
      verifyObject(w,row);
      const currentTree=git(w,['write-tree']).trim(),parentTree=git(w,['rev-parse',row.parent_commit+'^{tree}']).trim();
      if(![row.tree,parentTree].includes(currentTree))fail(409,'Fremde Indexänderungen verhindern den Abgleich.');
      git(w,['read-tree',row.commit_sha]);db.prepare("UPDATE loop_git_commits SET state='applied' WHERE run_id=?").run(id);
      store.event(automation.get(id).job_id,'coding_commit_reconciled',row.commit_sha);return api.get(id);
    }
  };
  return api;
}
