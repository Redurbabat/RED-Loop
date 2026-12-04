import {test,expect} from '@playwright/test';
import {Store} from '../../local/store.mjs';
import {makeServer} from '../../local/server.mjs';
import {makeAutomation} from '../../local/automation.mjs';
import {makeAlwaysOn} from '../../local/always-on.mjs';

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
