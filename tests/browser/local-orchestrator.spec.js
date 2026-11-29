import {test,expect} from '@playwright/test';
import {Store} from '../../local/store.mjs';
import {makeServer} from '../../local/server.mjs';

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
