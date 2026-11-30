import {test,expect} from '@playwright/test';
import {Store} from '../../local/store.mjs';
import {makeAutomation} from '../../local/automation.mjs';
import {randomUUID} from 'node:crypto';
import {makeServer} from '../../local/server.mjs';

const owner='o'.repeat(64),reader='r'.repeat(64);
let store,server,url,automation;
test.beforeEach(async()=>{
 store=new Store(':memory:');
 automation=makeAutomation(store);
 server=makeServer({store,automation,token:owner,readToken:reader});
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
 await job.getByText('Aufgabenliste einfügen',{exact:true}).click();
 await job.locator('[name=tasks]').fill('First task | Test passes\nSecond task | Review done');
 await job.getByRole('button',{name:'Auftrag speichern'}).click();
 const detail=page.locator('#detail');
 await expect(detail.getByRole('heading',{name:'Release check'})).toBeVisible();
 await expect(detail.getByText('Pausiert · owner/repo @ feature/test')).toBeVisible();
 await detail.getByRole('button',{name:'Starten',exact:true}).click();
 await detail.getByRole('button',{name:'Nächste Aufgabe vorbereiten'}).click();
 await expect(detail.getByText('Vorbereitete Nachricht – manuell senden')).toBeVisible();
 await expect(detail.locator('pre').first()).toContainText('First task');
 page.once('dialog',dialog=>dialog.accept());
 await page.locator('#pause-all').click();
 await expect(page.locator('#pause-all-result')).toHaveText('1 Auftrag pausiert.');
 await expect(detail.getByText('Pausiert · owner/repo @ feature/test')).toBeVisible();
 page.once('dialog',dialog=>dialog.accept());
 await page.locator('#pause-all').click();
 await expect(page.locator('#pause-all-result')).toHaveText('Keine Aufträge pausiert.');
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

for (const width of [320, 1440]) {
 test('search, card, detail and return at ' + width + 'px', async ({page}) => {
  await page.setViewportSize({width,height:900});
  const branch='feature/'+ 'review'.repeat(17);
  const fixture={title:'Review-Auftrag',goal:'Synthetischer Auftrag für die Prüfung',
   repository:'example/review',tasks:[{title:'Darstellung prüfen',acceptance:'Liste und Detail sind erreichbar'}]};
  const target=store.create({...fixture,branch});
  store.action(target.job.id,{revision:target.job.revision,action:'start'});
  store.create({...fixture,branch:'main'});
  await page.goto(url);
  await page.locator('#token').fill(owner);
  await page.getByRole('button',{name:'Verbinden',exact:true}).click();

  const filters=page.locator('.job-filters');
  const search=filters.getByRole('searchbox');
  await filters.getByRole('combobox',{name:'Repository'}).selectOption(fixture.repository);
  await search.fill(branch.toUpperCase());
  const cards=page.locator('#jobs article');
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText(branch);
  const open=cards.getByRole('button',{name:/Öffnen/});
  await open.focus();
  await page.keyboard.press('Enter');

  const panel=page.locator('#detail-panel');
  await expect(panel.getByRole('heading',{name:fixture.title})).toBeFocused();
  await expect(panel).toContainText(fixture.goal);
  await expect(panel).toContainText(branch);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);

  await panel.getByRole('button',{name:'Zurück zur Auftragsliste'}).focus();
  await page.keyboard.press('Enter');
  await expect(panel).toBeHidden();
  await expect(open).toBeFocused();
  await expect(search).toHaveValue(branch.toUpperCase());
  await expect(filters.getByRole('combobox',{name:'Repository'})).toHaveValue(fixture.repository);
  await expect(cards).toHaveCount(1);
 });
}

test('a green check and a task report do not advance the human approval counter', async ({page}) => {
 const {job}=store.create({title:'Freigabe prüfen',goal:'Nachweis und Freigabe unterscheiden',
  repository:'example/review',branch:'main',tasks:[{title:'Änderung prüfen',acceptance:'Prüflauf bestanden'}]});
 store.action(job.id,{revision:job.revision,action:'start'});
 await page.goto(url);
 await page.locator('#token').fill(owner);
 await page.getByRole('button',{name:'Verbinden',exact:true}).click();
 const card=page.locator('#jobs article');
 const progress=card.getByRole('progressbar',{name:'Freigegebene Aufgaben'});
 await card.getByRole('button',{name:/Öffnen/}).click();
 const detail=page.locator('#detail');
 await detail.getByRole('button',{name:'Nächste Aufgabe vorbereiten'}).click();
 const task=detail.locator('article').filter({hasText:'Prüflauf bestanden'});
 const note=task.getByRole('textbox',{name:'Nachweis oder Begründung'});
 await note.fill('Synthetischer Prüflauf vorbereitet.');
 await task.getByRole('button',{name:'Bericht speichern'}).click();
 await expect(task).toContainText('Synthetischer Prüflauf vorbereitet.');
 await expect(progress).toHaveJSProperty('value',0);

 store.saveGithub(job.id,store.get(job.id).job.revision,{
  observedAt:'2026-11-29T21:00:00.000Z',sha:'a'.repeat(40),
  checks:[{name:'Synthetischer CI-Check',status:'completed',conclusion:'success'}],
  statuses:[],combinedStatus:'success',partial:false,verification:'observed_only'
 });
 await page.getByRole('button',{name:'Aktualisieren',exact:true}).click();
 await expect(detail).toContainText('Synthetischer CI-Check · Bestanden');
 await expect(progress).toHaveJSProperty('value',0);
 await expect(task.getByRole('button',{name:'Manuell freigeben'})).toBeEnabled();

 await note.fill('Bericht und Prüflauf manuell geprüft.');
 await task.getByRole('button',{name:'Manuell freigeben'}).click();
 await expect(progress).toHaveJSProperty('value',1);
 await expect(card).toContainText('Abgeschlossen');
 await expect(task).toContainText('Freigabe: Bericht und Prüflauf manuell geprüft.');
});

test('a stale decision reloads the task and retains the draft without submitting twice', async ({page, browser}) => {
 let data=store.create({title:'Paralleler Review',goal:'Revisionen prüfen',repository:'example/review',
  branch:'main',tasks:[{title:'Bericht prüfen',acceptance:'Ergebnis nachvollziehbar'}]});
 const id=data.job.id, taskId=data.tasks[0].id;
 data=store.action(id,{revision:data.job.revision,action:'start'});
 data=store.next(id,{revision:data.job.revision});
 store.task(id,taskId,{revision:data.job.revision,action:'report',note:'Erster Bericht'});
 const second=await browser.newPage();
 try{
  for(const tab of [page,second]){
   await tab.goto(url);
   await tab.locator('#token').fill(owner);
   await tab.getByRole('button',{name:'Verbinden',exact:true}).click();
   await tab.locator('#jobs').getByRole('button',{name:/Öffnen/}).click();
   await expect(tab.locator('#detail')).toContainText('Erster Bericht');
  }
  const note=page.locator('#detail').getByRole('textbox',{name:'Nachweis oder Begründung'});
  await note.fill('Mein ungesendeter Entwurf');
  const other=second.locator('#detail');
  await other.getByRole('textbox',{name:'Nachweis oder Begründung'}).fill('Rückfrage aus der zweiten Sitzung');
  await other.getByRole('button',{name:'Blocker melden'}).click();
  await expect(other).toContainText('Rückfrage aus der zweiten Sitzung');

  let submissions=0;
  page.on('request',request=>{if(request.method()==='POST'&&request.url().endsWith('/tasks/'+taskId))submissions++;});
  await page.locator('#detail').getByRole('button',{name:'Manuell freigeben'}).click();
  await expect(page.locator('#detail-status')).toContainText('Der Auftrag wurde neu geladen');
  await expect(page.locator('#detail')).toContainText('Rückfrage aus der zweiten Sitzung');
  await expect(note).toHaveValue('Mein ungesendeter Entwurf');
  await expect(page.locator('#detail').getByRole('button',{name:'Manuell freigeben'})).toHaveCount(0);
  expect(submissions).toBe(1);
  expect(store.get(id).tasks[0].state).toBe('blocked');
 }finally{await second.close();}
});

test('separate task fields preserve a bar in a title and require both values', async ({page}) => {
 await page.setViewportSize({width:320,height:900});
 await page.goto(url);
 await page.locator('#token').fill(owner);
 await page.getByRole('button',{name:'Verbinden',exact:true}).click();
 const job=page.locator('#job');
 await job.locator('[name=title]').fill('Formular prüfen');
 await job.locator('[name=goal]').fill('Strukturierte Eingabe');
 await job.locator('[name=repository]').fill('example/review');
 await job.getByLabel('Aufgabentitel').fill('Eingabe A | B');
 const submit=job.getByRole('button',{name:'Auftrag speichern'});
 await submit.click();
 const criterion=job.getByLabel('Abnahmekriterium',{exact:true});
 await expect(criterion).toBeFocused();
 await expect(page.locator('#status')).toContainText('einen Titel und ein Abnahmekriterium');
 expect(store.jobs()).toHaveLength(0);
 await criterion.fill('Auswahl bleibt erhalten');
 await job.getByRole('button',{name:'Aufgabe hinzufügen'}).click();
 await expect(job.getByLabel('Aufgabentitel').last()).toBeFocused();
 await job.getByRole('button',{name:'Aufgabe entfernen'}).last().click();
 await expect(job.getByLabel('Aufgabentitel')).toBeFocused();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);

 await submit.click();
 const detail=page.locator('#detail');
 await expect(detail.getByRole('heading',{name:'Eingabe A | B'})).toBeVisible();
 await expect(detail).toContainText('Auswahl bleibt erhalten');
 await expect(job.getByLabel('Aufgabentitel')).toHaveValue('');
 expect(store.get(store.jobs()[0].id).tasks[0].title).toBe('Eingabe A | B');
});

test('pausing a card targets only its job and restores keyboard focus', async ({page}) => {
 await page.setViewportSize({width:320,height:900});
 const fixture={title:'Gleicher Auftrag',goal:'Einzelpause prüfen',repository:'example/review',
  tasks:[{title:'Darstellung prüfen',acceptance:'Anderer Auftrag bleibt bereit'}]};
 const targets=['feature/pause','feature/continue'].map(branch=>{
  const {job}=store.create({...fixture,branch});
  return store.action(job.id,{revision:job.revision,action:'start'}).job;
 });
 await page.goto(url);
 await page.locator('#token').fill(owner);
 await page.getByRole('button',{name:'Verbinden',exact:true}).click();
 const pause=page.getByRole('button',{name:'Pausieren · Gleicher Auftrag · example/review · feature/pause'});
 await pause.focus();
 const request=page.waitForRequest(r=>r.method()==='POST'&&r.url().includes('/api/v1/jobs/'));
 await page.keyboard.press('Enter');
 const submitted=await request;
 expect(new URL(submitted.url()).pathname).toBe('/api/v1/jobs/'+targets[0].id+'/action');
 expect(submitted.postDataJSON()).toEqual({action:'pause',revision:targets[0].revision});
 await expect(page.locator('#status')).toContainText('Auftrag pausiert: Gleicher Auftrag');
 const card=page.locator('#jobs article').filter({hasText:'Branch: feature/pause'});
 await expect(card).toContainText('Pausiert');
 await expect(card.getByRole('button',{name:/Öffnen/})).toBeFocused();
 await expect(pause).toHaveCount(0);
 const other=page.locator('#jobs article').filter({hasText:'Branch: feature/continue'});
 await expect(other).toContainText('Bereit');
 await expect(other.getByRole('button',{name:/Pausieren/})).toBeVisible();
 expect(store.get(targets[1].id).job.revision).toBe(targets[1].revision);
});

test('a branch conflict links to the ready job on that repository and branch', async ({page}) => {
 const fixture={goal:'Branch-Konflikt prüfen',repository:'example/review',branch:'feature/shared',
  tasks:[{title:'Darstellung prüfen',acceptance:'Richtiger Auftrag erreichbar'}]};
 const ready=store.create({...fixture,title:'Bereiter Auftrag'});
 store.action(ready.job.id,{revision:ready.job.revision,action:'start'});
 const other=store.create({...fixture,title:'Anderer Branch',branch:'main'});
 store.action(other.job.id,{revision:other.job.revision,action:'start'});
 const paused=store.create({...fixture,title:'Pausierter Auftrag'});
 await page.goto(url);
 await page.locator('#token').fill(owner);
 await page.getByRole('button',{name:'Verbinden',exact:true}).click();
 await page.locator('#jobs').getByRole('button',{name:/Öffnen · Pausierter Auftrag/}).click();
 const detail=page.locator('#detail');
 await detail.getByRole('button',{name:'Starten',exact:true}).click();
 const status=page.locator('#detail-status');
 await expect(status).toContainText('Dieser Branch wird bereits von einem anderen Auftrag bearbeitet.');
 const shortcut=status.getByRole('button',{name:'Öffnen: Bereiter Auftrag'});
 await expect(shortcut).toBeFocused();
 await page.keyboard.press('Enter');
 await expect(detail.getByRole('heading',{name:'Bereiter Auftrag'})).toBeFocused();
 expect(store.get(paused.job.id).job.state).toBe('paused');
 expect(store.get(other.job.id).job.state).toBe('ready');
});

test('task form saves a priority and a prerequisite through the existing job API', async ({page}) => {
 await page.setViewportSize({width:320,height:900});
 await page.goto(url);
 await page.locator('#token').fill(owner);
 await page.getByRole('button',{name:'Verbinden',exact:true}).click();
 const job=page.locator('#job');
 await job.locator('[name=title]').fill('Priorität und Voraussetzung');
 await job.locator('[name=goal]').fill('Einstellungen speichern');
 await job.locator('[name=repository]').fill('example/review');
 const rows=job.locator('#job-task-rows article');
 async function fill(row,title,priority){
  await row.getByLabel('Aufgabentitel',{exact:true}).fill(title);
  await row.getByLabel('Abnahmekriterium',{exact:true}).fill('Ergebnis geprüft');
  await row.getByLabel(/Priorität/).fill(priority);
 }
 await fill(rows.first(),'Vorbereitung','5');
 await job.getByRole('button',{name:'Aufgabe hinzufügen'}).click();
 await fill(rows.last(),'Danach prüfen','80');
 const dependencies=rows.last().getByLabel('Voraussetzungen aus vorherigen Aufgaben');
 await dependencies.selectOption({label:'Vorbereitung'});
 await rows.first().getByRole('button',{name:'Aufgabe entfernen'}).click();
 await expect(page.locator('#status')).toContainText('aus den Voraussetzungen');
 await expect(rows).toHaveCount(2);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);

 await job.getByRole('button',{name:'Auftrag speichern'}).click();
 await expect(page.locator('#detail')).toContainText('Priorität: 80');
 const [first,second]=store.get(store.jobs()[0].id).tasks;
 expect(first.priority).toBe(80);
 expect(first.dependencies).toEqual([second.task_key]);
 expect(second.priority).toBe(5);
});

test('the periodic refresh shows another session’s blocker without losing the draft or caret', async ({page,browser}) => {
 let data=store.create({title:'Aktualisierung prüfen',goal:'Zwei Sitzungen',repository:'example/review',branch:'main',
  tasks:[{title:'Bericht prüfen',acceptance:'Ergebnis nachvollziehbar'}]});
 const id=data.job.id, taskId=data.tasks[0].id;
 data=store.action(id,{revision:data.job.revision,action:'start'});
 data=store.next(id,{revision:data.job.revision});
 store.task(id,taskId,{revision:data.job.revision,action:'report',note:'Prüfbericht'});
 await page.clock.install();
 const second=await browser.newPage();
 try{
  for(const tab of [page,second]){
   await tab.goto(url);
   await tab.locator('#token').fill(owner);
   await tab.getByRole('button',{name:'Verbinden',exact:true}).click();
   await tab.locator('#jobs').getByRole('button',{name:/Öffnen/}).click();
   await expect(tab.locator('#detail')).toContainText('Prüfbericht');
  }
  const draft=page.locator('#detail').getByRole('textbox',{name:'Nachweis oder Begründung'});
  await draft.fill('Eigener Entwurf');
  await draft.evaluate(input=>input.setSelectionRange(3,3));
  const other=second.locator('#detail');
  await other.getByRole('textbox',{name:'Nachweis oder Begründung'}).fill('Rückfrage sichtbar machen');
  await other.getByRole('button',{name:'Blocker melden'}).click();
  await expect(other).toContainText('Rückfrage sichtbar machen');
  await page.clock.fastForward(31_000);

  await expect(page.locator('#jobs article')).toContainText('Blockiert: Rückfrage sichtbar machen');
  await expect(page.locator('#detail')).toContainText('Rückfrage sichtbar machen');
  await expect(draft).toHaveValue('Eigener Entwurf');
  await expect(draft).toBeFocused();
  expect(await draft.evaluate(input=>input.selectionStart)).toBe(3);

  await page.route('**/api/v1/jobs/'+id,route=>route.fulfill({status:503,json:{error:'Testfehler'}}),{times:1});
  const status=page.locator('#detail-status');
  await page.clock.fastForward(31_000);
  await expect(status).toContainText('Der bisherige Stand bleibt sichtbar.');
  await page.clock.fastForward(31_000);
  await expect(status).toBeEmpty();
  await expect(draft).toHaveValue('Eigener Entwurf');
 }finally{await second.close();}
});

test('an interrupted job shows the last approval and the outstanding review at 320px', async ({page}) => {
 await page.setViewportSize({width:320,height:900});
 let data=store.create({title:'Unterbrochener Auftrag',goal:'Unterbrechung nachvollziehen',
  repository:'example/review',branch:'main',
  tasks:[{title:'Vorbereitung prüfen',acceptance:'Plan liegt vor'},{title:'Zweiten Schritt prüfen',acceptance:'Nachweis liegt vor'}]});
 const id=data.job.id, first=data.tasks[0].id, second=data.tasks[1].id;
 data=store.action(id,{revision:data.job.revision,action:'start'});
 data=store.next(id,{revision:data.job.revision});
 data=store.task(id,first,{revision:data.job.revision,action:'report',note:'Plan liegt vor'});
 data=store.task(id,first,{revision:data.job.revision,action:'approve',note:'Plan geprüft'});
 data=store.next(id,{revision:data.job.revision});
 store.task(id,second,{revision:data.job.revision,action:'block',note:'Ausführung unterbrochen'});
 store.event(id,'automation_uncertain','lease_expired_requires_reconciliation');
 await page.goto(url);
 await page.locator('#token').fill(owner);
 await page.getByRole('button',{name:'Verbinden',exact:true}).click();
 await page.locator('#jobs').getByRole('button',{name:/^Öffnen · Unterbrochener Auftrag/}).click();
 const panel=page.getByRole('region',{name:'Unterbrechung prüfen'});
 await expect(panel).toContainText('Letzte Freigabe vor der Unterbrechung: Vorbereitung prüfen');
 await expect(panel).toContainText('Prüfe die unterbrochene Ausführung, bevor du über die Fortsetzung entscheidest.');
 await expect(panel).not.toContainText('lease_expired_requires_reconciliation');
 expect(await panel.evaluate(element=>element.scrollWidth<=element.clientWidth &&
  element.getBoundingClientRect().right<=innerWidth)).toBe(true);

 store.event(id,'automation_reconciled','Internes Testprotokoll');
 await page.getByRole('button',{name:'Aktualisieren',exact:true}).click();
 await expect(panel).toHaveCount(0);
});

test('an unsent review note remains available after another session closes the task', async ({page,browser}) => {
 let data=store.create({title:'Entwurf sichern',goal:'Parallele Freigabe anzeigen',repository:'example/review',branch:'main',
  tasks:[{title:'Bericht prüfen',acceptance:'Ergebnis nachvollziehbar'}]});
 const id=data.job.id, taskId=data.tasks[0].id;
 data=store.action(id,{revision:data.job.revision,action:'start'});
 data=store.next(id,{revision:data.job.revision});
 store.task(id,taskId,{revision:data.job.revision,action:'report',note:'Bericht liegt vor'});
 const second=await browser.newPage();
 try{
  for(const tab of [page,second]){
   await tab.goto(url);
   await tab.locator('#token').fill(owner);
   await tab.getByRole('button',{name:'Verbinden',exact:true}).click();
   await tab.locator('#jobs').getByRole('button',{name:/Öffnen/}).click();
   await expect(tab.locator('#detail')).toContainText('Bericht liegt vor');
  }
  const detail=page.locator('#detail');
  await detail.getByRole('textbox',{name:'Nachweis oder Begründung'}).fill('Meine ungesendete Notiz');
  const other=second.locator('#detail');
  await other.getByRole('textbox',{name:'Nachweis oder Begründung'}).fill('Freigabe aus Sitzung zwei');
  await other.getByRole('button',{name:'Manuell freigeben'}).click();
  await expect(other).toContainText('Freigabe aus Sitzung zwei');

  const refresh=page.getByRole('button',{name:'Aktualisieren',exact:true});
  await refresh.click();
  await expect(detail).toContainText('Abgeschlossen · example/review @ main');
  await expect(detail.getByRole('textbox',{name:'Nachweis oder Begründung'})).toHaveCount(0);
  const saved=page.getByRole('region',{name:'Ungesendete Entwürfe'});
  await expect(saved).toContainText('Meine ungesendete Notiz');

  const refreshed=page.waitForResponse(response=>response.url().endsWith('/api/v1/jobs/'+id));
  await refresh.click();
  await refreshed;
  await expect(saved).toContainText('Meine ungesendete Notiz');
  expect(store.get(id).tasks[0].approval).toBe('Freigabe aus Sitzung zwei');

  await page.getByRole('button',{name:'Zurück zur Auftragsliste'}).click();
  await expect(saved).toBeHidden();
  await page.locator('#jobs').getByRole('button',{name:/Öffnen/}).click();
  await expect(detail).toContainText('Freigabe aus Sitzung zwei');
  await expect(saved).toBeHidden();
 }finally{await second.close();}
});

test('job cards show separate active and review counts at 320px', async ({page}) => {
 await page.setViewportSize({width:320,height:900});
 const fixture={goal:'Aufgabenzähler prüfen',repository:'example/review',
  tasks:[{title:'Ergebnis prüfen',acceptance:'Bericht liegt vor'}]};
 let current=store.create({...fixture,title:'Auftrag in Arbeit',branch:'feature/work'});
 store.create({...fixture,title:'Pausierter Auftrag',branch:'main'});
 const id=current.job.id, taskId=current.tasks[0].id;
 current=store.action(id,{revision:current.job.revision,action:'start'});
 current=store.next(id,{revision:current.job.revision});

 await page.goto(url);
 await page.locator('#token').fill(owner);
 await page.getByRole('button',{name:'Verbinden',exact:true}).click();
 const cards=page.locator('#jobs article');
 const working=cards.filter({hasText:'Branch: feature/work'});
 const paused=cards.filter({hasText:'Branch: main'});
 await expect(working).toContainText('1 in Arbeit · 0 warten auf Prüfung');
 await expect(paused).toContainText('0 in Arbeit · 0 warten auf Prüfung');
 await expect(working).toContainText('0 von 1 freigegeben');

 store.task(id,taskId,{revision:current.job.revision,action:'report',note:'Bericht liegt vor'});
 await page.getByRole('button',{name:'Aktualisieren',exact:true}).click();
 await expect(working).toContainText('0 in Arbeit · 1 wartet auf Prüfung');
 await expect(paused).toContainText('0 in Arbeit · 0 warten auf Prüfung');
 await expect(working).toContainText('0 von 1 freigegeben');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('cards show assigned and manual tasks with observed provider holds', async ({page}) => {
 await page.setViewportSize({width:320,height:900});
 const provider='test:dashboard';
 const agent=automation.register({confirmed:true,requestId:randomUUID(),name:'Prüfagent',role:'testing',provider});
 const base={goal:'Anzeigedaten prüfen',repository:'example/review',tasks:[{title:'Bericht prüfen',acceptance:'Test vorhanden'}]};
 const otherAgent=automation.register({confirmed:true,requestId:randomUUID(),name:'Zweiter Prüfagent',role:'testing',provider});
 const manual=store.create({...base,title:'Manueller Auftrag',branch:'feature/manual'});
 for(const [branch,worker] of [['feature/auto',agent],['feature/second',otherAgent]]){
  const {job}=store.create({...base,title:worker.name,branch});
  automation.configure(job.id,{confirmed:true,revision:0,provider,maxTurns:4,contextChars:16000});
  const ready=store.action(job.id,{revision:store.get(job.id).job.revision,action:'start'});
  automation.enqueue(job.id,{confirmed:true,requestId:randomUUID(),revision:ready.job.revision,
   taskId:ready.tasks[0].id,agentId:worker.id});
 }
 const manualReady=store.action(manual.job.id,{revision:manual.job.revision,action:'start'});
 store.next(manual.job.id,{revision:manualReady.job.revision});
 store.db.prepare('INSERT INTO loop_provider_holds(provider,reason,created) VALUES(?,?,?)').run(provider,'usage_limit',Date.now());

 await page.goto(url);
 await page.locator('#token').fill(owner);
 await page.getByRole('button',{name:'Verbinden',exact:true}).click();
 const cards=page.locator('#jobs article');
 const autoCard=cards.filter({hasText:'Branch: feature/auto'});
 await expect(autoCard).toContainText('Prüfagent · Bericht prüfen · Eingereiht · Anbieterkontingent erreicht');
 await expect(cards.filter({hasText:'Branch: feature/manual'})).toContainText('Manuell · Bericht prüfen · In Arbeit');
 await expect(autoCard).not.toContainText(provider);
 const summary=page.locator('#summary');
 await expect(summary).toContainText('Anbieterkontingent erreicht: 2 Aufträge warten');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 store.db.prepare('DELETE FROM loop_provider_holds WHERE provider=?').run(provider);
 await page.getByRole('button',{name:'Aktualisieren',exact:true}).click();
 await expect(autoCard).toContainText('Wartet auf Zuteilung');
 await expect(summary).not.toContainText('Anbieterkontingent erreicht');

 const readerJobs=await page.request.get(url+'/api/v1/jobs',{headers:{authorization:'Bearer '+reader}});
 const body=await readerJobs.json();
 expect(body.jobs.every(job=>job.assignments===undefined)).toBe(true);
});
