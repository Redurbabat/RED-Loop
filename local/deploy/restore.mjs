import { lstatSync, existsSync, statSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { backupDatabase } from '../backup.mjs';

function exists(path){
 try{lstatSync(path);return true;}catch(e){if(e.code==='ENOENT')return false;throw e;}
}
const sidecars=['','-wal','-shm','-journal'];

// For a fresh, offline installation only. Never replace existing database files.
export function restoreSnapshot(source,destination){
 source=resolve(source);destination=resolve(destination);
 if(!lstatSync(source).isFile())throw Error('Snapshot must be a regular file.');
 if(sidecars.slice(1).some(s=>exists(source+s)))throw Error('Use a verified standalone snapshot, not a live database.');
 const dir=dirname(destination);
 if(!existsSync(dir)||!lstatSync(dir).isDirectory())throw Error('Run local setup first; a real private data directory is required.');
 if(process.platform!=='win32'&&((statSync(dir).mode&0o077)!==0||statSync(dir).uid!==process.getuid()))throw Error('Private destination directory required.');
 if(sidecars.some(s=>exists(destination+s)))throw Error('Destination database or sidecar exists; nothing overwritten.');
 return backupDatabase(source,destination);
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{
  if(process.argv.length!==4||process.argv[2]!=='--fresh-install')throw Error('Usage: node local/deploy/restore.mjs --fresh-install <verified-snapshot.sqlite>');
  restoreSnapshot(process.argv[3],'red-loop-local-data/loop.sqlite');
  console.log('Snapshot verified and restored. Start the server only after configuring the new host.');
 }catch(e){console.error(e.message);process.exitCode=1;}
}
