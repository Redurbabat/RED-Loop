const $=id=>document.getElementById(id);
const triggers={timer:'Zeitintervall',github_change:'GitHub-Änderung',github_failure:'GitHub-CI-Fehler',manual:'Manuell'};
const states={active:'Aktiv',paused:'Pausiert',expired:'Abgelaufen',stopped:'Gestoppt',exhausted:'Freigabe verbraucht'};
const reasons={owner_authorized_task:'Freigegebene Aufgabe eingereiht',project_or_agent_not_ready:'Auftrag oder Agent nicht bereit',existing_work_or_review:'Arbeit oder Prüfung läuft',dependencies_not_approved:'Abhängigkeiten noch nicht freigegeben',authorization_changed:'Berechtigung geändert',authorization_expired:'Freigabe abgelaufen',event_archive_full:'Ereignisarchiv voll',all_authorized_tasks_dispatched:'Alle freigegebenen Aufgaben eingereiht',no_unused_authorized_tasks:'Keine unbenutzte Aufgabenfreigabe',project_terminal:'Auftrag beendet',queue_rejected:'Warteschlange hat Auftrag abgelehnt',provider_hold:'Anbieter gesperrt; Freigabe erforderlich'};
const describe=v=>reasons[v]??v;
export function mountAlwaysOn({api,run,button,el}){
  let detail=null,epoch=0,creating=false,pending=null,providers=[],lastData=null,lastDataAt=null,refreshSequence=0,agentRequest=null,agentSaving=false,policySaving=false;
  const signals=new Map(),mutating=new Set();
  const clearTasks=()=>{$('wake-tasks').replaceChildren();detail=null;$('wake-policy-setup').hidden=true;$('wake-policy-status').textContent='Auftrag auswählen.';};
  function providerOptions(id){
    const select=$(id),previous=select.value;
    select.replaceChildren(new Option('Anbieter auswählen',''),...providers.map(p=>new Option(p,p)));
    if(providers.includes(previous))select.value=previous;
    else if(providers.length===1)select.value=providers[0];
  }
  function showPolicy(){
    if(!detail)return;
    const p=detail.policy;
    $('wake-policy-setup').hidden=false;
    $('wake-policy-status').textContent=p?'Richtlinie: '+p.provider+' · '+p.managerMode+' · '+p.maxTurns+' Runde(n) · '+p.maxRuntimeSeconds+' s':'Keine Richtlinie vorhanden. Zuerst unten konfigurieren.';
    providerOptions('wake-policy-provider');
    if(p&&providers.includes(p.provider))$('wake-policy-provider').value=p.provider;
    $('wake-turns').value=p?.maxTurns??1;$('wake-runtime').value=p?.maxRuntimeSeconds??300;$('wake-context').value=p?.contextChars??16000;$('wake-stagnant').value=p?.maxStagnant??2;
  }
  async function reloadAgents(preferred=null){
    const current=epoch,old=preferred??$('wake-agent').value;
    const {agents}=await api('agents');
    if(current!==epoch)return;
    const eligible=agents.filter(a=>a.state==='ready'&&providers.includes(a.provider));
    $('wake-agent').replaceChildren(new Option('Agent auswählen',''),...eligible.map(a=>new Option(a.name+' · '+a.provider,a.id)));
    if(eligible.some(a=>a.id===old))$('wake-agent').value=old;
  }
  async function loadTasks(){
    clearTasks();const current=epoch,id=$('wake-job').value;
    if(!id)return;
    const value=await api('jobs/'+id+'/automation');
    if(current!==epoch||$('wake-job').value!==id)return;
    detail=value;showPolicy();
    $('wake-tasks').replaceChildren(...value.tasks.filter(t=>t.state==='pending').map(t=>new Option(t.title,t.id)));
  }
  $('wake-load').onclick=()=>run(async()=>{
    const current=epoch;
    const old=$('wake-job').value;
    const [{jobs}]=await Promise.all([api('jobs'),reloadAgents()]);
    if(current!==epoch)return;
    const eligible=jobs.filter(j=>['ready','paused'].includes(j.state));
    $('wake-job').replaceChildren(new Option('Auftrag auswählen',''),...eligible.map(j=>new Option(j.title,j.id)));
    if(eligible.some(j=>j.id===old)){$('wake-job').value=old;await loadTasks();}else clearTasks();
  });
  $('wake-job').onchange=()=>run(loadTasks);
  $('wake-agent-form').onsubmit=e=>{
    e.preventDefault();if(agentSaving)return;
    void run(async()=>{
      const name=$('wake-agent-name').value.trim(),role=$('wake-role').value,provider=$('wake-provider').value;
      if(!name||!providers.includes(provider))throw Error('Name und aktiven Anbieter auswählen.');
      if(!confirm('Diesen Agenten registrieren? Dadurch wird noch kein Modell aufgerufen.'))return;
      const body={confirmed:true,name,role,provider},fingerprint=JSON.stringify(body);
      if(!agentRequest||agentRequest.fingerprint!==fingerprint)agentRequest={fingerprint,requestId:crypto.randomUUID()};
      const current=epoch;agentSaving=true;$('wake-agent-submit').disabled=true;
      try{
        const created=await api('agents',{...body,requestId:agentRequest.requestId});
        if(current!==epoch)return;
        agentRequest=null;$('wake-agent-name').value='';await reloadAgents(created.id);
      }finally{if(current===epoch){agentSaving=false;$('wake-agent-submit').disabled=false;}}
    });
  };
  $('wake-policy-form').onsubmit=e=>{
    e.preventDefault();if(policySaving)return;
    void run(async()=>{
      if(!detail||detail.job.id!==$('wake-job').value)throw Error('Auftrag neu laden.');
      const provider=$('wake-policy-provider').value;
      if(!providers.includes(provider))throw Error('Aktiven Anbieter auswählen.');
      if(!confirm('Richtlinie für den gesamten Auftrag speichern? Bestehende Always-on-Freigaben können ungültig werden.'))return;
      const current=epoch,id=detail.job.id;policySaving=true;$('wake-policy-submit').disabled=true;
      try{
        await api('jobs/'+id+'/automation',{confirmed:true,revision:detail.job.revision,provider,managerMode:'manual',maxTurns:Number($('wake-turns').value),maxRuntimeSeconds:Number($('wake-runtime').value),contextChars:Number($('wake-context').value),maxStagnant:Number($('wake-stagnant').value)});
        if(current===epoch&&$('wake-job').value===id)await loadTasks();
      }finally{if(current===epoch){policySaving=false;$('wake-policy-submit').disabled=false;}}
    });
  };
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
      if(!detail.policy||detail.policy.managerMode!=='manual'||!providers.includes(detail.policy.provider))throw Error('Zuerst eine passende manuelle Richtlinie speichern.');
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
    if(!confirm(action==='revoke'?'Freigabe widerrufen? Ungestartete Ausführungen dieser Regel werden beendet. Begonnene Modellaufrufe werden gesperrt und müssen geprüft werden. Abgeschlossene Ergebnisse bleiben erhalten.':'Regel '+action+'? Bereits eingereihte Aufgaben bleiben bestehen.'))return;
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
  function renderRules(data){
    const filter=$('wake-filter').value;
    const visible=data.rules.filter(r=>!filter||r.state===filter);
    $('wake-counts').textContent=data.rules.length+' Regeln · '+data.rules.filter(r=>r.state==='active').length+' aktiv · '+data.rules.filter(r=>r.state==='paused').length+' pausiert · '+(data.status.eventCount??data.events.length)+' / '+data.status.limits.events+' Archiv-Ereignisse';
    $('wake-rules').replaceChildren(...(visible.length?visible.map(r=>{
      const card=el('article');
      card.append(el('strong',r.jobTitle+' · '+(triggers[r.trigger]??r.trigger)),el('p',(states[r.state]??r.state)+' · '+r.agentName+' · '+r.provider+' · '+r.taskIds.length+' Aufgaben'),el('small','Bis '+new Date(r.expires_at).toLocaleString()+(r.reason?' · '+describe(r.reason):'')));
      if(data.status.failedRuleIds?.includes(r.id))card.append(el('p','Schedulerfehler bei dieser Regel. Andere Regeln bleiben aktiv.'));
      if(r.state==='active'&&r.next_at!==null)card.append(el('p','Nächster Termin: '+new Date(r.next_at).toLocaleString()));
      for(const action of r.state==='active'?['pause','stop']:r.state==='paused'?['resume','stop']:[]){
        if(action==='resume'&&!data.status.enabled)continue;
        card.append(button({pause:'Regel pausieren',resume:'Regel fortsetzen',stop:'Regel stoppen'}[action],()=>change(r,action)));
      }
      if(['active','paused'].includes(r.state)||r.revocableRuns>0)card.append(button('Freigabe widerrufen',()=>change(r,'revoke')));
      if(r.revocableRuns>0)card.append(el('p',r.revocableRuns+' widerrufbare Ausführung(en)'));
      if(r.trigger==='manual'&&r.state==='active'&&data.status.enabled)card.append(button('Ereignis auslösen',()=>signal(r)));
      return card;
    }):[el('p','Keine passenden Regeln.')]));
  }
  $('wake-filter').onchange=()=>{if(lastData)renderRules(lastData);};
  let exporting=false;
  $('wake-export').onclick=()=>run(async()=>{
    if(exporting)return;
    if(!lastData)throw Error('Always-on-Status noch nicht geladen.');
    if(!confirm('Vollständiges privates Ereignisarchiv mit aktuellen Auftragsregeln lokal herunterladen?'))return;
    const current=epoch,ruleSnapshot=lastData,rulesObservedAt=lastDataAt;
    const events=[],seen=new Set();
    let cursor=null,upperCursor=null,complete=false;
    exporting=true;$('wake-export').disabled=true;
    try{
      const maxEvents=ruleSnapshot.status.limits.events,pageSize=ruleSnapshot.status.limits.archivePage;
      for(let n=0;n<Math.ceil(maxEvents/pageSize);n++){
        const page=await api('always-on/archive'+(cursor===null?'':'/'+cursor));
        if(current!==epoch)return;
        if(n===0)upperCursor=page.upperCursor;
        if(!Array.isArray(page.events)||page.events.length>pageSize)throw Error('Ungültige Archivseite.');
        for(const event of page.events){
          if(seen.has(event.id))throw Error('Doppeltes Archiv-Ereignis.');
          seen.add(event.id);events.push(event);
        }
        if(events.length>maxEvents)throw Error('Archivgrenze überschritten.');
        $('wake-export').textContent='Export: '+events.length+' Ereignisse';
        if(page.nextCursor===null){complete=true;break;}
        if(!Number.isSafeInteger(page.nextCursor)||page.nextCursor<1||cursor!==null&&page.nextCursor>=cursor)throw Error('Ungültige Archiv-Fortsetzung.');
        cursor=page.nextCursor;
      }
      if(!complete)throw Error('Archiv nicht vollständig geladen. Kein Export erzeugt.');
      const data={exportedAt:new Date().toISOString(),scope:'all_retained_events_at_first_page',rulesObservedAt,eventsUpperCursor:upperCursor,rules:ruleSnapshot.rules,status:ruleSnapshot.status,events};
      const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
      const a=el('a');a.href=url;a.download='red-loop-always-on-archive.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
    }finally{if(current===epoch){exporting=false;$('wake-export').disabled=false;$('wake-export').textContent='Vollständiges Archiv exportieren';}}
  });
  async function refresh(){
    const current=epoch,sequence=++refreshSequence,data=await api('always-on');
    if(current!==epoch||sequence!==refreshSequence)return;
    lastData=data;lastDataAt=new Date().toISOString();
    providers=data.status.providers??(data.status.provider?[data.status.provider]:[]);
    providerOptions('wake-provider');
    if(!detail)providerOptions('wake-policy-provider');
    const health={starting:'Startet',ready:'Bereit',degraded:'Teilweise gestört',stale:'Scheduler-Signal veraltet'};
    $('wake-status').textContent=data.status.enabled?'Always-on aktiviert · '+providers.join(' / ')+' · '+(health[data.status.schedulerState]??'Status unbekannt')+(data.status.failedRuleIds?.length?' · '+data.status.failedRuleIds.length+' fehlerhafte Regeln':''):'Always-on deaktiviert. Aktivierung in der privaten Serverkonfiguration.';
    $('wake-create').hidden=!data.status.enabled;
    const rules=new Map(data.rules.map(r=>[r.id,r]));
    renderRules(data);
    $('wake-events').replaceChildren(...(data.events.length?data.events.slice(0,30).map(e=>{
      const card=el('article'),r=rules.get(e.rule_id);
      card.append(el('strong',(r?.jobTitle??'Auftrag')+' · '+(e.state==='queued'?'Eingereiht':'Nicht eingereiht')),el('p',describe(e.reason)),el('small',new Date(e.created).toLocaleString()));return card;
    }):[el('p','Noch keine Ereignisse.')]));
  }
  function reset(){epoch++;exporting=false;$('wake-export').disabled=false;$('wake-export').textContent='Vollständiges Archiv exportieren';creating=false;pending=null;providers=[];lastData=null;lastDataAt=null;refreshSequence++;agentRequest=null;agentSaving=false;policySaving=false;signals.clear();mutating.clear();clearTasks();$('wake-job').replaceChildren();$('wake-agent').replaceChildren();$('wake-form').reset();$('wake-agent-form').reset();$('wake-policy-form').reset();$('wake-provider').replaceChildren();$('wake-policy-provider').replaceChildren();$('wake-agent-submit').disabled=false;$('wake-policy-submit').disabled=false;$('wake-agent-setup').open=false;$('wake-policy-setup').open=false;$('wake-filter').value='';$('wake-counts').textContent='';$('wake-submit').disabled=false;$('wake-trigger').onchange();$('wake-rules').replaceChildren();$('wake-events').replaceChildren();$('wake-status').textContent='';$('wake-create').hidden=true;}
  return {refresh,reset};
}
