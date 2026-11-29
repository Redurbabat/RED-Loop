import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {codingFixture,editResponse} from '../helpers/local-coding-fixture.mjs';
import {makeDockerRuntime,pinnedImage,defaultDockerSocket} from '../../local/docker-runtime.mjs';
import {makeVerification,makeVerificationRecovery} from '../../local/verification.mjs';
import {sdkEnvironment} from '../../local/sdk-planners.mjs';

const image=process.env.RED_LOOP_TEST_DOCKER_IMAGE,socketPath=process.env.RED_LOOP_DOCKER_SOCKET??defaultDockerSocket;
assert.equal(['linux','win32'].includes(process.platform),true,'Real Docker acceptance requires a supported host and must not silently skip.');
assert.equal(pinnedImage(image),true,'Preload an explicit official Node image and supply its immutable RepoDigest.');
const backend=makeDockerRuntime({socketPath});
// Only these non-sensitive fixture requests opt into private daemon diagnostics.
const runtime=Object.fromEntries(Object.entries(backend).map(([method,fn])=>[method,async(...args)=>{try{return await fn(...args);}catch(error){console.error('Fixture Docker '+method+' failed:',error.code,error.runtimeStatus??'',error.runtimeDiagnostic??'');throw error;}}]));

async function prepared(testSource,options={}){
  const f=codingFixture({plan:editResponse});
  try{
    mkdirSync(join(f.workspace.path,'tests'));writeFileSync(join(f.workspace.path,'tests/fixture.test.mjs'),testSource);writeFileSync(join(f.workspace.path,'.env'),'private-host-data-must-not-be-mounted');
    f.authorize(['fixture.txt'],['fixture.txt','tests/fixture.test.mjs']);const claim=f.claim();const result=await f.coding.execute(claim);f.automation.finish(claim,result,f.coding.observe(f.run.id));
    const directory=join(f.directory,'red-loop-local-data','verification-snapshots');
    const verification=makeVerification(f.store,{automation:f.automation,workspaces:f.workspaces,coding:f.coding,runtime,directory,image,...options});
    return {...f,verification,directory,body:()=>({confirmed:true,requestId:randomUUID(),expectedHead:f.base,command:['node','--test','tests/fixture.test.mjs']}),async dispose(){await makeVerificationRecovery(f.store,{runtime,directory}).tick({all:true});f.close();}};
  }catch(error){f.close();throw error;}
}

const boundaryTest=`
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {networkInterfaces} from 'node:os';
import {connect} from 'node:net';
assert.equal(readFileSync('/work/fixture.txt','utf8'),'updated');
assert.equal(process.getuid(),65534);assert.equal(process.getgid(),65534);
for(const path of ['/work/.env','/work/.git','/work/loop.sqlite','/var/run/docker.sock'])assert.equal(existsSync(path),false);
assert.equal(process.env.RED_LOOP_TEST_PRIVATE_SENTINEL,undefined);
assert.throws(()=>writeFileSync('/work/fixture.txt','overwrite'));
const status=readFileSync('/proc/self/status','utf8');
assert.match(status,/NoNewPrivs:\\s+1/);assert.match(status,/CapEff:\\s+0+/);assert.match(status,/Seccomp:\\s+2/);
assert.equal(readFileSync('/sys/fs/cgroup/memory.max','utf8').trim(),'536870912');
assert.equal(readFileSync('/sys/fs/cgroup/pids.max','utf8').trim(),'64');
assert.deepEqual(readFileSync('/sys/fs/cgroup/cpu.max','utf8').trim().split(/\\s+/),['100000','100000']);
assert.equal(Object.keys(networkInterfaces()).some(name=>name!=='lo'),false);
const error=await new Promise(resolve=>{const socket=connect({host:'198.51.100.1',port:9});socket.on('error',e=>resolve(e.code));socket.on('connect',()=>{socket.destroy();resolve('connected');});socket.setTimeout(1000,()=>{socket.destroy();resolve('timeout');});});
assert.ok(['ENETUNREACH','EHOSTUNREACH','ENETDOWN'].includes(error),error);
console.log('actual isolated fixture passed');
`;

test('actual container proves nonroot, no inherited secrets/network, read-only source and enforced cgroup limits',{timeout:180000},async()=>{
  const f=await prepared(boundaryTest),previous=process.env.RED_LOOP_TEST_PRIVATE_SENTINEL;process.env.RED_LOOP_TEST_PRIVATE_SENTINEL=randomUUID();
  try{
    const body=f.body(),result=await f.verification.create(f.run.id,body);assert.equal(result.state,'finished',JSON.stringify(result));assert.equal(result.result.passed,true,JSON.stringify(result));assert.equal(result.result.hostPlatform,process.platform);assert.equal(result.cleanup_pending,0);assert.match(result.result.stdout,/actual isolated fixture passed/);
    assert.equal(f.coding.observe(f.run.id).tests[0].passed,true);assert.equal(f.automation.get(f.run.id).state,'review');assert.equal(f.git('rev-parse','HEAD'),f.base);
    assert.equal((await f.verification.create(f.run.id,body)).id,result.id);const row=f.store.db.prepare('SELECT * FROM loop_verifications WHERE id=?').get(result.id);assert.equal(await runtime.inspect({...row,command:JSON.parse(row.command)}),null);assert.equal(existsSync(row.snapshot),false);
  }finally{if(previous===undefined)delete process.env.RED_LOOP_TEST_PRIVATE_SENTINEL;else process.env.RED_LOOP_TEST_PRIVATE_SENTINEL=previous;await f.dispose();}
});

test('actual failing container and killed timed-out command never certify completion',{timeout:180000},async()=>{
  const f=await prepared('process.exit(9);');
  try{
    // Run the script directly for a known container exit code. node --test
    // aggregates a failing child script into its own exit 1.
    const failed=await f.verification.create(f.run.id,{...f.body(),command:['node','tests/fixture.test.mjs']});assert.equal(failed.state,'finished',JSON.stringify(failed));assert.equal(failed.result.exitCode,9);assert.equal(failed.result.passed,false);
    let actuallyStarted=false;
    const timedRuntime={...runtime,async start(row,signal){await runtime.start(row,signal);actuallyStarted=(await runtime.inspect(row))?.running===true;}};
    const timed=makeVerification(f.store,{automation:f.automation,workspaces:f.workspaces,coding:f.coding,runtime:timedRuntime,directory:f.directory,image,timeoutMs:5000});
    const result=await timed.create(f.run.id,{...f.body(),command:['node','-e','setInterval(()=>{},1000)']});assert.equal(actuallyStarted,true,'A live process must be observed before timeout, not just a cancelled create.');assert.equal(result.state,'cancelled',JSON.stringify(result));assert.equal(result.error,'timeout');assert.equal(result.cleanup_pending,0);assert.equal(result.result,null);
    const row=f.store.db.prepare('SELECT * FROM loop_verifications WHERE id=?').get(result.id);assert.equal(await runtime.inspect({...row,command:JSON.parse(row.command)}),null);assert.equal(f.automation.get(f.run.id).state,'review');
  }finally{await f.dispose();}
});

test('independent watchdog stops only its verified actual container after an abrupt host-process crash',{timeout:180000},async()=>{
  const f=await prepared('process.exit(0);');
  try{
    const body={...f.body(),command:['node','-e','setInterval(()=>{},1000)']};
    const crashed=spawnSync(process.execPath,[fileURLToPath(new URL('../helpers/local-verification-crash.mjs',import.meta.url))],{env:sdkEnvironment(),input:JSON.stringify({db:f.db,checkout:f.checkout,directory:dirnameOfSnapshots(f.directory),runId:f.run.id,body,image,socketPath}),encoding:'utf8',timeout:60000,maxBuffer:128*1024});
    assert.equal(crashed.status,77,crashed.error?.message??crashed.stderr);
    const raw=f.store.db.prepare('SELECT * FROM loop_verifications WHERE request_id=?').get(body.requestId),row={...raw,command:JSON.parse(raw.command)};assert.equal(row.state,'running');assert.equal((await runtime.inspect(row)).running,true);
    f.store.db.prepare('UPDATE loop_verifications SET deadline=0 WHERE id=?').run(row.id);
    const watchdog=spawnSync(process.execPath,[fileURLToPath(new URL('../../local/watchdog.mjs',import.meta.url)),'--once'],{cwd:dirnameOfSnapshots(f.directory),env:{...sdkEnvironment(),RED_LOOP_LOCAL_DB:f.db,RED_LOOP_VERIFY_IMAGE:image,RED_LOOP_DOCKER_SOCKET:socketPath},encoding:'utf8',timeout:60000,maxBuffer:128*1024});
    assert.equal(watchdog.status,0,watchdog.error?.message??watchdog.stderr);const report=JSON.parse(watchdog.stdout.trim());assert.equal(report.verification.cleaned,1);assert.equal(await runtime.inspect(row),null);assert.equal(existsSync(row.snapshot),false);assert.equal(f.verification.get(row.id).state,'cancelled');assert.equal(f.git('rev-parse','HEAD'),f.base);
  }finally{await f.dispose();}
});

function dirnameOfSnapshots(path){return join(path,'..','..');}
