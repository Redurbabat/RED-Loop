import { LoopError } from './store.mjs';

// Honor bounded, server-advertised throttling metadata without retaining raw
// headers, response bodies or credentials in the job's diagnostic records.
export function githubRetryAt(response,now=Date.now()){
  const header=name=>response.headers?.get?.(name)??null;
  const retry=header('retry-after'),reset=header('x-ratelimit-reset');
  const times=[];
  if(typeof retry==='string'){
    if(/^\d{1,10}$/.test(retry))times.push(now+Number(retry)*1000);
    else if(/^[A-Za-z]{3}, /.test(retry))times.push(Date.parse(retry));
  }
  if(typeof reset==='string'&&/^\d{1,12}$/.test(reset)&&header('x-ratelimit-remaining')==='0')times.push(Number(reset)*1000);
  const valid=times.filter(t=>Number.isSafeInteger(t)&&t>now);
  return valid.length?Math.min(Math.max(...valid),now+7*86400000):null;
}
export async function observeGithub(job,{token,fetcher=fetch}={}) {
  const base='https://api.github.com/repos/'+job.repository.split('/').map(encodeURIComponent).join('/');
  async function get(path) {
    let response;
    try {
      response=await fetcher(base+path,{headers:{Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28',...(token?{Authorization:'Bearer '+token}:{})},redirect:'error',signal:AbortSignal.timeout(15000)});
    } catch { throw new LoopError(503,'GitHub vorübergehend nicht erreichbar.'); }
    if(!response.ok){
      const status=response.status;
      const retryAt=githubRetryAt(response);
      const remaining=response.headers?.get?.('x-ratelimit-remaining');
      // A 403 with a known positive quota and no Retry-After is normally
      // repository-specific permission failure, not a global rate limit.
      const throttled=status===429||status===403&&(retryAt!==null||!remaining||!(/^\d+$/.test(remaining)&&Number(remaining)>0));
      const error=new LoopError(throttled?429:502,'GitHub-Prüfung nicht verfügbar ('+status+').');
      error.githubStatus=status;
      if(retryAt!==null)error.retryAt=retryAt;
      throw error;
    }
    try { return await response.json(); } catch { throw new LoopError(502,'Ungültige GitHub-Antwort.'); }
  }
  const branch=await get('/branches/'+encodeURIComponent(job.branch));
  const sha=branch?.commit?.sha;
  if(typeof sha!=='string'||!/^[0-9a-f]{40}$/i.test(sha)) throw new LoopError(502,'Ungültiger Commit-Nachweis.');
  const [checks,statuses,pr]=await Promise.all([get('/commits/'+sha+'/check-runs?per_page=100'),get('/commits/'+sha+'/status?per_page=100'),job.pr?get('/pulls/'+job.pr):null]);
  const runs=Array.isArray(checks.check_runs)?checks.check_runs:[];
  const contexts=Array.isArray(statuses.statuses)?statuses.statuses:[];
  const compact=runs.slice(0,100).map(r=>({name:String(r.name??'').slice(0,200),status:r.status,conclusion:r.conclusion??null}));
  const statusRows=contexts.slice(0,100).map(r=>({name:String(r.context??'').slice(0,200),state:r.state}));
  const prMatches=pr?pr.head?.sha===sha&&pr.head?.ref===job.branch&&pr.head?.repo?.full_name?.toLowerCase()===job.repository.toLowerCase():null;
  return {observedAt:new Date().toISOString(),sha,checks:compact,statuses:statusRows,combinedStatus:statuses.state??null,partial:!Number.isInteger(checks.total_count)||checks.total_count>runs.length||!Number.isInteger(statuses.total_count)||statuses.total_count>contexts.length,pr:pr?{number:pr.number,state:pr.state,merged:pr.merged===true,headMatches:prMatches}:null,verification:'observed_only'};
}
