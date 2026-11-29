import {constants,openSync,closeSync,readSync,fstatSync,lstatSync,existsSync,readdirSync,writeFileSync,fsyncSync,renameSync,unlinkSync,mkdirSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {directoryIdentity} from './path-identity.mjs';
import {LoopError} from './store.mjs';

const fail=message=>{throw new LoopError(409,message);};
export const sourceHash=value=>createHash('sha256').update(value).digest('hex');
const MAX_FILE=128*1024,MAX_TOTAL=512*1024;
// Exact owner-selected source paths only. Deliberately exclude hidden files,
// credential stores, dependency trees, Windows devices, streams and aliases.
export function sourcePath(value) {
  if(typeof value!=='string'||value.length>240||!value.split('/').every(part=>/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(part)&&!/[. ]$/.test(part)&&!/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(part)&&!/(?:^|[_.-])(secrets?|credentials?|tokens?|id_rsa|id_ed25519)(?:[_.-]|$)/i.test(part)&&!['node_modules','red-loop-local-data','vendor'].includes(part.toLowerCase()))||/\.(pem|key|p12|pfx|sqlite|db|zip)$/i.test(value))throw new LoopError(400,'Nicht freigegebener Quelldateipfad.');
  return value;
}
export function sourceText(buffer) {
  if(buffer.length>MAX_FILE||buffer.includes(0))fail('Quelldatei zu gross oder kein Text.');
  const value=buffer.toString('utf8');
  if(!Buffer.from(value).equals(buffer))fail('Quelldatei ist kein gültiges UTF-8.');
  // A backstop, not a proof that arbitrary source contains no confidential data.
  if(/-----BEGIN (?:[A-Z ]*PRIVATE KEY|OPENSSH PRIVATE KEY)-----|\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-(?:proj-|ant-)?[A-Za-z0-9_-]{24,})/.test(value))fail('Mögliche Zugangsdaten in Quelldatei.');
  return value;
}
export function workspaceFiles(root) {
  const identity=directoryIdentity(root);
  function exactName(parent,name){
    const matches=readdirSync(parent).filter(entry=>entry.toLowerCase()===name.toLowerCase());
    if(matches.length>1||matches.length===1&&matches[0]!==name)fail('Mehrdeutige oder abweichende Gross-/Kleinschreibung im Quellpfad.');
  }
  function checked(path,{create=false}={}) {
    sourcePath(path);
    if(directoryIdentity(root)!==identity)fail('Worktree-Verzeichnis wurde ersetzt.');
    const parts=path.split('/');let parent=root;
    for(const part of parts.slice(0,-1)){
      exactName(parent,part);
      const next=join(parent,part);
      if(!existsSync(next)){
        // lstat still rejects dangling links; mkdir never follows a new one.
        if(!create)return null;
        try{mkdirSync(next,{mode:0o700});}catch{fail('Quellverzeichnis konnte nicht sicher erstellt werden.');}
      }
      directoryIdentity(next);parent=next;
    }
    exactName(parent,parts.at(-1));return join(parent,parts.at(-1));
  }
  function read(path) {
    const target=checked(path);
    if(target===null)return {path,hash:null,content:null};
    let stat;
    try{stat=lstatSync(target,{bigint:true});}catch(error){if(error.code==='ENOENT')return {path,hash:null,content:null};throw error;}
    if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1n||stat.size>BigInt(MAX_FILE))fail('Nur einzelne reguläre Quelldateien erlaubt.');
    let fd;
    try{
      fd=openSync(target,constants.O_RDONLY|(constants.O_NOFOLLOW??0));const opened=fstatSync(fd,{bigint:true});
      if(!opened.isFile()||opened.dev!==stat.dev||opened.ino!==stat.ino||opened.nlink!==1n)fail('Quelldatei wurde beim Lesen verändert.');
      // Bounded read even if an unrelated writer grows the file after lstat.
      const buffer=Buffer.alloc(MAX_FILE+1);let length=0;
      // readFileSync on a descriptor would not enforce a streaming byte limit.
      length=readBounded(fd,buffer);
      const content=sourceText(buffer.subarray(0,length));
      return {path,hash:sourceHash(Buffer.from(content)),content};
    }finally{if(fd!==undefined)closeSync(fd);}
  }
  return {
    read,
    snapshot(paths){
      const files=paths.map(read);
      if(files.reduce((n,f)=>n+Buffer.byteLength(f.content??''),0)>MAX_TOTAL)fail('Quelldateiauswahl zu gross.');
      return files;
    },
    replace(edit){
      const content=sourceText(Buffer.from(edit.content,'utf8'));
      if(read(edit.path).hash!==edit.beforeHash)fail('Quelldatei seit der Modellanfrage verändert.');
      const target=checked(edit.path,{create:true}),parentIdentity=directoryIdentity(dirname(target));
      const executable=edit.beforeHash===null?0:lstatSync(target).mode&0o111;
      const temporary=join(dirname(target),'.red-loop-'+randomUUID());let fd;
      try{
        fd=openSync(temporary,'wx',0o600|executable);writeFileSync(fd,content,'utf8');fsyncSync(fd);closeSync(fd);fd=undefined;
        if(directoryIdentity(dirname(checked(edit.path)))!==parentIdentity||read(edit.path).hash!==edit.beforeHash)fail('Quellpfad vor dem Ersetzen verändert.');
        renameSync(temporary,target);
        return {path:edit.path,hash:sourceHash(Buffer.from(content))};
      }finally{if(fd!==undefined)closeSync(fd);try{unlinkSync(temporary);}catch(error){if(error.code!=='ENOENT')throw error;}}
    }
  };
}

// Kept synchronous: a single bounded batch cannot interleave with an HTTP pause.
function readBounded(fd,buffer){let n=0;while(n<buffer.length){const count=readSync(fd,buffer,n,buffer.length-n,null);if(count===0)break;n+=count;}return n;}
