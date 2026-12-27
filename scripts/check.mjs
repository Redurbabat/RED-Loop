import {readFile, readdir} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import xcode from 'xcode';
import YAML from 'yaml';
import {unzipSync} from 'fflate';
async function walk(dir) { return (await Promise.all((await readdir(dir,{withFileTypes:true})).map(e=>e.isDirectory()?walk(`${dir}/${e.name}`):`${dir}/${e.name}`))).flat(); }
const files=(await Promise.all(['web','hub','local','cloudflare','userscripts','scripts','tests'].map(walk))).flat();
for(const file of files.filter(f=>/\.(mjs|js)$/.test(f))){const r=spawnSync(process.execPath,['--check',file],{encoding:'utf8'});assert.equal(r.status,0,`${file}: ${r.stderr}`);}
for(const file of (await walk('ios')).filter(f=>f.endsWith('.json'))) JSON.parse(await readFile(file,'utf8'));
const p=xcode.project('ios/REDLoop.xcodeproj/project.pbxproj'); p.parseSync();
assert.equal(Object.keys(p.pbxNativeTargetSection()).filter(k=>!k.endsWith('_comment')).length,3);
const manifest=JSON.parse(await readFile('ios/REDLoopExtension/Resources/manifest.json','utf8'));
assert.equal(manifest.manifest_version,3);assert.ok(!manifest.host_permissions.includes('<all_urls>'));
const canonical=await readFile('userscripts/red-loop.user.js','utf8');
assert.equal(canonical,await readFile('ios/REDLoopExtension/Resources/red-loop.user.js','utf8'),'Run npm run build to sync the content script');
assert.equal(canonical,await readFile('ios/REDLoop/Resources/red-loop-webview.js','utf8'),'Run npm run build to sync the bundled in-app script');
assert.equal(canonical,await readFile('dist/red-loop-webview.js','utf8'),'Run npm run build to publish the in-app script');
assert.equal(canonical,await readFile('android/app/src/main/assets/red-loop-webview.js','utf8'),'Run npm run build to sync the bundled Android script');
const releasePem = await readFile('ios/REDLoop/Resources/release-public.pem','utf8');
const hasTrust = await readFile('release/release-public.pem','utf8').catch(e=>e.code==='ENOENT'?null:Promise.reject(e));
assert.equal(releasePem,hasTrust??'','Run npm run build to sync the trusted iOS public key');
assert.match(canonical,/'ios-webview', 'android-webview'/,'Both native hosts must stay accepted by the canonical script');
assert.match(canonical,/rl-autostart/,'The automatic start must stay in the canonical script');
assert.match(canonical,/RED_LOOP_RUECKFRAGE/,'The question marker must stay in both presets');
assert.match(canonical,/__RED_LOOP_HOST__/,'The in-app host hook must stay in the canonical script');
assert.match(canonical,/chat\.openai\.com'\]\.includes\(location\.hostname\)/,'The canonical script must keep its origin guard');
YAML.parse(await readFile('codemagic.yaml','utf8'));
for (const file of (await walk('.github/workflows')).filter(f=>/\.ya?ml$/.test(f))) YAML.parse(await readFile(file,'utf8'));
// Android: well-formed resources and the pieces a background run depends on.
// Windows may expose an inactive Microsoft Store python3 alias even when Python
// is installed as python.exe or through the standard py launcher.
const pythonCandidates=process.env.PYTHON?[[process.env.PYTHON]]:process.platform==='win32'?[['python3'],['python'],['py','-3']]:[['python3'],['python']];
const python=pythonCandidates.find(([command,...args])=>spawnSync(command,[...args,'-I','-c','import xml.etree.ElementTree'],{encoding:'utf8',timeout:10000,windowsHide:true}).status===0);
assert.ok(python,'Python 3 with ElementTree is required; set PYTHON to its executable path.');
for (const file of (await walk('android/app/src/main/res')).filter(f=>f.endsWith('.xml')).concat('android/app/src/main/AndroidManifest.xml')) {
  const parsed=spawnSync(python[0],[...python.slice(1),'-I','-c','import sys,xml.etree.ElementTree as E;E.parse(sys.argv[1])',file],{encoding:'utf8',timeout:10000,windowsHide:true});
  assert.equal(parsed.status,0,`${file}: ${parsed.stderr}`);
}
const manifestXml=await readFile('android/app/src/main/AndroidManifest.xml','utf8');
for (const required of ['android.permission.FOREGROUND_SERVICE','android.permission.WAKE_LOCK','android.permission.SYSTEM_ALERT_WINDOW','android.permission.RECEIVE_BOOT_COMPLETED','android:foregroundServiceType="specialUse"','.LoopService','.MainActivity','.BootReceiver'])
  assert.ok(manifestXml.includes(required),`AndroidManifest.xml is missing ${required}`);
assert.ok(!manifestXml.includes('android:usesCleartextTraffic="true"'),'The Android app must stay HTTPS only');
for (const source of ['LoopState.kt','ScriptSource.kt','ChatSession.kt','LoopService.kt','MainActivity.kt','OverlayHost.kt','BootReceiver.kt'])
  await readFile(`android/app/src/main/java/com/bbtred/redloop/${source}`,'utf8');
// A chat gives its view back under memory pressure, so webView is nullable.
// Nothing outside ChatSession may dereference it directly.
for (const source of ['LoopService.kt','MainActivity.kt','BootReceiver.kt','OverlayHost.kt']) {
  const text=await readFile(`android/app/src/main/java/com/bbtred/redloop/${source}`,'utf8');
  const direct=text.split('\n').map((line,index)=>({line,index})).filter(({line})=>/\.webView\.[A-Za-z]/.test(line));
  assert.equal(direct.length,0,`${source}: webView is nullable outside ChatSession, use ?. or let — line ${direct[0]?.index+1}: ${direct[0]?.line.trim()}`);
}
await readFile('android/gradle/wrapper/gradle-wrapper.jar');
console.log('Android manifest, resources, sources and Gradle wrapper checked. This is not an Android build.');
console.log('JavaScript syntax, JSON, YAML, Xcode project structure and shared extension source checked. This is not an iOS build.');
const zip=unzipSync(await readFile('dist/red-loop-browser-extension.zip'));
assert.ok(zip['manifest.json'] && zip['popup.html'] && zip['icon.png']);
assert.equal(new TextDecoder().decode(zip['red-loop.user.js']),await readFile('userscripts/red-loop.user.js','utf8'));
console.log('Windows ZIP checked: manifest at root, required resources present, canonical content script.');
