import {spawn,spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {LoopError} from './store.mjs';
import {sameDirectory} from './path-identity.mjs';
import {StringDecoder} from 'node:string_decoder';

// Supported read-only app-server RPC. No thread, model, login, config write,
// approval or token-refresh call is made. Never log the returned config: user
// provider configuration can contain private headers and endpoints.
export function readCodexConfig({environment,configOverrides,workingDirectory,signal,spawnProcess=spawn,timeoutMs=10000,cleanupTimeoutMs=6000}) {
  return new Promise((resolve,reject)=>{
    const args=[fileURLToPath(new URL('../node_modules/@openai/codex/bin/codex.js',import.meta.url))];
    for(const value of configOverrides)args.push('-c',value);
    args.push('app-server','--listen','stdio://');
    let child,buffer='',total=0,finished=false,settled=false,timer,cleanupTimer;
    const decoder=new StringDecoder('utf8');
    const failure=()=>{const error=new LoopError(503,'Effektive Codex-Berechtigungen konnten nicht sicher geprüft werden.');error.code='policy_unavailable';return error;};
    const settle=(error,value)=>{
      if(settled)return;settled=true;finished=true;clearTimeout(timer);clearTimeout(cleanupTimer);
      signal?.removeEventListener('abort',cancel);
      if(signal?.aborted)error=failure();
      error?reject(error):resolve(value);
    };
    const finish=(error,value)=>{
      if(finished)return;finished=true;clearTimeout(timer);
      if(!child){settle(error,value);return;}
      // A config response is not proof that the CLI or its descendants have
      // released their pipes and directory handles. Do not resolve before close.
      child.once('close',()=>settle(error,value));
      cleanupTimer=setTimeout(()=>settle(failure()),cleanupTimeoutMs);
      try{
        child.stdin.end();
        if(Number.isSafeInteger(child.pid)&&child.pid>0&&child.exitCode==null&&child.signalCode==null){
          if(process.platform==='win32')spawnSync('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore',timeout:5000});
          else {try{process.kill(-child.pid,'SIGTERM');}catch{/* Process may have just exited. */}}
        }
        child.kill();
      }catch{settle(failure());}
    };
    const cancel=()=>finish(failure());
    if(!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>60000||!Number.isSafeInteger(cleanupTimeoutMs)||cleanupTimeoutMs<1||cleanupTimeoutMs>15000){settle(failure());return;}
    if(signal?.aborted){finish(failure());return;}
    try{
      child=spawnProcess(process.execPath,args,{cwd:workingDirectory,env:environment,stdio:['pipe','pipe','pipe'],windowsHide:true,detached:process.platform!=='win32'});
      timer=setTimeout(cancel,timeoutMs);
      signal?.addEventListener('abort',cancel,{once:true});
      child.on('error',cancel);child.on('close',()=>{if(!finished)settle(failure());});
      child.stdin.on('error',cancel);
      const send=value=>child.stdin.write(JSON.stringify(value)+'\n');
      child.stderr.on('data',chunk=>{total+=chunk.length;if(total>2*1024*1024)cancel();});
      child.stdout.on('data',chunk=>{
        if(finished)return;total+=chunk.length;if(total>2*1024*1024){cancel();return;}
        buffer+=decoder.write(chunk);let line;
        while((line=buffer.indexOf('\n'))>=0){
          const raw=buffer.slice(0,line);buffer=buffer.slice(line+1);let message;
          try{message=JSON.parse(raw);}catch{cancel();return;}
          if(message.error){cancel();return;}
          if(message.id===1){
            send({method:'initialized'});
            send({id:2,method:'config/read',params:{includeLayers:false,cwd:workingDirectory}});
          }else if(message.id===2){finish(null,message.result?.config);return;}
          else if(message.id!==undefined){send({id:message.id,error:{code:-32601,message:'Read-only policy probe'}});}
        }
      });
      send({id:1,method:'initialize',params:{clientInfo:{name:'red-loop-policy',version:'1.0.0'},capabilities:{experimentalApi:true}}});
    }catch{finish(failure());}
  });
}

export function assertCodexManagerPolicy(config,workingDirectory) {
  const p=config?.permissions?.red_loop_manager;
  const rules=p?.filesystem;
  // The official config API includes this optional metadata field as null.
  // It is not a path grant; every other filesystem entry remains significant.
  const entries=rules&&typeof rules==='object'?Object.entries(rules).filter(([key,value])=>key!=='glob_scan_max_depth'||value!==null):[];
  const readable=entries.filter(([key])=>key!==':root');
  const oldMode=config?.sandbox_mode;
  const valid=config&&oldMode==null&&config.default_permissions==='red_loop_manager'&&
    !p?.extends&&!p?.credentials&&(!p?.workspace_roots||Object.keys(p.workspace_roots).length===0)&&
    entries.length===2&&rules[':root']==='deny'&&readable.length===1&&readable[0][1]==='read'&&
    (readable[0][0]===workingDirectory||sameDirectory(readable[0][0],workingDirectory))&&
    p.network?.enabled===false&&(!config.mcp_servers||Object.keys(config.mcp_servers).length===0)&&
    ['shell_tool','js_repl','multi_agent','multi_agent_v2','apps'].every(key=>config.features?.[key]===false);
  if(!valid){const error=new LoopError(503,'Codex-Manager-Profil nicht wirksam oder durch ältere Sandbox-Konfiguration übersteuert. Separate geprüfte CLI-Konfiguration erforderlich.');error.code='policy_unverified';throw error;}
  return true;
}
