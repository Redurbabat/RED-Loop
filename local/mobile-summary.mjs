// Minimal, versioned reader view: no raw tasks, prompts, URLs, tokens or model output.
export function mobileSummary({store,automation,alwaysOn,hostHealth},clock=Date.now){
  const group=rows=>Object.fromEntries(rows.map(r=>[r.state,r.count]));
  const projects=store.jobs().map(j=>({title:j.title.replace(/[\x00-\x1f\x7f]/g,' '),state:j.state,done:j.done,total:j.total}));
  const agents=Object.create(null);
  for(const a of automation.agents())agents[a.state]=(agents[a.state]??0)+1;
  const wake=alwaysOn.status(),host=hostHealth.status(),latest=host.latest;
  return {service:'red-loop-mobile',version:1,role:'reader',observedAt:new Date(clock()).toISOString(),
    projects,agents,runs:group(automation.status().queue),
    alwaysOn:{enabled:wake.enabled,schedulerState:wake.schedulerState??'disabled',rules:group(wake.rules),eventCount:wake.eventCount??0},
    host:{state:host.state,ageMs:host.ageMs,observedAt:latest?.observedAt??null,memory:latest?.memory??null,storage:latest?.storage??null,cpuCount:latest?.cpuCount??null}};
}
