import {test, expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {readFile} from 'node:fs/promises';

// All API responses in this file are local fixtures. No production job is created.
const token = 'fixture-private-token';
const injection = '<img src=x onerror="window.fixtureAttack=true">';
const baseJob = {
  id: 'fixture-cloud-job', title: 'Dokumentation zusammenfassen', prompt: 'Nur ein lokaler Browser-Test.',
  status: 'running', createdAt: '2026-11-07T10:00:00.000Z', updatedAt: '2026-11-07T10:01:00.000Z',
  stepCount: 1, maxSteps: 8, maxDurationMinutes: 30, summary: 'Eine Zusammenfassung aus lokalen Testdaten.'
};

async function fixture(page, options = {}) {
  const calls = [];
  let job = {...baseJob, ...options.job};
  let resumeConflict = options.resumeConflict;
  await page.route('**/api/v1/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    calls.push({path: url.pathname, method: request.method(), headers: request.headers(), body: request.postDataJSON()});
    expect(request.headers().authorization).toBe(`Bearer ${token}`);
    expect(url.search).toBe('');
    if (options.unauthorized) return route.fulfill({status: 401, json: {error: 'Fixture: abgelehnt'}});
    if (url.pathname.endsWith('/status')) return route.fulfill({json: {service: 'Lokale Browser-Fixture', version: 'test', provider: 'fixture-only', configured: options.configured !== false, capabilities: ['Text-Artefakte', 'Öffentliche Dokumentation']}});
    if (url.pathname.endsWith('/artifacts/plan.txt')) return route.fulfill({contentType: 'text/plain;charset=utf-8', body: 'Lokales Fixture-Artefakt'});
    if (url.pathname.endsWith('/jobs') && request.method() === 'POST') {
      job = {...job, ...request.postDataJSON(), status: 'queued'};
      return route.fulfill({status: 201, json: {job}});
    }
    if (url.pathname.endsWith('/jobs')) return route.fulfill({json: {jobs: options.jobs ?? [job]}});
    if (url.pathname.endsWith('/resume') && resumeConflict) {
      const message = resumeConflict;
      resumeConflict = null;
      return route.fulfill({status: 409, json: {error: message}});
    }
    for (const [action, status] of [['pause', 'paused'], ['resume', 'running'], ['stop', 'stopped']]) {
      if (url.pathname.endsWith(`/${action}`)) { job = {...job, status}; return route.fulfill({json: {job}}); }
    }
    return route.fulfill({json: {job, steps: options.steps ?? [{index: 1, createdAt: job.updatedAt, summary: 'Lokaler Prüfschritt', output: options.output || 'Fixture-Ausgabe', status: 'completed'}], artifacts: options.artifacts ?? [{name: 'plan.txt', content: 'Lokales Fixture-Artefakt'}]}});
  });
  await page.goto('/#cloud');
  await page.getByLabel('Privater Zugangstoken', {exact: true}).fill(token);
  await page.getByRole('button', {name: 'Verbinden', exact: true}).click();
  return calls;
}

test('cloud tab connects privately, shows durable jobs and allows explicit controls', async ({page}, testInfo) => {
  const calls = await fixture(page);
  await expect(page.locator('#cloud-job-title')).toHaveText(baseJob.title);
  await expect(page.locator('#cloud-token')).toHaveValue('');
  await expect(page.locator('#cloud-connection')).toContainText('KI bereit');
  if (['windows-chromium', 'iphone-webkit'].includes(testInfo.project.name)) {
    for (const colorScheme of ['light', 'dark']) {
      await page.emulateMedia({colorScheme, reducedMotion: 'reduce'});
      await page.screenshot({path: `docs/previews/cloud-console-${testInfo.project.name}-${colorScheme}.png`, fullPage: true, animations: 'disabled'});
    }
    await page.emulateMedia({colorScheme: 'light'});
  }
  await page.getByRole('button', {name: 'Auftrag pausieren', exact: true}).click();
  await expect(page.locator('#cloud-job-status')).toHaveText('Pausiert');
  await page.getByRole('button', {name: 'Auftrag fortsetzen', exact: true}).click();
  await expect(page.locator('#cloud-job-status')).toHaveText('Läuft');
  await page.getByRole('button', {name: 'Auftrag stoppen', exact: true}).click();
  await expect(page.locator('#cloud-job-status')).toHaveText('Gestoppt');
  await expect(page.locator('#cloud-stop')).toBeDisabled();
  expect(calls.filter(call => call.method === 'POST').map(call => call.path.split('/').pop())).toEqual(['pause', 'resume', 'stop']);
  const stored = await page.evaluate(() => JSON.stringify({local: {...localStorage}, session: {...sessionStorage}}));
  expect(stored).not.toContain(token);
  expect(await page.content()).not.toContain(token);
});

test('creates a bounded fixture job with an idempotency UUID and downloads through authenticated fetch', async ({page}) => {
  const calls = await fixture(page);
  await expect(page.locator('#cloud-create-fields')).toBeEnabled();
  await page.getByLabel('Titel', {exact: true}).fill('Neuer Fixture-Auftrag');
  await page.getByLabel('Was soll die KI erarbeiten?').fill('Schreibe eine kurze Aufgabenliste.');
  await page.getByLabel('Max. Schritte').fill('3');
  await page.getByLabel('Max. Minuten').fill('10');
  await page.getByRole('button', {name: 'Cloud-Auftrag starten', exact: true}).click();
  await expect(page.locator('#cloud-job-title')).toHaveText('Neuer Fixture-Auftrag');
  const creation = calls.find(call => call.method === 'POST' && call.path.endsWith('/jobs'));
  expect(creation.body).toEqual({title: 'Neuer Fixture-Auftrag', prompt: 'Schreibe eine kurze Aufgabenliste.', maxSteps: 3, maxDurationMinutes: 10});
  expect(creation.headers['idempotency-key']).toMatch(/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i);
  const pendingDownload = page.waitForEvent('download');
  await page.getByRole('button', {name: 'plan.txt herunterladen', exact: true}).click();
  const download = await pendingDownload;
  expect(download.suggestedFilename()).toBe('plan.txt');
  expect(calls.some(call => call.path.endsWith('/artifacts/plan.txt'))).toBe(true);
});

test('pausing the display and navigating away never send a server stop', async ({page}) => {
  const calls = await fixture(page);
  await expect(page.locator('#cloud-job-title')).toHaveText(baseJob.title);
  await page.getByRole('button', {name: 'Anzeigeaktualisierung pausieren', exact: true}).click();
  await expect(page.locator('#cloud-poll-state')).toContainText('Serveraufträge laufen weiter');
  let count = calls.length;
  await page.waitForTimeout(6400);
  expect(calls.length).toBe(count);
  await page.getByRole('button', {name: 'Anzeigeaktualisierung fortsetzen', exact: true}).click();
  await expect.poll(() => calls.length).toBeGreaterThan(count);
  await page.getByRole('link', {name: 'Dashboard', exact: true}).click();
  await page.waitForTimeout(100);
  count = calls.length;
  await page.waitForTimeout(6400);
  expect(calls.length).toBe(count);
  expect(calls.some(call => call.method === 'POST')).toBe(false);
});

test('hostile server text is inert, mobile layout and both color schemes are accessible', async ({page}) => {
  await fixture(page, {job: {title: injection, summary: injection}, output: injection});
  await expect(page.locator('#cloud-job-title')).toHaveText(injection);
  await expect(page.locator('#cloud-steps pre')).toHaveText(injection);
  await expect(page.locator('#cloud img')).toHaveCount(0);
  expect(await page.evaluate(() => window.fixtureAttack)).toBeUndefined();
  await page.setViewportSize({width: 320, height: 900});
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({colorScheme, reducedMotion: 'reduce'});
    const results = await new AxeBuilder({page}).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    expect(results.violations).toEqual([]);
  }
});

test('missing AI and denied private access are reported without claiming a job succeeded', async ({page}) => {
  await fixture(page, {configured: false});
  await expect(page.locator('#cloud-configured')).toContainText('Keine KI eingerichtet');
  await expect(page.getByRole('button', {name: 'Cloud-Auftrag starten', exact: true})).toBeDisabled();
  await page.getByRole('button', {name: 'Abmelden', exact: true}).click();
  await page.unroute('**/api/v1/**');
  await page.route('**/api/v1/**', route => route.fulfill({status: 401, json: {error: 'Fixture: abgelehnt'}}));
  await page.getByLabel('Privater Zugangstoken', {exact: true}).fill(token);
  await page.getByRole('button', {name: 'Verbinden', exact: true}).click();
  await expect(page.locator('#cloud-error')).toContainText('Zugang abgelehnt');
  await expect(page.locator('#cloud-login')).toBeVisible();
  await expect(page.locator('#cloud-token')).toHaveValue('');
});

test('cloud capacity is readable and announced with the create control at 320px', async ({page}) => {
  await page.setViewportSize({width: 320, height: 800});
  const jobs = [baseJob, ...Array.from({length: 18}, (_, i) => ({...baseJob, id: 'fixture-' + i}))];
  const calls = await fixture(page, {jobs});
  const capacity = page.locator('#cloud-capacity');
  const start = page.getByRole('button', {name: 'Cloud-Auftrag starten', exact: true});
  await expect(capacity).toHaveText('19 von 20 Auftragsplätzen belegt.');
  await expect(start).toHaveAccessibleDescription('19 von 20 Auftragsplätzen belegt.');

  jobs.push({...baseJob, id: 'fixture-last'});
  await page.getByRole('button', {name: 'Jetzt aktualisieren', exact: true}).click();
  await expect(capacity).toHaveText('20 von 20 Auftragsplätzen belegt. Der Arbeitsbereich ist voll.');
  await expect(start).toHaveAccessibleDescription('20 von 20 Auftragsplätzen belegt. Der Arbeitsbereich ist voll.');
  expect(await capacity.evaluate(element => element.scrollWidth <= element.clientWidth &&
    element.getBoundingClientRect().right <= innerWidth)).toBe(true);
  expect(calls.every(call => call.method === 'GET')).toBe(true);
  await page.getByRole('button', {name: 'Abmelden', exact: true}).click();
  await expect(capacity).toBeHidden();
  await expect(capacity).toBeEmpty();
});

test('a repeated-output notice links to both affected steps at 320px', async ({page}) => {
  await page.setViewportSize({width: 320, height: 800});
  const notice = 'Wiederholter KI-Schritt ohne neue Dateien oder Recherche. Automatisch angehalten, um Kontingent zu schützen. Bitte Ergebnis prüfen.';
  const steps = [
    {index: 1, createdAt: baseJob.updatedAt, status: 'completed', summary: 'Erste Ausgabe', output: 'Gleicher Text'},
    {index: 2, createdAt: baseJob.updatedAt, status: 'completed', summary: notice, output: 'Gleicher Text'}
  ];
  const calls = await fixture(page, {job: {status: 'needs_input', stepCount: 2, summary: notice, error: notice}, steps});
  const warning = page.locator('#cloud-job-error');
  await expect(warning).toContainText(notice);
  expect(await warning.evaluate(element => element.scrollWidth <= element.clientWidth &&
    element.getBoundingClientRect().right <= innerWidth)).toBe(true);

  await expect(warning.getByRole('link')).toHaveText(['Schritt 1', 'Schritt 2']);
  const first = warning.getByRole('link', {name: 'Schritt 1', exact: true});
  await first.focus();
  await page.keyboard.press('Tab');
  await expect(warning.getByRole('link', {name: 'Schritt 2', exact: true})).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', {name: 'Schritt 2 · ' + notice})).toBeFocused();
  await first.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', {name: 'Schritt 1 · Erste Ausgabe'})).toBeFocused();
  expect(calls.every(call => call.method === 'GET')).toBe(true);
  expect(new URL(page.url()).hash).toBe('#cloud');
  await page.getByRole('button', {name: 'Jetzt aktualisieren', exact: true}).click();
  await expect(warning.getByRole('link')).toHaveCount(2);

  steps[1].output = 'Andere Ausgabe';
  await page.getByRole('button', {name: 'Jetzt aktualisieren', exact: true}).click();
  await expect(warning.getByRole('link')).toHaveCount(0);
});

test('the compact report at 320px downloads only status, dates and counts', async ({page}) => {
  await page.setViewportSize({width: 320, height: 800});
  const calls = await fixture(page, {
    job: {title: 'Privater Titel', prompt: 'Privater Auftragstext', status: 'completed', verification: 'model_reported'},
    output: 'Private Schrittausgabe'
  });
  await expect(page.locator('#cloud-job-title')).toHaveText('Privater Titel');
  await page.getByRole('button', {name: 'Anzeigeaktualisierung pausieren', exact: true}).click();
  const before = calls.length;
  const button = page.getByRole('button', {name: 'Kurzbericht (JSON) exportieren', exact: true});
  await expect(button).toHaveAccessibleDescription('Der Kurzbericht enthält Status, Zeitpunkte und Schrittzahlen.');
  await button.focus();
  const pending = page.waitForEvent('download');
  await page.keyboard.press('Enter');
  const download = await pending;
  expect(download.suggestedFilename()).toBe('red-loop-kurzbericht.json');
  expect(JSON.parse(await readFile(await download.path(), 'utf8'))).toEqual({
    format: 'red-loop-job-summary', version: 1, exportedAt: expect.any(String),
    status: 'completed', verification: 'model_reported',
    createdAt: '2026-11-07T10:00:00.000Z', updatedAt: '2026-11-07T10:01:00.000Z',
    steps: {started: 1, limit: 8}
  });
  expect(calls).toHaveLength(before);
  const full = page.getByRole('button', {name: 'Vollständigen Bericht (JSON) exportieren', exact: true});
  await expect(full).toBeEnabled();
  await expect(full).toHaveAccessibleDescription('Der vollständige Bericht enthält auch Auftragstext, Schrittausgaben und Dateiinhalte.');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('the optional token budget explains measured usage and the limit at 320px', async ({page}) => {
  await page.setViewportSize({width: 320, height: 800});
  const calls = await fixture(page);
  const budget = page.getByRole('spinbutton', {name: 'Tokenbudget (optional)'});
  const note = page.locator('#cloud-budget-note');
  await expect(budget).toBeEnabled();
  await expect(budget).toHaveAccessibleDescription(
    'Das Budget zählt nur vom Anbieter gemeldete Tokens. Der letzte Schritt kann es überschreiten. Eine feste Kostengrenze ergibt sich daraus nicht.'
  );
  await budget.focus();
  await expect(note).toBeVisible();
  expect(await note.evaluate(el => el.scrollWidth <= el.clientWidth &&
    el.getBoundingClientRect().right <= innerWidth)).toBe(true);
  expect(calls.every(call => call.method === 'GET')).toBe(true);
});

test('a temporarily blocked resume explains the wait and supports manual refresh at 320px', async ({page}) => {
  await page.setViewportSize({width: 320, height: 780});
  const calls = await fixture(page, {
    job: {status: 'paused'},
    resumeConflict: 'Die vorherige Anfrage wird noch beendet. Bitte anschließend erneut fortsetzen.'
  });
  const resume = page.getByRole('button', {name: 'Auftrag fortsetzen', exact: true});
  const posts = () => calls.filter(call => call.method === 'POST');
  await expect(resume).toBeEnabled();
  await resume.focus();
  await page.keyboard.press('Enter');
  const alert = page.locator('#cloud-error');
  await expect(alert).toContainText('Die vorherige Anfrage läuft noch.');
  await expect(alert).toContainText('Jetzt aktualisieren');
  await expect(page.locator('#cloud-job-status')).toHaveText('Pausiert');
  expect(posts()).toHaveLength(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  const refreshed = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/jobs/' + baseJob.id));
  await page.getByRole('button', {name: 'Jetzt aktualisieren', exact: true}).click();
  await refreshed;
  await expect(page.locator('#cloud-message')).toHaveText('Cloud-Daten aktualisiert.');
  await expect(alert).toBeHidden();
  expect(posts()).toHaveLength(1);

  await resume.click();
  await expect(page.locator('#cloud-job-status')).toHaveText('Läuft');
  expect(posts()).toHaveLength(2);
});

test('other resume conflicts retain the server error', async ({page}) => {
  const message = 'Der KI-Zugang ist weiterhin nicht eingerichtet.';
  await fixture(page, {job: {status: 'paused'}, resumeConflict: message});
  await page.getByRole('button', {name: 'Auftrag fortsetzen', exact: true}).click();
  await expect(page.locator('#cloud-error')).toHaveText(message);
});

test('a failed detail refresh keeps the previous detail and last successful update', async ({page}) => {
  await page.setViewportSize({width: 320, height: 780});
  await page.clock.setFixedTime(new Date('2026-11-30T12:00:00Z'));
  const calls = await fixture(page);
  const status = page.locator('#cloud-message');
  const lastUpdate = page.locator('#cloud-last-update');
  const refresh = page.getByRole('button', {name: 'Jetzt aktualisieren', exact: true});
  await expect(status).toHaveText('Cloud-Daten aktualisiert.');
  const previousUpdate = await lastUpdate.textContent();
  await page.getByRole('button', {name: 'Anzeigeaktualisierung pausieren', exact: true}).click();

  await page.clock.setFixedTime(new Date('2026-11-30T12:05:00Z'));
  await page.route('**/api/v1/jobs/' + baseJob.id, route => route.fulfill({
    status: 503, json: {error: 'Auftragsdetail vorübergehend nicht verfügbar.'}
  }), {times: 1});
  await refresh.click();
  await expect(page.locator('#cloud-error')).toHaveText('Auftragsdetail vorübergehend nicht verfügbar.');
  await expect(status).toHaveText('Auftragsdetails konnten nicht aktualisiert werden.');
  await expect(lastUpdate).toHaveText(previousUpdate);
  await expect(page.locator('#cloud-job-title')).toHaveText(baseJob.title);
  const stale = page.getByText('Zuletzt geladener Stand. Aktualisiere die Auftragsdetails vor dem Export.', {exact: true});
  const summary = page.getByRole('button', {name: 'Kurzbericht (JSON) exportieren', exact: true});
  const report = page.getByRole('button', {name: 'Vollständigen Bericht (JSON) exportieren', exact: true});
  await expect(stale).toBeVisible();
  await expect(summary).toBeDisabled();
  await expect(report).toBeDisabled();

  await refresh.click();
  await expect(status).toHaveText('Cloud-Daten aktualisiert.');
  await expect(lastUpdate).not.toHaveText(previousUpdate);
  await expect(stale).toBeHidden();
  await expect(summary).toBeEnabled();
  await expect(report).toBeEnabled();
  await expect(page.locator('#cloud-error')).toBeHidden();
  expect(calls.every(call => call.method === 'GET')).toBe(true);
});


test('the compact report follows the selected job when an older detail arrives late', async ({page}) => {
  await page.setViewportSize({width: 320, height: 780});
  const nextJob = {...baseJob, id: 'second-fixture-job', title: 'Zweiter Auftrag', status: 'paused', stepCount: 3};
  await fixture(page, {jobs: [baseJob, nextJob]});
  const title = page.locator('#cloud-job-title');
  const summary = page.getByRole('button', {name: 'Kurzbericht (JSON) exportieren', exact: true});
  await expect(title).toHaveText(baseJob.title);
  await page.getByRole('button', {name: 'Anzeigeaktualisierung pausieren', exact: true}).click();
  const oldDetail = '**/api/v1/jobs/' + baseJob.id;
  const nextDetail = '**/api/v1/jobs/' + nextJob.id;
  const oldReply = Promise.withResolvers();
  const nextReply = Promise.withResolvers();
  await page.route(oldDetail, async route => {
    await oldReply.promise;
    await route.fulfill({json: {job: baseJob, steps: [], artifacts: []}});
  });
  await page.route(nextDetail, async route => {
    await nextReply.promise;
    await route.fulfill({json: {job: nextJob, steps: [], artifacts: []}});
  });
  try {
    const oldRequest = page.waitForRequest(oldDetail);
    await page.getByRole('button', {name: new RegExp(baseJob.title)}).click();
    await oldRequest;
    const nextRequest = page.waitForRequest(nextDetail);
    await page.getByRole('button', {name: new RegExp(nextJob.title)}).click();
    await nextRequest;
    await expect(summary).not.toBeVisible();
    nextReply.resolve();
    await expect(title).toHaveText(nextJob.title);

    const lateResponse = page.waitForResponse(oldDetail);
    oldReply.resolve();
    await (await lateResponse).finished();
    await expect(title).toHaveText(nextJob.title);
    await summary.focus();
    const pending = page.waitForEvent('download');
    await page.keyboard.press('Enter');
    const download = await pending;
    expect(JSON.parse(await readFile(await download.path(), 'utf8'))).toMatchObject({
      status: nextJob.status, steps: {started: nextJob.stepCount, limit: nextJob.maxSteps}
    });
  } finally {
    oldReply.resolve();
    nextReply.resolve();
  }
});

test('closing cloud details returns keyboard focus to the selected job and keeps the details closed', async ({page}) => {
  await page.setViewportSize({width: 320, height: 780});
  const nextJob = {...baseJob, id: 'second-fixture-job', title: 'Zweiter Auftrag'};
  await fixture(page, {jobs: [baseJob, nextJob]});
  await expect(page.locator('#cloud-message')).toHaveText('Cloud-Daten aktualisiert.');
  await page.getByRole('button', {name: 'Anzeigeaktualisierung pausieren', exact: true}).click();
  await page.route('**/api/v1/jobs/' + nextJob.id, route => route.fulfill({json: {job: nextJob, steps: [], artifacts: []}}));

  const card = page.getByRole('button', {name: new RegExp(nextJob.title)});
  const close = page.getByRole('button', {name: 'Auftragsdetails schliessen', exact: true});
  const details = page.locator('#cloud-details');
  await card.focus();
  await page.keyboard.press('Enter');
  await expect(details).toBeVisible();
  await expect(page.locator('#cloud-job-title')).toHaveText(nextJob.title);
  await page.keyboard.press('Tab');
  await expect(close).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(details).toBeHidden();
  await expect(card).toBeFocused();
  await expect(card).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Enter');
  await expect(details).toBeVisible();
  await expect(page.locator('#cloud-job-title')).toHaveText(nextJob.title);

  await page.keyboard.press('Tab');
  await expect(close).toBeFocused();
  await page.keyboard.press('Enter');
  await page.getByRole('button', {name: 'Jetzt aktualisieren', exact: true}).click();
  await expect(page.locator('#cloud-message')).toHaveText('Cloud-Daten aktualisiert.');
  await expect(details).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('reordering the cloud list preserves focus and selection by job identity', async ({page}) => {
  await page.clock.install();
  const nextJob = {...baseJob, id: 'second-fixture-job', title: 'Zweiter Auftrag'};
  await fixture(page, {jobs: [baseJob, nextJob]});
  await expect(page.locator('#cloud-message')).toHaveText('Cloud-Daten aktualisiert.');
  const cards = page.locator('#cloud-jobs').getByRole('button');
  await expect(cards.first()).toContainText(baseJob.title);
  const selected = page.getByRole('button', {name: new RegExp(baseJob.title)});
  await selected.focus();
  await page.route('**/api/v1/jobs', route => route.fulfill({json: {jobs: [nextJob, baseJob]}}), {times: 1});

  await page.clock.runFor(6500);
  await expect(cards.first()).toContainText(nextJob.title);
  await expect(selected).toBeFocused();
  await expect(selected).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#cloud-job-title')).toHaveText(baseJob.title);
});

test('an empty cloud workspace and a failed list refresh have different messages', async ({page}) => {
  await page.setViewportSize({width: 320, height: 780});
  await fixture(page, {jobs: []});
  await expect(page.locator('#cloud-message')).toHaveText('Cloud-Daten aktualisiert.');
  await page.getByRole('button', {name: 'Anzeigeaktualisierung pausieren', exact: true}).click();
  const status = page.locator('#cloud-empty-jobs');
  await expect(status).toHaveText('Es sind keine Cloud-Aufträge gespeichert.');
  await page.route('**/api/v1/jobs', route => route.fulfill({
    status: 503, json: {error: 'Lokaler Test: Liste vorübergehend nicht verfügbar.'}
  }), {times: 1});
  const refresh = page.getByRole('button', {name: 'Jetzt aktualisieren', exact: true});
  await refresh.click();
  await expect(status).toHaveText('Die Auftragsliste konnte nicht geladen werden. Wähle „Jetzt aktualisieren“.');
  await expect(page.locator('#cloud-error')).toBeVisible();
  await refresh.click();
  await expect(status).toHaveText('Es sind keine Cloud-Aufträge gespeichert.');
});

test('filtering the cloud job title is local and distinguishes no matches at 320px', async ({page}) => {
  await page.setViewportSize({width: 320, height: 780});
  const calls = await fixture(page);
  await expect(page.locator('#cloud-message')).toHaveText('Cloud-Daten aktualisiert.');
  await page.getByRole('button', {name: 'Anzeigeaktualisierung pausieren', exact: true}).click();
  const filter = page.getByRole('searchbox', {name: 'Auftragstitel filtern'});
  const status = page.locator('#cloud-empty-jobs');
  const cards = page.locator('#cloud-jobs').getByRole('button');
  const requests = calls.length;
  await filter.fill('  DOKUMENTATION  ');
  await expect(cards).toHaveCount(1);
  await filter.fill('kein Treffer');
  await expect(cards).toHaveCount(0);
  await expect(status).toHaveText('Kein Cloud-Auftrag passt zu diesem Filter.');
  await expect(filter).toBeFocused();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.press('Backspace');
  await expect(cards).toHaveCount(1);
  await expect(status).toHaveText('');
  expect(calls).toHaveLength(requests);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('automatic refresh announces a repeated error once and announces a changed error', async ({page}) => {
  await page.clock.install();
  await fixture(page);
  await expect(page.locator('#cloud-message')).toHaveText('Cloud-Daten aktualisiert.');
  const alert = page.locator('#cloud-error');
  await alert.evaluate(element => {
    const messages = [];
    window.fixtureCloudAnnouncements = messages;
    new MutationObserver(() => messages.push(element.textContent)).observe(element, {childList: true});
  });
  const first = 'Lokaler Test: Liste vorübergehend nicht verfügbar.';
  const changed = 'Lokaler Test: Ein anderer Fehler.';
  let requests = 0;
  await page.route('**/api/v1/jobs', route => route.fulfill({
    status: 503, json: {error: ++requests <= 2 ? first : changed}
  }));
  for (let poll = 0; poll < 3; poll++) {
    const response = page.waitForResponse('**/api/v1/jobs');
    await page.clock.runFor(6500);
    await (await response).finished();
    if (poll === 0) await expect(alert).toHaveText(first);
  }
  await expect(alert).toHaveText(changed);
  expect(requests).toBe(3);
  expect(await page.evaluate(() => window.fixtureCloudAnnouncements)).toEqual([first, changed]);
});

test('cloud cards keep long names and their status readable at 320px', async ({page}) => {
  await page.setViewportSize({width: 320, height: 780});
  const title = 'Dokumentationszusammenfassung'.repeat(4);
  await fixture(page, {job: {title, status: 'needs_input'}});
  const card = page.locator('#cloud-jobs').getByRole('button', {name: new RegExp(title)});
  await expect(card).toBeVisible();
  await expect(card).toContainText('Eingabe erforderlich');
  expect(await card.evaluate(element => {
    return [...element.querySelectorAll('strong, .cloud-job-meta')].every(part =>
      part.clientWidth >= part.scrollWidth && part.clientHeight >= part.scrollHeight
    );
  })).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('cloud job dates use readable local dates and show missing values separately', async ({browser}) => {
  const context = await browser.newContext({timezoneId: 'UTC'});
  try {
    const page = await context.newPage();
    await fixture(page, {job: {updatedAt: null}});
    await expect(page.locator('#cloud-job-dates')).toHaveText('Erstellt 07.11.2026, 10:00 · Aktualisiert —');
  } finally {
    await context.close();
  }
});

test('a new cloud selection distinguishes pending and failed details from no selection', async ({page}) => {
  await page.setViewportSize({width: 320, height: 780});
  const nextJob = {...baseJob, id: 'second-fixture-job', title: 'Zweiter Auftrag'};
  await fixture(page, {jobs: [baseJob, nextJob]});
  await expect(page.locator('#cloud-message')).toHaveText('Cloud-Daten aktualisiert.');
  await page.getByRole('button', {name: 'Anzeigeaktualisierung pausieren', exact: true}).click();
  const reply = Promise.withResolvers();
  const detailPath = '**/api/v1/jobs/' + nextJob.id;
  await page.route(detailPath, async route => {
    await reply.promise;
    await route.fulfill({status: 503, json: {error: 'Lokale Fixture: Details nicht verfügbar.'}});
  }, {times: 1});
  const selector = page.getByRole('button', {name: new RegExp(nextJob.title)});
  const placeholder = page.locator('#cloud-selection-empty');
  try {
    await selector.focus();
    await page.keyboard.press('Enter');
    await expect(placeholder).toContainText('Auftragsdetails werden geladen …');
    await expect(page.locator('#cloud-details')).toBeHidden();
    reply.resolve();
    await expect(placeholder).toContainText('Auftragsdetails konnten nicht geladen werden.');
    await expect(page.locator('#cloud-error')).toBeVisible();
    await expect(page.locator('#cloud-details')).toBeHidden();
  } finally {
    reply.resolve();
  }
  await page.route(detailPath, route => route.fulfill({json: {job: nextJob, steps: [], artifacts: []}}));
  await selector.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#cloud-details')).toBeVisible();
  await expect(page.locator('#cloud-job-title')).toHaveText(nextJob.title);
  await expect(placeholder).toBeHidden();
  await expect(page.locator('#cloud-error')).toBeHidden();
});

test('unknown cloud step limits expose counts without announcing a fabricated percentage', async ({page}) => {
  await fixture(page, {job: {maxSteps: null}});
  await expect(page.locator('#cloud-details')).toBeVisible();
  await expect(page.getByRole('progressbar', {name: 'Gestartete Cloud-Schritte'})).toHaveCount(0);
  await expect(page.locator('#cloud-job-limits')).toContainText('1 gestarteter Schritt · Schrittgrenze unbekannt');
  await page.getByRole('button', {name: 'Anzeigeaktualisierung pausieren', exact: true}).click();
  await page.route('**/api/v1/jobs/' + baseJob.id, route => route.fulfill({json: {job: baseJob, steps: [], artifacts: []}}));
  await page.getByRole('button', {name: 'Jetzt aktualisieren', exact: true}).click();
  const progress = page.getByRole('progressbar', {name: 'Gestartete Cloud-Schritte'});
  await expect(progress).toBeVisible();
  await expect(progress).toHaveAttribute('max', '8');
  await expect(progress).toHaveAttribute('value', '1');
});

test('a queued cloud job with no steps has a neutral empty state', async ({page}) => {
  await fixture(page, {job: {status: 'queued', stepCount: 0}, steps: []});
  await expect(page.locator('#cloud-job-status')).toHaveText('Wartet');
  await expect(page.locator('#cloud-steps-empty')).toHaveText('Noch keine Schritte vorhanden.');
  await expect(page.locator('#cloud-steps-empty')).toBeVisible();
  await expect(page.locator('#cloud-steps > li')).toHaveCount(0);
});

test('cloud steps with the same timestamp keep their numeric order', async ({page}) => {
  const steps = [1, 2, 10].map(index => ({index, createdAt: baseJob.updatedAt, summary: 'Synthetischer Schritt', status: 'completed'}));
  await fixture(page, {steps});
  await expect(page.locator('#cloud-steps').getByRole('heading')).toHaveText([
    'Schritt 1 · Synthetischer Schritt', 'Schritt 2 · Synthetischer Schritt', 'Schritt 10 · Synthetischer Schritt'
  ]);
});

test('completed cloud jobs distinguish the status from model-reported verification', async ({page}) => {
  await page.setViewportSize({width: 320, height: 780});
  await fixture(page, {job: {status: 'completed', verification: 'model_reported'}});
  await expect(page.locator('#cloud-job-status')).toHaveText('Abgeschlossen');
  await expect(page.locator('#cloud-job-verification')).toHaveText('Abschluss von der KI gemeldet. Das Ergebnis ist ungeprüft.');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('a long artifact name is readable and names its download button at 320px', async ({page}) => {
  await page.setViewportSize({width: 320, height: 780});
  const name = 'Dokumentation'.repeat(5) + '.txt';
  await fixture(page, {artifacts: [{name, content: 'Synthetische Textdatei'}]});
  const file = page.locator('#cloud-artifacts').getByText(name, {exact: true});
  await expect(file).toBeVisible();
  await expect(page.getByRole('button', {name: name + ' herunterladen', exact: true})).toBeVisible();
  expect(await file.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('a cloud job without artifacts explains that there are no files to download', async ({page}) => {
  await fixture(page, {artifacts: []});
  await expect(page.locator('#cloud-artifacts-empty')).toHaveText('Für diesen Auftrag gibt es keine Dateien zum Herunterladen.');
  await expect(page.locator('#cloud-artifacts').getByRole('button')).toHaveCount(0);
});

test('cloud and dashboard navigation announce only the current page', async ({page}) => {
  await page.goto('/');
  const nav = page.getByRole('navigation', {name: 'Hauptnavigation'});
  const dashboard = nav.getByRole('link', {name: 'Dashboard', exact: true});
  const cloud = nav.getByRole('link', {name: 'Cloud-Aufträge', exact: true});
  await expect(dashboard).toHaveAttribute('aria-current', 'page');
  await cloud.focus();
  await page.keyboard.press('Enter');
  await expect(cloud).toHaveAttribute('aria-current', 'page');
  await expect(dashboard).not.toHaveAttribute('aria-current', 'page');
  await dashboard.focus();
  await page.keyboard.press('Enter');
  await expect(dashboard).toHaveAttribute('aria-current', 'page');
  await expect(cloud).not.toHaveAttribute('aria-current', 'page');
});

test('the local cloud access form remains keyboard reachable with 200 percent layout scaling', async ({page, browserName}) => {
  test.skip(browserName !== 'chromium', 'Chromium device metrics');
  const session = await page.context().newCDPSession(page);
  // A 640px output width at 200% leaves 320 CSS pixels for reflow.
  await session.send('Emulation.setDeviceMetricsOverride', {
    width: 320, height: 500, deviceScaleFactor: 2, mobile: false, screenWidth: 640, screenHeight: 1000
  });
  await page.goto('/#cloud');
  const input = page.getByLabel('Privater Zugangstoken', {exact: true});
  const connect = page.getByRole('button', {name: 'Verbinden', exact: true});
  await expect(input).toBeVisible();
  await expect(connect).toBeVisible();
  await input.focus();
  await page.keyboard.press('Tab');
  await expect(connect).toBeFocused();
  expect(await page.evaluate(() => ({
    cssWidth: innerWidth, density: devicePixelRatio, reflows: document.documentElement.scrollWidth <= innerWidth
  }))).toEqual({cssWidth: 320, density: 2, reflows: true});
});

test('a paused cloud view explains how to refresh manually', async ({page}) => {
  await fixture(page);
  await expect(page.locator('#cloud-message')).toHaveText('Cloud-Daten aktualisiert.');
  await page.getByRole('button', {name: 'Anzeigeaktualisierung pausieren', exact: true}).click();
  await expect(page.locator('#cloud-poll-state')).toContainText('Manuell mit „Jetzt aktualisieren“.');
  const refresh = page.getByRole('button', {name: 'Jetzt aktualisieren', exact: true});
  await expect(refresh).toBeEnabled();
  await refresh.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#cloud-message')).toHaveText('Cloud-Daten aktualisiert.');
  await expect(page.getByRole('button', {name: 'Anzeigeaktualisierung fortsetzen', exact: true})).toBeVisible();
});

test('a late action error does not appear on a newly selected cloud job', async ({page}) => {
  const nextJob = {...baseJob, id: 'second-fixture-job', title: 'Zweiter Auftrag'};
  await fixture(page, {jobs: [baseJob, nextJob]});
  await expect(page.locator('#cloud-message')).toHaveText('Cloud-Daten aktualisiert.');
  await page.getByRole('button', {name: 'Anzeigeaktualisierung pausieren', exact: true}).click();
  const reply = Promise.withResolvers();
  const actionPath = '**/api/v1/jobs/' + baseJob.id + '/pause';
  await page.route(actionPath, async route => {
    await reply.promise;
    await route.fulfill({status: 503, json: {error: 'Lokaler Testfehler zum früheren Auftrag.'}});
  }, {times: 1});
  await page.route('**/api/v1/jobs/' + nextJob.id, route => route.fulfill({json: {job: nextJob, steps: [], artifacts: []}}));
  const pause = page.getByRole('button', {name: 'Auftrag pausieren', exact: true});
  try {
    const action = page.waitForRequest(actionPath);
    await pause.click();
    await action;
    await page.getByRole('button', {name: new RegExp(nextJob.title)}).click();
    await expect(page.locator('#cloud-job-title')).toHaveText(nextJob.title);
    reply.resolve();
    await expect(pause).toBeEnabled();
    await expect(page.locator('#cloud-error')).toBeHidden();
  } finally {
    reply.resolve();
  }
});

test('keyboard flow selects a cloud job, waits, exports and returns to its card at 320px', async ({page}) => {
  await page.setViewportSize({width: 320, height: 780});
  const selected = {...baseJob, id: 'review-fixture-job', title: 'Synthetischer Prüfauftrag', status: 'paused', stepCount: 3};
  await fixture(page, {jobs: [baseJob, selected]});
  await expect(page.locator('#cloud-message')).toHaveText('Cloud-Daten aktualisiert.');
  await page.getByRole('button', {name: 'Anzeigeaktualisierung pausieren', exact: true}).click();
  await page.route('**/api/v1/jobs/' + selected.id, route => route.fulfill({json: {job: selected, steps: [], artifacts: []}}));
  let attempts = 0;
  await page.route('**/api/v1/jobs/' + selected.id + '/resume', route => {
    if (++attempts === 1) return route.fulfill({
      status: 409, json: {error: 'Die vorherige Anfrage wird noch beendet. Bitte anschließend erneut fortsetzen.'}
    });
    selected.status = 'running';
    return route.fulfill({json: {job: selected}});
  });
  const press = async locator => {
    await locator.focus();
    await page.keyboard.press('Enter');
  };
  const card = page.getByRole('button', {name: new RegExp(selected.title)});
  const resume = page.getByRole('button', {name: 'Auftrag fortsetzen', exact: true});
  const status = page.locator('#cloud-job-status');
  await press(card);
  await expect(card).toContainText('Pausiert');
  await expect(status).toHaveText('Pausiert');
  await press(resume);
  await expect(page.locator('#cloud-error')).toContainText('Die vorherige Anfrage läuft noch.');
  await press(page.getByRole('button', {name: 'Jetzt aktualisieren', exact: true}));
  await expect(page.locator('#cloud-error')).toBeHidden();
  await expect(page.locator('#cloud-message')).toHaveText('Cloud-Daten aktualisiert.');
  expect(attempts).toBe(1);
  await press(resume);
  await expect(page.locator('#cloud-message')).toHaveText('Auftrag fortgesetzt.');
  await expect(card).toContainText('Läuft');
  await expect(status).toHaveText('Läuft');

  const downloadEvent = page.waitForEvent('download');
  await press(page.getByRole('button', {name: 'Kurzbericht (JSON) exportieren', exact: true}));
  const download = await downloadEvent;
  expect(JSON.parse(await readFile(await download.path(), 'utf8'))).toMatchObject({
    status: 'running', steps: {started: 3}
  });
  await press(page.getByRole('button', {name: 'Auftragsdetails schliessen', exact: true}));
  await expect(page.locator('#cloud-details')).toBeHidden();
  await expect(card).toBeFocused();
});
