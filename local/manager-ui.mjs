const $=id=>document.getElementById(id);
const modes={codex:'Codex',claude:'Claude',codex_claude_review:'Codex + Claude Review',claude_codex_review:'Claude + Codex Review'};
export function mountManager({api,run,el,onChanged}){
  let epoch=0,sequence=0,observed=null,selected=null,job=null,busy=false,eligibleToStaff=false,planRequest=null,staffRequest=null;
  function setBusy(value){
    busy=value;
    for(const id of ['manager-load','manager-plan','manager-plan-submit','manager-apply'])$(id).disabled=value;
    $('manager-staff-submit').disabled=value||!eligibleToStaff;
  }
  function clear(){
    selected=null;job=null;eligibleToStaff=false;$('manager-staff-submit').disabled=true;
    $('manager-plan-detail').replaceChildren();$('manager-team').replaceChildren();
    $('manager-apply').hidden=true;$('manager-staff-form').hidden=true;
    $('manager-staff-tasks').replaceChildren();$('manager-staff-policy').textContent='';
  }
  function observe(status){
    observed=status;
    const available=(status.manager?.availableModes??[]).filter(mode=>Object.hasOwn(modes,mode));
    const previous=$('manager-plan-mode').value;
    if([...$('manager-plan-mode').options].map(o=>o.value).join('|')!==available.join('|')){
      $('manager-plan-mode').replaceChildren(...available.map(mode=>new Option(modes[mode],mode)));
      if(available.includes(previous))$('manager-plan-mode').value=previous;
    }
    $('manager-create').hidden=!(status.manager?.repositoryConfigured&&available.length);
    $('manager-status').textContent=(status.manager?.repositoryConfigured?'Repository-Prüfung konfiguriert.':'Repository-Prüfung nicht konfiguriert.')+' '+(status.alwaysOn?.enabled?'Always-on bereit.':'Always-on deaktiviert.');
  }
  function renderPlan(p){
    const root=$('manager-plan-detail');root.replaceChildren(el('h3',p.title),el('p',p.state+' · '+p.repository+' @ '+p.branch),el('p',p.goal));
    if(p.snapshot?.commit)root.append(el('small','Beobachteter Ausgangscommit: '+p.snapshot.commit));
    if(p.plan?.summary)root.append(el('p',p.plan.summary));
    if(p.review){root.append(el('p','Planprüfung: '+(p.review.accepted?'akzeptiert':'abgelehnt')+' · '+p.review.source));for(const issue of p.review.issues??[])root.append(el('p',issue));}
    if(p.failure)root.append(el('p','Statusgrund: '+p.failure));
    for(const task of p.plan?.tasks??[]){
      const card=el('article');
      card.append(el('strong',task.title),el('p',task.role+' · Priorität '+task.priority),el('p',task.acceptance));
      if(task.dependencies.length)card.append(el('small','Abhängigkeiten: '+task.dependencies.join(', ')));
      root.append(card);
    }
    $('manager-apply').hidden=p.state!=='ready';
  }
  function renderTeam(team){
    const root=$('manager-team');root.replaceChildren();
    if(!team)return;
    root.append(el('h3','Eingerichtetes Team'),el('p',team.assignments.length+' Rollen · '+team.taskIds.length+' Aufgaben · '+team.provider),el('small','Ergebnisse bleiben prüfpflichtig.'));
    for(const assignment of team.assignments){
      const card=el('article');
      card.append(el('strong',assignment.role),el('p',assignment.agent.name+' · '+assignment.agent.state),el('p',assignment.taskIds.length+' Aufgaben'));
      for(const rule of assignment.rules)if(rule)card.append(el('small','Regel: '+rule.state+' · bis '+new Date(rule.expires_at).toLocaleString()));
      root.append(card);
    }
  }
  async function select(id){
    const current=epoch,seq=++sequence;clear();
    if(!id)return;
    const p=await api('manager-plans/'+id);
    if(current!==epoch||seq!==sequence||$('manager-plan').value!==id)return;
    selected=p;renderPlan(p);
    if(p.state!=='applied'||!p.job_id)return;
    const [detail,{team}]=await Promise.all([api('jobs/'+p.job_id+'/automation'),api('manager-plans/'+id+'/staffing')]);
    if(current!==epoch||seq!==sequence||$('manager-plan').value!==id)return;
    job=detail;renderTeam(team);
    if(team)return;
    const policy=detail.policy,provider=policy?.provider;
    const eligible=observed?.alwaysOn?.enabled&&observed.alwaysOn.providers.includes(provider)&&policy?.managerMode==='manual';
    $('manager-staff-form').hidden=false;
    $('manager-staff-policy').textContent=eligible?'Anbieter: '+provider+' · Der Auftrag startet nicht automatisch.':'Zuerst im Always-on-Bereich die passende manuelle Ausführungsrichtlinie speichern und Always-on aktivieren; dann Manager-Pläne neu laden.';
    const roles=new Map((p.plan?.tasks??[]).map(t=>[t.key,t.role]));
    $('manager-staff-tasks').replaceChildren(...detail.tasks.filter(t=>t.state==='pending'&&roles.has(t.task_key)).map(t=>new Option(t.title+' · '+roles.get(t.task_key),t.id)));
    eligibleToStaff=!!eligible&&$('manager-staff-tasks').options.length>0;
    $('manager-staff-submit').disabled=busy||!eligibleToStaff;
  }
  async function load(preferred=$('manager-plan').value){
    const current=epoch,seq=++sequence;
    const {plans}=await api('manager-plans');
    if(current!==epoch||seq!==sequence)return;
    $('manager-plan').replaceChildren(new Option('Plan auswählen',''),...plans.map(p=>new Option(p.title+' · '+p.state,p.id)));
    if(plans.some(p=>p.id===preferred))$('manager-plan').value=preferred;
    await select($('manager-plan').value);
  }
  $('manager-load').onclick=()=>run(()=>load());
  $('manager-plan').onchange=()=>run(()=>select($('manager-plan').value));
  $('manager-plan-form').onsubmit=e=>{
    e.preventDefault();if(busy)return;
    void run(async()=>{
      const body={confirmed:true,title:$('manager-plan-title').value,goal:$('manager-plan-goal').value,repository:$('manager-plan-repository').value,branch:$('manager-plan-branch').value,mode:$('manager-plan-mode').value};
      if(!confirm('Diesen Auftrag und beobachtete Repository-Metadaten an den gewählten KI-Manager übergeben? Dabei kann Anbieter-Kontingent verbraucht werden.'))return;
      const key=JSON.stringify(body);
      if(!planRequest||planRequest.key!==key)planRequest={key,id:crypto.randomUUID()};
      const current=epoch;setBusy(true);
      try{
        const result=await api('manager-plans',{...body,requestId:planRequest.id});
        if(current!==epoch)return;
        planRequest=null;setBusy(false);
        await load(result.id);
      }finally{if(current===epoch)setBusy(false);}
    });
  };
  $('manager-apply').onclick=()=>run(async()=>{
    if(busy||selected?.state!=='ready'||!confirm('Diesen Plan als pausierten Auftrag übernehmen?'))return;
    const current=epoch,id=selected.id;setBusy(true);
    try{
      await api('manager-plans/'+id+'/apply',{confirmed:true});
      if(current!==epoch)return;
      await onChanged();setBusy(false);await load(id);
    }finally{if(current===epoch)setBusy(false);}
  });
  $('manager-staff-form').onsubmit=e=>{
    e.preventDefault();if(busy||!selected||!job||!eligibleToStaff)return;
    void run(async()=>{
      const taskIds=[...$('manager-staff-tasks').selectedOptions].map(o=>o.value);
      if(!taskIds.length||taskIds.length>50)throw Error('1–50 konkrete Aufgaben auswählen.');
      if(!confirm('Für genau diese Aufgaben Team und zeitlich begrenzte Ausführungsregeln einrichten? Ergebnisse erfordern deine Prüfung.'))return;
      const id=selected.id,body={confirmed:true,revision:job.job.revision,provider:job.policy?.provider,taskIds,intervalSeconds:Number($('manager-staff-interval').value),expiresInHours:Number($('manager-staff-hours').value)};
      const key=JSON.stringify([id,body]);
      if(!staffRequest||staffRequest.key!==key)staffRequest={key,id:crypto.randomUUID()};
      const current=epoch;setBusy(true);
      try{
        await api('manager-plans/'+id+'/staffing',{...body,requestId:staffRequest.id});
        if(current!==epoch)return;
        staffRequest=null;await onChanged();setBusy(false);await load(id);
      }finally{if(current===epoch)setBusy(false);}
    });
  };
  function reset(){
    epoch++;sequence++;observed=null;planRequest=null;staffRequest=null;
    setBusy(false);clear();$('manager-plan').replaceChildren(new Option('Plan auswählen',''));
    $('manager-plan-form').reset();$('manager-staff-form').reset();$('manager-create').open=false;$('manager-create').hidden=true;$('manager-status').textContent='';
  }
  return {observe,reset};
}
