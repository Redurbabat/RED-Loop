import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {Store} from '../../local/store.mjs';
import {makeServer} from '../../local/server.mjs';
import {makeAutomation} from '../../local/automation.mjs';
import {makeAlwaysOn} from '../../local/always-on.mjs';
import {makeManager} from '../../local/manager.mjs';

const owner='o'.repeat(64),reader='r'.repeat(64);
let store,server,url;
test.beforeEach(async()=>{
 store=new Store(':memory:');
 server=makeServer({store,token:owner,readToken:reader});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 url='http://127.0.0.1:'+server.address().port;
});
test.afterEach(async()=>{
 if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
 store?.close();
});
test('local dashboard registers chat, manages task, and pauses safely',async({page})=>{
 await page.goto(url);
 await page.locator('#token').fill(owner);
 await page.locator('#connect').click();
 await expect(page.locator('#workspace')).toBeVisible();
 const chat=page.locator('#chat');
 await chat.locator('[name=title]').fill('Test project');
 await chat.locator('[name=url]').fill('https://chatgpt.com/c/12345678');
 await chat.getByRole('button',{name:'Speichern',exact:true}).click();
 await expect(page.locator('#chat-list')).toContainText('Test project');
 const job=page.locator('#job');
 await job.locator('[name=chatId]').selectOption({label:'Test project'});
 await job.locator('[name=title]').fill('Release check');
 await job.locator('[name=goal]').fill('Improve the tests');
 await job.locator('[name=repository]').fill('owner/repo');
 await job.locator('[name=branch]').fill('feature/test');
 await job.locator('[name=tasks]').fill('First task | Test passes\nSecond task | Review done');
 await job.getByRole('button',{name:'Auftrag speichern'}).click();
 const detail=page.locator('#detail');
 await expect(detail.getByRole('heading',{name:'Release check'})).toBeVisible();
 await expect(detail.getByText('paused · owner/repo @ feature/test')).toBeVisible();
 await detail.getByRole('button',{name:'Starten',exact:true}).click();
 await detail.getByRole('button',{name:'Nächste Aufgabe vorbereiten'}).click();
 await expect(detail.getByText('Vorbereitete Nachricht – manuell senden')).toBeVisible();
 await expect(detail.locator('pre').first()).toContainText('First task');
 page.once('dialog',dialog=>dialog.accept());
 await page.locator('#pause-all').click();
 await expect(detail.getByText('paused · owner/repo @ feature/test')).toBeVisible();
 await expect(detail.getByText('Vorbereitete Nachricht – manuell senden')).toHaveCount(0);
 const data=store.get(store.jobs()[0].id);
 expect(data.tasks.find(t=>t.title==='First task').state).toBe('active');
 await page.locator('#disconnect').click();
 await expect(page.locator('#workspace')).toBeHidden();
 await expect(page.locator('#detail')).toBeEmpty();
});
test('reader credential cannot unlock owner dashboard',async({page})=>{
 await page.goto(url);
 await page.locator('#token').fill(reader);
 await page.locator('#connect').click();
 await expect(page.locator('#status')).toContainText('Owner-Token erforderlich');
 await expect(page.locator('#workspace')).toBeHidden();
});

test('Always-on owner can register agent, configure policy and create a manual rule',async({page})=>{
  server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  const automation=makeAutomation(store),provider='fixture:review';
  const wake=makeAlwaysOn(store,automation,{enabled:true,provider});
  const job=store.create({title:'Wake project',goal:'Review fixture',repository:'owner/wake',branch:'feature/review',tasks:[{title:'Review change',acceptance:'Owner reads report'}]}).job;
  store.action(job.id,{revision:job.revision,action:'start'});
  server=makeServer({store,token:owner,readToken:reader,automation,alwaysOn:wake});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));url='http://127.0.0.1:'+server.address().port;
  page.on('dialog',d=>d.accept());
  await page.goto(url);await page.locator('#token').fill(owner);await page.locator('#connect').click();
  await expect(page.locator('#wake-create')).toBeVisible();
  await page.locator('#wake-agent-setup summary').click();
  await page.locator('#wake-agent-name').fill('Reviewer');
  await page.locator('#wake-provider').selectOption(provider);
  await page.locator('#wake-agent-submit').click();
  await expect(page.locator('#wake-agent option')).toHaveText(['Agent auswählen','Reviewer · '+provider]);
  await page.locator('#wake-load').click();
  await page.locator('#wake-job').selectOption(job.id);
  await expect(page.locator('#wake-policy-status')).toContainText('Keine Richtlinie');
  await page.locator('#wake-policy-setup summary').click();
  await page.locator('#wake-policy-provider').selectOption(provider);
  await page.locator('#wake-policy-submit').click();
  await expect(page.locator('#wake-policy-status')).toContainText('Richtlinie: '+provider);
  await page.locator('#wake-agent').selectOption(automation.agents()[0].id);
  await page.locator('#wake-tasks').selectOption({label:'Review change'});
  await page.locator('#wake-trigger').selectOption('manual');
  await expect(page.locator('#wake-interval')).toBeDisabled();
  await page.locator('#wake-submit').click();
  await expect(page.locator('#wake-rules')).toContainText('Wake project');
  await expect(page.locator('#wake-counts')).toContainText('1 aktiv');
  await page.locator('#wake-filter').selectOption('paused');
  await expect(page.locator('#wake-rules')).toContainText('Keine passenden Regeln');
  await page.locator('#wake-filter').selectOption('active');
  await page.getByRole('button',{name:'Ereignis auslösen',exact:true}).click();
  await expect(page.locator('#wake-events')).toContainText('Eingereiht');
  await expect(page.locator('#wake-rules')).toContainText('Keine passenden Regeln');
  assertWake();
  function assertWake(){expect(automation.runs()).toHaveLength(1);expect(automation.runs()[0].state).toBe('queued');}
  await page.locator('#disconnect').click();
  await expect(page.locator('#wake-rules')).toBeEmpty();
  await expect(page.locator('#wake-events')).toBeEmpty();
});
test('disabled Always-on does not offer automatic task authorization',async({page})=>{
  await page.goto(url);await page.locator('#token').fill(owner);await page.locator('#connect').click();
  await expect(page.locator('#wake-status')).toContainText('Always-on deaktiviert');
  await expect(page.locator('#wake-create')).toBeHidden();
  await expect(page.locator('#wake-rules')).toContainText('Keine passenden Regeln');
});

async function archiveFixture(page,count){
  server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  const automation=makeAutomation(store),provider='fixture:archive';
  const agent=automation.register({confirmed:true,requestId:randomUUID(),name:'Archive reviewer',role:'review',provider});
  const wake=makeAlwaysOn(store,automation,{enabled:true,provider});
  const job=store.create({title:'Archive project',goal:'Review fixture',repository:'owner/archive',branch:'main',tasks:[{title:'Review',acceptance:'Owner reviews'}]}).job;
  automation.configure(job.id,{confirmed:true,revision:job.revision,provider});
  store.action(job.id,{revision:store.get(job.id).job.revision,action:'start'});
  const d=store.get(job.id),rule=wake.create({confirmed:true,requestId:randomUUID(),jobId:job.id,revision:d.job.revision,agentId:agent.id,taskIds:[d.tasks[0].id],trigger:'manual'});
  store.tx(()=>{
    const insert=store.db.prepare("INSERT INTO wake_events(id,rule_id,source_key,state,reason,created) VALUES(?,?,?,'ignored','fixture',?)");
    for(let i=0;i<count;i++)insert.run(randomUUID(),rule.id,'fixture-'+i,Date.now());
  });
  server=makeServer({store,token:owner,readToken:reader,automation,alwaysOn:wake});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));url='http://127.0.0.1:'+server.address().port;
  page.on('dialog',d=>d.accept());
  await page.goto(url);await page.locator('#token').fill(owner);await page.locator('#connect').click();
  await expect(page.locator('#wake-counts')).toContainText(count+' / 10000 Archiv-Ereignisse');
}
test('browser exports every retained event across pages without including the server token',async({page})=>{
  await archiveFixture(page,205);
  const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#wake-export').click()]);
  expect(download.suggestedFilename()).toBe('red-loop-always-on-archive.json');
  const raw=await readFile(await download.path(),'utf8'),data=JSON.parse(raw);
  expect(data.scope).toBe('all_retained_events_at_first_page');
  expect(data.events).toHaveLength(205);
  expect(new Set(data.events.map(e=>e.id)).size).toBe(205);
  expect(data.rules).toHaveLength(1);
  expect(Date.parse(data.rulesObservedAt)).toBeLessThanOrEqual(Date.parse(data.exportedAt));
  expect(raw.includes(owner)).toBe(false);
  await expect(page.locator('#wake-export')).toBeEnabled();
});
test('browser rejects invalid archive pagination instead of offering a partial download',async({page})=>{
  await archiveFixture(page,201);
  await page.route('**/api/v1/always-on/archive',route=>route.fulfill({status:200,json:{events:[],nextCursor:'invalid',pageSize:200,upperCursor:null}}));
  let downloads=0;page.on('download',()=>downloads++);
  await page.locator('#wake-export').click();
  await expect(page.locator('#status')).toContainText('Ungültige Archiv-Fortsetzung');
  await expect(page.locator('#wake-export')).toBeEnabled();
  expect(downloads).toBe(0);
});

test('manager dashboard provisions reviewed roles without starting the paused project',async({page})=>{
  server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  const automation=makeAutomation(store),provider='fixture:team';
  const wake=makeAlwaysOn(store,automation,{enabled:true,provider});
  const manager=makeManager(store,{inspectRepository:()=>({repository:'owner/team',commit:'a'.repeat(40)})});
  const plan=await manager.create({confirmed:true,requestId:randomUUID(),title:'Team plan',goal:'Review selected work',repository:'owner/team',branch:'codex/team',mode:'manual',plan:{summary:'Two bounded reviews',tasks:[
    {key:'a',title:'Review architecture',acceptance:'Owner checks evidence',role:'architecture',priority:5,dependencies:[]},
    {key:'b',title:'Review backend',acceptance:'Owner checks report',role:'backend',priority:4,dependencies:['a']}
  ]}});
  const applied=manager.apply(plan.id,{confirmed:true}).job;
  automation.configure(applied.job.id,{confirmed:true,revision:applied.job.revision,provider});
  server=makeServer({store,token:owner,readToken:reader,manager,automation,alwaysOn:wake});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));url='http://127.0.0.1:'+server.address().port;
  page.on('dialog',d=>d.accept());
  await page.goto(url);await page.locator('#token').fill(owner);await page.locator('#connect').click();
  await page.locator('#manager-load').click();await page.locator('#manager-plan').selectOption(plan.id);
  await expect(page.locator('#manager-plan-detail')).toContainText('Two bounded reviews');
  await expect(page.locator('#manager-staff-submit')).toBeEnabled();
  await page.locator('#manager-staff-tasks').selectOption(applied.tasks.map(t=>t.id));
  await page.locator('#manager-staff-submit').click();
  await expect(page.locator('#manager-team')).toContainText('2 Rollen · 2 Aufgaben');
  await expect(page.locator('#manager-staff-form')).toBeHidden();
  expect(automation.agents()).toHaveLength(2);
  expect(wake.list().rules).toHaveLength(2);
  expect(store.get(applied.job.id).job.state).toBe('paused');
  expect(automation.runs()).toHaveLength(0);
  await page.locator('#disconnect').click();await expect(page.locator('#manager-team')).toBeEmpty();
});
