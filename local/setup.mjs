import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync, existsSync, chmodSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';

const secret=()=>randomBytes(32).toString('hex');
export function setupLocal(file=resolve('red-loop-local-data/local.env')){
 file=resolve(file);
 if(existsSync(file))throw Error('Konfigurationsdatei existiert bereits. Keine Änderung vorgenommen.');
 mkdirSync(dirname(file),{recursive:true,mode:0o700});
 const env=[
  '# Private local RED LOOP credentials. Never share or commit.',
  'RED_LOOP_LOCAL_TOKEN='+secret(),
  'RED_LOOP_READ_TOKEN='+secret(),
  'RED_LOOP_REPORT_TOKEN='+secret(),
  'RED_LOOP_LOCAL_PORT=8790',
  'RED_LOOP_GITHUB_POLL_SECONDS=0',
  'RED_LOOP_AUTOMATION=0',
  'RED_LOOP_ALWAYS_ON=0',
  '# Optional: RED_LOOP_GITHUB_TOKEN=...',
  '# Optional: RED_LOOP_OLLAMA_MODEL=qwen3:4b',
  '# Choose only one chat provider after setup:',
  '# RED_LOOP_CHAT_MODEL=qwen3:4b',
  '# RED_LOOP_CHATGPT_PLAN_MODEL=<authorized-model-slug>',
  '# Optional tool-free wake review via official SDK (both automation switches must be 1):',
  '# RED_LOOP_CLAUDE_WAKE_MODEL=<authorized-model>',
  '# RED_LOOP_CLAUDE_WAKE_BUDGET_USD=0.25',
  '# RED_LOOP_CODEX_WAKE_MODEL=<authorized-model>',
  ''
 ].join('\n');
 writeFileSync(file,env,{mode:0o600,flag:'wx'});
 if(process.platform!=='win32')chmodSync(file,0o600);
 return file;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const file=setupLocal();
 console.log('Private Konfiguration erstellt: '+file);
 console.log('Nicht teilen oder in Git speichern. Unter Windows: Zugriffsrechte der Datei prüfen.');
 console.log('Start: npm run local:configured');
 console.log('Für das Dashboard den Owner-Token privat aus der Konfiguration lesen.');
}
