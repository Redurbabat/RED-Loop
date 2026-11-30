import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store,chatUrl } from '../local/store.mjs';
import { makeServer } from '../local/server.mjs';
import { observeGithub } from '../local/github.mjs';

const input={title:'ION',goal:'Verbessern',repository:'owner/repo',branch:'feature/a',tasks:[{key:'first',title:'A',acceptance:'Test A'},{key:'second',title:'B',acceptance:'Test B',dependencies:['first'],priority:100}]};
test('private chat URL canonicalization and rejection',()=>{
 assert.equal(chatUrl('https://chat.openai.com/c/12345678?foo=bar'),'https://chatgpt.com/c/12345678');
 for(const s of ['https://chatgpt.com.evil.test/c/12345678','https://chatgpt.com/share/12345678','https://x@chatgpt.com/c/12345678','http://chatgpt.com/c/12345678'])assert.throws(()=>chatUrl(s));
});
test('persistent registry, dependencies, approval and stale revision',()=>{
 const dir=mkdtempSync(join(tmpdir(),'red-loop-'));
 let s=new Store(join(dir,'db.sqlite'));
 try {
 const chat=s.registerChat({title:'Chat',url:'https://chatgpt.com/c/12345678'});
 assert.equal(s.registerChat({title:'Duplicate',url:chat.url}).id,chat.id);
 let d=s.create({...input,chatId:chat.id});
 const id=d.job.id;assert.equal(d.job.state,'paused');
 assert.throws(()=>s.next(id,{revision:0}));
 d=s.action(id,{revision:0,action:'start'});assert.throws(()=>s.action(id,{revision:0,action:'pause'}));
 d=s.next(id,{revision:d.job.revision});assert.match(d.prompt,/Nächste Aufgabe first/);assert.equal(d.delivery,'manual_confirmation_required');
 const a=d.tasks.find(t=>t.task_key==='first');
 assert.throws(()=>s.task(id,a.id,{revision:d.job.revision,action:'approve',note:'bad'}));
 d=s.task(id,a.id,{revision:d.job.revision,action:'report',note:'Commit observed'});
 assert.throws(()=>s.next(id,{revision:d.job.revision}));
 s.close();s=new Store(join(dir,'db.sqlite'));d=s.get(id);assert.equal(d.tasks.find(t=>t.id===a.id).state,'review');
 d=s.task(id,a.id,{revision:d.job.revision,action:'approve',note:'Reviewed by user'});
 d=s.next(id,{revision:d.job.revision});const b=d.tasks.find(t=>t.task_key==='second');
 assert.equal(b.state,'active');
 d=s.task(id,b.id,{revision:d.job.revision,action:'report',note:'Test B'});
 d=s.task(id,b.id,{revision:d.job.revision,action:'approve',note:'Accepted'});
 assert.equal(d.job.state,'completed');assert.throws(()=>s.action(id,{revision:d.job.revision,action:'start'}));
 }finally{s.close();rmSync(dir,{recursive:true,force:true});}
});
test('reject duplicates and cycles; blocked work requires explicit reopen',()=>{
 const s=new Store(':memory:');try{
 assert.throws(()=>s.create({...input,tasks:[{key:'a',title:'A',acceptance:'A',dependencies:['b']},{key:'b',title:'B',acceptance:'B',dependencies:['a']}]}));
 assert.throws(()=>s.create({...input,tasks:[input.tasks[0],input.tasks[0]]}));
 let d=s.create(input),id=d.job.id;d=s.action(id,{revision:0,action:'start'});d=s.next(id,{revision:1});
 const t=d.tasks.find(x=>x.state==='active');d=s.task(id,t.id,{revision:2,action:'block',note:'Access missing'});assert.equal(d.job.state,'blocked');
 assert.throws(()=>s.action(id,{revision:3,action:'start'}));
 d=s.task(id,t.id,{revision:3,action:'reopen',note:'Access provided'});assert.equal(d.job.state,'paused');
 }finally{s.close();}
});
test('job list reflects review and current blocker without reusing a reopened note',()=>{
 const store=new Store(':memory:');
 try{
  let detail=store.create(input);
  const id=detail.job.id, task=detail.tasks.find(item=>item.task_key==='first');
  const summary=()=>store.jobs().find(job=>job.id===id);
  detail=store.action(id,{revision:0,action:'start'});
  detail=store.next(id,{revision:detail.job.revision});
  const change=(action,note)=>store.task(id,task.id,{revision:detail.job.revision,action,note});
  detail=change('report','Test run available');
  assert.equal(summary().has_review,1);
  assert.equal(summary().done,0);
  detail=change('block','Review needs clarification');
  assert.equal(summary().has_review,0);
  assert.equal(summary().block_reason,'Review needs clarification');
  detail=change('reopen','Clarification provided');
  assert.equal(summary().block_reason,null);
  store.bump(id,'blocked');
  store.event(id,'automation_blocked','runtime_budget');
  assert.equal(summary().block_reason,null);
  assert.equal(summary().automation_block_reason,'runtime_budget');
 }finally{store.close();}
});
test('GitHub evidence is pinned to exact SHA and never approves',async()=>{
 const sha='a'.repeat(40),urls=[];
 const fetcher=async(url,opts)=>{
  urls.push(url);
  assert.equal(opts.redirect,'error');
  if(url.includes('/branches/'))return Response.json({commit:{sha}});
  if(url.includes('check-runs'))return Response.json({total_count:2,check_runs:[
   {name:'CI',status:'completed',conclusion:'success',html_url:'https://github.com/Owner/Repo/runs/42?view=all#logs'},
   {name:'Externe Prüfung',status:'completed',conclusion:'success',html_url:'https://example.test/check/1'}
  ]});
  return Response.json({state:'success',total_count:2,statuses:[
   {context:'Lokal',state:'success',target_url:'https://github.com/owner/repo/actions/runs/43'},
   {context:'Fremdes Repo',state:'success',target_url:'https://github.com/owner/other/actions/runs/44'}
  ]});
 };
 const s=new Store(':memory:');try{
 const d=s.create(input);const evidence=await observeGithub(d.job,{fetcher});
 assert.equal(evidence.sha,sha);assert.equal(evidence.verification,'observed_only');assert.ok(urls.slice(1).every(u=>u.includes(sha)));
 const updated=s.saveGithub(d.job.id,0,evidence);assert.equal(updated.tasks.every(t=>t.state==='pending'),true);
 assert.deepEqual(updated.job.github.checks.map(row=>row.url),['https://github.com/Owner/Repo/runs/42',undefined]);
 assert.deepEqual(updated.job.github.statuses.map(row=>row.url),['https://github.com/owner/repo/actions/runs/43',undefined]);
 assert.throws(()=>s.saveGithub(d.job.id,0,evidence));
 }finally{s.close();}
});
test('HTTP requires bearer, rejects cross-origin and serves dashboard',async()=>{
 const s=new Store(':memory:'),token='x'.repeat(32),server=makeServer({store:s,token});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 try{
 assert.equal((await fetch(base+'/api/v1/jobs')).status,401);
 assert.equal((await fetch(base+'/api/v1/jobs',{headers:{Authorization:'Bearer '+token,Origin:'https://evil.test'}})).status,403);
 const page=await fetch(base);assert.equal(page.status,200);assert.match(page.headers.get('content-security-policy'),/default-src 'none'/);
 assert.match(await page.text(),/RED LOOP/);
 const res=await fetch(base+'/api/v1/jobs',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(input)});
 assert.equal(res.status,201);assert.equal((await res.json()).job.state,'paused');
 }finally{await new Promise(r=>server.close(r));s.close();}
});

test('pause/resume preserves active task and never selects it twice',()=>{
 const s=new Store(':memory:');try{
 let d=s.create(input),id=d.job.id;d=s.action(id,{revision:0,action:'start'});d=s.next(id,{revision:1});
 const active=d.tasks.find(t=>t.state==='active');
 d=s.action(id,{revision:2,action:'pause'});assert.equal(d.prompt,undefined);
 d=s.action(id,{revision:3,action:'start'});assert.equal(d.tasks.find(t=>t.state==='active').id,active.id);
 assert.match(d.prompt,/first/);assert.throws(()=>s.next(id,{revision:4}));
 }finally{s.close();}
});
test('local MCP defaults read-only and requires explicit confirmation for enabled writes',async()=>{
 const {adapter}=await import('../local/mcp.mjs');
 const calls=[];const request=async(...args)=>{calls.push(args);return {ok:true};};
 const call=(h,id,method,params)=>h({jsonrpc:'2.0',id,method,params});
 const setup=async h=>{await call(h,1,'initialize',{protocolVersion:'2025-11-25'});await h({jsonrpc:'2.0',method:'notifications/initialized'});};
 const ro=adapter({request});await setup(ro);
 const list=await call(ro,2,'tools/list');assert.equal(list.result.tools.length,13);assert.ok(list.result.tools.every(t=>t.annotations.readOnlyHint===true));
 const denied=await call(ro,3,'tools/call',{name:'loop_create_job',arguments:{confirmed:true}});assert.equal(denied.result.isError,true);assert.equal(calls.length,0);
 const rw=adapter({request,writeEnabled:true});await setup(rw);
 const missing=await call(rw,4,'tools/call',{name:'loop_register_chat',arguments:{title:'A',url:'https://chatgpt.com/c/12345678'}});assert.equal(missing.result.isError,true);
 const ok=await call(rw,5,'tools/call',{name:'loop_register_chat',arguments:{confirmed:true,title:'A',url:'https://chatgpt.com/c/12345678'}});assert.equal(ok.result.isError,undefined);assert.equal(calls.length,1);
});

test('monitor respects pause, timing and manual approval',async()=>{
 const {makeMonitor}=await import('../local/monitor.mjs');
 const s=new Store(':memory:');try{
 let d=s.create(input),id=d.job.id;d=s.action(id,{revision:0,action:'start'});
 let calls=0;
 const observe=async()=>{calls++;return {observedAt:new Date().toISOString(),sha:'b'.repeat(40),verification:'observed_only'};};
 const m=makeMonitor({store:s,token:'read-only-token',observe});
 assert.equal((await m.tick()).checked,1);assert.equal((await m.tick()).checked,0);assert.equal(calls,1);
 d=s.get(id);assert.ok(d.tasks.every(t=>t.state==='pending'));d=s.action(id,{revision:d.job.revision,action:'pause'});
 assert.equal((await m.tick()).checked,0);m.stop();assert.equal((await m.tick()).skipped,true);
 }finally{s.close();}
});
test('inbox contains review and completion events',()=>{
 const s=new Store(':memory:');try{
 let d=s.create({...input,tasks:[input.tasks[0]]}),id=d.job.id;d=s.action(id,{revision:0,action:'start'});d=s.next(id,{revision:1});
 const t=d.tasks[0];d=s.task(id,t.id,{revision:2,action:'report',note:'checked'});assert.equal(s.inbox()[0].kind,'task_report');
 d=s.task(id,t.id,{revision:3,action:'approve',note:'accepted'});assert.equal(s.inbox()[0].kind,'job_completed');
 }finally{s.close();}
});

test('job creation retries are idempotent and conflicting requests rejected',()=>{
 const s=new Store(':memory:');try{
 const request={...input,requestId:'request-123'};
 const a=s.create(request),b=s.create(request);assert.equal(a.job.id,b.job.id);assert.equal(s.jobs().length,1);
 assert.throws(()=>s.create({...request,title:'Changed'}));
 }finally{s.close();}
});
test('only one ready job per repository branch',()=>{
 const s=new Store(':memory:');try{
 const a=s.create(input),b=s.create({...input,repository:'OWNER/REPO'});
 const first=s.action(a.job.id,{revision:0,action:'start'});
 assert.throws(()=>s.action(b.job.id,{revision:0,action:'start'}));
 s.action(a.job.id,{revision:first.job.revision,action:'pause'});
 assert.equal(s.action(b.job.id,{revision:0,action:'start'}).job.state,'ready');
 }finally{s.close();}
});

test('MCP registration requires stable request ID and passes it to local server',async()=>{
 const {adapter}=await import('../local/mcp.mjs');
 const calls=[];const h=adapter({writeEnabled:true,request:async(...args)=>{calls.push(args);return {ok:true};}});
 const call=(id,method,params)=>h({jsonrpc:'2.0',id,method,params});
 await call(1,'initialize',{protocolVersion:'2025-11-25'});await h({jsonrpc:'2.0',method:'notifications/initialized'});
 const defs=(await call(2,'tools/list')).result.tools;
 const schema=defs.find(x=>x.name==='loop_create_job').inputSchema;
 assert.equal(schema.properties.requestId.pattern,'^[-A-Za-z0-9_]{8,100}$');
 assert.ok(schema.required.includes('requestId'));
 const rejected=await call(3,'tools/call',{name:'loop_create_job',arguments:{...input,confirmed:true}});
 assert.equal(rejected.result.isError,true);assert.equal(calls.length,0);
 const accepted=await call(4,'tools/call',{name:'loop_create_job',arguments:{...input,confirmed:true,requestId:'request-123'}});
 assert.equal(accepted.result.isError,undefined);assert.equal(calls[0][1].requestId,'request-123');assert.equal('confirmed' in calls[0][1],false);
});

test('server enforces scoped credentials, even outside MCP adapter',async()=>{
 const {makeServer}=await import('../local/server.mjs');
 const s=new Store(':memory:'),owner='o'.repeat(48),reader='r'.repeat(48),reporter='w'.repeat(48);
 const server=makeServer({store:s,token:owner,readToken:reader,reportToken:reporter});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+server.address().port+'/api/v1/';
 const req=(token,path,body)=>fetch(base+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 try{
  assert.equal((await req(reader,'jobs')).status,200);
  assert.equal((await req(reader,'jobs',input)).status,403);
  const created=await req(reporter,'jobs',{...input,requestId:'scope-test-123'});
  assert.equal(created.status,201);const d=await created.json(),id=d.job.id;
  assert.equal((await req(reporter,'jobs/'+id+'/action',{action:'start',revision:0})).status,403);
  assert.equal((await req(owner,'jobs/'+id+'/action',{action:'start',revision:0})).status,200);
  const next=await (await req(owner,'jobs/'+id+'/next',{revision:1})).json();
  const t=next.tasks.find(x=>x.state==='active');
  assert.equal((await req(reporter,'jobs/'+id+'/tasks/'+t.id,{action:'report',revision:2,note:'Observed'})).status,200);
  assert.equal((await req(reporter,'jobs/'+id+'/tasks/'+t.id,{action:'approve',revision:3,note:'No'})).status,403);
  assert.equal((await req(owner,'jobs/'+id+'/tasks/'+t.id,{action:'approve',revision:3,note:'Reviewed'})).status,200);
 }finally{await new Promise(resolve=>server.close(resolve));s.close();}
 assert.throws(()=>makeServer({store:s,token:owner,readToken:owner}));
});

test('local advisor sends bounded data only and has no execution side effects',async()=>{
 const {makeLocalAdvisor}=await import('../local/ollama.mjs');
 const s=new Store(':memory:');try{
 const chat=s.registerChat({title:'Private',url:'https://chatgpt.com/c/12345678'});
 const d=s.create({...input,chatId:chat.id});
 const advisor=makeLocalAdvisor({model:'qwen3:4b',fetcher:async(url,options)=>{
  assert.equal(url,'http://127.0.0.1:11434/api/chat');assert.equal(options.redirect,'error');
  assert.ok(!options.body.includes(chat.url));assert.ok(!options.body.includes('Authorization'));
  return Response.json({message:{content:JSON.stringify({summary:'Open',suggestions:['Review A']})}});
 }});
 const result=await advisor.suggest(d);assert.equal(result.source,'local_model_unverified');assert.deepEqual(result.suggestions,['Review A']);
 assert.equal(s.get(d.job.id).job.revision,0);
 }finally{s.close();}
});
test('verified backup captures committed state without overwrite',async()=>{
 const {backupDatabase}=await import('../local/backup.mjs');
 const dir=mkdtempSync(join(tmpdir(),'red-loop-backup-test-'));
 const path=join(dir,'source.sqlite'),dest=join(dir,'backup.sqlite');const s=new Store(path);
 try{
 const d=s.create(input);
 backupDatabase(path,dest);
 const restored=new Store(dest);try{assert.equal(restored.get(d.job.id).tasks.length,2);}finally{restored.close();}
 assert.throws(()=>backupDatabase(path,dest));
 }finally{s.close();rmSync(dir,{recursive:true,force:true});}
});

test('pause all changes only ready jobs and preserves task states',()=>{
 const s=new Store(':memory:');try{
 const a=s.create(input),b=s.create({...input,branch:'feature/b'}),c=s.create({...input,branch:'feature/c'});
 s.action(a.job.id,{revision:0,action:'start'});s.next(a.job.id,{revision:1});
 s.action(b.job.id,{revision:0,action:'start'});s.action(c.job.id,{revision:0,action:'stop'});
 const result=s.pauseAll();assert.equal(result.paused,2);
 assert.equal(s.get(a.job.id).tasks.find(t=>t.task_key==='first').state,'active');
 assert.equal(s.get(c.job.id).job.state,'stopped');assert.equal(s.pauseAll().paused,0);
 }finally{s.close();}
});
test('setup generates three distinct credentials and refuses overwrite',async()=>{
 const {setupLocal}=await import('../local/setup.mjs');
 const {readFileSync,statSync}=await import('node:fs');
 const dir=mkdtempSync(join(tmpdir(),'red-loop-config-'));
 try{
 const file=join(dir,'local.env');setupLocal(file);
 const text=readFileSync(file,'utf8'),tokens=[...text.matchAll(/^RED_LOOP_(?:LOCAL|READ|REPORT)_TOKEN=([0-9a-f]{64})$/gm)].map(m=>m[1]);
 assert.equal(tokens.length,3);assert.equal(new Set(tokens).size,3);
 if(process.platform!=='win32')assert.equal(statSync(file).mode&0o777,0o600);
 assert.throws(()=>setupLocal(file));assert.equal(readFileSync(file,'utf8'),text);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('MCP chat requests are durable and idempotent, with owner-only manual acknowledgment',async()=>{
 const {initHandoffs,handoffs}=await import('../local/chat-handoff.mjs');
 const s=new Store(':memory:');try{
 initHandoffs(s.db);const h=handoffs(s);
 const args={confirmed:true,kind:'new',title:'Project',message:'Start work',requestId:'chat-request-123'};
 const a=h.create(args);assert.equal(a.state,'pending');assert.equal(a.target_url,'https://chatgpt.com/');
 assert.equal(h.create(args).id,a.id);assert.throws(()=>h.create({...args,message:'Changed'}));
 const sent=h.action(a.id,{action:'acknowledge',confirmed:true,revision:0,url:'https://chatgpt.com/c/12345678'});
 assert.equal(sent.state,'user_reported_sent');assert.ok(sent.chat_id);
 const c=h.create({confirmed:true,kind:'continue',title:'Continue',chatId:sent.chat_id,requestId:'chat-request-456'});
 assert.match(c.message,/Weiter/);assert.equal(c.target_url,'https://chatgpt.com/c/12345678');
 assert.throws(()=>h.action(c.id,{action:'cancel',confirmed:true,revision:99}));
 }finally{s.close();}
});
test('reporter can queue chat handoff but cannot acknowledge delivery',async()=>{
 const s=new Store(':memory:'),owner='o'.repeat(48),reporter='r'.repeat(48),server=makeServer({store:s,token:owner,reportToken:reporter});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/api/v1/';
 const req=(token,path,body)=>fetch(base+path,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)});
 try{
 const response=await req(reporter,'chat-actions',{confirmed:true,kind:'new',title:'Chat',message:'Hello',requestId:'chat-request-789'});assert.equal(response.status,201);
 const a=await response.json();assert.equal((await req(reporter,'chat-actions/'+a.id,{confirmed:true,revision:0,action:'acknowledge',url:'https://chatgpt.com/c/12345678'})).status,403);
 assert.equal((await req(owner,'chat-actions/'+a.id,{confirmed:true,revision:0,action:'acknowledge',url:'https://chatgpt.com/c/12345678'})).status,200);
 }finally{await new Promise(r=>server.close(r));s.close();}
});

test('direct local chat creates, sends, continues with history and deduplicates',async()=>{
 const {makeChatSessions}=await import('../local/chat-sessions.mjs');
 const s=new Store(':memory:');try{
 const calls=[];const c=makeChatSessions(s,{model:'test-local',reply:async(messages)=>{calls.push(messages);return 'Answer '+calls.length;}});
 const chat=c.create({confirmed:true,title:'Test chat',requestId:'local-create-123'});
 const first=await c.send(chat.id,{confirmed:true,requestId:'local-send-123',message:'Hello'});
 assert.equal(first.turn.answer,'Answer 1');assert.equal(first.turn.state,'completed');
 assert.equal((await c.send(chat.id,{confirmed:true,requestId:'local-send-123',message:'Hello'})).turn.id,first.turn.id);
 const second=await c.send(chat.id,{confirmed:true,requestId:'local-send-456',message:'Weiter'});
 assert.equal(second.turn.state,'completed');assert.equal(calls.length,2);
 assert.deepEqual(calls[1],[{role:'user',content:'Hello'},{role:'assistant',content:'Answer 1'},{role:'user',content:'Weiter'}]);
 c.action(chat.id,{confirmed:true,action:'pause'});
 await assert.rejects(c.send(chat.id,{confirmed:true,requestId:'local-send-789',message:'New'}));
 }finally{s.close();}
});
test('local pause interrupts an in-flight reply and rejects late success',async()=>{
 const {makeChatSessions}=await import('../local/chat-sessions.mjs');
 const s=new Store(':memory:');try{
 let finish;const c=makeChatSessions(s,{model:'test-local',reply:()=>new Promise(r=>{finish=r;})});
 const chat=c.create({confirmed:true,title:'Pause test',requestId:'local-create-456'});
 const pending=c.send(chat.id,{confirmed:true,requestId:'local-send-999',message:'Hello'});
 c.action(chat.id,{confirmed:true,action:'pause'});finish('late answer');
 const result=await pending;assert.equal(result.turn.state,'interrupted');assert.equal(result.turn.answer,null);
 }finally{s.close();}
});
test('local provider defaults off and only contacts fixed loopback endpoint',async()=>{
 const {makeChatSessions,makeChatProvider}=await import('../local/chat-sessions.mjs');
 const s=new Store(':memory:');try{
 assert.throws(()=>makeChatSessions(s).create({confirmed:true,title:'No provider',requestId:'local-create-789'}));
 const p=makeChatProvider({model:'qwen3:4b',fetcher:async(url,options)=>{assert.equal(url,'http://127.0.0.1:11434/api/chat');assert.equal(options.redirect,'error');return Response.json({message:{content:'Hello'}});}});
 assert.equal(await p.reply([{role:'user',content:'Hi'}],AbortSignal.timeout(1000)),'Hello');
 }finally{s.close();}
});

test('stdio MCP child process controls local chats through real authenticated HTTP', {timeout:20000}, async()=>{
 const {spawn}=await import('node:child_process');
 const {createInterface}=await import('node:readline');
 const {fileURLToPath}=await import('node:url');
 const {once}=await import('node:events');
 const store=new Store(':memory:'),reporter='r'.repeat(64),owner='o'.repeat(64);
 const server=makeServer({store,token:owner,reportToken:reporter,chatProvider:{model:'test-local',reply:async messages=>'Reply: '+messages.at(-1).content}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const child=spawn(process.execPath,[fileURLToPath(new URL('../local/mcp.mjs',import.meta.url))],{env:{...process.env,RED_LOOP_LOCAL_PORT:String(server.address().port),RED_LOOP_MCP_WRITE:'1',RED_LOOP_REPORT_TOKEN:reporter},stdio:['pipe','pipe','pipe']});
 const closed=once(child,'close');
 const lines=createInterface({input:child.stdout});
 let number=0;
 async function rpc(method,params){
  const id=++number;
  const reply=once(lines,'line',{signal:AbortSignal.timeout(5000)});
  child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n');
  const [line]=await reply;const result=JSON.parse(line);
  assert.equal(result.id,id);assert.equal(result.error,undefined);return result.result;
 }
 async function call(name,args={}){
  const value=await rpc('tools/call',{name,arguments:args});assert.notEqual(value.isError,true);return JSON.parse(value.content[0].text);
 }
 try{
  await rpc('initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'red-loop-regression',version:'1.0.0'}});
  child.stdin.write(JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'})+'\n');
  const listed=await rpc('tools/list');assert.ok(listed.tools.some(t=>t.name==='loop_send_local_message'));
  const chat=await call('loop_create_local_chat',{confirmed:true,title:'MCP integration',requestId:'mcp-create-123'});
  const sent=await call('loop_send_local_message',{confirmed:true,chatId:chat.id,requestId:'mcp-send-123',message:'Hello'});assert.equal(sent.turn.answer,'Reply: Hello');
  const next=await call('loop_continue_local_chat',{confirmed:true,chatId:chat.id,requestId:'mcp-continue-123'});assert.equal(next.turn.state,'completed');
  const detail=await call('loop_get_local_chat',{chatId:chat.id});assert.equal(detail.turns.length,2);
  await call('loop_control_local_chat',{confirmed:true,chatId:chat.id,action:'pause'});
  assert.equal((await call('loop_get_local_chat',{chatId:chat.id})).state,'paused');
  const handoff=await call('loop_prepare_new_chat',{confirmed:true,title:'External',message:'Hello',requestId:'mcp-handoff-123'});assert.equal(handoff.state,'pending');
 }finally{child.kill();await closed;lines.close();await new Promise(r=>server.close(r));store.close();}
});

test('ChatGPT plan SSE only accepts completed responses and preserves quota failure',async()=>{
 const {readResponsesStream,makePlanProvider}=await import('../local/chatgpt-plan-provider.mjs');
 const sse=events=>new Response(events.map(e=>'data: '+JSON.stringify(e)+'\r\n\r\n').join('')).body;
 const complete=[{type:'response.output_text.delta',delta:'Hello '},{type:'response.output_text.delta',delta:'world'},{type:'response.completed'}];
 assert.equal(await readResponsesStream(sse(complete)),'Hello world');
 await assert.rejects(readResponsesStream(sse(complete.slice(0,2))));
 await assert.rejects(readResponsesStream(sse([{type:'response.failed',response:{error:{code:'subscription_sharing_usage_limit_exceeded'}}}])),e=>e.status===429);
 const provider=makePlanProvider({model:'test-model',access:{identity:()=> 'a'.repeat(64),token:async()=> 'test-token'},fetcher:async(url,opts)=>{
  assert.equal(url,'https://api.openai.com/v1/responses');assert.equal(opts.redirect,'error');
  assert.equal(opts.headers.Authorization,'Bearer test-token');
  const body=JSON.parse(opts.body);assert.deepEqual(body,{model:'test-model',input:[{role:'user',content:'Hi'}],store:false,stream:true});
  return new Response(complete.map(e=>'data: '+JSON.stringify(e)+'\n\n').join(''));
 }});
 assert.equal(await provider.reply([{role:'user',content:'Hi'}],AbortSignal.timeout(1000)),'Hello world');
});
test('plan sessions bind to their original provider and account, and stop on quota failure',async()=>{
 const {makeChatSessions}=await import('../local/chat-sessions.mjs');
 const {LoopError}=await import('../local/store.mjs');
 const s=new Store(':memory:');try{
 const provider={kind:'chatgpt_plan',identity:'a'.repeat(64),model:'same-model',reply:async()=>{throw new LoopError(429,'limit');}};
 let c=makeChatSessions(s,provider);
 const chat=c.create({confirmed:true,title:'Plan chat',requestId:'plan-chat-123'});
 assert.equal(chat.provider,'chatgpt_plan');assert.equal('provider_key' in chat,false);
 const turn=await c.send(chat.id,{confirmed:true,requestId:'plan-turn-123',message:'Hello'});
 assert.equal(turn.turn.failure_code,'usage_limit');assert.equal(c.get(chat.id).state,'paused');
 c.action(chat.id,{confirmed:true,action:'resume'});
 c=makeChatSessions(s,{...provider,identity:'b'.repeat(64)});
 await assert.rejects(c.send(chat.id,{confirmed:true,requestId:'plan-turn-456',message:'Hello'}));
 c=makeChatSessions(s,{kind:'ollama_local',model:'same-model',reply:async()=> 'wrong'});
 await assert.rejects(c.send(chat.id,{confirmed:true,requestId:'plan-turn-789',message:'Hello'}));
 }finally{s.close();}
});
test('official plan OAuth generates PKCE, validates state and verifies signed identity',async()=>{
 const {authorizeAttempt,parseCallback,verifyIdentity}=await import('../local/chatgpt-plan-auth.mjs');
 const {generateKeyPairSync,sign,createHash}=await import('node:crypto');
 const a=authorizeAttempt({hostId:'urn:uuid:test',redirectUri:'http://127.0.0.1:1455/auth/callback'});
 const auth=new URL(a.url);assert.equal(auth.origin,'https://auth.openai.com');assert.equal(auth.searchParams.get('code_challenge'),createHash('sha256').update(a.verifier).digest('base64url'));
 assert.equal(auth.searchParams.get('client_id'),'dynamic_agent_client');
 const callback=new URL(a.redirectUri);callback.searchParams.set('state',a.state);callback.searchParams.set('code','test-code');callback.searchParams.set('client_id','oaiapp_test');
 assert.equal(parseCallback(callback,a).clientId,'oaiapp_test');callback.searchParams.set('state','wrong');assert.throws(()=>parseCallback(callback,a));
 const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
 const jwk={...publicKey.export({format:'jwk'}),kid:'test',alg:'RS256',use:'sig'};
 const encode=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
 const timestamp=Math.floor(Date.now()/1000);
 const payload={iss:'https://auth.openai.com',aud:'oaiapp_test',sub:'account',iat:timestamp,exp:timestamp+120,nonce:a.nonce};
 const unsigned=encode({alg:'RS256',kid:'test'})+'.'+encode(payload);
 const jwt=unsigned+'.'+sign('RSA-SHA256',Buffer.from(unsigned),privateKey).toString('base64url');
 assert.equal(verifyIdentity(jwt,[jwk],'oaiapp_test',a.nonce).subject,'account');
 assert.throws(()=>verifyIdentity(jwt,[jwk],'oaiapp_other',a.nonce));
 assert.throws(()=>verifyIdentity(jwt,[jwk],'oaiapp_test','wrong'));
 assert.throws(()=>verifyIdentity(jwt,[jwk],'oaiapp_test',a.nonce,()=>Date.now()+200000));
});

test('mini-PC health probe uses a scoped reader and real loopback endpoint',async()=>{
 const {checkHost}=await import('../local/deploy/health.mjs');
 const s=new Store(':memory:');
 const owner='o'.repeat(40),reader='r'.repeat(40);
 const server=makeServer({store:s,token:owner,readToken:reader});
 try{
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
  const port=server.address().port;
  const status=await checkHost({port,token:reader});
  assert.equal(status.reachable,true);
  assert.equal(status.role,'reader');
  assert.equal(status.modelConfigured,false);
  assert.equal(JSON.stringify(status).includes(reader),false);
  await assert.rejects(checkHost({port,token:owner}),/scope/);
  await assert.rejects(checkHost({port,token:'x'.repeat(40)}),/401/);
  await assert.rejects(checkHost({port:0,token:reader}),/port/);
 }finally{await new Promise(ok=>server.close(ok));s.close();}
});

test('mini-PC migration restores a verified snapshot into a fresh private directory only',async()=>{
 const {backupDatabase}=await import('../local/backup.mjs');
 const {restoreSnapshot}=await import('../local/deploy/restore.mjs');
 const {mkdirSync,writeFileSync,existsSync}=await import('node:fs');
 const dir=mkdtempSync(join(tmpdir(),'red-loop-migrate-'));
 const original=join(dir,'source.sqlite'),snapshot=join(dir,'snapshot.sqlite');
 const dest=join(dir,'private'),target=join(dest,'loop.sqlite');
 let s;
 try{
  mkdirSync(dest,{mode:0o700});
  s=new Store(original);const job=s.create(input).job;s.close();s=null;
  backupDatabase(original,snapshot);
  writeFileSync(target+'-wal','stale');
  assert.throws(()=>restoreSnapshot(snapshot,target),/sidecar/);
  assert.equal(existsSync(target),false);
  rmSync(target+'-wal');
  restoreSnapshot(snapshot,target);
  assert.throws(()=>restoreSnapshot(snapshot,target),/exists/);
  s=new Store(target);assert.equal(s.get(job.id).job.title,job.title);s.close();s=null;
  const invalid=join(dir,'bad.sqlite');writeFileSync(invalid,'not a database');
  const fresh=join(dest,'fresh.sqlite');
  assert.throws(()=>restoreSnapshot(invalid,fresh));assert.equal(existsSync(fresh),false);
 }finally{s?.close();rmSync(dir,{recursive:true,force:true});}
});

test('mini-PC scheduled backups are verified, bounded and never overwritten or deleted',async()=>{
 const {scheduledBackup}=await import('../local/deploy/scheduled-backup.mjs');
 const {mkdirSync,readdirSync,existsSync}=await import('node:fs');
 const dir=mkdtempSync(join(tmpdir(),'red-loop-scheduled-'));
 const source=join(dir,'loop.sqlite'),directory=join(dir,'backups');
 let s;
 try{
  mkdirSync(directory,{mode:0o700});
  s=new Store(source);const job=s.create(input).job;
  const opts={source,directory,maximum:2,now:new Date('2026-01-01T00:00:00Z')};
  const first=scheduledBackup(opts);assert.equal(existsSync(first),true);
  assert.throws(()=>scheduledBackup(opts),/exist/i);
  const second=scheduledBackup({...opts,now:new Date('2026-01-02T00:00:00Z')});
  assert.throws(()=>scheduledBackup({...opts,now:new Date('2026-01-03T00:00:00Z')}),/limit/);
  assert.equal(readdirSync(directory).length,2);
  const restored=new Store(second);try{assert.equal(restored.get(job.id).job.title,job.title);}finally{restored.close();}
 }finally{s?.close();rmSync(dir,{recursive:true,force:true});}
});
