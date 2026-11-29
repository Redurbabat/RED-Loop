import { observeGithub } from './github.mjs';

// Read-only polling; never executes tasks or sends ChatGPT messages.
export function makeMonitor({store,token,fetcher,intervalSeconds=300,activeChecks=new Set(),clock=Date.now,observe=observeGithub}) {
 if(!token)throw Error('Automatische GitHub-Prüfungen benötigen einen Read-only-Token.');
 if(!Number.isInteger(intervalSeconds)||intervalSeconds<300||intervalSeconds>86400)throw Error('Intervall 300–86400 Sekunden erforderlich.');
 let timer=null,running=false,stopped=false,backoffUntil=0,lastError=null;
 const due=job=>!job.github?.observedAt||clock()-Date.parse(job.github.observedAt)>=intervalSeconds*1000;
 async function tick(){
  if(stopped||running||clock()<backoffUntil)return {skipped:true};
  running=true;let checked=0;
  try{
   const jobs=store.monitorJobs().filter(j=>due(j)&&!activeChecks.has(j.id)).slice(0,3);
   for(const job of jobs){
    if(stopped||activeChecks.size>=3)break;
    activeChecks.add(job.id);
    try{
     const snapshot=await observe(job,{token,fetcher});
     if(stopped)break;
     const latest=store.get(job.id).job;
     if(latest.state==='ready'&&latest.revision===job.revision){store.saveGithub(job.id,job.revision,snapshot);checked++;}
     lastError=null;
    }catch(e){
     lastError={at:new Date(clock()).toISOString(),code:e.status??500};
     backoffUntil=clock()+(e.status===429?3600000:intervalSeconds*1000);
     break;
    }finally{activeChecks.delete(job.id);}
   }
   return {checked};
  }finally{running=false;}
 }
 return {tick,status:()=>({enabled:!stopped,intervalSeconds,running,lastError,backoffUntil:backoffUntil?new Date(backoffUntil).toISOString():null}),start(){if(timer||stopped)return;timer=setInterval(()=>{tick().catch(()=>{lastError={at:new Date(clock()).toISOString(),code:500};});},intervalSeconds*1000);timer.unref?.();},stop(){stopped=true;clearInterval(timer);timer=null;},async drain(){while(running)await new Promise(r=>setTimeout(r,25));}};
}
