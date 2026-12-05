import {mkdirSync,realpathSync,lstatSync,existsSync} from 'node:fs';
import {join,basename,dirname} from 'node:path';
import {LoopError} from './store.mjs';
import {directoryIdentity,sameDirectory} from './path-identity.mjs';

const fail=(status,message)=>{throw new LoopError(status,message);};
export function makeWorkspaces(store,{repositories,directory}={}) {
  if(!repositories||typeof directory!=='string')throw Error('Explicit repository registry and private workspace directory required.');
  mkdirSync(directory,{recursive:true,mode:0o700});
  if(lstatSync(directory).isSymbolicLink()||!lstatSync(directory).isDirectory())throw Error('Real private workspace root required.');
  if(process.platform!=='win32'&&(lstatSync(directory).mode&0o077))throw Error('Workspace root must be private (0700).');
  const root=realpathSync(directory),db=store.db;
  const rootIdentity=directoryIdentity(root);
  db.exec('CREATE TABLE IF NOT EXISTS loop_workspaces(run_id TEXT PRIMARY KEY REFERENCES loop_runs(id),repository TEXT NOT NULL,path TEXT UNIQUE NOT NULL,branch TEXT UNIQUE NOT NULL,base_commit TEXT NOT NULL,state TEXT NOT NULL,created TEXT NOT NULL);');
  const record=id=>db.prepare('SELECT * FROM loop_workspaces WHERE run_id=?').get(id)??fail(404,'Arbeitsumgebung nicht gefunden.');
  function safeRoot() {
    if(directoryIdentity(directory)!==rootIdentity)fail(409,'Arbeitsverzeichnis wurde verändert.');
  }
  function observe(w) {
    safeRoot();
    if(basename(w.path)!==w.run_id||!sameDirectory(dirname(w.path),root)||!existsSync(w.path)||lstatSync(w.path).isSymbolicLink())fail(409,'Isolierter Arbeitspfad nicht prüfbar.');
    const git=args=>repositories.git(w.repository,['-C',w.path,...args]).trim();
    const common=git(['rev-parse','--path-format=absolute','--git-common-dir']);
    const registered=repositories.git(w.repository,['rev-parse','--path-format=absolute','--git-common-dir']).trim();
    const branch=git(['symbolic-ref','--short','HEAD']);
    const commit=git(['rev-parse','--verify','HEAD^{commit}']);
    if(!sameDirectory(common,registered)||branch!==w.branch||!/^codex\/loop-[0-9a-f-]{36}$/.test(branch)||!/^[a-f0-9]{40}$/.test(commit))fail(409,'Worktree-Zuordnung oder Branch verändert.');
    const untracked=git(['ls-files','--others','--exclude-standard']).split(/\r?\n/).filter(Boolean);
    return {commit,branch,trackedChanges:git(['status','--porcelain=v1','--untracked-files=no']),untrackedFiles:untracked.slice(0,100),untrackedTruncated:untracked.length>100,observedAt:new Date().toISOString()};
  }
  return {
    get(id) {const w=record(id);return {...w,observation:observe(w)};},
    create(id,body) {
      if(body?.confirmed!==true||typeof body.baseCommit!=='string'||!/^[a-f0-9]{40}$/.test(body.baseCommit))fail(400,'Freigabe und exakter Basis-Commit erforderlich.');
      if(!/^[0-9a-f-]{36}$/.test(id))fail(400,'Ausführungs-ID ungültig.');
      safeRoot();
      const prepared=store.tx(()=>{
        const old=db.prepare('SELECT * FROM loop_workspaces WHERE run_id=?').get(id);
        if(old){
          if(old.base_commit!==body.baseCommit)fail(409,'Basis-Commit wurde bereits anders festgelegt.');
          if(old.state!=='ready')fail(409,'Unklare Worktree-Erstellung zuerst abgleichen.');
          return {existing:true,workspace:old};
        }
        const run=db.prepare('SELECT * FROM loop_runs WHERE id=?').get(id)??fail(404,'Ausführung nicht gefunden.');
        const {job}=store.get(run.job_id);
        if(job.state!=='ready'||!['queued','running'].includes(run.state))fail(409,'Auftrag oder Ausführung nicht freigegeben.');
        const path=join(root,id),branch='codex/loop-'+id;
        if(existsSync(path))fail(409,'Zielverzeichnis existiert bereits.');
        db.prepare("INSERT INTO loop_workspaces VALUES(?,?,?,?,?,'preparing',?)").run(id,job.repository,path,branch,body.baseCommit,new Date().toISOString());
        return {existing:false,workspace:record(id),jobId:job.id};
      });
      if(prepared.existing)return this.get(id);
      const w=prepared.workspace;
      try{
        repositories.git(w.repository,['cat-file','-e',w.base_commit+'^{commit}']);
        // Generated branch/path only. Never check out, reset or amend main.
        repositories.git(w.repository,['worktree','add','--no-guess-remote','-b',w.branch,w.path,w.base_commit]);
        const observation=observe(w);
        if(observation.commit!==w.base_commit)fail(409,'Basis-Commit stimmt nicht überein.');
        store.tx(()=>{
          db.prepare("UPDATE loop_workspaces SET state='ready' WHERE run_id=?").run(id);
          store.event(prepared.jobId,'workspace_created',id);
        });
        return this.get(id);
      }catch{
        db.prepare("UPDATE loop_workspaces SET state='uncertain' WHERE run_id=?").run(id);
        fail(409,'Worktree-Erstellung unklar; tatsächlichen Zustand vor weiterer Aktion prüfen.');
      }
    },
    reconcile(id,body) {
      if(body?.confirmed!==true)fail(400,'Bestätigung erforderlich.');
      const w=record(id),observation=observe(w);
      if(!['preparing','uncertain'].includes(w.state)||observation.commit!==w.base_commit||observation.trackedChanges||observation.untrackedFiles.length||observation.untrackedTruncated)fail(409,'Worktree nicht als unveränderte Ersteinrichtung prüfbar.');
      store.tx(()=>{
        db.prepare("UPDATE loop_workspaces SET state='ready' WHERE run_id=?").run(id);
        const r=db.prepare('SELECT job_id FROM loop_runs WHERE id=?').get(id);
        store.event(r.job_id,'workspace_reconciled',id);
      });
      return this.get(id);
    }
  };
}
