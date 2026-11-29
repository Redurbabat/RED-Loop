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
test('GitHub evidence is pinned to exact SHA and never approves',async()=>{
 const sha='a'.repeat(40),urls=[];
 const fetcher=async(url,opts)=>{urls.push(url);assert.equal(opts.redirect,'error');return Response.json(url.includes('/branches/')?{commit:{sha}}:url.includes('check-runs')?{total_count:1,check_runs:[{name:'CI',status:'completed',conclusion:'success'}]}:{state:'success',total_count:0,statuses:[]});};
 const s=new Store(':memory:');try{
 const d=s.create(input);const evidence=await observeGithub(d.job,{fetcher});
 assert.equal(evidence.sha,sha);assert.equal(evidence.verification,'observed_only');assert.ok(urls.slice(1).every(u=>u.includes(sha)));
 const updated=s.saveGithub(d.job.id,0,evidence);assert.equal(updated.tasks.every(t=>t.state==='pending'),true);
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
