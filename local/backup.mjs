import { DatabaseSync } from 'node:sqlite';
import { resolve, dirname } from 'node:path';
import { existsSync, mkdirSync, mkdtempSync, rmSync, chmodSync, linkSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// SQLite produces a consistent snapshot even while another process writes.
// Publish only after integrity verification; hard link refuses overwriting.
export function backupDatabase(source,destination){
 source=resolve(source);destination=resolve(destination);
 if(!existsSync(source))throw Error('Quelldatenbank fehlt.');
 if(source===destination||existsSync(destination))throw Error('Zieldatei existiert bereits.');
 mkdirSync(dirname(destination),{recursive:true,mode:0o700});
 const dir=mkdtempSync(resolve(dirname(destination),'.red-loop-backup-'));
 const temp=resolve(dir,'snapshot.sqlite');
 let db,check;
 try{
  db=new DatabaseSync(source,{readOnly:true});
  db.exec('PRAGMA busy_timeout=5000');
  db.prepare('VACUUM INTO ?').run(temp);
  db.close();db=null;
  if(process.platform!=='win32')chmodSync(temp,0o600);
  check=new DatabaseSync(temp,{readOnly:true});
  const integrity=check.prepare('PRAGMA integrity_check').all();
  const tables=check.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r=>r.name);
  if(integrity.length!==1||Object.values(integrity[0])[0]!=='ok'||!['jobs','tasks','chats'].every(n=>tables.includes(n)))throw Error('Sicherung konnte nicht verifiziert werden.');
  check.close();check=null;
  linkSync(temp,destination);
  return destination;
 }finally{check?.close();db?.close();rmSync(dir,{recursive:true,force:true});}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const destination=process.argv[2];
 if(!destination)throw Error('Aufruf: npm run local:backup -- <private-zieldatei.sqlite>');
 backupDatabase(process.env.RED_LOOP_LOCAL_DB??'red-loop-local-data/loop.sqlite',destination);
 console.log('SQLite-Sicherung erstellt und geprüft.');
}
