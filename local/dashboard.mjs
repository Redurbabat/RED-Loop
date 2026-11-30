const $=id=>document.getElementById(id);
let advisorEnabled=false;
let detailRequest=0,foregroundDetailRequest=null,displayedJob=null,displayedDetail=null;
let listRequest=0,inboxRequest=0,periodicRefresh=null;
let displayedVerification=null;
const retainedDrafts=new Map();
const pendingTaskActions=new Set();
const pendingCardPauses=new Set();
let token='',selected=null,epoch=0,inboxSeen=null,notificationOptIn=false,refreshTimer=null,knownJobs=[],jobRequest=null,creating=false;
const el=(tag,text)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node;};
function button(text,fn){const b=el('button',text);b.type='button';b.onclick=()=>run(fn);return b;}
async function api(path,body){
 const current=epoch;
 const r=await fetch('/api/v1/'+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const data=await r.json();if(current!==epoch)throw Error('Verbindung geändert.');if(!r.ok)throw Object.assign(Error(data.error??'Fehler'),{status:r.status});return data;
}
async function run(fn){
 try{
  const message=await fn();
  $('status').textContent=typeof message==='string'?message:'Bereit.';
 }catch(e){$('status').textContent=e.message;}
}
const inboxTitles=new Map([
 ['task_block','Rückfrage / Blocker'],
 ['task_report','Prüfung erforderlich'],
 ['job_completed','Auftrag abgeschlossen'],
 ['automation_policy','Ausführungsregeln gespeichert'],
 ['automation_queued','In Warteschlange eingereiht'],
 ['automation_claimed','Bearbeitung begonnen'],
 ['automation_paused','Bearbeitung pausiert'],
 ['automation_blocked','Bearbeitung blockiert'],
 ['automation_uncertain','Unterbrechung muss geprüft werden'],
 ['automation_stopped','Bearbeitung gestoppt'],
 ['automation_review','Freigabe erforderlich'],
 ['automation_continued','Bearbeitung fortgesetzt'],
 ['automation_context_rollover','Arbeitskontext erneuert'],
 ['automation_done','Aufgabe freigegeben'],
 ['automation_reconciled','Unterbrechung geklärt']
]);
function inboxTitle(kind){return inboxTitles.get(kind)??'Neues Ereignis';}
async function refreshInbox(){
 const connection=epoch;
 const request=++inboxRequest;
 let events,status,actions;
 try{
  [{events},status,{actions}]=await Promise.all([api('events'),api('status'),api('chat-actions')]);
 }catch(error){
  if(connection===epoch&&request===inboxRequest){
   $('inbox-status').textContent=inboxSeen===null?'Posteingang konnte nicht geladen werden.'
    :'Posteingang konnte nicht aktualisiert werden. Die zuletzt geladenen Meldungen bleiben sichtbar.';
  }
  throw error;
 }
 if(connection!==epoch||request!==inboxRequest)return;
 $('inbox-status').textContent='';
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
 advisorEnabled=status.localAdvisor?.enabled===true;
 const m=status.monitor;
 $('monitor').textContent=m.enabled?'GitHub-Monitor: alle '+m.intervalSeconds+' Sekunden'+(m.lastError?' · letzte Prüfung fehlgeschlagen':''):'GitHub-Monitor deaktiviert.';
 const active=document.activeElement;
 const focusedEvent=$('inbox').contains(active)?active.dataset.inboxEvent:undefined;
 const eventCard=e=>{
  const card=el('article');
  const source=e.kind?.startsWith('automation_')?'Automatisierung'
   :inboxTitles.has(e.kind)?'Auftragsverwaltung':'Posteingang';
  const jobTitle=el('p',e.job_title);
  jobTitle.className='job-context';
  const open=button('Auftrag öffnen',()=>detail(e.job_id,open));
  open.dataset.inboxEvent=String(e.id);
  card.append(el('strong',inboxTitle(e.kind)),el('p','Quelle: '+source),jobTitle,
   el('small',e.created),open);
  return card;
 };
 $('inbox-recent').replaceChildren(...events.slice(0,10).map(eventCard));
 $('inbox-older').replaceChildren(...events.slice(10).map(eventCard));
 const history=$('inbox-history');
 history.hidden=events.length<=10;
 if(focusedEvent!==undefined){
  const replacement=[...$('inbox').querySelectorAll('button[data-inbox-event]')]
   .find(control=>control.dataset.inboxEvent===focusedEvent);
  const target=!replacement?$('inbox-heading')
   :!history.open&&history.contains(replacement)?history.querySelector('summary'):replacement;
  target.focus();
 }
 const newest=events[0]?.id??0;
 if(inboxSeen!==null&&notificationOptIn&&globalThis.Notification?.permission==='granted'){
   for(const e of events.filter(e=>e.id>inboxSeen).slice(0,3))try{new Notification('RED LOOP – '+inboxTitle(e.kind),{body:'Ein Auftrag benötigt Aufmerksamkeit.'});}catch{}
 }
 inboxSeen=Math.max(inboxSeen??0,newest);
}
async function refresh(){
 const connection=epoch;
 const request=++listRequest;
 let chats,jobs;
 try{
  [{chats},{jobs}]=await Promise.all([api('chats'),api('jobs')]);
 }catch(error){
  if(connection===epoch&&request===listRequest){
   const previous=$('job-refresh-time').hasChildNodes();
   $('job-refresh-error').textContent=previous
    ? 'Aktualisierung fehlgeschlagen. Die Liste zeigt den zuletzt geladenen Stand.'
    : 'Auftragsliste konnte nicht geladen werden.';
  }
  throw error;
 }
 if(connection!==epoch||request!==listRequest)return;
 const choice=$('chats').value;
 $('chats').replaceChildren(new Option('Kein Chat',''),...chats.map(c=>new Option(c.title,c.id)));
 if(chats.some(c=>c.id===choice))$('chats').value=choice;
 $('chat-list').replaceChildren(...chats.map(c=>{const a=el('a',c.title);a.href=c.url;a.target='_blank';a.rel='noopener noreferrer';const row=el('p');row.append(a);return row;}));
 knownJobs=jobs;
 const repositoryFilter=$('job-repository');
 const selectedRepository=repositoryFilter.value;
 const repositories=[...new Set(jobs.map(job=>job.repository).filter(Boolean))];
 if(selectedRepository&&!repositories.includes(selectedRepository))repositories.push(selectedRepository);
 repositories.sort((a,b)=>a.localeCompare(b,'de'));
 repositoryFilter.replaceChildren(new Option('Alle Repositories',''),...repositories.map(repo=>new Option(repo,repo)));
 repositoryFilter.value=selectedRepository;
 const providerWaits=[];
 for(const reason of ['usage_limit','request_limit','provider_hold']){
  const count=jobs.filter(job=>job.assignments?.some(assignment=>assignment.wait===reason)).length;
  if(count)providerWaits.push(waitLabels[reason]+': '+count+(count===1?' Auftrag wartet':' Aufträge warten'));
 }
 $('summary').textContent=jobs.length+' Aufträge · '+jobs.filter(j=>j.state==='ready').length+' bereit · '+jobs.reduce((n,j)=>n+j.done,0)+' von '+jobs.reduce((n,j)=>n+j.total,0)+' Aufgaben freigegeben'
  +(providerWaits.length?' · '+providerWaits.join(' · '):'');
 renderJobs();
 const loadedAt=new Date();
 const time=el('time',loadedAt.toLocaleString('de-CH',{dateStyle:'short',timeStyle:'medium'}));
 time.dateTime=loadedAt.toISOString();
 $('job-refresh-time').replaceChildren('Auftragsliste zuletzt geladen: ',time,' (Ortszeit).');
 $('job-refresh-error').textContent='';
}
function jobStatusHint(job){
 if(['completed','stopped'].includes(job.state))return '';
 if(job.state==='blocked'){
  const automationReasons={
   runtime_budget:'Das Zeitlimit wurde erreicht.',
   turn_budget:'Das Schrittlimit wurde erreicht.',
   context_budget_too_small:'Der verfügbare Kontext reicht für die Aufgabe nicht aus.',
   no_verified_progress:'Die letzten Schritte haben keinen überprüfbaren Fortschritt ergeben.',
   agent_stopped:'Der zugewiesene Agent wurde gestoppt.',
   execution_failed:'Die Ausführung wurde mit einem Fehler beendet.'
  };
  const code=job.automation_block_reason;
  const reason=job.block_reason?.trim() || (Object.hasOwn(automationReasons,code) ? automationReasons[code]
   : code?.endsWith('_requires_reconciliation') ? 'Eine unterbrochene Ausführung muss geprüft werden.' : 'Kein Grund hinterlegt.');
  return 'Blockiert: '+reason;
 }
 if(job.has_review)return 'Freigabe erforderlich: Eine Aufgabe wartet auf deine Prüfung.';
 if(job.state==='paused')return 'Wartet: Der Auftrag ist pausiert.';
 if(job.has_queued)return 'Wartet: Eine Aufgabe ist eingereiht.';
 return '';
}
const jobStateLabels={paused:'Pausiert',ready:'Bereit',blocked:'Blockiert',completed:'Abgeschlossen',stopped:'Gestoppt'};
const taskStateLabels={pending:'Offen',queued:'Eingereiht',active:'In Arbeit',review:'In Prüfung',blocked:'Blockiert',done:'Freigegeben'};
function focusJobCard(id){
 const opener=[...$('jobs').querySelectorAll('button[data-job-id]')].find(button=>button.dataset.jobId===id);
 (opener??$('job-filter')).focus();
}
function pauseJobButton(job){
 const key=epoch+':'+job.id;
 const pause=button('Pausieren',async()=>{
  if(pendingCardPauses.has(key))return;
  pendingCardPauses.add(key);
  pause.ariaDisabled='true';
  try{
   try{
    await api('jobs/'+job.id+'/action',{action:'pause',revision:job.revision});
   }catch(error){
    if(error.status===409)await refresh();
    throw error;
   }
   await refresh();
   if(selected===job.id)await detail(job.id);
   return 'Auftrag pausiert: '+job.title;
  }finally{
   pendingCardPauses.delete(key);
   const current=[...$('jobs').querySelectorAll('button[data-pause-key]')].find(control=>control.dataset.pauseKey===key);
   current?.removeAttribute('aria-disabled');
  }
 });
 pause.dataset.pauseKey=key;
 pause.dataset.jobId=job.id;
 pause.setAttribute('aria-label',['Pausieren',job.title,job.repository,job.branch].filter(Boolean).join(' · '));
 if(pendingCardPauses.has(key))pause.ariaDisabled='true';
 return pause;
}
const assignmentLabels={running:'In Arbeit',queued:'Eingereiht',paused:'Pausiert',review:'In Prüfung',uncertain:'Klärung erforderlich'};
const waitLabels={owner_pause:'Auftrag pausiert',job_blocked:'Auftrag blockiert',agent_pause:'Agent pausiert',
 agent_busy:'Agent ist bereits beschäftigt',capacity:'Ausführungsplätze belegt',assignment:'Wartet auf Zuteilung',
 usage_limit:'Anbieterkontingent erreicht',request_limit:'Anfragegrenze des Anbieters erreicht',
 provider_hold:'Anbieter gesperrt',paused:'Ausführung pausiert'};
function renderJobs(){
 const list=$('jobs');
 const active=document.activeElement;
 const focusedJob=list.contains(active)?active.dataset.jobId:undefined;
 const filter=$('job-filter').value.trim().toLowerCase();
 const repository=$('job-repository').value;
 const state=$('job-state').value;
 const reviewOnly=$('job-review-only').checked;
 const visibleJobs=knownJobs.filter(job=>
  (!repository||job.repository===repository) &&
  (!state||job.state===state) &&
  (!reviewOnly||(job.has_review&&!['completed','stopped'].includes(job.state))) &&
  [job.title,job.repository,job.branch,job.state,jobStateLabels[job.state]]
   .some(value=>value?.toLowerCase().includes(filter))
 );
 $('job-results').textContent=visibleJobs.length
  ? visibleJobs.length+' von '+knownJobs.length+' Aufträgen angezeigt.'
  : filter||repository||state||reviewOnly ? 'Keine Aufträge entsprechen den Filtern.' : 'Noch keine Aufträge vorhanden.';
 list.replaceChildren(...visibleJobs.map(job=>{
  const card=el('article');
  card.append(el('h3',job.title));
  for(const [label,value] of [['Repository',job.repository],['Branch',job.branch]]){
   const field=el('p',label+': '+(value?.trim() || 'Nicht angegeben'));
   field.className='job-context';
   card.append(field);
  }
  const bar=el('progress');
  bar.max=job.total;
  bar.value=job.done;
  bar.setAttribute('aria-label','Freigegebene Aufgaben');
  card.append(el('p',(jobStateLabels[job.state]??job.state)+' · '+job.done+' von '+job.total+' freigegeben'));
  if(Number.isInteger(job.active_count)&&Number.isInteger(job.review_count)){
   const reviewLabel=job.review_count===1?' wartet auf Prüfung':' warten auf Prüfung';
   const counts=el('p',job.active_count+' in Arbeit · '+job.review_count+reviewLabel);
   counts.className='job-context';
   card.append(counts);
  }
  if(Array.isArray(job.assignments)&&['ready','paused','blocked'].includes(job.state)){
   for(const assignment of job.assignments){
    const reason=waitLabels[assignment.wait];
    const line=el('p',(assignment.agent??'Manuell')+' · '+assignment.task+' · '+assignmentLabels[assignment.state]+(reason?' · '+reason:''));
    line.className='job-context';
    card.append(line);
   }
   if(!job.assignments.length&&job.state==='ready'){
    card.append(el('p','Noch kein Agent zugewiesen.'));
   }
  }
  const hint=jobStatusHint(job);
  if(hint){
   const status=el('p',hint);
   status.className='job-context job-status-hint';
   card.append(status);
  }
  const open=button('Öffnen',()=>detail(job.id,open));
  open.dataset.jobId=job.id;
  open.setAttribute('aria-label',['Öffnen',job.title,job.repository,job.branch].filter(Boolean).join(' · '));
  card.append(bar,open);
  if(job.state==='ready')card.append(pauseJobButton(job));
  if(job.state==='blocked'){
   const blocker=button('Blocker öffnen',()=>detail(job.id,blocker,job.block_reason??''));
   blocker.setAttribute('aria-label','Blocker öffnen · '+job.title);
   card.append(blocker);
  }
  return card;
 }));
 if(focusedJob!==undefined)focusJobCard(focusedJob);
}
function closeDetail(){
 selected=null;
 displayedJob=null;
 displayedDetail=null;
 displayedVerification=null;
 retainedDrafts.clear();
 foregroundDetailRequest=null;
 detailRequest++;
 $('detail-panel').hidden=true;
 $('detail-status').textContent='';
 delete $('detail-status').dataset.loadFailed;
 $('detail').replaceChildren();
 $('detail').inert=false;
}
async function detail(id,trigger,blockReason,{background=false}={}){
 selected=id;
 const request=++detailRequest;
 const status=$('detail-status');
 const statusTriggerFocused=trigger&&status.contains(trigger)&&document.activeElement===trigger;
 $('detail-panel').hidden=false;
 const sameJob=displayedJob===id;
 const previousHeading=$('detail').querySelector('h2');
 if(previousHeading)previousHeading.hidden=!sameJob;
 $('detail').inert=displayedJob!==null&&!sameJob;
 if(!background){
  foregroundDetailRequest=request;
  delete status.dataset.loadFailed;
  const title=knownJobs.find(job=>job.id===id)?.title;
  const loading=title?'Auftragsdetail wird geladen … '+title:'Auftragsdetail wird geladen …';
  const previous=displayedJob!==null?' Darunter bleibt der bisherige Stand sichtbar.':'';
  status.textContent=sameJob?'Auftragsdetail wird aktualisiert …':loading+previous;
 }
 let data;
 try{
  data=await api('jobs/'+id);
 }catch{
  if(request!==detailRequest)return;
  status.textContent=displayedJob===null?'Auftragsdetail konnte nicht geladen werden.'
   :'Auftragsdetail konnte nicht geladen werden. Der bisherige Stand bleibt sichtbar.';
  status.dataset.loadFailed='true';
  return;
 }finally{
  if(foregroundDetailRequest===request)foregroundDetailRequest=null;
 }
 if(request!==detailRequest)return;
 if(background&&displayedDetail===JSON.stringify(data)){
  if(status.dataset.loadFailed)status.textContent='';
  delete status.dataset.loadFailed;
  return true;
 }
 delete status.dataset.loadFailed;
 const drafts=new Map();
 if(displayedJob===id){
  for(const [inputId,value] of retainedDrafts)drafts.set(inputId,{id:inputId,value});
  for(const input of $('detail').querySelectorAll('textarea[id]')){
   drafts.set(input.id,{id:input.id,value:input.value,focused:input===document.activeElement,
    start:input.selectionStart,end:input.selectionEnd});
  }
 }
 render(data);
 status.textContent='';
 for(const draft of drafts.values()){
  const input=$(draft.id);
  if(input){
   retainedDrafts.delete(draft.id);
   input.value=draft.value;
   if(draft.focused){
    input.focus();
    input.setSelectionRange(draft.start,draft.end);
   }
  }else if(draft.value.trim()){
   retainedDrafts.set(draft.id,draft.value);
  }
 }
 renderRetainedDrafts(data.tasks);
 $('detail').inert=false;
 const active=document.activeElement;
 const inboxEvent=trigger?.dataset.inboxEvent;
 const triggerFocused=trigger&&(active===trigger||(inboxEvent!==undefined&&active?.dataset.inboxEvent===inboxEvent));
 if(triggerFocused||(statusTriggerFocused&&active===document.body)){
  const blocked=blockReason===undefined?[]:data.tasks.filter(task=>task.state==='blocked');
  const target=blocked.find(task=>task.report===blockReason)??blocked[0];
  const heading=target?$('detail-task-'+target.id):$('detail').querySelector('h2');
  heading.tabIndex=-1;
  heading.focus();
 }
 return true;
}
$('close-detail').onclick=()=>{
 const id=selected;
 closeDetail();
 focusJobCard(id);
};
const checkResults=new Map([
 ['success','Bestanden'],['failure','Fehlgeschlagen'],['error','Fehler'],
 ['pending','Ausstehend'],['queued','Eingereiht'],['in_progress','Läuft'],
 ['requested','Angefordert'],['waiting','Wartet'],['completed','Beendet'],
 ['neutral','Neutral'],['skipped','Übersprungen'],['cancelled','Abgebrochen'],
 ['timed_out','Zeitlimit erreicht'],['action_required','Aktion erforderlich'],
 ['stale','Veraltet'],['startup_failure','Start fehlgeschlagen']
]);
function githubEvidence(evidence){
 const section=el('section');
 const line=text=>{
  const p=el('p',text);
  p.className='job-context';
  return p;
 };
 section.append(el('h3','GitHub-Nachweis (keine Aufgabenfreigabe)'),line('Commit: '+evidence.sha));
 if(evidence.observedAt) section.append(line('Abgerufen: '+evidence.observedAt));
 if(evidence.combinedStatus) section.append(line('GitHub-Gesamtstatus: '+(checkResults.get(evidence.combinedStatus)??'Unbekannt')));
 if(evidence.pr){
  const match=evidence.pr.headMatches?'entspricht diesem Commit und Branch':'weicht von diesem Commit oder Branch ab';
  const prState=evidence.pr.merged?'gemergt':evidence.pr.state==='open'?'offen':'geschlossen';
  section.append(line('Pull Request #'+evidence.pr.number+' ('+prState+'): '+match));
 }
 const rows=[...(evidence.checks??[]),...(evidence.statuses??[])];
 if(rows.length===0) section.append(line('Kein Prüflauf oder Commit-Status im Nachweis vorhanden.'));
 for(const row of rows){
  const reported=row.conclusion??row.state??row.status;
  const result=reported?(checkResults.get(reported)??'Unbekannt'):'Nicht gemeldet';
  const label=(row.name||'Prüfung ohne Namen')+' · '+result;
  if(typeof row.url==='string'&&row.url.startsWith('https://github.com/')){
   const link=el('a',label);
   link.href=row.url;
   link.target='_blank';
   link.rel='noopener noreferrer';
   const field=line();
   field.append(link);
   section.append(field);
  }else{
   section.append(line(label));
  }
 }
 if(evidence.partial) section.append(line('GitHub hat nur einen Teil der Prüfdaten geliefert.'));
 return section;
}
function interruptionSummary(job,tasks,events){
 if(!['blocked','paused'].includes(job.state))return null;
 const index=events.findIndex(event=>event.kind==='automation_uncertain'||event.kind==='automation_reconciled');
 if(index<0||events[index].kind!=='automation_uncertain')return null;

 const lastApproval=events.slice(index+1).find(event=>event.kind==='task_approve');
 const approvedTask=lastApproval&&tasks.find(task=>task.task_key===lastApproval.detail);
 const section=el('section');
 const heading=el('h3','Unterbrechung prüfen');
 heading.id='detail-interruption-heading';
 section.setAttribute('aria-labelledby',heading.id);
 const approved=el('p',approvedTask?'Letzte Freigabe vor der Unterbrechung: '+approvedTask.title
  :'Im geladenen Verlauf ist keine frühere Aufgabenfreigabe sichtbar.');
 approved.className='job-context';
 section.append(heading,approved,el('p','Prüfe die unterbrochene Ausführung, bevor du über die Fortsetzung entscheidest.'));
 return section;
}
function renderRetainedDrafts(tasks){
 let section=$('detail-drafts');
 if(!retainedDrafts.size){
  section?.remove();
  return;
 }
 if(!section){
  section=el('section');
  section.id='detail-drafts';
  section.setAttribute('aria-labelledby','detail-drafts-heading');
  $('detail-progress').after(section);
 }
 const heading=el('h3','Ungesendete Entwürfe');
 heading.id='detail-drafts-heading';
 section.replaceChildren(heading,el('p','Die Entwürfe bleiben beim Aktualisieren sichtbar, solange dieses Detail geöffnet ist.'));
 for(const [inputId,value] of retainedDrafts){
  const task=tasks.find(item=>'detail-note-'+item.id===inputId);
  section.append(el('h4',task?.title??'Aufgabe'),el('pre',value));
 }
}
function localVerificationEvidence(receipt){
 const section=el('section');
 const heading=el('h3','Lokaler Prüfbeleg');
 heading.id='local-verification-heading';
 section.setAttribute('aria-labelledby',heading.id);
 const line=text=>{
  const value=el('p',text);
  value.className='job-context';
  section.append(value);
 };
 section.append(heading);
 const states={preparing:'Wird vorbereitet',running:'Läuft',cancelled:'Abgebrochen',uncertain:'Prüfergebnis unklar'};
 const result=receipt.result;
 let outcome=states[receipt.state]??'Unbekannt';
 if(receipt.reason==='timeout')outcome='Zeitlimit erreicht';
 else if(receipt.state==='finished'){
  if(!result)outcome='Kein Prüfergebnis gemeldet';
  else if(result.passed)outcome='Bestanden';
  else if(result.exitCode===0)outcome='Beendet ohne gültigen Erfolgsnachweis';
  else outcome='Fehlgeschlagen';
 }
 line('Ergebnis: '+outcome);
 if(receipt.commit)line('Geprüfter Commit: '+receipt.commit);
 if(receipt.createdAt)line('Erfasst: '+receipt.createdAt);
 const scopes={test_discovery:'Node-Tests mit automatischer Testsuche',test_arguments:'Node-Testaufruf mit expliziten Argumenten',
  node_command:'Freigegebener Node-Befehl'};
 if(Object.hasOwn(scopes,receipt.scope))line('Prüfumfang: '+scopes[receipt.scope]+'.');
 if(receipt.currentSource===false)line('Veraltet: Der aktuelle Quellstand konnte für diesen Beleg nicht bestätigt werden.');
 if(result){
  const host={win32:'Windows',linux:'Linux',darwin:'macOS'}[result.host]??'Unbekannt';
  if(result.container==='linux')line('Prüfumgebung: '+host+' als Host, Linux-Container.');
  if(Number.isInteger(result.exitCode))line('Exit-Code: '+result.exitCode);
 }
 return section;
}
function render(d){
 const {job,tasks,chat}=d,root=$('detail');
 if(displayedJob!==job.id){
  retainedDrafts.clear();
  displayedVerification=null;
 }
 if(Object.hasOwn(d,'localVerification'))displayedVerification=d.localVerification;
 displayedJob=job.id;
 displayedDetail=JSON.stringify(d);
 const context=el('p',(jobStateLabels[job.state]??'Unbekannter Zustand')+' · '+job.repository+' @ '+job.branch);
 context.className='job-context';
 const counts={active:0,queued:0,review:0,done:0};
 for(const task of tasks)if(Object.hasOwn(counts,task.state))counts[task.state]++;
 const progress=el('ul');
 progress.setAttribute('aria-label','Aufgabenfortschritt');
 progress.append(el('li',counts.active+' in Arbeit'),el('li',counts.queued+' in der Warteschlange'),
  el('li',counts.review+' warten auf Prüfung'),el('li',counts.done+' von '+tasks.length+' freigegeben'));
 progress.id='detail-progress';
 root.replaceChildren(el('h2',job.title),context,el('p',job.goal),progress);
 renderRetainedDrafts(tasks);
 const interruption=interruptionSummary(job,tasks,d.events??[]);
 if(interruption)root.append(interruption);
 if(chat){const a=el('a','Chat im Browser öffnen');a.href=chat.url;a.target='_blank';a.rel='noopener noreferrer';root.append(a);}
 const mutate=async(path,body,taskId)=>{
  const trigger=document.activeElement;
  let result;
  try{
   result=await api('jobs/'+job.id+'/'+path,{...body,revision:job.revision});
  }catch(error){
   if(error.status!==409||selected!==job.id)throw error;
   const branchConflict=path==='action'&&body.action==='start'
    &&error.message==='Ein anderer Auftrag bearbeitet bereits diesen Repository-Branch.';
   const updated=await detail(job.id);
   if(!updated||selected!==job.id)return;
   const status=$('detail-status');
   if(branchConflict){
    status.textContent='Dieser Branch wird bereits von einem anderen Auftrag bearbeitet.';
    await refresh();
    if(selected!==job.id)return;
    const other=knownJobs.find(candidate=>candidate.id!==job.id&&candidate.state==='ready'
     &&candidate.repository.toLowerCase()===job.repository.toLowerCase()&&candidate.branch===job.branch);
    if(other){
     const open=button('Öffnen: '+other.title,()=>detail(other.id,open));
     status.append(open);
     if(document.activeElement===document.body)open.focus();
    }
    return;
   }
   status.textContent='Der Auftrag wurde neu geladen. Prüfe den aktuellen Stand, bevor du erneut entscheidest.';
   const draft=taskId?$('detail-note-'+taskId):null;
   if(draft){
    if(document.activeElement===document.body)draft.focus();
   }else if(taskId&&body.note?.trim()&&!retainedDrafts.has('detail-note-'+taskId)){
    retainedDrafts.set('detail-note-'+taskId,body.note);
    renderRetainedDrafts(tasks);
   }
   return;
  }
  if(selected===job.id){
   const restoreFocus=taskId&&root.contains(trigger)&&document.activeElement===trigger;
   detailRequest++;
   render(result);
   $('detail-status').textContent='';
   if(restoreFocus)$('detail-task-'+taskId)?.focus();
  }
  await refresh();
 };
 if(!['completed','stopped'].includes(job.state)){
   for(const action of [...(job.state==='paused'?['start']:job.state==='ready'?['pause']:[]),'stop'])root.append(button(({start:'Starten',pause:'Pausieren',stop:'Stoppen'})[action],()=>mutate('action',{action})));
   if(job.state==='ready'){
    const waitReasons={
     queued:'steht in der Warteschlange',
     active:'ist noch in Arbeit',
     review:'wartet auf Freigabe',
     blocked:'ist blockiert'
    };
    const waitingFor=tasks.find(task=>Object.hasOwn(waitReasons,task.state));
    if(!waitingFor){
     root.append(button('Nächste Aufgabe vorbereiten',()=>mutate('next',{})));
    }else if(tasks.some(task=>task.state==='pending')){
     const hint=el('p','Vor dem nächsten manuellen Schritt: „'+waitingFor.title+'“ '+waitReasons[waitingFor.state]+'.');
     hint.className='job-context manual-next-wait';
     root.append(hint);
    }
   }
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
 if(job.github)root.append(githubEvidence(job.github));
 if(displayedVerification)root.append(localVerificationEvidence(displayedVerification));
 const reviews=tasks.filter(task=>task.state==='review');
 if(reviews.length&&!['completed','stopped'].includes(job.state)){
  const navigation=el('nav');
  const heading=el('h3','Offene Freigaben');
  heading.id='detail-review-heading';
  navigation.setAttribute('aria-labelledby',heading.id);
  const list=el('ul');
  for(const task of reviews){
   const target='detail-task-'+task.id;
   const item=el('li');
   const link=el('a',task.title);
   link.className='job-context';
   link.href='#'+target;
   link.onclick=event=>{
    event.preventDefault();
    $(target)?.focus();
   };
   item.append(link);
   list.append(item);
  }
  navigation.append(heading,list);
  root.append(navigation);
 }
 const tasksByKey=new Map(tasks.map(task=>[task.task_key,task]));
 for(const t of tasks){
  const card=el('article');
  const heading=el('h3',t.title);
  heading.id='detail-task-'+t.id;
  heading.tabIndex=-1;
  card.append(heading,el('p',(taskStateLabels[t.state]??'Unbekannter Zustand')+' · '+t.acceptance));
  if(t.priority>0)card.append(el('p','Priorität: '+t.priority));
  if(t.state==='pending'){
   const waiting=(t.dependencies??[]).map(key=>tasksByKey.get(key)).filter(task=>task?.state!=='done');
   if(waiting.length){
    const hint=el('p','Wartet auf Freigabe von: '+waiting.map(task=>task?.title??'Unbekannte Voraussetzung').join(', '));
    hint.className='job-context';
    card.append(hint);
   }
  }
  if(t.report)card.append(el('p','Bericht: '+t.report));if(t.approval)card.append(el('p','Freigabe: '+t.approval));
  if(!['completed','stopped'].includes(job.state)){
   const options={active:['report','block','reopen'],review:['approve','block','reopen'],blocked:['reopen']}[t.state]??[];
   const input=el('textarea');input.id='detail-note-'+t.id;input.setAttribute('aria-label','Nachweis oder Begründung');input.maxLength=4000;
   if(options.length)card.append(input);
   const taskKey=epoch+':'+t.id;
   const actions=options.filter(action=>action!=='report'||job.state==='ready').map(action=>{
    const control=button(({report:'Bericht speichern',block:'Blocker melden',reopen:'Neu öffnen',approve:'Manuell freigeben'})[action],async()=>{
     if(pendingTaskActions.has(taskKey))return;
     const connection=epoch;
     pendingTaskActions.add(taskKey);
     for(const actionButton of actions)actionButton.ariaDisabled='true';
     try{
      await mutate('tasks/'+t.id,{action,note:input.value},t.id);
     }finally{
      pendingTaskActions.delete(taskKey);
      if(connection===epoch){
       const currentCard=$('detail-task-'+t.id)?.parentElement;
       currentCard?.querySelectorAll('[aria-disabled="true"]').forEach(actionButton=>actionButton.removeAttribute('aria-disabled'));
      }
     }
    });
    if(pendingTaskActions.has(taskKey))control.ariaDisabled='true';
    return control;
   });
   card.append(...actions);
  }
  root.append(card);
 }
}
async function refreshPeriodically(){
 const connection=epoch;
 if(!token||periodicRefresh===connection)return;
 periodicRefresh=connection;
 const initialRequest=detailRequest;
 try{
  await Promise.allSettled([refresh(),refreshInbox()]);
  if(connection===epoch&&selected&&!foregroundDetailRequest&&initialRequest===detailRequest){
   await detail(selected,undefined,undefined,{background:true});
  }
 }finally{
  if(periodicRefresh===connection)periodicRefresh=null;
 }
}
$('connect').onclick=()=>run(async()=>{const nextToken=$('token').value;if(token)$('disconnect').onclick();epoch++;token=nextToken;$('token').value='';const status=await api('status');if(status.role!=='owner')throw Error('Für das Dashboard ist der Owner-Token erforderlich.');$('workspace').hidden=false;await refresh();await refreshInbox();clearInterval(refreshTimer);refreshTimer=setInterval(refreshPeriodically,30000);});
$('disconnect').onclick=()=>{epoch++;token='';closeDetail();clearInterval(refreshTimer);refreshTimer=null;inboxSeen=null;notificationOptIn=false;$('chat-actions').replaceChildren();$('inbox-status').textContent='';$('inbox-recent').replaceChildren();$('inbox-older').replaceChildren();$('inbox-history').open=false;$('inbox-history').hidden=true;$('monitor').textContent='';$('workspace').hidden=true;knownJobs=[];clearJobFilters();$('job-repository').replaceChildren(new Option('Alle Repositories',''));$('job-results').textContent='';$('job-refresh-time').replaceChildren();$('job-refresh-error').textContent='';jobRequest=null;$('summary').textContent='';$('pause-all-result').replaceChildren();$('pause-all-result').hidden=true;$('chat-list').replaceChildren();$('jobs').replaceChildren();$('chats').replaceChildren();$('chat').reset();$('job').reset();$('status').textContent='Getrennt.';};
$('notifications').onclick=()=>run(async()=>{if(!globalThis.Notification)throw Error('Browser-Hinweise sind hier nicht verfügbar.');notificationOptIn=(await Notification.requestPermission())==='granted';if(!notificationOptIn)throw Error('Browser-Hinweise wurden nicht erlaubt.');});
$('refresh').onclick=()=>run(async()=>{
 const initialRequest=detailRequest;
 await refresh();
 await refreshInbox();
 if(selected&&initialRequest===detailRequest)await detail(selected);
});
$('chat').onsubmit=e=>{e.preventDefault();run(async()=>{await api('chats',Object.fromEntries(new FormData(e.target)));e.target.reset();await refresh();});};
$('pause-all').onclick=()=>run(async()=>{
 if(!confirm('Alle bereitstehenden Aufträge pausieren? Externe Chats und Programme werden dadurch nicht gestoppt.'))return;
 const result=$('pause-all-result');
 result.hidden=true;
 const {paused}=await api('jobs/pause-all',{confirmed:true});
 result.textContent=paused===0?'Keine Aufträge pausiert.':paused===1?'1 Auftrag pausiert.':paused+' Aufträge pausiert.';
 result.hidden=false;
 await refresh();
 if(selected)await detail(selected);
});
$('job-filter').oninput=renderJobs;
$('job-repository').onchange=renderJobs;
$('job-state').onchange=renderJobs;
$('job-review-only').onchange=renderJobs;
function clearJobFilters(){
 for(const id of ['job-filter','job-repository','job-state'])$(id).value='';
 $('job-review-only').checked=false;
}
$('clear-job-filters').onclick=()=>{
 clearJobFilters();
 renderJobs();
 $('job-filter').focus();
};
let taskRowSequence=0;
function updateTaskDependencies(){
 const earlier=[];
 for(const row of $('job-task-rows').children){
  const dependencies=row.querySelector('.job-task-dependencies');
  const selected=new Set([...dependencies.selectedOptions].map(option=>option.value));
  dependencies.replaceChildren(...earlier.map(({key,title})=>new Option(title,key,false,selected.has(key))));
  dependencies.disabled=earlier.length===0;
  const title=row.querySelector('.job-task-title').value.trim();
  earlier.push({key:row.dataset.taskKey,title:title||'Aufgabe '+(earlier.length+1)+' (ohne Titel)'});
 }
}
function addJobTask(focus=false){
 const row=el('article');
 row.dataset.taskKey='form-'+(++taskRowSequence);
 const titleLabel=el('label','Aufgabentitel');
 const title=el('input');
 title.className='job-task-title';
 title.maxLength=500;
 title.onchange=updateTaskDependencies;
 titleLabel.append(title);
 const acceptanceLabel=el('label','Abnahmekriterium');
 const acceptance=el('textarea');
 acceptance.className='job-task-acceptance';
 acceptance.maxLength=2000;
 acceptanceLabel.append(acceptance);
 const priorityLabel=el('label','Priorität (0–100, höher zuerst)');
 const priority=el('input');
 priority.type='number';
 priority.min=0;
 priority.max=100;
 priority.step=1;
 priority.placeholder='0';
 priority.className='job-task-priority';
 priorityLabel.append(priority);
 const dependenciesLabel=el('label','Voraussetzungen aus vorherigen Aufgaben');
 const dependencies=el('select');
 dependencies.multiple=true;
 dependencies.size=3;
 dependencies.className='job-task-dependencies';
 dependenciesLabel.append(dependencies);
 const remove=button('Aufgabe entfernen',()=>{
  const used=[...$('job-task-rows').querySelectorAll('option:checked')].some(option=>option.value===row.dataset.taskKey);
  if(used)throw Error('Entferne diese Aufgabe zuerst aus den Voraussetzungen der anderen Aufgaben.');
  const next=row.nextElementSibling??row.previousElementSibling;
  row.remove();
  updateTaskDependencies();
  (next?.querySelector('input')??$('add-job-task')).focus();
 });
 row.append(titleLabel,acceptanceLabel,priorityLabel,dependenciesLabel,remove);
 $('job-task-rows').append(row);
 updateTaskDependencies();
 if(focus)title.focus();
}
$('add-job-task').onclick=()=>addJobTask(true);
$('job').addEventListener('reset',()=>{
 $('job-task-rows').replaceChildren();
 addJobTask();
});
addJobTask();

$('job').onsubmit=event=>{
 event.preventDefault();
 if(creating)return;
 creating=true;
 run(async()=>{
  const form=event.target;
  const data=Object.fromEntries(new FormData(form));
  data.chatId=data.chatId||null;
  data.pr=data.pr?Number(data.pr):null;
  const tasks=[];
  for(const row of $('job-task-rows').children){
   const title=row.querySelector('.job-task-title').value.trim();
   const acceptance=row.querySelector('.job-task-acceptance').value.trim();
   const priority=row.querySelector('.job-task-priority').value;
   const dependencies=[...row.querySelector('.job-task-dependencies').selectedOptions].map(option=>option.value);
   if(!title&&!acceptance&&!priority&&!dependencies.length)continue;
   if(!title||!acceptance){
    row.querySelector(title?'.job-task-acceptance':'.job-task-title').focus();
    throw Error('Gib für jede Aufgabe einen Titel und ein Abnahmekriterium ein.');
   }
   tasks.push({key:row.dataset.taskKey,title,acceptance,priority:Number(priority||0),dependencies});
  }
  for(const line of data.tasks.split('\n').filter(value=>value.trim())){
   const separator=line.indexOf('|');
   const title=line.slice(0,separator).trim();
   const acceptance=line.slice(separator+1).trim();
   if(separator<0||!title||!acceptance)throw Error('Jede eingefügte Zeile benötigt Titel | Abnahmekriterium.');
   tasks.push({title,acceptance});
  }
  if(!tasks.length)throw Error('Füge mindestens eine Aufgabe hinzu.');
  const keys=new Set(tasks.map(task=>task.key));
  if(tasks.some(task=>task.dependencies?.some(key=>!keys.has(key)))){
   throw Error('Vervollständige die Aufgaben, die als Voraussetzung ausgewählt sind.');
  }
  data.tasks=tasks;
  const payload=JSON.stringify(data);
  if(!jobRequest||jobRequest.payload!==payload)jobRequest={payload,id:crypto.randomUUID()};
  data.requestId=jobRequest.id;
  const result=await api('jobs',data);
  jobRequest=null;
  form.reset();
  await refresh();
  await detail(result.job.id);
 }).finally(()=>{creating=false;});
};
