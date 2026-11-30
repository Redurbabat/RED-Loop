import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
const source=readFileSync('userscripts/red-loop.user.js','utf8');
test('real editor insertion, bounded send and duplicate guard on a local fixture',async({page})=>{
  await page.route('https://chatgpt.com/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html><body><p id="untouched">Unrelated content</p><div data-message-author-role="assistant">An initial answer.</div><div id="prompt-textarea" contenteditable="true"></div><button data-testid="send-button">Send</button><script>window.sends=0;document.querySelector("button").onclick=()=>{window.sends++;document.querySelector("#prompt-textarea").textContent="";};</script></body></html>'}));
  await page.goto('https://chatgpt.com/c/red-loop-fixture');await page.clock.install();
  await page.addScriptTag({content:source});await page.addScriptTag({content:source});await expect(page.locator('#red-loop-root')).toHaveCount(1);
  await expect(page.getByRole('textbox',{name:'Automatischer Folgetext'})).toBeVisible();
  await page.locator('.rl-collapse').click();await expect(page.locator('#rl-prompt')).toBeHidden();await expect(page.locator('.rl-stop')).toBeVisible();
  await page.locator('.rl-collapse').click();await expect(page.locator('#rl-prompt')).toBeVisible();
  await page.locator('#rl-limit').fill('2');await page.locator('.rl-start').click();await page.clock.fastForward(7500);
  expect(await page.evaluate(()=>window.sends)).toBe(1);await expect(page.locator('#untouched')).toHaveText('Unrelated content');
  await page.clock.fastForward(20000);expect(await page.evaluate(()=>window.sends)).toBe(1);
  await page.locator('.rl-stop').click();await page.clock.fastForward(20000);expect(await page.evaluate(()=>window.sends)).toBe(1);
});
test('contenteditable draft never overwritten',async({page})=>{
  await page.route('https://chatgpt.com/**',route=>route.fulfill({contentType:'text/html',body:'<html><body><div data-message-author-role="assistant">Done</div><div id="prompt-textarea" contenteditable="true">Keep my private draft</div><button data-testid="send-button">Send</button></body></html>'}));
  await page.goto('https://chatgpt.com/c/red-loop-draft');await page.addScriptTag({content:source});await page.locator('.rl-start').click();
  await expect(page.locator('#prompt-textarea')).toHaveText('Keep my private draft');await expect(page.locator('.rl-status')).toContainText('Entwurf');await expect(page.locator('.rl-stop')).toBeDisabled();
  const guide = page.locator('.rl-draft-guidance');
  await expect(guide).toHaveText('Sende oder entferne deinen Chat-Entwurf selbst und drücke danach Start.');
  await expect(guide).toBeVisible();
  await page.locator('.rl-collapse').click();
  await expect(guide).toBeVisible();
});

test('in-app host injection uses the work preset and endless mode and reports counter-only status',async({page})=>{
  await page.route('https://chatgpt.com/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html><body><div data-message-author-role="assistant">An initial answer.</div><div id="prompt-textarea" contenteditable="true"></div><button data-testid="send-button">Send</button><script>window.sends=0;document.querySelector("button").onclick=()=>{window.sends++;document.querySelector("#prompt-textarea").textContent="";document.querySelector("[data-message-author-role]").textContent="Fixture answer "+window.sends;};<\/script></body></html>'}));
  // Exactly what the app installs before the page loads: display settings and a
  // one-way status channel. No credentials, no way to start a run.
  await page.addInitScript(()=>{
    window.__RED_LOOP_HOST__={app:'ios-webview',bottomInset:12};
    window.redLoopMessages=[];
    window.webkit={messageHandlers:{redLoop:{postMessage:value=>window.redLoopMessages.push(value)}}};
  });
  await page.goto('https://chatgpt.com/c/red-loop-app-view');await page.addScriptTag({content:source});
  await expect(page.locator('#red-loop-root.rl-embedded')).toBeVisible();
  await expect(page.locator('#rl-endless')).toBeChecked();
  await expect(page.locator('#rl-background')).toBeHidden();
  await expect(page.locator('#rl-prompt')).toHaveValue(/offen/);
  await expect(page.locator('.rl-counter')).toContainText('0 / ∞');
  await page.locator('.rl-start').click();
  await expect.poll(()=>page.evaluate(()=>window.sends),{timeout:15000}).toBe(1);
  const reported=await page.evaluate(()=>window.redLoopMessages);
  expect(reported.at(-1).type).toBe('state');expect(reported.at(-1).running).toBe(true);
  expect(reported.at(-1).endless).toBe(true);expect(reported.at(-1).count).toBe(1);
  expect(JSON.stringify(reported)).not.toContain('offen');
  expect(JSON.stringify(reported)).not.toContain('Fixture answer');
  await page.locator('.rl-stop').click();
  await expect.poll(()=>page.evaluate(()=>window.redLoopMessages.at(-1).running)).toBe(false);
});

test('run settings remain visible when the panel is collapsed at 320px',async({page})=>{
 await page.setViewportSize({width:320,height:760});
 await page.route('https://chatgpt.com/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html><body><main>Synthetischer Chat</main></body></html>'}));
 await page.goto('https://chatgpt.com/c/review-panel');
 await page.addScriptTag({content:source});
 const root=page.locator('#red-loop-root');
 const settings=root.locator('.rl-run-settings');
 await expect(settings).toHaveText('Limit: 10 · Hintergrund: aus · Fehlerwiederholung: aus');
 await root.locator('#rl-limit').fill('7');
 await expect(settings).toContainText('Limit: 7');
 await root.locator('#rl-endless').check();
 await root.locator('#rl-background').check();
 await root.locator('#rl-retry').check();
 await root.getByRole('button',{name:'Panel minimieren'}).click();
 await expect(settings).toBeVisible();
 await expect(settings).toHaveText('Endlos bis Pause · Hintergrund: an · Fehlerwiederholung: an');
 expect(await settings.evaluate(el=>el.scrollWidth<=el.clientWidth&&el.getBoundingClientRect().right<=innerWidth)).toBe(true);
});

test('follow-up text shows the count and existing limit at 320px', async ({page}) => {
  await page.setViewportSize({width: 320, height: 760});
  await page.route('https://chatgpt.com/**', route => route.fulfill({
    contentType: 'text/html', body: '<!doctype html><html><body><main>Synthetischer Chat</main></body></html>'
  }));
  await page.goto('https://chatgpt.com/c/prompt-count');
  await page.addScriptTag({content: source});
  const panel = page.locator('#red-loop-root');
  const input = panel.getByRole('textbox', {name: 'Automatischer Folgetext'});
  const count = panel.locator('#rl-prompt-count');
  await expect(count).toContainText((await input.inputValue()).length + ' von 4000 Zeichen');
  await input.fill(' ');
  await expect(count).toHaveText('1 von 4000 Zeichen · Folgetext eingeben');
  await input.fill('a'.repeat(4000));
  await expect(count).toHaveText('4000 von 4000 Zeichen · Zeichenlimit erreicht');
  await expect(input).toHaveAccessibleDescription(/4000 von 4000 Zeichen · Zeichenlimit erreicht/);
  await input.press('End');
  await input.press('KeyB');
  await expect(input).toHaveValue('a'.repeat(4000));
  expect(await count.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth)).toBe(true);

  await panel.getByRole('button', {name: 'Text für offene Aufgaben laden'}).click();
  await expect(count).toHaveText((await input.inputValue()).length + ' von 4000 Zeichen');
  await expect(panel.locator('.rl-stop')).toBeDisabled();
});
