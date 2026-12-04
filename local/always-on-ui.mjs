const $=id=>document.getElementById(id);
const triggers={timer:'Zeitintervall',github_change:'GitHub-Änderung',github_failure:'GitHub-CI-Fehler',manual:'Manuell'};
const states={active:'Aktiv',paused:'Pausiert',expired:'Abgelaufen',stopped:'Gestoppt',exhausted:'Freigabe verbraucht'};
const reasons={owner_authorized_task:'Freigegebene Aufgabe eingereiht',project_or_agent_not_ready:'Auftrag oder Agent nicht bereit',existing_work_or_review:'Arbeit oder Prüfung läuft',dependencies_not_approved:'Abhängigkeiten noch nicht freigegeben',authorization_changed:'Berechtigung geändert',authorization_expired:'Freigabe abgelaufen',event_archive_full:'Ereignisarchiv voll',all_authorized_tasks_dispatched:'Alle freigegebenen Aufgaben eingereiht',no_unused_authorized_tasks:'Keine unbenutzte Aufgabenfreigabe',project_terminal:'Auftrag beendet',queue_rejected:'Warteschlange hat Auftrag abgelehnt',provider_hold:'Anbieter gesperrt; Freigabe erforderlich'};
const describe=v=>reasons[v]??v;
export function mountAlwaysOn({api,run,button,el}){
  let detail=null,epoch=0,creating=false,pending=null,providers=[];
  const signals=new Map(),mutating=new Set();
  const clearTasks=()=>{$('wake-tasks').replaceChildren();detail=null;};
  async function loadTasks(){
    clearTasks();const current=epoch,id=$('wake-job').value;
    if(!id)return;
    const value=await api('jobs/'+id);
    if(current!==epoch||$('wake-job').value!==id)return;
    detail=value;
    $('wake-tasks').replaceChildren(...value.tasks.filter(t=>t.state==='pending').map(t=>new Option(t.title,t.id)));
  }
  $('wake-load').onclick=()=>run(async()=>{
    const current=epoch;
    const [{jobs},{agents}]=await Promise.all([api('jobs'),api('agents')]);
    if(current!==epoch)return;
    $('wake-job').replaceChildren(new Option('Auftrag auswählen',''),...jobs.filter(j=>['ready','paused'].includes(j.state)).map(j=>new Option(j.title,j.id)));
    $('wake-agent').replaceChildren(new Option('Agent auswählen',''),...agents.filter(a=>a.state==='ready'&&providers.includes(a.provider)).map(a=>new Option(a.name+' · '+a.provider,a.id)));
    clearTasks();
  });
  $('wake-job').onchange=()=>run(loadTasks);
  $('wake-trigger').onchange=()=>{
    const timer=$('wake-trigger').value==='timer';
    $('wake-interval-label').hidden=!timer;$('wake-interval').disabled=!timer;
  };
  $('wake-form').onsubmit=e=>{
    e.preventDefault();
    if(creating)return;
    void run(async()=>{
      if(!detail||detail.job.id!==$('wake-job').value)throw Error('Auftrag und Aufgaben neu laden.');
      const taskIds=[...$('wake-tasks').selectedOptions].map(o=>o.value);
      if(!taskIds.length||taskIds.length>20)throw Error('1–20 konkrete Aufgaben auswählen.');
      if(!confirm('Diese Aufgaben dürfen innerhalb der gewählten Laufzeit automatisch eingereiht werden. Ergebnisse bleiben prüfpflichtig. Freigeben?'))return;
      const trigger=$('wake-trigger').value;
      const body={confirmed:true,jobId:detail.job.id,revision:detail.job.revision,agentId:$('wake-agent').value,taskIds,trigger,expiresInHours:Number($('wake-expiry').value),...(trigger==='timer'?{intervalSeconds:Number($('wake-interval').value)}:{})};
      const fingerprint=JSON.stringify(body);
      if(!pending||pending.fingerprint!==fingerprint)pending={fingerprint,requestId:crypto.randomUUID()};
      const current=epoch;creating=true;$('wake-submit').disabled=true;
      try{
        await api('always-on',{...body,requestId:pending.requestId});
        if(current!==epoch)return;
        pending=null;
        for(const option of $('wake-tasks').options)option.selected=false;
        await refresh();
      }finally{if(current===epoch){creating=false;$('wake-submit').disabled=false;}}
    });
  };
  async function change(rule,action){
    if(mutating.has(rule.id))return;
    if(!confirm('Regel '+action+'? Bereits eingereihte Aufgaben bleiben bestehen.'))return;
    const current=epoch;mutating.add(rule.id);
    try{await api('always-on/'+rule.id,{confirmed:true,version:rule.version,action});if(current===epoch)await refresh();}
    finally{if(current===epoch)mutating.delete(rule.id);}
  }
  async function signal(rule){
    if(mutating.has(rule.id))return;
    if(!confirm('Eine bereits freigegebene Aufgabe anstossen?'))return;
    const current=epoch;mutating.add(rule.id);
    if(!signals.has(rule.id))signals.set(rule.id,crypto.randomUUID());
    try{
      await api('always-on/'+rule.id+'/signal',{confirmed:true,requestId:signals.get(rule.id)});
      if(current===epoch){signals.delete(rule.id);await refresh();}
    }finally{if(current===epoch)mutating.delete(rule.id);}
  }
  async function refresh(){
    const current=epoch,data=await api('always-on');
    if(current!==epoch)return;
    providers=data.status.providers??(data.status.provider?[data.status.provider]:[]);
    $('wake-status').textContent=data.status.enabled?'Always-on aktiviert · '+providers.join(' / ')+(data.status.lastError?' · Schedulerfehler':''):'Always-on deaktiviert. Aktivierung in der privaten Serverkonfiguration.';
    $('wake-create').hidden=!data.status.enabled;
    const rules=new Map(data.rules.map(r=>[r.id,r]));
    $('wake-rules').replaceChildren(...data.rules.map(r=>{
      const card=el('article');
      card.append(el('strong',r.jobTitle+' · '+(triggers[r.trigger]??r.trigger)),el('p',(states[r.state]??r.state)+' · '+r.agentName+' · '+r.provider+' · '+r.taskIds.length+' Aufgaben'),el('small','Bis '+new Date(r.expires_at).toLocaleString()+(r.reason?' · '+describe(r.reason):'')));
      if(r.state==='active'&&r.next_at!==null)card.append(el('p','Nächster Termin: '+new Date(r.next_at).toLocaleString()));
      for(const action of r.state==='active'?['pause','stop']:r.state==='paused'?['resume','stop']:[]){
        if(action==='resume'&&!data.status.enabled)continue;
        card.append(button({pause:'Regel pausieren',resume:'Regel fortsetzen',stop:'Regel stoppen'}[action],()=>change(r,action)));
      }
      if(r.trigger==='manual'&&r.state==='active'&&data.status.enabled)card.append(button('Ereignis auslösen',()=>signal(r)));
      return card;
    }));
    $('wake-events').replaceChildren(...data.events.slice(0,30).map(e=>{
      const card=el('article'),r=rules.get(e.rule_id);
      card.append(el('strong',(r?.jobTitle??'Auftrag')+' · '+(e.state==='queued'?'Eingereiht':'Nicht eingereiht')),el('p',describe(e.reason)),el('small',new Date(e.created).toLocaleString()));return card;
    }));
  }
  function reset(){epoch++;creating=false;pending=null;providers=[];signals.clear();mutating.clear();clearTasks();$('wake-job').replaceChildren();$('wake-agent').replaceChildren();$('wake-form').reset();$('wake-submit').disabled=false;$('wake-trigger').onchange();$('wake-rules').replaceChildren();$('wake-events').replaceChildren();$('wake-status').textContent='';$('wake-create').hidden=true;}
  return {refresh,reset};
}
