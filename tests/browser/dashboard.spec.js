import {test,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
test.beforeEach(async({page})=>{await page.goto('/');});
test('bounded start, stop, reset, messages and no duplicates',async({page})=>{
  await page.locator('#limit').fill('2');await page.locator('#start').click();await expect(page.locator('#start')).toBeDisabled();
  await expect(page.locator('#count')).toHaveText('02',{timeout:7000});await expect(page.locator('#status')).toHaveText('Limit erreicht');
  await expect(page.locator('.message.assistant')).toHaveCount(2);await page.locator('#reset').click();await expect(page.locator('#count')).toHaveText('00');
  await page.locator('#limit').fill('50');await page.locator('#start').click();await page.locator('#stop').click();
  const stoppedAt=await page.locator('#count').textContent();await page.waitForTimeout(1800);
  await expect(page.locator('#count')).toHaveText(stoppedAt);await expect(page.locator('#status')).toHaveText('Demo manuell gestoppt.');
});
test('invalid limits and safe failure',async({page})=>{
  for(const value of ['0','51','1.5']){await page.locator('#limit').fill(value);await page.locator('#start').click();await expect(page.locator('#error')).toBeVisible();}
  await page.locator('#limit').fill('1');await page.locator('#scenario').selectOption('error');await page.locator('#start').click();await expect(page.locator('#error')).toContainText('Antwortfehler',{timeout:4000});await expect(page.locator('#count')).toHaveText('00');
  await page.locator('#scenario').selectOption('draft');await page.locator('#start').click();await expect(page.locator('#error')).toContainText('Entwurf',{timeout:4000});
});
test('navigation stops execution and history works',async({page})=>{
  await page.locator('#start').click();await page.getByRole('link',{name:'Integration',exact:true}).click();await expect(page.locator('#integration')).toBeVisible();
  await page.goBack();await expect(page.locator('#dashboard')).toBeVisible();await expect(page.locator('#status')).toHaveText('Demo gestoppt, weil das Dashboard verlassen wurde.');
  await page.getByRole('link',{name:'Datenschutz',exact:true}).click();await expect(page.locator('#privacy')).toBeVisible();
});
test('responsive layout, dark mode, accessibility and reduced motion',async({page},testInfo)=>{
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.emulateMedia({reducedMotion:'reduce'});
  expect(await page.locator('#start').evaluate(el=>getComputedStyle(el).transitionDuration)).toBe('0s');
  await page.screenshot({path:`docs/previews/${testInfo.project.name}-light.png`,fullPage:true});
  let results=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();expect(results.violations).toEqual([]);
  await page.emulateMedia({colorScheme:'dark'});
  results=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();expect(results.violations).toEqual([]);
  await page.locator('#theme').click();await page.locator('#theme').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  results=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();expect(results.violations).toEqual([]);
  await page.screenshot({path:`docs/previews/${testInfo.project.name}-dark.png`,fullPage:true});
});
test('narrow 320px screen remains usable',async({page})=>{
  await page.setViewportSize({width:320,height:800});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await expect(page.locator('#start')).toBeVisible();await page.locator('#start').click();await page.locator('#stop').click();await expect(page.locator('#status')).toHaveText('Demo manuell gestoppt.');
});
test('keyboard control and health',async({page,request})=>{
  await page.locator('#start').focus();await page.keyboard.press('Enter');await expect(page.locator('#stop')).toBeEnabled();
  await page.keyboard.press('Tab');await expect(page.locator('#stop')).toBeFocused();await page.keyboard.press('Enter');await expect(page.locator('#status')).toHaveText('Demo manuell gestoppt.');
  const health=await request.get('/health');expect(health.ok()).toBe(true);const data=await health.json();expect(data.mode).toBe('cloud-jobs-and-local-demo');expect(data.version).toBe('0.5.0');
});

test('keyboard users can choose where an assignment runs at 320px', async ({page}) => {
  await page.setViewportSize({width: 320, height: 800});
  const modes = page.getByRole('region', {name: 'Wo läuft mein Auftrag?'});
  await expect(modes).toBeVisible();
  const cloud = modes.getByRole('link', {name: 'Cloud-Aufträge öffnen'});
  const local = modes.getByRole('link', {name: 'Lokale Vorschau einrichten'});
  const chat = modes.getByRole('link', {name: 'Chat-Integration öffnen'});
  await expect(modes).toContainText('auch bei ausgeschaltetem Laptop');
  await expect(modes).toContainText('lokalen Rechner');
  await expect(modes).toContainText('geöffneten Chat');
  await cloud.focus();
  await page.keyboard.press('Tab');
  await expect(local).toBeFocused();
  await expect(local).toHaveAttribute('href', /\/blob\/41e1673017a59ae75cfabc75f7eb672eca170b92\/docs\/local-orchestrator\.md$/);
  await page.keyboard.press('Tab');
  await expect(chat).toBeFocused();
  expect(await modes.evaluate(element => element.scrollWidth <= element.clientWidth &&
    element.getBoundingClientRect().right <= innerWidth)).toBe(true);

  await page.keyboard.press('Enter');
  await expect(page.locator('#integration')).toBeVisible();
  await expect(page.locator('#main')).toBeFocused();
  await page.goBack();
  await expect(cloud).toBeVisible();
  await cloud.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#cloud')).toBeVisible();
  await expect(page.locator('#main')).toBeFocused();
});

test('run-mode links expose their visible context as accessible descriptions', async ({page}) => {
  await page.setViewportSize({width: 320, height: 800});
  const modes = page.getByRole('region', {name: 'Wo läuft mein Auftrag?'});
  await expect(modes.getByRole('link', {name: 'Cloud-Aufträge öffnen'}))
    .toHaveAccessibleDescription('Servergespeicherte Aufträge laufen auch bei ausgeschaltetem Laptop.');
  await expect(modes.getByRole('link', {name: 'Lokale Vorschau einrichten'}))
    .toHaveAccessibleDescription('Repo-Aufträge laufen auf deinem lokalen Rechner, solange der Dienst dort läuft.');
  await expect(modes.getByRole('link', {name: 'Chat-Integration öffnen'}))
    .toHaveAccessibleDescription('Setzt eine Unterhaltung im geöffneten Chat fort.');
});

test('browser back resumes the keyboard sequence at the run-mode link', async ({page}) => {
  await page.setViewportSize({width: 320, height: 800});
  const modes = page.getByRole('region', {name: 'Wo läuft mein Auftrag?'});
  const cloud = modes.getByRole('link', {name: 'Cloud-Aufträge öffnen'});
  const local = modes.getByRole('link', {name: 'Lokale Vorschau einrichten'});
  const chat = modes.getByRole('link', {name: 'Chat-Integration öffnen'});

  await cloud.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#cloud')).toBeVisible();
  await page.goBack();
  await expect(cloud).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(local).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(chat).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#integration')).toBeVisible();
  await page.goBack();
  await expect(chat).toBeFocused();
});

test('the demo announces the stop reason at 320px after returning to the dashboard', async ({page}) => {
  await page.setViewportSize({width: 320, height: 800});
  const status = page.getByRole('region', {name: 'Loop-Steuerung'}).getByRole('status');
  await page.getByRole('button', {name: 'Demo starten'}).click();
  await page.getByRole('link', {name: 'Integration', exact: true}).click();
  await expect(page.locator('#integration')).toBeVisible();
  await page.goBack();
  await expect(status).toHaveText('Demo gestoppt, weil das Dashboard verlassen wurde.');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.getByRole('button', {name: 'Zurücksetzen'}).click();
  await expect(status).toHaveText('Bereit für deinen nächsten Schritt');
});

test('a demo that has not started stays ready across reset and navigation', async ({page}) => {
  const status = page.getByRole('region', {name: 'Loop-Steuerung'}).getByRole('status');
  await expect(status).toHaveText('Bereit für deinen nächsten Schritt');
  await expect(page.locator('#event-count')).toHaveText('0 EREIGNISSE');
  await expect(page.locator('#events')).toContainText('Noch keine Demo-Ereignisse.');
  await page.getByRole('button', {name: 'Zurücksetzen', exact: true}).click();
  await expect(status).toHaveText('Bereit für deinen nächsten Schritt');
  await page.getByRole('link', {name: 'Integration', exact: true}).click();
  await page.goBack();
  await expect(status).toHaveText('Bereit für deinen nächsten Schritt');
});

test('the narrow reduced-motion demo keeps recent events first and its history keyboard-scrollable', async ({page}) => {
  await page.setViewportSize({width: 320, height: 780});
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.clock.install();
  await page.locator('#limit').fill('6');
  await page.getByRole('button', {name: 'Demo starten', exact: true}).click();
  await page.clock.runFor(10500);
  await expect(page.locator('#status')).toHaveText('Limit erreicht');
  const events = page.getByRole('list', {name: 'Aktivitätsprotokoll'});
  const rows = events.getByRole('listitem');
  await expect(rows.first()).toContainText('Limit erreicht');
  await expect(rows.nth(1)).toContainText('Fortsetzung 6');
  await expect(rows.last()).toContainText('Demo gestartet.');
  await expect(events).toHaveAttribute('tabindex', '0');
  await events.focus();
  await expect(events).toBeFocused();
  await page.keyboard.press('End');
  await page.clock.runFor(500);
  await expect.poll(() => events.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('demo and cloud views identify where the displayed work happens', async ({page}) => {
  await expect(page.locator('#dashboard .demo-label')).toContainText('Demo-Modus');
  await expect(page.locator('#dashboard .demo-label')).toContainText('Lokal in deinem Browser');
  await page.getByRole('link', {name: 'Cloud-Aufträge', exact: true}).click();
  await expect(page.getByRole('heading', {name: /Dein Auftrag.*In der Cloud/})).toBeVisible();
  await expect(page.locator('#cloud .demo-label')).toContainText('Servergespeichert');
});

test('going back from the integration help restores focus to the inline demo link', async ({page}) => {
  const help = page.getByRole('link', {name: /Integration einrichten/});
  await help.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#integration')).toBeVisible();
  await page.goBack();
  await expect(help).toBeFocused();
});
