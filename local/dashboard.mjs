const $=id=>document.getElementById(id);
let token='',selected=null,epoch=0;
const el=(tag,text)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node;};
function button(text,fn){const b=el('button',text);b.type='button';b.onclick=()=>run(fn);return b;}
async function api(path,body){
 const current=epoch;
 const r=await fetch('/api/v1/'+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const data=await r.json();if(current!==epoch)throw Error('Verbindung geändert.');if(!r.ok)throw Error(data.error??'Fehler');return data;
}
async function run(fn){try{await fn();$('status').textContent='Bereit.';}catch(e){$('status').textContent=e.message;}}
async function refresh(){
 const [{chats},{jobs}]=await Promise.all([api('chats'),api('jobs')]);
 $('chats').replaceChildren(new Option('Kein Chat',''),...chats.map(c=>new Option(c.title,c.id)));
 $('jobs').replaceChildren(...jobs.map(j=>{const a=el('article');a.append(el('h3',j.title),el('p',j.state+' · '+j.done+'/'+j.total),button('Öffnen',()=>detail(j.id)));return a;}));
}
async function detail(id){
 selected=id;const d=await api('jobs/'+id);if(selected===id)render(d);
}
function render(d){
 const {job,tasks,chat}=d,root=$('detail');root.replaceChildren(el('h2',job.title),el('p',job.state+' · '+job.repository+' @ '+job.branch),el('p',job.goal));
 if(chat){const a=el('a','Chat im Browser öffnen');a.href=chat.url;a.target='_blank';a.rel='noopener noreferrer';root.append(a);}
 const mutate=async(path,body)=>{const result=await api('jobs/'+job.id+'/'+path,{...body,revision:job.revision});if(selected===job.id)render(result);await refresh();};
 if(!['completed','stopped'].includes(job.state)){
   for(const action of [...(job.state==='paused'?['start']:job.state==='ready'?['pause']:[]),'stop'])root.append(button(({start:'Starten',pause:'Pausieren',stop:'Stoppen'})[action],()=>mutate('action',{action})));
   if(job.state==='ready'&&!tasks.some(t=>['active','review','blocked'].includes(t.state)))root.append(button('Nächste Aufgabe vorbereiten',()=>mutate('next',{})));
 }
 root.append(button('GitHub prüfen',()=>mutate('github',{})));
 if(d.prompt){root.append(el('h3','Vorbereitete Nachricht – manuell senden'),el('pre',d.prompt));root.append(button('Kopieren',()=>navigator.clipboard.writeText(d.prompt)));}
 if(job.github)root.append(el('h3','GitHub-Nachweis (keine Aufgabenfreigabe)'),el('pre',JSON.stringify(job.github,null,2)));
 for(const t of tasks){
  const card=el('article');card.append(el('h3',t.title),el('p',t.state+' · '+t.acceptance));
  if(t.report)card.append(el('p','Bericht: '+t.report));if(t.approval)card.append(el('p','Freigabe: '+t.approval));
  if(!['completed','stopped'].includes(job.state)){
   const options={active:['report','block','reopen'],review:['approve','block','reopen'],blocked:['reopen']}[t.state]??[];
   const input=el('textarea');input.setAttribute('aria-label','Nachweis oder Begründung');input.maxLength=4000;
   if(options.length)card.append(input);
   for(const action of options.filter(a=>a!=='report'||job.state==='ready'))card.append(button(({report:'Bericht speichern',block:'Blocker melden',reopen:'Neu öffnen',approve:'Manuell freigeben'})[action],()=>mutate('tasks/'+t.id,{action,note:input.value})));
  }
  root.append(card);
 }
}
$('connect').onclick=()=>run(async()=>{epoch++;token=$('token').value;$('token').value='';await api('status');$('workspace').hidden=false;await refresh();});
$('disconnect').onclick=()=>{epoch++;token='';selected=null;$('workspace').hidden=true;$('jobs').replaceChildren();$('detail').replaceChildren();$('chats').replaceChildren();$('chat').reset();$('job').reset();$('status').textContent='Getrennt.';};
$('refresh').onclick=()=>run(async()=>{await refresh();if(selected)await detail(selected);});
$('chat').onsubmit=e=>{e.preventDefault();run(async()=>{await api('chats',Object.fromEntries(new FormData(e.target)));e.target.reset();await refresh();});};
$('job').onsubmit=e=>{e.preventDefault();run(async()=>{const d=Object.fromEntries(new FormData(e.target));d.chatId=d.chatId||null;d.pr=d.pr?Number(d.pr):null;d.tasks=d.tasks.split('\n').filter(s=>s.trim()).map(line=>{const pos=line.indexOf('|');if(pos<0)throw Error('Jede Aufgabe benötigt ein Abnahmekriterium nach |.');return {title:line.slice(0,pos).trim(),acceptance:line.slice(pos+1).trim()};});const r=await api('jobs',d);e.target.reset();await refresh();await detail(r.job.id);});};
