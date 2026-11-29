import { lstatSync, readdirSync, statSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { backupDatabase } from '../backup.mjs';

// An explicit bounded backup destination. Never silently delete a user's backup.
export function scheduledBackup({source,directory,now=new Date(),maximum=30}){
 source=resolve(source);directory=resolve(directory);
 if(!lstatSync(directory).isDirectory())throw Error('Existing real backup directory required.');
 if(process.platform!=='win32'&&((statSync(directory).mode&0o077)!==0||statSync(directory).uid!==process.getuid()))throw Error('Private backup directory required.');
 if(!Number.isInteger(maximum)||maximum<1||maximum>365)throw Error('Invalid backup count.');
 const pattern=/^red-loop-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z\.sqlite$/;
 if(readdirSync(directory).filter(name=>pattern.test(name)).length>=maximum)throw Error('Backup count limit reached. Archive old snapshots manually.');
 const name='red-loop-'+now.toISOString().replace(/[:.]/g,'-')+'.sqlite';
 return backupDatabase(source,join(directory,name));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{
  if(process.argv.length!==3)throw Error('Usage: node local/deploy/scheduled-backup.mjs <private-backup-directory>');
  scheduledBackup({source:process.env.RED_LOOP_LOCAL_DB??'red-loop-local-data/loop.sqlite',directory:process.argv[2]});
  console.log('Verified SQLite backup created.');
 }catch(e){console.error('Backup failed: '+e.message);process.exitCode=1;}
}
