import {mountManager} from './manager-ui.mjs';
import {mountAlwaysOn} from './always-on-ui.mjs';
const $=id=>document.getElementById(id);
let advisorEnabled=false;
let token='',selected=null,epoch=0,inboxSeen=null,notificationOptIn=false,refreshTimer=null,knownJobs=[],jobRequest=null,creating=false;
const el=(tag,text)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node;};
function button(text,fn){const b=el('button',text);b.type='button';b.onclick=()=>run(fn);return b;}
async function api(path,body){
 const current=epoch;
 const r=await fetch('/api/v1/'+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const data=await r.json();if(current!==epoch)throw Error('Verbindung geändert.');if(!r.ok)throw Error(data.error??'Fehler');return data;
}
async function run(fn){try{await fn();$('status').textContent='Bereit.';}catch(e){$('status').textContent=e.message;}}
const wakeUI=mountAlwaysOn({api,run,button,el});
const managerUI=mountManager({api,run,el,onChanged:async()=>{await refresh();await wakeUI.refresh();}});
function renderHostHealth(health){
 const states={unknown:'Nicht beobachtet',stale:'Watchdog-Signal veraltet',critical:'Kritisch',warning:'Warnung',healthy:'Beobachtete Prüfungen in Ordnung'};
 const labels={watchdog_not_observed:'Unabhängiger Watchdog noch nicht verbunden.',watchdog_stale:'Keine frische Watchdog-Beobachtung.',watchdog_clock_invalid:'Zeitstempel ungültig.',sqlite_integrity_failed:'SQLite-Integritätsprüfung fehlgeschlagen.',memory_not_observed:'Arbeitsspeicher nicht beobachtet.',disk_not_observed:'Speicherplatz nicht beobachtet.',low_memory:'Wenig freier Arbeitsspeicher.',low_disk:'Wenig freier Speicherplatz.'};
 const report=health?.latest;
 $('host-health-status').textContent=states[health?.state]??states.unknown;
 $('host-health-status').dataset.state=health?.state??'unknown';
 const bytes=v=>typeof v==='number'?(v/1024**3).toFixed(1)+' GiB':'Unbekannt';
 const card=(name,value)=>{const c=el('article');c.append(el('small',name),el('strong',value));return c;};
 $('host-health-metrics').replaceChildren(card('Arbeitsspeicher frei',report?.memory?bytes(report.memory.availableBytes)+' / '+bytes(report.memory.totalBytes):'Unbekannt'),card('Speicherplatz frei',report?.storage?bytes(report.storage.availableBytes)+' / '+bytes(report.storage.totalBytes):'Unbekannt'),card('Logische CPUs',String(report?.cpuCount??'Unbekannt')),card('Systemlaufzeit',report?.uptimeSeconds==null?'Unbekannt':Math.floor(report.uptimeSeconds/3600)+' h'));
 $('host-health-alerts').textContent=(health?.alerts??['watchdog_not_observed']).map(code=>labels[code]??code).join(' · ');
 $('host-health-recovery').textContent=report?'Letzte Prüfung: '+(report.recovery.expired??'–')+' abgelaufene Agenten-Leases · '+(report.recovery.managersExpired??'–')+' Manager-Ausführungen · '+(report.recovery.reservationsExpired??'–')+' Modellreservierungen':'';
 $('host-health-observed').textContent=report?'Beobachtet: '+new Date(report.observedAt).toLocaleString()+' · Netzwerk und Backup nicht unabhängig geprüft.':'Watchdog separat starten. Ein erreichbarer Server allein bestätigt keine Host-Gesundheit.';
}
async function refreshInbox(){
 const [{events},status,{actions}]=await Promise.all([api('events'),api('status'),api('chat-actions')]);
 $('chat-actions').replaceChildren(...actions.map(a=>{
  const card=el('article');card.append(el('h3',a.title),el('p',a.kind+' · '+a.state),el('pre',a.message));
  if(a.state==='pending'){
   const link=el('a','ChatGPT öffnen');link.href=a.target_url;link.target='_blank';link.rel='noopener noreferrer';
   card.append(link,button('Nachricht kopieren',()=>navigator.clipboard.writeText(a.message)));
   let field;
   if(a.kind==='new'){field=el('input');field.type='url';field.placeholder='Link des neu erstellten Chats';field.setAttribute('aria-label','Neuer Chat-Link');card.append(field);}
   card.append(button('Manuell gesendet bestätigen',async()=>{if(!confirm('Hast du die Nachricht selbst gesendet?'))return;await api('chat-actions/'+a.id,{action:'acknowledge',confirmed:true,revision:a.revision,...(field?{url:field.value}:{})});await refresh();await refreshInbox();}),button('Anfrage verwerfen',async()=>{await api('chat-actions/'+a.id,{action:'cancel',confirmed:true,revision:a.revision});await refreshInbox();}));
  }return card;
 }));
 renderHostHealth(status.hostHealth);
 managerUI.observe(status);
 advisorEnabled=status.localAdvisor?.enabled===true;
 const m=status.monitor;
 $('monitor').textContent=m.enabled?'GitHub-Monitor: alle '+m.intervalSeconds+' Sekunden · '+(m.dueJobs??'–')+' fällig · '+(m.retryingJobs??0)+' in Wartezeit'+(m.backoffUntil?' · Anbieterpause bis '+new Date(m.backoffUntil).toLocaleString():'')+(m.lastError?' · Fehlercode '+m.lastError.code:''):'GitHub-Monitor deaktiviert.';
 const labels={task_block:'Rückfrage / Blocker',task_report:'Prüfung erforderlich',job_completed:'Auftrag abgeschlossen'};
 $('inbox').replaceChildren(...events.slice(0,10).map(e=>{const n=el('article');n.append(el('strong',labels[e.kind]??e.kind),el('p',e.job_title+' · '+e.detail),el('small',e.created),button('Auftrag öffnen',()=>detail(e.job_id)));return n;}));
 const newest=events[0]?.id??0;
 if(inboxSeen!==null&&notificationOptIn&&globalThis.Notification?.permission==='granted'){
   for(const e of events.filter(e=>e.id>inboxSeen).slice(0,3))try{new Notification('RED LOOP – '+(labels[e.kind]??e.kind),{body:'Ein Auftrag benötigt Aufmerksamkeit.'});}catch{}
 }
 inboxSeen=Math.max(inboxSeen??0,newest);
 await wakeUI.refresh();
}
async function refresh(){
 const [{chats},{jobs}]=await Promise.all([api('chats'),api('jobs')]);
 const choice=$('chats').value;
 $('chats').replaceChildren(new Option('Kein Chat',''),...chats.map(c=>new Option(c.title,c.id)));
 if(chats.some(c=>c.id===choice))$('chats').value=choice;
 $('chat-list').replaceChildren(...chats.map(c=>{const a=el('a',c.title);a.href=c.url;a.target='_blank';a.rel='noopener noreferrer';const row=el('p');row.append(a);return row;}));
 knownJobs=jobs;
 $('summary').textContent=jobs.length+' Aufträge · '+jobs.filter(j=>j.state==='ready').length+' bereit · '+jobs.reduce((n,j)=>n+j.done,0)+' von '+jobs.reduce((n,j)=>n+j.total,0)+' Aufgaben freigegeben';
 renderJobs();
}
function renderJobs(){
 const filter=$('job-filter').value.trim().toLowerCase();
 $('jobs').replaceChildren(...knownJobs.filter(j=>(j.title+' '+j.repository+' '+j.state).toLowerCase().includes(filter)).map(j=>{const a=el('article');a.append(el('h3',j.title),el('p',j.state+' · '+j.done+'/'+j.total));const bar=el('progress');bar.max=j.total;bar.value=j.done;bar.setAttribute('aria-label','Freigegebene Aufgaben');a.append(bar,button('Öffnen',()=>detail(j.id)));return a;}));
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
 if(advisorEnabled)root.append(button('Lokale KI: offene Aufgaben analysieren',async()=>{
  if(!confirm('Auftragsziel und bis zu 30 offene Aufgabentitel an dein lokales Ollama-Modell übergeben? Keine Aktion wird ausgeführt.'))return;
  const suggestion=await api('jobs/'+job.id+'/suggest',{confirmed:true,revision:job.revision});
  if(selected!==job.id)return;
  const card=el('article');card.append(el('h3','Lokaler KI-Vorschlag (nicht geprüft)'),el('p',suggestion.summary));
  for(const item of suggestion.suggestions)card.append(el('p',item));
  if(suggestion.truncated)card.append(el('small','Nur die ersten 30 offenen Aufgaben wurden betrachtet.'));
  root.append(card);
 }));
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
$('connect').onclick=()=>run(async()=>{const nextToken=$('token').value;if(token)$('disconnect').onclick();epoch++;token=nextToken;$('token').value='';const status=await api('status');if(status.role!=='owner')throw Error('Für das Dashboard ist der Owner-Token erforderlich.');$('workspace').hidden=false;await refresh();await refreshInbox();clearInterval(refreshTimer);refreshTimer=setInterval(()=>{if(token)refreshInbox().catch(()=>{});},30000);});
$('disconnect').onclick=()=>{managerUI.reset();wakeUI.reset();renderHostHealth(null);epoch++;token='';selected=null;clearInterval(refreshTimer);refreshTimer=null;inboxSeen=null;notificationOptIn=false;$('chat-actions').replaceChildren();$('inbox').replaceChildren();$('monitor').textContent='';$('workspace').hidden=true;knownJobs=[];jobRequest=null;$('summary').textContent='';$('chat-list').replaceChildren();$('jobs').replaceChildren();$('detail').replaceChildren();$('chats').replaceChildren();$('chat').reset();$('job').reset();$('status').textContent='Getrennt.';};
$('notifications').onclick=()=>run(async()=>{if(!globalThis.Notification)throw Error('Browser-Hinweise sind hier nicht verfügbar.');notificationOptIn=(await Notification.requestPermission())==='granted';if(!notificationOptIn)throw Error('Browser-Hinweise wurden nicht erlaubt.');});
$('refresh').onclick=()=>run(async()=>{await refresh();await refreshInbox();if(selected)await detail(selected);});
$('chat').onsubmit=e=>{e.preventDefault();run(async()=>{await api('chats',Object.fromEntries(new FormData(e.target)));e.target.reset();await refresh();});};
$('pause-all').onclick=()=>run(async()=>{if(!confirm('Alle bereitstehenden Aufträge pausieren? Externe Chats und Programme werden dadurch nicht gestoppt.'))return;await api('jobs/pause-all',{confirmed:true});await refresh();if(selected)await detail(selected);});
$('job-filter').oninput=renderJobs;
$('job').onsubmit=e=>{e.preventDefault();if(creating)return;creating=true;run(async()=>{const d=Object.fromEntries(new FormData(e.target));d.chatId=d.chatId||null;d.pr=d.pr?Number(d.pr):null;d.tasks=d.tasks.split('\n').filter(s=>s.trim()).map(line=>{const pos=line.indexOf('|');if(pos<0)throw Error('Jede Aufgabe benötigt ein Abnahmekriterium nach |.');return {title:line.slice(0,pos).trim(),acceptance:line.slice(pos+1).trim()};});const payload=JSON.stringify(d);if(!jobRequest||jobRequest.payload!==payload)jobRequest={payload,id:crypto.randomUUID()};d.requestId=jobRequest.id;const r=await api('jobs',d);jobRequest=null;e.target.reset();await refresh();await detail(r.job.id);}).finally(()=>{creating=false;});};
