import { DatabaseSync } from 'node:sqlite';
import { randomUUID, createHash } from 'node:crypto';
import { mkdirSync, chmodSync } from 'node:fs';
import { dirname } from 'node:path';

export class LoopError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, message) => { throw new LoopError(status, message); };
const now = () => new Date().toISOString();
const clean = (value, name, max = 200) => {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) fail(400, name + ' ist ungültig.');
  return value.trim();
};
const object = value => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(400, 'JSON-Objekt erforderlich.');
  return value;
};
const repoPattern = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;
const branchPattern = /^[A-Za-z0-9_./-]{1,200}$/;
const validBranch = s => branchPattern.test(s) && !s.startsWith('/') && !s.endsWith('/') && !s.includes('..') && !s.includes('//') && !s.split('/').some(p => p.startsWith('.') || p.endsWith('.lock') || p === '');
export function chatUrl(value) {
  let url;
  try { url = new URL(clean(value, 'Chat-Link', 1000)); } catch { fail(400, 'Ungültiger Chat-Link.'); }
  if (url.protocol !== 'https:' || !['chatgpt.com', 'chat.openai.com'].includes(url.hostname) || url.port || url.username || url.password || !/^\/c\/[A-Za-z0-9-]{8,128}\/?$/.test(url.pathname)) fail(400, 'Nur private ChatGPT-Unterhaltungslinks (/c/...) sind zulässig.');
  return 'https://chatgpt.com' + url.pathname.replace(/\/$/, '');
}
const parse = value => JSON.parse(value);
const rowJob = j => j && ({...j, github: j.github ? parse(j.github) : null});
const rowTask = t => ({...t, dependencies: parse(t.dependencies)});
const terminal = new Set(['completed', 'stopped']);

export class Store {
  constructor(path) {
    if (path !== ':memory:') mkdirSync(dirname(path), {recursive:true, mode:0o700});
    this.db = new DatabaseSync(path);
    if (path !== ':memory:' && process.platform !== 'win32') chmodSync(path, 0o600);
    this.db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000;');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS chats(id TEXT PRIMARY KEY, url TEXT UNIQUE NOT NULL, title TEXT NOT NULL, created TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY, chat_id TEXT REFERENCES chats(id), title TEXT NOT NULL, goal TEXT NOT NULL, repository TEXT NOT NULL, branch TEXT NOT NULL, pr INTEGER, state TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0, github TEXT, created TEXT NOT NULL, updated TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES jobs(id), task_key TEXT NOT NULL, title TEXT NOT NULL, acceptance TEXT NOT NULL, priority INTEGER NOT NULL, dependencies TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'pending', report TEXT, approval TEXT, UNIQUE(job_id,task_key));
      CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY AUTOINCREMENT, job_id TEXT REFERENCES jobs(id), kind TEXT NOT NULL, detail TEXT NOT NULL, created TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS job_requests(request_id TEXT PRIMARY KEY, payload_hash TEXT NOT NULL, job_id TEXT NOT NULL REFERENCES jobs(id));
      CREATE INDEX IF NOT EXISTS tasks_job ON tasks(job_id);
      CREATE INDEX IF NOT EXISTS events_job ON events(job_id,id);
    `);
  }
  close() { this.db.close(); }
  tx(fn) {
    const depth=this.txDepth??0,savepoint='loop_tx_'+depth;
    this.db.exec(depth?'SAVEPOINT '+savepoint:'BEGIN IMMEDIATE');
    this.txDepth=depth+1;
    try {
      const result=fn();
      if(result&&typeof result.then==='function')throw Error('SQLite transactions must be synchronous.');
      this.db.exec(depth?'RELEASE SAVEPOINT '+savepoint:'COMMIT');return result;
    } catch(e) {
      if(depth){this.db.exec('ROLLBACK TO SAVEPOINT '+savepoint);this.db.exec('RELEASE SAVEPOINT '+savepoint);}
      else this.db.exec('ROLLBACK');
      throw e;
    } finally {this.txDepth=depth;}
  }
  event(job, kind, detail) {
    this.db.prepare('INSERT INTO events(job_id,kind,detail,created) VALUES(?,?,?,?)').run(job,kind,detail,now());
    this.db.exec('DELETE FROM events WHERE id <= (SELECT COALESCE(MAX(id),0)-10000 FROM events)');
  }
  chats() { return this.db.prepare('SELECT * FROM chats ORDER BY created DESC').all(); }
  inbox() {
    return this.db.prepare("SELECT e.id,e.job_id,e.kind,e.detail,e.created,j.title AS job_title FROM events e JOIN jobs j ON j.id=e.job_id WHERE e.kind IN ('task_block','task_report','job_completed') OR e.kind LIKE 'automation_%' ORDER BY e.id DESC LIMIT 100").all();
  }
  pauseAll() {
    return this.tx(()=>{
      const ready=this.db.prepare("SELECT id FROM jobs WHERE state='ready'").all();
      for(const {id} of ready){this.bump(id,'paused');this.executionControl?.(id,'pause');this.event(id,'pause','Benutzeraktion: alle pausieren');}
      return {paused:ready.length,jobs:this.jobs()};
    });
  }
  monitorJobs() {
    return this.db.prepare("SELECT * FROM jobs WHERE state='ready' ORDER BY COALESCE(json_extract(github,'$.observedAt'),'') ASC,created ASC").all().map(rowJob);
  }
  registerChat(input) {
    object(input);
    const url = chatUrl(input.url);
    const title = clean(input.title, 'Chat-Name');
    return this.tx(() => {
      const existing = this.db.prepare('SELECT * FROM chats WHERE url=?').get(url);
      if (existing) return existing;
      if (this.db.prepare('SELECT COUNT(*) AS n FROM chats').get().n >= 200) fail(409,'Chat-Limit erreicht.');
      const id = randomUUID();
      this.db.prepare('INSERT INTO chats VALUES(?,?,?,?)').run(id,url,title,now());
      return this.db.prepare('SELECT * FROM chats WHERE id=?').get(id);
    });
  }
  jobs() {
    return this.db.prepare(`SELECT j.*, (SELECT count(*) FROM tasks WHERE job_id=j.id) AS total,
      (SELECT count(*) FROM tasks WHERE job_id=j.id AND state='done') AS done,
      (SELECT count(*) FROM tasks WHERE job_id=j.id AND state='active') AS active_count,
      (SELECT count(*) FROM tasks WHERE job_id=j.id AND state='review') AS review_count,
      EXISTS(SELECT 1 FROM tasks WHERE job_id=j.id AND state='review') AS has_review,
      EXISTS(SELECT 1 FROM tasks WHERE job_id=j.id AND state='queued') AS has_queued,
      CASE WHEN blocker.kind='task_block' THEN (
        SELECT report FROM tasks WHERE job_id=j.id AND task_key=blocker.detail AND state='blocked'
      ) END AS block_reason,
      CASE WHEN blocker.kind LIKE 'automation_%' THEN blocker.detail END AS automation_block_reason
      FROM jobs j LEFT JOIN events blocker ON blocker.id=(
        SELECT id FROM events WHERE job_id=j.id
          AND kind IN ('task_block','automation_blocked','automation_uncertain','automation_stopped')
        ORDER BY id DESC LIMIT 1
      ) AND j.state='blocked'
      ORDER BY j.created DESC`).all().map(rowJob);
  }
  get(id) {
    const job = rowJob(this.db.prepare('SELECT * FROM jobs WHERE id=?').get(id));
    if (!job) fail(404,'Auftrag nicht gefunden.');
    const tasks = this.db.prepare('SELECT * FROM tasks WHERE job_id=? ORDER BY priority DESC,rowid').all(id).map(rowTask);
    const chat = job.chat_id ? this.db.prepare('SELECT * FROM chats WHERE id=?').get(job.chat_id) : null;
    const events = this.db.prepare('SELECT * FROM events WHERE job_id=? ORDER BY id DESC LIMIT 100').all(id);
    const active=tasks.find(t=>t.state==='active');
    return {job,tasks,chat,events,...(active&&job.state==='ready'?{prompt:continuation(job,active),delivery:'manual_confirmation_required'}:{})};
  }
  create(input) {
    object(input);
    const title = clean(input.title,'Titel');
    const goal = clean(input.goal,'Ziel',12000);
    const repository = clean(input.repository,'Repository');
    const branch = clean(input.branch,'Branch');
    if (!repoPattern.test(repository) || repository.split('/').some(p => p === '.' || p === '..') || !validBranch(branch)) fail(400,'Repository oder Branch ungültig.');
    const pr = input.pr ?? null;
    if (pr !== null && (!Number.isSafeInteger(pr) || pr < 1)) fail(400,'PR-Nummer ungültig.');
    const chat = input.chatId ?? null;
    if (chat !== null && (typeof chat !== 'string' || !this.db.prepare('SELECT id FROM chats WHERE id=?').get(chat))) fail(400,'Chat nicht registriert.');
    if (!Array.isArray(input.tasks) || input.tasks.length < 1 || input.tasks.length > 500) fail(400,'1–500 Aufgaben erforderlich.');
    const tasks = input.tasks.map((t,i) => {
      object(t);
      const key = t.key ?? 't'+(i+1);
      if (typeof key !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(key)) fail(400,'Aufgabenkennung ungültig.');
      const priority = t.priority ?? 0;
      if (!Number.isInteger(priority) || priority < 0 || priority > 100) fail(400,'Priorität 0–100 erforderlich.');
      const dependencies = t.dependencies ?? [];
      if (!Array.isArray(dependencies) || dependencies.length > 50 || dependencies.some(d => typeof d !== 'string') || new Set(dependencies).size !== dependencies.length) fail(400,'Abhängigkeiten ungültig.');
      return {key,title:clean(t.title,'Aufgabe',500),acceptance:clean(t.acceptance,'Abnahmekriterium',2000),priority,dependencies};
    });
    const keys = new Map(tasks.map(t => [t.key,t]));
    if (keys.size !== tasks.length || new Set(tasks.map(t => t.title.toLowerCase())).size !== tasks.length) fail(400,'Doppelte Aufgaben.');
    const visited = new Set(), visiting = new Set();
    function visit(key) {
      if (visiting.has(key) || !keys.has(key)) fail(400,'Zyklische oder unbekannte Abhängigkeit.');
      if (visited.has(key)) return;
      visiting.add(key);
      for (const dep of keys.get(key).dependencies) visit(dep);
      visiting.delete(key); visited.add(key);
    }
    for (const t of tasks) visit(t.key);
    const requestId=input.requestId??null;
    if(requestId!==null&&(typeof requestId!=='string'||!/^[-A-Za-z0-9_]{8,100}$/.test(requestId)))fail(400,'Ungültige Auftragsanforderungs-ID.');
    const payloadHash=createHash('sha256').update(JSON.stringify({title,goal,repository,branch,pr,chat,tasks})).digest('hex');
    return this.tx(() => {
      if(requestId){
        const prior=this.db.prepare('SELECT * FROM job_requests WHERE request_id=?').get(requestId);
        if(prior){if(prior.payload_hash!==payloadHash)fail(409,'Auftragsanforderungs-ID wurde bereits anders verwendet.');return this.get(prior.job_id);}
      }
      if (this.db.prepare('SELECT COUNT(*) AS n FROM jobs').get().n >= 100) fail(409,'Auftragslimit erreicht.');
      const id = randomUUID(), stamp = now();
      this.db.prepare('INSERT INTO jobs(id,chat_id,title,goal,repository,branch,pr,state,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?)').run(id,chat,title,goal,repository,branch,pr,'paused',stamp,stamp);
      const insert = this.db.prepare('INSERT INTO tasks(id,job_id,task_key,title,acceptance,priority,dependencies) VALUES(?,?,?,?,?,?,?)');
      for (const t of tasks) insert.run(randomUUID(),id,t.key,t.title,t.acceptance,t.priority,JSON.stringify(t.dependencies));
      if(requestId)this.db.prepare('INSERT INTO job_requests VALUES(?,?,?)').run(requestId,payloadHash,id);
      this.event(id,'created','Auftrag angelegt; wartet auf Startfreigabe.');
      return this.get(id);
    });
  }
  check(id, revision) {
    const detail = this.get(id);
    if (!Number.isSafeInteger(revision) || detail.job.revision !== revision) fail(409,'Auftrag wurde geändert; bitte neu laden.');
    if (terminal.has(detail.job.state)) fail(409,'Auftrag ist beendet.');
    return detail;
  }
  bump(id,state) { this.db.prepare('UPDATE jobs SET state=?,revision=revision+1,updated=? WHERE id=?').run(state,now(),id); }
  action(id,input) {
    object(input);
    return this.tx(() => {
      const {job,tasks} = this.check(id,input.revision);
      if (!['start','pause','stop'].includes(input.action)) fail(400,'Aktion ungültig.');
      if (input.action === 'start' && tasks.some(t=>t.state==='blocked')) fail(409,'Blockierte Aufgabe zuerst klären.');
      if (input.action === 'start' && job.state !== 'paused') fail(409,'Nur pausierte Aufträge können gestartet werden.');
      if(input.action==='start'&&this.db.prepare("SELECT id FROM jobs WHERE id<>? AND lower(repository)=lower(?) AND branch=? AND state='ready' LIMIT 1").get(id,job.repository,job.branch))fail(409,'Ein anderer Auftrag bearbeitet bereits diesen Repository-Branch.');
      if (input.action === 'pause' && job.state !== 'ready') fail(409,'Nur laufende Aufträge können pausiert werden.');
      const state = {start:'ready',pause:'paused',stop:'stopped'}[input.action];
      this.bump(id,state);
      this.executionControl?.(id,input.action);
      this.event(id,input.action,'Benutzeraktion: '+input.action);
      return this.get(id);
    });
  }
  next(id,input) {
    object(input);
    return this.tx(() => {
      const detail = this.check(id,input.revision);
      if (detail.job.state !== 'ready') fail(409,'Auftrag ist nicht bereit.');
      if (detail.tasks.some(t => ['queued','active','review','blocked'].includes(t.state))) fail(409,'Warteschlange, aktive Aufgabe, Prüfung oder Blocker zuerst abschliessen.');
      const done = new Set(detail.tasks.filter(t => t.state==='done').map(t=>t.task_key));
      const task = detail.tasks.find(t => t.state==='pending' && t.dependencies.every(d=>done.has(d)));
      if (!task) fail(409,'Keine ausführbare Aufgabe.');
      this.db.prepare("UPDATE tasks SET state='active' WHERE id=?").run(task.id);
      this.bump(id,'ready');
      this.event(id,'task_selected',task.task_key);
      return {...this.get(id), prompt: continuation(detail.job,task), delivery:'manual_confirmation_required'};
    });
  }
  task(id,taskId,input) {
    object(input);
    return this.tx(() => {
      const detail = this.check(id,input.revision);
      const task = detail.tasks.find(t => t.id===taskId);
      if (!task) fail(404,'Aufgabe nicht gefunden.');
      const action = input.action;
      const allowed = {report:['active'],block:['active','review'],reopen:['blocked','review','active'],approve:['review']};
      if (!Object.hasOwn(allowed,action) || !allowed[action].includes(task.state)) fail(409,'Ungültiger Aufgabenübergang.');
      if (action==='report' && detail.job.state!=='ready') fail(409,'Auftrag ist pausiert.');
      const note = clean(input.note,'Nachweis / Begründung',4000);
      const next = {report:'review',block:'blocked',reopen:'pending',approve:'done'}[action];
      if (action==='approve') this.db.prepare('UPDATE tasks SET state=?,approval=? WHERE id=?').run(next,note,taskId);
      else this.db.prepare('UPDATE tasks SET state=?,report=?,approval=NULL WHERE id=?').run(next,note,taskId);
      const tasks = this.get(id).tasks;
      const state = tasks.every(t=>t.state==='done')?'completed':tasks.some(t=>t.state==='blocked')?'blocked':action==='reopen'?'paused':detail.job.state;
      this.bump(id,state);
      this.executionControl?.(id,action,taskId);
      this.event(id,'task_'+action,task.task_key);
      if(state==='completed') this.event(id,'job_completed','Alle Aufgaben wurden manuell freigegeben.');
      return this.get(id);
    });
  }
  saveGithub(id,revision,snapshot) {
    return this.tx(() => {
      const detail = this.get(id);
      if (detail.job.revision !== revision) fail(409,'Auftrag wurde während der GitHub-Prüfung geändert.');
      const strip=value=>{if(!value)return null;const {observedAt,...rest}=value;return rest;};
      const changed=JSON.stringify(strip(detail.job.github))!==JSON.stringify(strip(snapshot));
      this.db.prepare('UPDATE jobs SET github=?,revision=revision+?,updated=? WHERE id=?').run(JSON.stringify(snapshot),changed?1:0,now(),id);
      if(changed)this.event(id,'github_observed','GitHub-Snapshot erfasst; keine automatische Aufgabenfreigabe.');
      return this.get(id);
    });
  }
}
export function continuation(job,task) {
  return 'Arbeite am freigegebenen Auftrag weiter. Repository: '+job.repository+'; Branch: '+job.branch+
    (job.pr?' (PR #'+job.pr+')':'')+'.\nZiel: '+job.goal+
    '\nNächste Aufgabe '+task.task_key+': '+task.title+
    '\nAbnahmekriterium: '+task.acceptance+
    '\nPrüfe den tatsächlichen Stand, setze nur diese Aufgabe um, teste sie und melde Commit-SHA, Testergebnisse und Blocker. Kein Merge ohne separate Freigabe. Erfinde keine Ergebnisse.';
}
