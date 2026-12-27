import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { resolve } from 'node:path';
import { readFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { Store, LoopError } from './store.mjs';
import { observeGithub } from './github.mjs';
import { makeMonitor } from './monitor.mjs';
import { makeLocalAdvisor } from './ollama.mjs';
import {initHandoffs,handoffs} from './chat-handoff.mjs';
import {makeChatSessions,makeChatProvider} from './chat-sessions.mjs';
import {makePlanProvider} from './chatgpt-plan-provider.mjs';
import {makeAutomation, providerKey} from './automation.mjs';
import {makeAlwaysOn} from './always-on.mjs';
import {makeHostHealth} from './host-health.mjs';
import {makeGithubRetryState} from './github-retry-state.mjs';
import {makeRunner,makeRunnerGroup} from './runner.mjs';
import {makeManager} from './manager.mjs';
import {makeManagerStaffing} from './manager-staffing.mjs';
import {mobileSummary} from './mobile-summary.mjs';
import {makeMemory} from './memory.mjs';
import {makeCodexPlanner,makeClaudePlanner} from './sdk-planners.mjs';
import {wakeSdkConfig,makeWakeSdkExecutor,wakeSdkGrant} from './wake-sdk.mjs';
import {loadRepositories} from './repositories.mjs';
import {makeModelCapacity} from './model-capacity.mjs';
import {makeWorkspaces} from './workspaces.mjs';
import {makeCodingEngine} from './coding.mjs';
import {makeGitCommits} from './git-commits.mjs';
import {makeDockerRuntime} from './docker-runtime.mjs';
import {makeVerification} from './verification.mjs';

const maxBody=1024*1024;
const headers={'cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','x-frame-options':'DENY','content-security-policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"};
const validToken=token=>typeof token==='string'&&token.length>=32&&token.length<=512&&!/[\r\n]/.test(token);
function authorized(req, token) {
  if(!validToken(token))return false;
  const a=Buffer.from(req.headers.authorization??''),b=Buffer.from('Bearer '+token);
  return a.length===b.length&&timingSafeEqual(a,b);
}
function roleOf(req,{token,readToken,reportToken}) {
  if(authorized(req,token))return 'owner';
  if(authorized(req,reportToken))return 'reporter';
  if(authorized(req,readToken))return 'reader';
  return null;
}
function allow(role,method,path,body){
  if(role==='owner')return true;
  if(method==='GET')return /^\/api\/v1\/(status|events|mobile-summary|always-on(?:\/archive(?:\/[1-9][0-9]{0,15})?)?|host-health|chats|manager-plans(?:\/[0-9a-f-]{36}(?:\/(?:report|staffing))?)?|agents(?:\/[0-9a-f-]{36})?|runs(?:\/[0-9a-f-]{36}(?:\/workspace)?)?|chat-actions(?:\/[0-9a-f-]{36})?|local-chats(?:\/[0-9a-f-]{36})?|jobs(?:\/[0-9a-f-]{36}(?:\/automation)?)?)$/i.test(path);
  if(role!=='reporter'||method!=='POST')return false;
  if(path==='/api/v1/chats'||path==='/api/v1/jobs'||path==='/api/v1/chat-actions'||path==='/api/v1/local-chats')return true;
  if(/^\/api\/v1\/local-chats\/[0-9a-f-]{36}\/(send|action)$/i.test(path))return true;
  return /^\/api\/v1\/jobs\/[0-9a-f-]{36}\/tasks\/[0-9a-f-]{36}$/i.test(path)&&['report','block'].includes(body?.action);
}
async function read(req) {
  if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']??'')) throw new LoopError(415,'JSON erforderlich.');
  if(Number(req.headers['content-length'])>maxBody) throw new LoopError(413,'Anfrage zu gross.');
  let n=0; const chunks=[];
  for await(const chunk of req) { n+=chunk.length; if(n>maxBody) throw new LoopError(413,'Anfrage zu gross.'); chunks.push(chunk); }
  try { const value=JSON.parse(Buffer.concat(chunks).toString('utf8')); if(!value||Array.isArray(value)||typeof value!=='object') throw Error(); return value; } catch { throw new LoopError(400,'Ungültiges JSON.'); }
}
function json(res,status,value) { res.writeHead(status,{...headers,'content-type':'application/json; charset=utf-8',...(status===401?{'www-authenticate':'Bearer'}:{})}); res.end(JSON.stringify(value)); }
const assets=new Map([['/','index.html'],['/mobile','mobile.html'],['/mobile.css','mobile.css'],['/mobile.mjs','mobile.mjs'],['/mobile-model.mjs','mobile-model.mjs'],['/dashboard.mjs','dashboard.mjs'],['/dashboard.css','dashboard.css'],['/always-on-ui.mjs','always-on-ui.mjs'],['/manager-ui.mjs','manager-ui.mjs']]);
export function makeServer({store,token,readToken,reportToken,githubToken,fetcher,allowedHosts=[],allowedOrigins=[],activeChecks=new Set(),monitor=null,advisor=null,chatProvider=null,automation=makeAutomation(store),runner=null,manager=makeManager(store),workspaces=null,coding=null,commits=null,verification=null,alwaysOn=makeAlwaysOn(store,automation),hostHealth=makeHostHealth(store),githubRetry=makeGithubRetryState(store,{intervalSeconds:monitor?.status().intervalSeconds??300})}) {
  if(!validToken(token))throw Error('RED_LOOP_LOCAL_TOKEN: mindestens 32 Zeichen.');
  const credentials=[token,...[readToken,reportToken].filter(t=>t!==undefined)];
  if(credentials.some(t=>!validToken(t))||new Set(credentials).size!==credentials.length)throw Error('Separate, gültige Zugriffstokens erforderlich.');
  initHandoffs(store.db);const chatActions=handoffs(store),localChats=makeChatSessions(store,chatProvider,{maxConcurrent:automation.status().maxConcurrent});
  const capacity=makeModelCapacity(store,automation.status().maxConcurrent);
  const staffing=makeManagerStaffing(store,{manager,automation,alwaysOn});
  const memory=makeMemory(store);
  return createServer(async(req,res)=>{
    try {
      const host=req.headers.host??'';
      if(!/^(localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/.test(host)&&!allowedHosts.includes(host)) throw new LoopError(403,'Host nicht erlaubt.');
      const origin=req.headers.origin;
      if(origin && !['http://'+host,'https://'+host,...allowedOrigins].includes(origin)) throw new LoopError(403,'Origin nicht erlaubt.');
      const path=new URL(req.url,'http://localhost');
      if(path.search) throw new LoopError(400,'Keine URL-Parameter erlaubt.');
      if(req.method==='GET'&&assets.has(path.pathname)) {
        const name=assets.get(path.pathname);
        const type=name.endsWith('.html')?'text/html':name.endsWith('.css')?'text/css':'text/javascript';
        res.writeHead(200,{...headers,'content-type':type+'; charset=utf-8'});
        res.end(readFileSync(new URL('./'+name,import.meta.url))); return;
      }
      const role=roleOf(req,{token,readToken,reportToken});
      if(!role)throw new LoopError(401,'Anmeldung erforderlich.');
      const body=req.method==='POST'?await read(req):undefined;
      if(!allow(role,req.method,path.pathname,body))throw new LoopError(403,'Diese Berechtigung erlaubt die Aktion nicht.');
      if(req.method==='GET'&&path.pathname==='/api/v1/status') return json(res,200,{service:'red-loop-local',version:1,execution:'manual_chat_delivery',role,localChats:{enabled:localChats.enabled,provider:localChats.provider,model:localChats.model},localAdvisor:advisor?{enabled:true,model:advisor.model}:{enabled:false},githubConfigured:!!githubToken,monitor:monitor?.status()??{enabled:false},automation:{...automation.status(),runner:runner?.status()??{enabled:false},provider:providerKey(chatProvider)},alwaysOn:alwaysOn.status(),hostHealth:hostHealth.status(),manager:manager.status(),coding:coding?.status()??{enabled:false},verification:verification?.status()??{enabled:false}});
      if(req.method==='GET'&&path.pathname==='/api/v1/mobile-summary'){
        if(role!=='reader')throw new LoopError(403,'Mobile Übersicht benötigt einen separaten Lesetoken.');
        return json(res,200,mobileSummary({store,automation,alwaysOn,hostHealth}));
      }
      const mem=path.pathname.match(/^\/api\/v1\/jobs\/([0-9a-f-]{36})\/memory(?:\/(search)|\/([0-9a-f-]{36})\/(remove))?$/i);
      if(mem){
        if(role!=='owner')throw new LoopError(403,'Owner required.');
        const [,jobId,search,entryId,remove]=mem;
        if(req.method==='GET'&&!search&&!entryId)return json(res,200,{entries:memory.list(jobId)});
        if(req.method==='POST'&&search)return json(res,200,{entries:memory.search(jobId,body)});
        if(req.method==='POST'&&remove)return json(res,200,memory.remove(jobId,entryId,body));
        if(req.method==='POST'&&!search&&!entryId)return json(res,201,memory.create(jobId,body));
      }
      if(req.method==='GET'&&path.pathname==='/api/v1/host-health')return json(res,200,hostHealth.history());
      const archiveMatch=path.pathname.match(/^\/api\/v1\/always-on\/archive(?:\/([1-9][0-9]{0,15}))?$/);
      if(req.method==='GET'&&archiveMatch)return json(res,200,alwaysOn.archive(archiveMatch[1]===undefined?null:Number(archiveMatch[1])));
      if(path.pathname==='/api/v1/always-on') {
        if(req.method==='GET')return json(res,200,alwaysOn.list());
        if(req.method==='POST')return json(res,201,alwaysOn.create(body));
      }
      const wakeMatch=path.pathname.match(/^\/api\/v1\/always-on\/([0-9a-f-]{36})(?:\/(signal))?$/i);
      if(wakeMatch&&req.method==='POST')return json(res,200,wakeMatch[2]?alwaysOn.signal(wakeMatch[1],body):alwaysOn.control(wakeMatch[1],body));
      if(path.pathname==='/api/v1/manager-plans') {
        if(req.method==='GET')return json(res,200,{plans:manager.list()});
        if(req.method==='POST')return json(res,201,await manager.create(body));
      }
      const planMatch=path.pathname.match(/^\/api\/v1\/manager-plans\/([0-9a-f-]{36})(?:\/(apply|action|report|staffing))?$/i);
      if(planMatch) {
        if(req.method==='GET'&&!planMatch[2])return json(res,200,manager.get(planMatch[1]));
        if(req.method==='GET'&&planMatch[2]==='report')return json(res,200,manager.report(planMatch[1]));
        if(req.method==='GET'&&planMatch[2]==='staffing')return json(res,200,{team:staffing.get(planMatch[1])});
        if(req.method==='POST'&&planMatch[2]==='staffing')return json(res,201,staffing.create(planMatch[1],body));
        if(req.method==='POST'&&planMatch[2]==='apply')return json(res,200,manager.apply(planMatch[1],body));
        if(req.method==='POST'&&planMatch[2]==='action')return json(res,200,manager.control(planMatch[1],body));
      }
      if(req.method==='POST'&&path.pathname==='/api/v1/manager-providers/release')return json(res,200,manager.release(body));
      if(path.pathname==='/api/v1/agents') {
        if(req.method==='GET') return json(res,200,{agents:automation.agents()});
        if(req.method==='POST') return json(res,201,automation.register(body));
      }
      const agentMatch=path.pathname.match(/^\/api\/v1\/agents\/([0-9a-f-]{36})$/i);
      if(agentMatch) {
        if(req.method==='GET') return json(res,200,automation.agent(agentMatch[1]));
        if(req.method==='POST') return json(res,200,automation.controlAgent(agentMatch[1],body));
      }
      if(req.method==='GET'&&path.pathname==='/api/v1/runs') return json(res,200,{runs:automation.runs()});
      const verificationsMatch=path.pathname.match(/^\/api\/v1\/runs\/([0-9a-f-]{36})\/verifications$/i);
      if(verificationsMatch){
        if(!verification)throw new LoopError(503,'Isolierte Verifikation nicht konfiguriert.');
        if(req.method==='GET')return json(res,200,{verifications:verification.list(verificationsMatch[1])});
        if(req.method==='POST')return json(res,201,await verification.create(verificationsMatch[1],body));
      }
      const verificationMatch=path.pathname.match(/^\/api\/v1\/verifications\/([0-9a-f-]{36})(?:\/(action))?$/i);
      if(verificationMatch){
        if(!verification)throw new LoopError(503,'Isolierte Verifikation nicht konfiguriert.');
        if(req.method==='GET'&&!verificationMatch[2])return json(res,200,verification.get(verificationMatch[1]));
        if(req.method==='POST'&&verificationMatch[2]&&body.action==='stop')return json(res,200,await verification.stop(verificationMatch[1],body));
      }
      const commitMatch=path.pathname.match(/^\/api\/v1\/runs\/([0-9a-f-]{36})\/commit(?:\/(reconcile))?$/i);
      if(commitMatch){
        if(!commits)throw new LoopError(503,'Kontrollierte Git-Commits nicht konfiguriert.');
        if(req.method==='GET'&&!commitMatch[2])return json(res,200,commits.get(commitMatch[1]));
        if(req.method==='POST')return json(res,200,commitMatch[2]?commits.reconcile(commitMatch[1],body):commits.create(commitMatch[1],body));
      }
      const codingMatch=path.pathname.match(/^\/api\/v1\/runs\/([0-9a-f-]{36})\/coding$/i);
      if(codingMatch){
        if(!coding)throw new LoopError(503,'Coding-Dateibearbeitung nicht konfiguriert.');
        if(req.method==='GET')return json(res,200,coding.get(codingMatch[1]));
        if(req.method==='POST')return json(res,201,coding.configure(codingMatch[1],body));
      }
      const workspaceMatch=path.pathname.match(/^\/api\/v1\/runs\/([0-9a-f-]{36})\/workspace(?:\/(reconcile))?$/i);
      if(workspaceMatch) {
        if(!workspaces)throw new LoopError(503,'Isolierte Arbeitsumgebungen nicht konfiguriert.');
        if(req.method==='GET'&&!workspaceMatch[2])return json(res,200,workspaces.get(workspaceMatch[1]));
        if(req.method==='POST')return json(res,workspaceMatch[2]?200:201,workspaceMatch[2]?workspaces.reconcile(workspaceMatch[1],body):workspaces.create(workspaceMatch[1],body));
      }
      const runMatch=path.pathname.match(/^\/api\/v1\/runs\/([0-9a-f-]{36})$/i);
      if(runMatch) {
        if(req.method==='GET') return json(res,200,automation.get(runMatch[1]));
        if(req.method==='POST') return json(res,200,automation.resolve(runMatch[1],body));
      }
      if(req.method==='POST'&&path.pathname==='/api/v1/providers/release') return json(res,200,automation.releaseProvider(body));
      if(req.method==='GET'&&path.pathname==='/api/v1/events') return json(res,200,{events:store.inbox()});
      if(path.pathname==='/api/v1/local-chats'){
        if(req.method==='GET')return json(res,200,{chats:localChats.list()});
        if(req.method==='POST')return json(res,201,localChats.create(body));
      }
      const localMatch=path.pathname.match(/^\/api\/v1\/local-chats\/([0-9a-f-]{36})(?:\/(send|action))?$/i);
      if(localMatch){
        const [,id,action]=localMatch;
        if(req.method==='GET'&&!action)return json(res,200,localChats.get(id));
        if(req.method==='POST'&&action==='send')return json(res,200,await localChats.send(id,body));
        if(req.method==='POST'&&action==='action')return json(res,200,localChats.action(id,body));
      }
      if(path.pathname==='/api/v1/chat-actions'){
        if(req.method==='GET')return json(res,200,{actions:chatActions.list()});
        if(req.method==='POST')return json(res,201,chatActions.create(body));
      }
      const chatMatch=path.pathname.match(/^\/api\/v1\/chat-actions\/([0-9a-f-]{36})$/i);
      if(chatMatch){
        if(req.method==='GET')return json(res,200,chatActions.get(chatMatch[1]));
        if(req.method==='POST')return json(res,200,chatActions.action(chatMatch[1],body));
      }
      if(path.pathname==='/api/v1/chats') {
        if(req.method==='GET') return json(res,200,{chats:store.chats()});
        if(req.method==='POST') return json(res,201,store.registerChat(body));
      }
      if(req.method==='POST'&&path.pathname==='/api/v1/jobs/pause-all'){
        if(body.confirmed!==true)throw new LoopError(400,'Bestätigung erforderlich.');
        return json(res,200,store.pauseAll());
      }
      if(path.pathname==='/api/v1/jobs') {
        if(req.method==='GET') return json(res,200,{jobs:store.jobs()});
        if(req.method==='POST') return json(res,201,store.create(body));
      }
      const m=path.pathname.match(/^\/api\/v1\/jobs\/([0-9a-f-]{36})(?:\/(action|next|github|suggest|automation|enqueue)|\/tasks\/([0-9a-f-]{36}))?$/i);
      if(m) {
        const [,id,action,taskId]=m;
        if(req.method==='GET'&&!action&&!taskId) return json(res,200,store.get(id));
        if(req.method==='GET'&&action==='automation')return json(res,200,{policy:automation.getPolicy(id),...store.get(id)});
        if(req.method==='POST') {
          if(taskId) return json(res,200,store.task(id,taskId,body));
          if(action==='action') return json(res,200,store.action(id,body));
          if(action==='next') return json(res,200,store.next(id,body));
          if(action==='automation') return json(res,200,automation.configure(id,body));
          if(action==='enqueue') return json(res,201,automation.enqueue(id,body));
          if(action==='suggest'){
            if(!advisor)throw new LoopError(503,'Lokale KI nicht konfiguriert.');
            const detail=store.get(id);
            if(body.confirmed!==true||body.revision!==detail.job.revision)throw new LoopError(409,'Bestätigung oder aktuelle Revision fehlt.');
            const reservation=capacity.reserve('local_advisor');
            try {
              const suggestion=await advisor.suggest(detail);
              if(store.get(id).job.revision!==detail.job.revision)throw new LoopError(409,'Auftrag während der Analyse geändert.');
              return json(res,200,suggestion);
            }finally{capacity.release(reservation);}
          }
          if(action==='github') {
            const {job}=store.get(id);
            if(body.revision!==job.revision) throw new LoopError(409,'Auftrag neu laden.');
            if(activeChecks.size>=3||activeChecks.has(id)) throw new LoopError(409,'GitHub-Prüfung läuft bereits.');
            githubRetry.allowed(id);
            activeChecks.add(id);
            try {
              let snapshot;
              try{snapshot=await observeGithub(job,{token:githubToken,fetcher});}
              catch(error){githubRetry.failed(job,error);throw error;}
              githubRetry.succeeded(id);
              return json(res,200,store.saveGithub(id,job.revision,snapshot));
            }finally{activeChecks.delete(id);}
          }
        }
      }
      throw new LoopError(404,'Nicht gefunden.');
    } catch(e) { if(!res.headersSent) json(res,e instanceof LoopError?e.status:500,{error:e instanceof LoopError?e.message:'Interner Fehler.'}); }
  });
}
export async function main() {
  const port=Number(process.env.RED_LOOP_LOCAL_PORT??8790);
  if(!Number.isInteger(port)||port<1024||port>65535) throw Error('Ungültiger Port.');
  const token=process.env.RED_LOOP_LOCAL_TOKEN;
  if(!token||token.length<32||token.length>512||/[\r\n]/.test(token)) throw Error('RED_LOOP_LOCAL_TOKEN fehlt oder ist zu kurz.');
  const store=new Store(resolve(process.env.RED_LOOP_LOCAL_DB??'red-loop-local-data/loop.sqlite'));
  const allowedHosts=(process.env.RED_LOOP_LOCAL_ALLOWED_HOSTS??'').split(',').filter(Boolean);
  const activeChecks=new Set(),githubToken=process.env.RED_LOOP_GITHUB_TOKEN;
  const interval=Number(process.env.RED_LOOP_GITHUB_POLL_SECONDS??0);
  if(!Number.isInteger(interval)||interval<0)throw Error('Ungültiges GitHub-Intervall.');
  const monitor=interval?makeMonitor({store,token:githubToken,intervalSeconds:interval,activeChecks}):null;
  const advisor=process.env.RED_LOOP_OLLAMA_MODEL?makeLocalAdvisor({model:process.env.RED_LOOP_OLLAMA_MODEL}):null;
  const planModel=process.env.RED_LOOP_CHATGPT_PLAN_MODEL;
  if(planModel&&process.env.RED_LOOP_CHAT_MODEL)throw Error('Nur einen Chat-Anbieter aktivieren.');
  const chatProvider=planModel?makePlanProvider({model:planModel}):process.env.RED_LOOP_CHAT_MODEL?makeChatProvider({model:process.env.RED_LOOP_CHAT_MODEL}):null;
  const automation=makeAutomation(store,{maxConcurrent:Number(process.env.RED_LOOP_MAX_CONCURRENT??2),providerConcurrency:Number(process.env.RED_LOOP_PROVIDER_CONCURRENT??1)});
  const wakeEnabled=process.env.RED_LOOP_ALWAYS_ON==='1', automationEnabled=process.env.RED_LOOP_AUTOMATION==='1';
  const wakeConfigs=wakeSdkConfig(process.env);
  if((wakeEnabled||wakeConfigs.length)&&!automationEnabled||wakeConfigs.length&&!wakeEnabled)throw Error('Wake-SDK benötigt beide ausdrücklichen Automationsfreigaben.');
  if(automationEnabled&&!chatProvider&&!wakeConfigs.length)throw Error('Automation benötigt einen ausdrücklich konfigurierten Anbieter.');
  const workers=automationEnabled&&chatProvider?[makeRunner({automation,provider:providerKey(chatProvider),excludeWake:!wakeEnabled,execute:async(claim,signal)=>({outcome:'review',summary:await chatProvider.reply(claim.messages,signal)})})]:[];
  const providers={};
  const privateDirectory=resolve('red-loop-local-data');
  for(const config of wakeConfigs){
    mkdirSync(privateDirectory,{recursive:true,mode:0o700});
    const workingDirectory=mkdtempSync(resolve(privateDirectory,'wake-review-'));
    const planner=config.kind==='claude'?await makeClaudePlanner({model:config.model,workingDirectory,maxBudgetUsd:config.maxBudgetUsd}):await makeCodexPlanner({model:config.model,workingDirectory});
    workers.push(makeRunner({automation,provider:config.provider,wakeOnly:true,wakeGrant:wakeSdkGrant(config),execute:makeWakeSdkExecutor(config,planner)}));
  }
  if(process.env.RED_LOOP_CODEX_MANAGER_MODEL||process.env.RED_LOOP_CLAUDE_MANAGER_MODEL) {
    mkdirSync(privateDirectory,{recursive:true,mode:0o700});
    const workingDirectory=mkdtempSync(resolve(privateDirectory,'manager-'));
    if(process.env.RED_LOOP_CODEX_MANAGER_MODEL)providers.codex=await makeCodexPlanner({model:process.env.RED_LOOP_CODEX_MANAGER_MODEL,workingDirectory});
    if(process.env.RED_LOOP_CLAUDE_MANAGER_MODEL)providers.claude=await makeClaudePlanner({model:process.env.RED_LOOP_CLAUDE_MANAGER_MODEL,workingDirectory,maxBudgetUsd:Number(process.env.RED_LOOP_CLAUDE_MANAGER_BUDGET_USD)});
  }
  const repositories=process.env.RED_LOOP_REPOSITORIES_FILE?loadRepositories(process.env.RED_LOOP_REPOSITORIES_FILE,privateDirectory):null;
  const manager=makeManager(store,{providers,maxConcurrent:automation.status().maxConcurrent,inspectRepository:repositories?slug=>repositories.inspect(slug):undefined});
  const workspaces=repositories?makeWorkspaces(store,{repositories,directory:resolve(privateDirectory,'worktrees')}):null;
  const codingProviders={};
  if(process.env.RED_LOOP_CODEX_CODING_MODEL||process.env.RED_LOOP_CLAUDE_CODING_MODEL){
    if(!workspaces)throw Error('Coding benötigt eine freigegebene Repository-Zuordnung.');
    const workingDirectory=mkdtempSync(resolve(privateDirectory,'coder-'));
    if(process.env.RED_LOOP_CODEX_CODING_MODEL){const model=process.env.RED_LOOP_CODEX_CODING_MODEL;codingProviders['codex:'+model]=await makeCodexPlanner({model,workingDirectory,threadSource:'red-loop-coder'});}
    if(process.env.RED_LOOP_CLAUDE_CODING_MODEL){const model=process.env.RED_LOOP_CLAUDE_CODING_MODEL;codingProviders['claude:'+model]=await makeClaudePlanner({model,workingDirectory,maxBudgetUsd:Number(process.env.RED_LOOP_CLAUDE_CODING_BUDGET_USD)});}
  }
  const coding=workspaces?makeCodingEngine(store,{automation,workspaces,providers:codingProviders}):null;
  const commits=coding&&process.env.RED_LOOP_GIT_AUTHOR_NAME&&process.env.RED_LOOP_GIT_AUTHOR_EMAIL?makeGitCommits(store,{automation,workspaces,coding,repositories,directory:resolve(privateDirectory,'git-operations'),author:{name:process.env.RED_LOOP_GIT_AUTHOR_NAME,email:process.env.RED_LOOP_GIT_AUTHOR_EMAIL}}):null;
  if(process.env.RED_LOOP_VERIFY_IMAGE&&!coding)throw Error('Verifikation benötigt freigegebene Worktrees und Quelldateien.');
  const verification=process.env.RED_LOOP_VERIFY_IMAGE?makeVerification(store,{automation,workspaces,coding,runtime:makeDockerRuntime({socketPath:process.env.RED_LOOP_DOCKER_SOCKET}),directory:resolve(privateDirectory,'verification-snapshots'),image:process.env.RED_LOOP_VERIFY_IMAGE}):null;
  for(const provider of Object.keys(codingProviders))workers.push(makeRunner({automation,provider,codingOnly:true,execute:(claim,signal)=>coding.execute(claim,signal),verify:claim=>coding.observe(claim.id)}));
  const runner=workers.length?makeRunnerGroup(workers):null;
  const wakeProviders=[...(automationEnabled&&chatProvider?[providerKey(chatProvider)]:[]),...wakeConfigs.map(c=>c.provider)];
  const alwaysOn=makeAlwaysOn(store,automation,{enabled:wakeEnabled,providers:wakeProviders,providerGrants:Object.fromEntries(wakeConfigs.map(c=>[c.provider,wakeSdkGrant(c)]))});
  const server=makeServer({store,token,advisor,chatProvider,automation,runner,manager,workspaces,coding,commits,verification,readToken:process.env.RED_LOOP_READ_TOKEN,reportToken:process.env.RED_LOOP_REPORT_TOKEN,githubToken,allowedHosts,activeChecks,monitor,alwaysOn});
  server.listen(port,'127.0.0.1',()=>{console.log('RED LOOP lokal: http://127.0.0.1:'+port);monitor?.start();runner?.start();alwaysOn.start();});
  let closing=false;
  const shutdown=()=>{if(closing)return;closing=true;alwaysOn.stop();monitor?.stop();const stopping=Promise.allSettled([runner?.stop(),verification?.shutdown()]);server.close(async()=>{await stopping;await monitor?.drain();store.close();});};
  process.once('SIGINT',shutdown); process.once('SIGTERM',shutdown);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href) main().catch(()=>{console.error('RED LOOP konnte nicht sicher gestartet werden; private Konfiguration prüfen.');process.exitCode=1;});
