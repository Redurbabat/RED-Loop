// Independent, bounded watchdog observations. Never retain task or credential data.
export const HOST_HEALTH_LIMITS=Object.freeze({historyMinutes:1440,apiSamples:60,staleMs:45000,futureToleranceMs:5000,memoryWarningBytes:512*1024*1024,diskWarningBytes:2*1024*1024*1024});
const natural=v=>Number.isSafeInteger(v)&&v>=0;
const positive=v=>natural(v)&&v>0;
function bytes(v){
  if(!v||!natural(v.availableBytes)||!positive(v.totalBytes)||v.availableBytes>v.totalBytes)return null;
  return {availableBytes:v.availableBytes,totalBytes:v.totalBytes};
}
function normalize(report,now){
  if(!report||report.service!=='red-loop-watchdog'||typeof report.integrity!=='boolean'||typeof report.observedAt!=='string')throw Error('Invalid watchdog observation.');
  const observed=Date.parse(report.observedAt);
  if(!natural(observed)||observed>now+HOST_HEALTH_LIMITS.futureToleranceMs||observed<now-300000)throw Error('Watchdog observation timestamp outside allowed range.');
  const recovery=Object.fromEntries(['expired','managersExpired','reservationsExpired'].map(k=>[k,natural(report.recovery?.[k])?report.recovery[k]:null]));
  return {observedAt:new Date(observed).toISOString(),integrity:report.integrity,memory:bytes(report.memory),storage:bytes(report.storage),
    uptimeSeconds:typeof report.uptimeSeconds==='number'&&Number.isFinite(report.uptimeSeconds)&&report.uptimeSeconds>=0?Math.floor(report.uptimeSeconds):null,
    cpuCount:positive(report.cpuCount)?report.cpuCount:null,recovery,
    externalChecks:{network:'not_observed',githubCI:'see_project_evidence',backup:'not_observed'}};
}
export function assessHostHealth(report,now=Date.now()){
  if(!report)return {state:'unknown',ageMs:null,alerts:['watchdog_not_observed']};
  const observed=Date.parse(report.observedAt);
  if(!Number.isFinite(observed)||observed>now+HOST_HEALTH_LIMITS.futureToleranceMs)return {state:'unknown',ageMs:null,alerts:['watchdog_clock_invalid']};
  const ageMs=Math.max(0,now-observed),alerts=[];
  if(report.integrity!==true)alerts.push('sqlite_integrity_failed');
  if(!report.memory)alerts.push('memory_not_observed');
  else if(report.memory.availableBytes<HOST_HEALTH_LIMITS.memoryWarningBytes)alerts.push('low_memory');
  if(!report.storage)alerts.push('disk_not_observed');
  else if(report.storage.availableBytes<HOST_HEALTH_LIMITS.diskWarningBytes)alerts.push('low_disk');
  if(ageMs>HOST_HEALTH_LIMITS.staleMs)return {state:'stale',ageMs,alerts:['watchdog_stale',...alerts]};
  return {state:report.integrity!==true?'critical':alerts.length?'warning':'healthy',ageMs,alerts};
}
export function makeHostHealth(store,{clock=Date.now}={}){
  const db=store.db;
  db.exec('CREATE TABLE IF NOT EXISTS loop_host_health(bucket INTEGER PRIMARY KEY,observed_at INTEGER NOT NULL,report TEXT NOT NULL)');
  const latest=()=>{const row=db.prepare('SELECT report FROM loop_host_health ORDER BY bucket DESC LIMIT 1').get();return row?JSON.parse(row.report):null;};
  const status=()=>{const report=latest();return {...assessHostHealth(report,clock()),latest:report};};
  return {
    record(report){
      const value=normalize(report,clock()),observed=Date.parse(value.observedAt),bucket=Math.floor(observed/60000);
      return store.tx(()=>{
        db.prepare('INSERT INTO loop_host_health VALUES(?,?,?) ON CONFLICT(bucket) DO UPDATE SET observed_at=excluded.observed_at,report=excluded.report WHERE excluded.observed_at>=loop_host_health.observed_at').run(bucket,observed,JSON.stringify(value));
        db.prepare('DELETE FROM loop_host_health WHERE bucket<(SELECT MAX(bucket)-? FROM loop_host_health)').run(HOST_HEALTH_LIMITS.historyMinutes-1);
        return status();
      });
    },
    status,
    history(){
      return {...status(),limits:HOST_HEALTH_LIMITS,samples:db.prepare('SELECT report FROM loop_host_health ORDER BY bucket DESC LIMIT ?').all(HOST_HEALTH_LIMITS.apiSamples).map(row=>JSON.parse(row.report)).reverse()};
    }
  };
}
