import {jobActions, statusLabel} from './mobile-model.mjs';
const $=id=>document.getElementById(id);
let token='',role=null,generation=0,busy=false,timer=null;
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);return n;};
async function api(path,body){
 const id=generation;
 const response=await fetch('/api/v1/'+path,{method:body===undefined?'GET':'POST',cache:'no-store',headers:{Authorization:'Bearer '+token,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 if(id!==generation)throw new Error('Verbindung geändert.');
 const data=await response.json();if(!response.ok)throw new Error(data.error??'Anfrage fehlgeschlagen.');return data;
}
function disconnect(){generation++;token='';role=null;clearInterval(timer);timer=null;$('token').value='';$('workspace').hidden=true;$('login').hidden=false;$('owner-controls').hidden=true;for(const id of ['metrics','jobs','agents'])$(id).replaceChildren();$('observed').textContent='';$('status').textContent='Nicht verbunden.';}
async function operation(fn){
 if(busy)return;busy=true;const id=generation;
 const buttons=Array.from(document.querySelectorAll('button:not(#disconnect)'));buttons.forEach(b=>b.disabled=true);
 try{await fn();}catch(e){if(id===generation)$('status').textContent=e.message+' – bitte aktualisieren.';}
 finally{busy=false;buttons.forEach(b=>b.disabled=false);}
}
function metric(label,value){const a=el('article');a.append(el('small',label),el('strong',value));return a;}
function renderJobs(jobs){
 $('jobs').replaceChildren(...jobs.map(j=>{
 const a=el('article');a.append(el('h3',j.title),el('p',statusLabel(j.state)+' · '+j.done+'/'+j.total+' freigegeben'));
 const p=el('progress');p.max=Math.max(1,j.total);p.value=j.done;p.setAttribute('aria-label','Freigegebene Aufgaben');a.append(p);
 const actions=el('div');actions.className='actions';
 for(const action of jobActions(role,j.state)){
 const b=el('button',({start:'Starten',pause:'Pausieren',stop:'Stoppen'})[action]);b.type='button';if(action==='stop')b.className='danger';
 b.onclick=()=>operation(async()=>{if(!confirm(j.title+': '+b.textContent+'?'))return;const {job}=await api('jobs/'+j.id);await api('jobs/'+j.id+'/action',{action,revision:job.revision});await refresh();});actions.append(b);
 }
 if(role==='owner'){const b=el('button','Aufgaben ansehen');b.type='button';b.onclick=()=>operation(async()=>{const d=await api('jobs/'+j.id);const detail=el('div');for(const t of d.tasks)detail.append(el('p',statusLabel(t.state)+' · '+t.title));a.querySelector('.details')?.remove();detail.className='details';a.append(detail);});actions.append(b);}
 a.append(actions);return a;
 }));
 if(!jobs.length)$('jobs').append(el('p','Noch keine Aufträge.'));
}
async function refresh(){
 let projects,counts,agents,host;
 if(role==='reader'){
 const d=await api('mobile-summary');projects=d.projects;counts=d.runs;agents=d.agents;host=d.host.state;
 }else if(role==='owner'){
 const [j,a,s]=await Promise.all([api('jobs'),api('agents'),api('status')]);projects=j.jobs;counts=Object.fromEntries((s.automation?.queue??[]).map(x=>[x.state,x.count]));agents={};for(const agent of a.agents)agents[agent.state]=(agents[agent.state]??0)+1;host=s.hostHealth?.state??'unknown';
 }else throw new Error('Nur Leser und Owner unterstützt.');
 $('metrics').replaceChildren(metric('Projekte',projects.length),metric('Agenten',Object.values(agents).reduce((a,b)=>a+b,0)),metric('Aktive Ausführungen',counts.running??0),metric('REDHome',statusLabel(host)));
 renderJobs(projects);$('agents').replaceChildren(...Object.entries(agents).map(([k,v])=>metric(statusLabel(k),v)));
 $('observed').textContent='Abgerufen: '+new Date().toLocaleTimeString();$('status').textContent=role==='owner'?'Verbunden · Steuerung':'Verbunden · Nur lesen';
}
$('connect').onclick=()=>operation(async()=>{generation++;token=$('token').value.trim();$('token').value='';if(!token)throw new Error('Token eingeben.');const s=await api('status');role=s.role;if(!['owner','reader'].includes(role)){disconnect();throw new Error('Separates Owner- oder Lesetoken erforderlich.');}await refresh();$('login').hidden=true;$('workspace').hidden=false;$('owner-controls').hidden=role!=='owner';clearInterval(timer);timer=setInterval(()=>{if(!document.hidden&&!busy)operation(refresh);},15000);});
$('refresh').onclick=()=>operation(refresh);$('disconnect').onclick=disconnect;
$('pause-all').onclick=()=>operation(async()=>{if(!confirm('Alle RED Loop Aufträge pausieren?'))return;await api('jobs/pause-all',{confirmed:true});await refresh();});
window.addEventListener('pagehide',disconnect);