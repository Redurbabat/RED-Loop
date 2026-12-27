import {spawnSync} from 'node:child_process';
import {realpathSync, lstatSync, mkdirSync, readFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {sdkEnvironment} from './sdk-planners.mjs';
import {LoopError} from './store.mjs';
import {directoryIdentity,sameDirectory} from './path-identity.mjs';

const fail = message => {throw new LoopError(409,message);};
// Owner-managed registry, never model-supplied filesystem paths. Git config can
// execute filters/hooks; suppress both even for read-only status inspection.
export function makeRepositories({repositories, privateDirectory, gitExecutable = 'git'}={}) {
  if (!repositories || typeof repositories !== 'object' || Array.isArray(repositories) || typeof privateDirectory !== 'string') throw Error('Explicit repository registry required.');
  mkdirSync(privateDirectory,{recursive:true,mode:0o700});
  const hooks = join(realpathSync(privateDirectory),'disabled-hooks');
  mkdirSync(hooks,{mode:0o700,recursive:true});
  if(lstatSync(hooks).isSymbolicLink())throw Error('Real private hooks directory required.');
  const registry = new Map(Object.entries(repositories).map(([slug,path])=>{
    if(!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(slug)||typeof path!=='string'||/[\r\n\x00]/.test(path))throw Error('Invalid repository mapping.');
    const checkout=realpathSync(path);
    if(lstatSync(path).isSymbolicLink()||!lstatSync(join(checkout,'.git')).isDirectory()||lstatSync(join(checkout,'.git')).isSymbolicLink())throw Error('Register a full trusted checkout, not a symlink or linked worktree.');
    return [slug,{path:checkout,identity:directoryIdentity(checkout)}];
  }));
  const environment = {...sdkEnvironment(),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:process.platform==='win32'?'NUL':'/dev/null',GIT_TERMINAL_PROMPT:'0',GIT_LFS_SKIP_SMUDGE:'1',GIT_NO_LAZY_FETCH:'1'};
  const baseArgs = ['-c','core.hooksPath='+hooks,'-c','core.fsmonitor=false','-c','core.untrackedCache=false','-c','submodule.recurse=false','-c','protocol.file.allow=never','-c','credential.helper=','-c','credential.interactive=false','-c','core.pager=cat'];
  function invoke(cwd,args,extra=[],options={}) {
    const env=options.indexFile?{...environment,GIT_INDEX_FILE:resolve(options.indexFile)}:environment;
    const r=spawnSync(gitExecutable,[...baseArgs,...extra,...args],{cwd,env,input:options.input,encoding:'utf8',windowsHide:true,timeout:15000,maxBuffer:512*1024});
    if(r.error||r.signal||r.status!==0)fail('Git-Repository-Prüfung fehlgeschlagen.');
    return r.stdout;
  }
  function checkout(slug) {
    const entry=registry.get(slug);if(!entry)throw new LoopError(404,'Repository nicht freigegeben.');
    const path=entry.path;
    if(directoryIdentity(path)!==entry.identity||lstatSync(join(path,'.git')).isSymbolicLink())fail('Repository-Pfad geändert.');
    if(!sameDirectory(invoke(path,['rev-parse','--show-toplevel']).trim(),path))fail('Git-Arbeitsverzeichnis stimmt nicht mit der Freigabe überein.');
    return path;
  }
  function safeOptions(path) {
    // Includes can activate executable filters only on an agent branch. Reject
    // them before checkout; register a separate clean clone when needed.
    for(const pattern of ['^(include|includeif)[.]','^extensions[.]worktreeconfig$']) {
      const check=spawnSync(gitExecutable,[...baseArgs,'config','--local','--no-includes','--get-regexp',pattern],{cwd:path,env:environment,encoding:'utf8',windowsHide:true,timeout:5000,maxBuffer:128*1024});
      if(check.error||check.signal||![0,1].includes(check.status))fail('Repository-Konfiguration nicht prüfbar.');
      if(check.status===0)fail('Git-Includes oder separate Worktree-Konfiguration benötigen einen bereinigten, separat freigegebenen Checkout.');
    }
    const r=spawnSync(gitExecutable,[...baseArgs,'config','--local','--includes','--name-only','--get-regexp','^filter\..*\.(clean|smudge|process|required)$'],{cwd:path,env:environment,encoding:'utf8',windowsHide:true,timeout:5000,maxBuffer:128*1024});
    if(r.error||r.signal||![0,1].includes(r.status))fail('Repository-Filter konnten nicht geprüft werden.');
    return r.stdout.trim().split(/\r?\n/).filter(Boolean).flatMap(key=>{
      if(!/^filter\.[^\r\n=]+\.(clean|smudge|process|required)$/.test(key))fail('Ungültige Git-Filterkonfiguration.');
      return ['-c',key+'='+(key.endsWith('.required')?'false':'')];
    });
  }
  return {
    list:()=>[...registry.keys()],
    inspect(slug) {
      const path=checkout(slug), options=safeOptions(path);
      const commit=invoke(path,['rev-parse','--verify','HEAD^{commit}'],options).trim();
      if(!/^[a-f0-9]{40}$/.test(commit))fail('Commit nicht prüfbar.');
      const branch=invoke(path,['symbolic-ref','--short','HEAD'],options).trim();
      const records=invoke(path,['status','--porcelain=v1','-z','--untracked-files=no'],options).split('\0').filter(Boolean);
      // Filenames only, no source/config contents or remote credentials.
      return {repository:slug,commit,branch,trackedClean:records.length===0,changes:records.slice(0,100),changesTruncated:records.length>100,observedAt:new Date().toISOString()};
    },
    // For the upcoming isolated-worktree adapter. Callers cannot supply an
    // arbitrary cwd; the same registry and disabled executable filters apply.
    git(slug,args,options) {const path=checkout(slug);return invoke(path,args,safeOptions(path),options);}
  };
}

export function loadRepositories(file, privateDirectory) {
  const absolute=resolve(file);
  if(lstatSync(absolute).isSymbolicLink()||!lstatSync(absolute).isFile()||lstatSync(absolute).size>128*1024)throw Error('Private repository mapping file required.');
  return makeRepositories({repositories:JSON.parse(readFileSync(absolute,'utf8')),privateDirectory});
}
