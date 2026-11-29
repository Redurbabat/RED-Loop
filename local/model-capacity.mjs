import {randomUUID} from 'node:crypto';
import {LoopError} from './store.mjs';

export const providerScope = value => /^(chatgpt_plan|codex|claude):[a-f0-9]{64}:/.test(value) ? value.split(':').slice(0,2).join(':') : value;
export function providerHeld(db,provider) {
  const tables=new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r=>r.name));
  const kind=provider.split(':')[0];
  return !!(tables.has('loop_provider_holds')&&db.prepare('SELECT provider FROM loop_provider_holds WHERE provider IN (?,?)').get(providerScope(provider),kind)||tables.has('loop_manager_holds')&&db.prepare('SELECT provider FROM loop_manager_holds WHERE provider=?').get(kind));
}

// Count every model lane in the same SQLite transaction that reserves work.
// Table names are fixed application constants, never request parameters.
export function activeModelRequests(db) {
  const tables=new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r=>r.name));
  let total=0;
  for(const [table,where] of [
    ['loop_runs',"state='running'"],
    ['local_chat_turns',"state='running'"],
    ['loop_manager_plans',"state IN ('planning','reviewing')"],
    ['loop_model_reservations',"state='running'"]
  ])if(tables.has(table))total+=db.prepare('SELECT COUNT(*) AS n FROM '+table+' WHERE '+where).get().n;
  return total;
}
export function makeModelCapacity(store,maxConcurrent=2) {
  if(!Number.isSafeInteger(maxConcurrent)||maxConcurrent<1||maxConcurrent>16)throw Error('Invalid model concurrency.');
  store.db.exec('CREATE TABLE IF NOT EXISTS loop_model_reservations(id TEXT PRIMARY KEY,kind TEXT NOT NULL,state TEXT NOT NULL,deadline INTEGER NOT NULL);');
  return {
    reserve(kind) {
      return store.tx(()=>{
        if(activeModelRequests(store.db)>=maxConcurrent)throw new LoopError(409,'Globale Modellparallelität erreicht.');
        const id=randomUUID();store.db.prepare("INSERT INTO loop_model_reservations VALUES(?,?,'running',?)").run(id,kind,Date.now()+100000);return id;
      });
    },
    release(id) {store.db.prepare('DELETE FROM loop_model_reservations WHERE id=?').run(id);}
  };
}
