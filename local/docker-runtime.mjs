import {request as httpRequest} from 'node:http';
import {lstatSync} from 'node:fs';
import {isAbsolute,win32} from 'node:path';
import {LoopError} from './store.mjs';

const fail=(code='runtime_unavailable')=>{const e=new LoopError(503,'Lokale Container-Verifikationsruntime nicht sicher verfügbar.');e.code=code;throw e;};
const digest=value=>typeof value==='string'&&/^sha256:[a-f0-9]{64}$/.test(value);
export const pinnedImage=value=>typeof value==='string'&&!value.includes('://')&&!value.includes('//')&&/^[a-z0-9][a-z0-9./:_-]{0,200}@sha256:[a-f0-9]{64}$/.test(value);
export const verificationFingerprint=files=>JSON.stringify(files.map(({path,hash})=>({path,hash})));
export const verificationLimits={memory:512*1024*1024,nanoCpus:1e9,pids:64,output:128*1024};
export const defaultDockerSocket=process.platform==='win32'?'\\\\.\\pipe\\docker_engine':'/var/run/docker.sock';
export function windowsMountSources(path){
  if(typeof path!=='string'||!win32.isAbsolute(path)||! /^[A-Za-z]:\\/.test(path)||/[\x00-\x1f]/.test(path)||path.slice(2).includes(':'))fail('invalid_snapshot_path');
  const normalized=win32.normalize(path),drive=normalized[0].toLowerCase(),tail=normalized.slice(3).replaceAll('\\','/');
  return [normalized,normalized.replaceAll('\\','/'),'/run/desktop/mnt/host/'+drive+'/'+tail,'/host_mnt/'+drive+'/'+tail];
}
function sameMountSource(actual,expected){return actual===expected||/^[A-Za-z]:\\/.test(expected)&&windowsMountSources(expected).includes(actual);}

export function containerSpec({imageId,snapshot,id,runId,command}){
  if(!digest(imageId)||!isAbsolute(snapshot)||/[\x00-\x1f]/.test(snapshot)||![id,runId].every(v=>typeof v==='string'&&/^[a-f0-9-]{36}$/.test(v))||!Array.isArray(command)||command[0]!=='node'||command.length>64||command.some(v=>typeof v!=='string'||v.length>4096||/[\x00-\x1f\x7f]/.test(v)))fail('invalid_runtime_spec');
  return {Image:imageId,User:'65534:65534',WorkingDir:'/work',Entrypoint:['/usr/local/bin/node'],Cmd:command.slice(1),Env:['HOME=/tmp','NODE_OPTIONS=','NODE_PATH='],Tty:false,OpenStdin:false,Healthcheck:{Test:['NONE']},Labels:{'red-loop.verification':id,'red-loop.run':runId},HostConfig:{NetworkMode:'none',ReadonlyRootfs:true,Privileged:false,CapDrop:['ALL'],SecurityOpt:['no-new-privileges:true'],Memory:verificationLimits.memory,MemorySwap:verificationLimits.memory,NanoCpus:verificationLimits.nanoCpus,PidsLimit:verificationLimits.pids,IpcMode:'private',CgroupnsMode:'private',Init:true,Runtime:'runc',RestartPolicy:{Name:'no'},Ulimits:[{Name:'nofile',Soft:256,Hard:256}],Tmpfs:{'/tmp':'rw,noexec,nosuid,nodev,size=67108864,mode=1777'},Mounts:[{Type:'bind',Source:snapshot,Target:'/work',ReadOnly:true,BindOptions:{Propagation:'rprivate'}}],LogConfig:{Type:'local',Config:{'max-size':'1m','max-file':'1',compress:'false'}}}};
}

export function assertContainer(receipt,info,{beforeStart=false}={}){
  const h=info?.HostConfig,c=info?.Config,labels=c?.Labels,mounts=info?.Mounts??[];
  const bind=mounts.filter(m=>m.Type==='bind'),others=mounts.filter(m=>m.Type!=='bind');
  const identity=info&&digest(receipt.image_id)&&/^[a-f0-9]{64}$/.test(info.Id??'')&&(!receipt.container_id||info.Id===receipt.container_id)&&info.Name==='/'+receipt.name&&info.Image===receipt.image_id&&labels?.['red-loop.verification']===receipt.id&&labels?.['red-loop.run']===receipt.run_id;
  const command=c?.User==='65534:65534'&&c.WorkingDir==='/work'&&JSON.stringify(c.Entrypoint)===JSON.stringify(['/usr/local/bin/node'])&&Array.isArray(receipt.command)&&JSON.stringify(c.Cmd)===JSON.stringify(receipt.command.slice(1))&&c.Tty===false&&c.OpenStdin===false&&JSON.stringify(c.Healthcheck?.Test)===JSON.stringify(['NONE'])&&['HOME=/tmp','NODE_OPTIONS=','NODE_PATH='].every(value=>c.Env?.includes(value));
  const limits=h?.Memory===verificationLimits.memory&&h.MemorySwap===verificationLimits.memory&&h.NanoCpus===verificationLimits.nanoCpus&&h.PidsLimit===verificationLimits.pids&&h.LogConfig?.Type==='local'&&h.LogConfig.Config?.['max-size']==='1m'&&h.LogConfig.Config?.['max-file']==='1'&&h.LogConfig.Config?.compress==='false';
  const isolation=h?.NetworkMode==='none'&&h.ReadonlyRootfs===true&&h.Privileged===false&&h.IpcMode==='private'&&h.CgroupnsMode==='private'&&h.Runtime==='runc'&&h.Init===true&&h.RestartPolicy?.Name==='no'&&!h.CapAdd?.length&&h.CapDrop?.length===1&&h.CapDrop[0].toUpperCase()==='ALL'&&h.SecurityOpt?.length===1&&/^no-new-privileges(?::true)?$/.test(h.SecurityOpt[0])&&!h.Binds?.length&&!h.Devices?.length&&!h.DeviceRequests?.length&&!h.VolumesFrom?.length&&!h.PidMode&&h.UsernsMode!=='host'&&!h.PublishAllPorts&&!Object.keys(h.PortBindings??{}).length;
  const files=bind.length===1&&sameMountSource(bind[0].Source,receipt.snapshot)&&bind[0].Destination==='/work'&&bind[0].RW===false&&!others.some(m=>m.Type!=='tmpfs'||m.Destination!=='/tmp')&&Object.keys(h?.Tmpfs??{}).length===1&&h.Tmpfs['/tmp']==='rw,noexec,nosuid,nodev,size=67108864,mode=1777';
  if(!identity||!command||!limits||!isolation||!files||beforeStart&&info.State?.Status!=='created')fail('container_identity_unverified');
  return info;
}

export function decodeDockerLog(buffer){
  const out=[];let offset=0,total=0;
  while(offset<buffer.length){
    if(buffer.length-offset<8||![1,2].includes(buffer[offset])||buffer.subarray(offset+1,offset+4).some(v=>v!==0))fail('invalid_runtime_output');
    const length=buffer.readUInt32BE(offset+4);offset+=8;total+=length;
    if(total>verificationLimits.output||length>buffer.length-offset)fail('runtime_output_limit');
    out.push({stream:buffer[offset-8]===1?'stdout':'stderr',data:buffer.subarray(offset,offset+length)});offset+=length;
  }
  return Object.fromEntries(['stdout','stderr'].map(stream=>[stream,Buffer.concat(out.filter(v=>v.stream===stream).map(v=>v.data)).toString('utf8')]));
}

// Local Unix socket or fixed local Docker Desktop named pipe. No CLI context,
// Docker config, registry login/pull,
// inherited environment, TCP endpoint, plugin, or arbitrary daemon request API.
export function makeDockerRuntime({socketPath=defaultDockerSocket}={}){
  if(!['linux','win32'].includes(process.platform)||typeof socketPath!=='string'||/[\x00-\x1f]/.test(socketPath))fail();
  let socket;
  if(process.platform==='win32'){
    // Never accept a remote UNC pipe, TCP endpoint or arbitrary service pipe.
    if(!['\\\\.\\pipe\\docker_engine','\\\\.\\pipe\\dockerDesktopLinuxEngine'].includes(socketPath))fail();
  }else{
    if(!isAbsolute(socketPath))fail();socket=lstatSync(socketPath,{bigint:true});
    if(!socket.isSocket()||socket.isSymbolicLink()||(socket.mode&2n)!==0n||![0n,BigInt(process.getuid())].includes(socket.uid))fail();
  }
  function checkSocket(){if(!socket)return;const s=lstatSync(socketPath,{bigint:true});if(!s.isSocket()||s.dev!==socket.dev||s.ino!==socket.ino)fail();}
  function api(path,{method='GET',body,signal,timeoutMs=10000,raw=false,missing=false}={}){
    checkSocket();
    return new Promise((resolve,reject)=>{
      const payload=body===undefined?null:Buffer.from(JSON.stringify(body));let done=false,timer;
      const finish=(error,value)=>{if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);error?reject(error):resolve(value);};
      const error=code=>Object.assign(new LoopError(503,'Verifikationsruntime-Anfrage fehlgeschlagen.'),{code});
      const req=httpRequest({socketPath,path:'/v1.45'+path,method,headers:payload?{'content-type':'application/json','content-length':payload.length}:{}},res=>{
        const chunks=[];let size=0;
        res.on('data',chunk=>{size+=chunk.length;if(size>(raw?verificationLimits.output*2:1024*1024)){req.destroy();finish(error('runtime_output_limit'));}else chunks.push(chunk);});
        res.on('error',()=>finish(error('runtime_unavailable')));
        res.on('end',()=>{
          if(missing&&res.statusCode===404){finish(null,null);return;}
          const data=Buffer.concat(chunks);
          if(res.statusCode<200||res.statusCode>=300){
            const failure=error('runtime_unavailable');
            // Private diagnostic for explicit local fixture debugging only;
            // never included in public errors, receipts, audit or server logs.
            let detail='';try{detail=JSON.parse(data.toString('utf8')).message??'';}catch{/* Non-JSON daemon failure. */}
            Object.defineProperty(failure,'runtimeDiagnostic',{value:String(detail).slice(0,4096)});
            Object.defineProperty(failure,'runtimeStatus',{value:res.statusCode});
            finish(failure);return;
          }
          try{finish(null,raw?data:data.length?JSON.parse(data.toString('utf8')):null);}catch{finish(error('invalid_runtime_output'));}
        });
      });
      const abort=()=>{req.destroy();finish(error('cancelled'));};
      timer=setTimeout(()=>{req.destroy();finish(error('runtime_timeout'));},timeoutMs);
      req.on('error',()=>finish(error('runtime_unavailable')));
      if(signal?.aborted){abort();return;}signal?.addEventListener('abort',abort,{once:true});req.end(payload);
    });
  }
  async function owned(receipt,options){const info=await api('/containers/'+encodeURIComponent(receipt.container_id??receipt.name)+'/json',{...options,missing:true});return info?assertContainer(receipt,info):null;}
  return {
    async inspect(receipt){const info=await owned(receipt);return info?{id:info.Id,running:info.State?.Running===true,status:info.State?.Status,exitCode:info.State?.ExitCode}:null;},
    async prepare(image,signal){
      if(!pinnedImage(image))fail('invalid_image');
      const info=await api('/info',{signal});
      if(info.OSType!=='linux'||info.CgroupVersion!=='2'||info.CgroupDriver==='none'||info.MemoryLimit!==true||info.SwapLimit!==true||info.PidsLimit!==true||(info.CpuCfsQuota??info.CPUCfsQuota)!==true||!info.SecurityOptions?.some(v=>v.startsWith('name=seccomp'))||!info.Runtimes?.runc)fail('runtime_limits_unavailable');
      const i=await api('/images/'+encodeURIComponent(image)+'/json',{signal});
      if(!digest(i.Id)||i.Os!=='linux'||Object.keys(i.Config?.Volumes??{}).length)fail('invalid_image');
      return {imageId:i.Id,architecture:i.Architecture,cgroupVersion:info.CgroupVersion};
    },
    async create(receipt,command,signal){
      const spec=containerSpec({imageId:receipt.image_id,snapshot:receipt.snapshot,id:receipt.id,runId:receipt.run_id,command});
      const result=await api('/containers/create?name='+encodeURIComponent(receipt.name),{method:'POST',body:spec,signal});
      if(!/^[a-f0-9]{64}$/.test(result?.Id??'')||result.Warnings?.length)fail('runtime_configuration_warning');
      const info=await owned({...receipt,container_id:result.Id},{signal});assertContainer({...receipt,container_id:result.Id},info,{beforeStart:true});return result.Id;
    },
    async start(receipt,signal){const info=await owned(receipt,{signal});assertContainer(receipt,info,{beforeStart:true});await api('/containers/'+info.Id+'/start',{method:'POST',signal});},
    async wait(receipt,signal,timeoutMs){await api('/containers/'+receipt.container_id+'/wait?condition=not-running',{method:'POST',signal,timeoutMs});const info=await owned(receipt,{signal});if(!info||info.State?.Running||info.State?.Status==='created'||!Number.isInteger(info.State?.ExitCode))fail('runtime_state_unverified');const logs=decodeDockerLog(await api('/containers/'+info.Id+'/logs?stdout=1&stderr=1',{signal,raw:true}));return {exitCode:info.State.ExitCode,oomKilled:info.State.OOMKilled===true,...logs};},
    async cleanup(receipt){
      let info=await owned(receipt);if(!info)return {absent:true};
      if(info.State?.Running){await api('/containers/'+info.Id+'/kill?signal=KILL',{method:'POST'});info=await owned({...receipt,container_id:info.Id});if(info?.State?.Running)fail('cleanup_unverified');}
      if(info)await api('/containers/'+info.Id+'?v=1',{method:'DELETE',missing:true});
      return {absent:true};
    }
  };
}
