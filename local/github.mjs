import { LoopError } from './store.mjs';

function repositoryCheckLink(value, repository) {
  if (typeof value !== 'string') return {};
  let url;
  try { url = new URL(value); } catch { return {}; }
  const prefix = '/' + repository.toLowerCase() + '/';
  if (url.origin !== 'https://github.com' || url.username || url.password ||
      !url.pathname.toLowerCase().startsWith(prefix)) return {};
  return {url: url.origin + url.pathname};
}

export async function observeGithub(job,{token,fetcher=fetch}={}) {
  const base='https://api.github.com/repos/'+job.repository.split('/').map(encodeURIComponent).join('/');
  async function get(path) {
    let response;
    try {
      response=await fetcher(base+path,{headers:{Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28',...(token?{Authorization:'Bearer '+token}:{})},redirect:'error',signal:AbortSignal.timeout(15000)});
    } catch { throw new LoopError(503,'GitHub vorübergehend nicht erreichbar.'); }
    if(!response.ok) throw new LoopError(response.status===429||response.status===403?429:502,'GitHub-Prüfung nicht verfügbar ('+response.status+').');
    try { return await response.json(); } catch { throw new LoopError(502,'Ungültige GitHub-Antwort.'); }
  }
  const branch=await get('/branches/'+encodeURIComponent(job.branch));
  const sha=branch?.commit?.sha;
  if(typeof sha!=='string'||!/^[0-9a-f]{40}$/i.test(sha)) throw new LoopError(502,'Ungültiger Commit-Nachweis.');
  const [checks,statuses,pr]=await Promise.all([get('/commits/'+sha+'/check-runs?per_page=100'),get('/commits/'+sha+'/status?per_page=100'),job.pr?get('/pulls/'+job.pr):null]);
  const runs=Array.isArray(checks.check_runs)?checks.check_runs:[];
  const contexts=Array.isArray(statuses.statuses)?statuses.statuses:[];
  const compact=runs.slice(0,100).map(r=>({name:String(r.name??'').slice(0,200),status:r.status,conclusion:r.conclusion??null,...repositoryCheckLink(r.html_url,job.repository)}));
  const statusRows=contexts.slice(0,100).map(r=>({name:String(r.context??'').slice(0,200),state:r.state,...repositoryCheckLink(r.target_url,job.repository)}));
  const prMatches=pr?pr.head?.sha===sha&&pr.head?.ref===job.branch&&pr.head?.repo?.full_name?.toLowerCase()===job.repository.toLowerCase():null;
  return {observedAt:new Date().toISOString(),sha,checks:compact,statuses:statusRows,combinedStatus:statuses.state??null,partial:!Number.isInteger(checks.total_count)||checks.total_count>runs.length||!Number.isInteger(statuses.total_count)||statuses.total_count>contexts.length,pr:pr?{number:pr.number,state:pr.state,merged:pr.merged===true,headMatches:prMatches}:null,verification:'observed_only'};
}
