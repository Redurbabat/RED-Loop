import {test, expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';

async function connectDashboard(page, jobs, events = []) {
  const assets = {'/': ['index.html', 'text/html'], '/dashboard.css': ['dashboard.css', 'text/css'], '/dashboard.mjs': ['dashboard.mjs', 'text/javascript']};
  const responses = {status: {role: 'owner', monitor: {enabled: false}}, chats: {chats: []}, jobs: {jobs}, events: {events}, 'chat-actions': {actions: []}};
  await page.route('http://dashboard.test/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (assets[path]) {
      const [file, contentType] = assets[path];
      return route.fulfill({contentType, body: await readFile(new URL('../../local/' + file, import.meta.url))});
    }
    const response = responses[path.replace('/api/v1/', '')];
    if (response) return route.fulfill({json: response});
    const job = jobs.find(item => path === '/api/v1/jobs/' + item.id);
    return job ? route.fulfill({json: {job, tasks: job.tasks ?? []}}) : route.abort();
  });
  await page.goto('http://dashboard.test/');
  await page.locator('#token').fill('synthetischer-test-token');
  await page.getByRole('button', {name: 'Verbinden', exact: true}).click();
}

test('job cards keep repository and branch paired and readable at 320px', async ({page}) => {
  await page.setViewportSize({width: 320, height: 740});
  const branch = 'feature/' + 'a'.repeat(90);
  const jobs = [
    {repository: 'example/first', branch},
    {repository: 'example/second', branch: 'main'},
    {branch: 'release'},
    {repository: 'example/third', branch: '  '},
  ].map((fields, id) => ({id, title: 'Gleicher Titel', state: 'ready', done: 0, total: 1, ...fields}));
  await connectDashboard(page, jobs);
  const cards = page.locator('#jobs article');
  await expect(cards).toHaveCount(4);
  const expected = [
    ['example/first', branch], ['example/second', 'main'],
    ['Nicht angegeben', 'release'], ['example/third', 'Nicht angegeben'],
  ];
  for (const [index, [repo, ref]] of expected.entries()) {
    await expect(cards.nth(index).locator('.job-context')).toHaveText(['Repository: ' + repo, 'Branch: ' + ref]);
  }
  expect(await cards.first().evaluate(card => card.scrollWidth <= card.clientWidth &&
    card.getBoundingClientRect().right <= document.documentElement.clientWidth)).toBe(true);
});

test('job card explains waiting, review and blockers across refreshes at 320px', async ({page}) => {
  await page.setViewportSize({width: 320, height: 740});
  const job = {id: 'one', title: 'Auftrag', repository: 'example/repo', branch: 'main',
    state: 'paused', done: 0, total: 1};
  await connectDashboard(page, [job]);
  const card = page.locator('#jobs article');
  const hint = card.locator('.job-status-hint');
  const refresh = () => page.getByRole('button', {name: 'Aktualisieren', exact: true}).click();
  await expect(hint).toHaveText('Wartet: Der Auftrag ist pausiert.');
  Object.assign(job, {state: 'ready', has_queued: 1});
  await refresh();
  await expect(hint).toHaveText('Wartet: Eine Aufgabe ist eingereiht.');
  Object.assign(job, {has_queued: 0, has_review: 1});
  await refresh();
  await expect(hint).toHaveText('Freigabe erforderlich: Eine Aufgabe wartet auf deine Prüfung.');
  expect(await card.locator('progress').evaluate(bar => bar.value)).toBe(0);
  const reason = 'Rückfrage-' + 'a'.repeat(100);
  Object.assign(job, {state: 'blocked', block_reason: reason});
  await refresh();
  await expect(hint).toHaveText('Blockiert: ' + reason);
  expect(await card.evaluate(article => article.scrollWidth <= article.clientWidth &&
    article.getBoundingClientRect().right <= document.documentElement.clientWidth)).toBe(true);
  job.block_reason = ' ';
  await refresh();
  await expect(hint).toHaveText('Blockiert: Kein Grund hinterlegt.');
  job.automation_block_reason = 'runtime_budget';
  await refresh();
  await expect(hint).toHaveText('Blockiert: Das Zeitlimit wurde erreicht.');
  job.state = 'completed';
  await refresh();
  await expect(hint).toHaveCount(0);
});

test('filters combine, report no matches and restore keyboard focus when cleared at 320px', async ({page}) => {
  await page.setViewportSize({width: 320, height: 740});
  const longRepo = 'example/' + 'a'.repeat(100);
  const jobs = [
    {id: 'one', repository: longRepo, state: 'paused'},
    {id: 'two', repository: 'example/second', state: 'blocked'},
  ].map(job => ({title: 'Gleicher Titel', branch: 'main', done: 0, total: 1, ...job}));
  await connectDashboard(page, jobs);
  const search = page.getByRole('searchbox', {name: 'Aufträge suchen'});
  const filters = page.locator('.job-filters');
  const repo = filters.getByRole('combobox', {name: 'Repository'});
  const state = filters.getByRole('combobox', {name: 'Zustand'});
  const clear = filters.getByRole('button', {name: 'Filter löschen'});
  const cards = page.locator('#jobs article');

  await search.focus();
  await page.keyboard.press('Tab');
  await expect(repo).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(repo).toHaveValue(longRepo);
  await expect(cards).toHaveCount(1);
  await page.keyboard.press('Tab');
  await expect(state).toBeFocused();
  await page.keyboard.press('End');
  await expect(state).toHaveValue('stopped');
  await expect(page.locator('#job-results')).toHaveText('Keine Aufträge entsprechen den Filtern.');
  await expect(cards).toHaveCount(0);

  await page.getByRole('button', {name: 'Aktualisieren', exact: true}).click();
  await expect(repo).toHaveValue(longRepo);
  await expect(state).toHaveValue('stopped');
  await expect(page.locator('#job-results')).toHaveText('Keine Aufträge entsprechen den Filtern.');
  await state.focus();
  await page.keyboard.press('Tab');
  await expect(filters.getByRole('checkbox', {name: 'Freigabe erforderlich'})).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(clear).toBeFocused();
  await page.keyboard.press('Space');
  await expect(search).toBeFocused();
  await expect(repo).toHaveValue('');
  await expect(state).toHaveValue('');
  await expect(cards).toHaveCount(2);
  expect(await filters.evaluate(container => container.scrollWidth <= container.clientWidth &&
    container.getBoundingClientRect().right <= document.documentElement.clientWidth)).toBe(true);

  await search.fill('blockiert');
  await expect(cards).toHaveCount(1);
  const open = page.getByRole('button', {name: 'Öffnen · Gleicher Titel · example/second · main'});
  await open.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#detail h2')).toBeFocused();
});

test('queued work suppresses the manual next-task action until it returns to pending', async ({page}) => {
  const task = {id: 'task', title: 'Test schreiben', acceptance: 'Regression abgedeckt', state: 'queued'};
  const job = {id: 'one', title: 'Auftrag', repository: 'example/repo', branch: 'main',
    state: 'ready', done: 0, total: 1, has_queued: 1, tasks: [task]};
  await connectDashboard(page, [job]);
  await page.getByRole('button', {name: 'Öffnen · Auftrag · example/repo · main'}).click();
  const detail = page.locator('#detail');
  await expect(detail.getByRole('heading', {name: task.title})).toBeVisible();
  const next = detail.getByRole('button', {name: 'Nächste Aufgabe vorbereiten'});
  await expect(next).toHaveCount(0);
  task.state = 'pending';
  job.has_queued = 0;
  await page.getByRole('button', {name: 'Aktualisieren', exact: true}).click();
  await expect(next).toBeVisible();
});

test('search matches title, repository and branch while keeping both filters active', async ({page}) => {
  await page.setViewportSize({width: 320, height: 740});
  const jobs = [
    {id: 'a', title: 'Testbericht', repository: 'example/first', branch: 'feature/report', state: 'ready'},
    {id: 'b', title: 'Testbericht', repository: 'example/first', branch: 'main', state: 'ready'},
    {id: 'c', title: 'Andere Aufgabe', repository: 'example/second', branch: 'feature/report', state: 'ready'},
    {id: 'd', title: 'Wartender Auftrag', repository: 'example/first', branch: 'feature/report', state: 'paused'},
  ].map(job => ({done: 0, total: 1, ...job}));
  await connectDashboard(page, jobs);
  const filters = page.locator('.job-filters');
  const search = filters.getByRole('searchbox');
  const cards = page.locator('#jobs article');
  await search.fill('testbericht');
  await expect(cards).toHaveCount(2);
  await search.fill('example/second');
  await expect(cards).toHaveCount(1);
  await expect(cards.getByRole('heading')).toHaveText('Andere Aufgabe');

  await filters.getByRole('combobox', {name: 'Repository'}).selectOption('example/first');
  await filters.getByRole('combobox', {name: 'Zustand'}).selectOption('ready');
  await search.fill('');
  await search.pressSequentially('  FEATURE/REPORT  ');
  await expect(cards).toHaveCount(1);
  await expect(cards.locator('.job-context').nth(1)).toHaveText('Branch: feature/report');
  await expect(search).toBeFocused();

  const clear = filters.getByRole('button', {name: 'Filter löschen'});
  await clear.focus();
  await page.keyboard.press('Enter');
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('');
  await expect(cards).toHaveCount(4);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test('list timestamp changes on successful loads and remains when a refresh fails', async ({page}) => {
  await page.clock.setFixedTime(new Date('2026-11-29T21:00:00Z'));
  const job = {id: 'one', title: 'Testauftrag', repository: 'example/repo', branch: 'main',
    state: 'ready', done: 0, total: 1};
  await connectDashboard(page, [job]);
  const freshness = page.locator('#job-freshness');
  const timestamp = freshness.locator('time');
  const refresh = page.getByRole('button', {name: 'Aktualisieren', exact: true});
  await expect(freshness).toContainText('Auftragsliste zuletzt geladen');
  await expect(timestamp).toHaveAttribute('datetime', '2026-11-29T21:00:00.000Z');

  await page.clock.setFixedTime(new Date('2026-11-29T21:01:00Z'));
  await page.getByRole('searchbox').fill('Testauftrag');
  await expect(timestamp).toHaveAttribute('datetime', '2026-11-29T21:00:00.000Z');
  await page.route('**/api/v1/jobs', route => route.fulfill({status: 503, json: {error: 'Offline'}}), {times: 1});
  await refresh.click();
  await expect(freshness).toContainText('Aktualisierung fehlgeschlagen');
  await expect(timestamp).toHaveAttribute('datetime', '2026-11-29T21:00:00.000Z');
  await expect(page.locator('#jobs article')).toHaveCount(1);

  job.state = 'blocked';
  await refresh.click();
  await expect(timestamp).toHaveAttribute('datetime', '2026-11-29T21:01:00.000Z');
  await expect(freshness).not.toContainText('Aktualisierung fehlgeschlagen');
  await expect(page.locator('#jobs article')).toContainText('Blockiert');
});

test('saving a task report returns keyboard focus to that task', async ({page}) => {
  const task = {id: 'task', title: 'Regression prüfen', acceptance: 'Test erfolgreich', state: 'active'};
  const job = {id: 'one', title: 'Testauftrag', repository: 'example/repo', branch: 'main',
    state: 'ready', revision: 1, done: 0, total: 1, tasks: [task]};
  await connectDashboard(page, [job]);
  await page.route('**/api/v1/jobs/one/tasks/task', route => {
    const {action, note} = route.request().postDataJSON();
    expect(action).toBe('report');
    task.state = 'review';
    task.report = note;
    return route.fulfill({json: {job: {...job, revision: 2}, tasks: [task]}});
  });
  await page.getByRole('button', {name: 'Öffnen · Testauftrag · example/repo · main'}).click();
  const detail = page.locator('#detail');
  const note = detail.getByRole('textbox', {name: 'Nachweis oder Begründung'});
  await note.fill('Chromium bestanden');
  await page.keyboard.press('Tab');
  await expect(detail.getByRole('button', {name: 'Bericht speichern'})).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(detail.getByRole('heading', {name: task.title})).toBeFocused();
  await expect(detail.getByText('Bericht: Chromium bestanden')).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(note).toBeFocused();
});

test('a delayed detail response cannot replace a newer view, switch or close', async ({page}) => {
  const jobs = ['one', 'two'].map(id => ({id, title: id === 'one' ? 'Erster Auftrag' : 'Zweiter Auftrag',
    repository: 'example/repo', branch: id, state: 'ready', done: 0, total: 1, goal: 'Sichtbarer Stand'}));
  await connectDashboard(page, jobs);
  const open = job => page.getByRole('button', {name: 'Öffnen · ' + job.title + ' · example/repo · ' + job.id});
  const panel = page.locator('#detail-panel');
  const status = panel.getByRole('status');
  const holdResponse = (job, goal) => {
    let release, started;
    const pending = new Promise(resolve => { release = resolve; });
    const received = new Promise(resolve => { started = resolve; });
    const registered = page.route('**/api/v1/jobs/' + job.id, async route => {
      started();
      await pending;
      await route.fulfill({json: {job: {...job, goal}, tasks: []}});
    }, {times: 1});
    return {registered, received, release};
  };
  const delayed = holdResponse(jobs[0], 'Verspäteter Stand');
  await delayed.registered;
  await open(jobs[0]).click();
  await delayed.received;
  await expect(status).toContainText('wird geladen');
  await open(jobs[0]).click();
  await expect(panel.getByText('Sichtbarer Stand')).toBeVisible();
  const oldResponse = page.waitForResponse('**/api/v1/jobs/one');
  delayed.release();
  await (await oldResponse).finished();
  await expect(panel.getByText('Verspäteter Stand')).toHaveCount(0);

  await page.route('**/api/v1/jobs/one', route => route.fulfill({status: 503, json: {error: 'Offline'}}), {times: 1});
  await open(jobs[0]).click();
  await expect(status).toContainText('Der bisherige Stand bleibt sichtbar.');
  await expect(panel.getByText('Sichtbarer Stand')).toBeVisible();

  const second = holdResponse(jobs[1], 'Stand des zweiten Auftrags');
  await second.registered;
  await open(jobs[1]).click();
  await second.received;
  await expect(panel.getByText('Sichtbarer Stand')).toBeVisible();
  await expect(status).toContainText('wird geladen');
  second.release();
  await expect(panel.getByRole('heading', {name: jobs[1].title})).toBeVisible();
  await expect(panel.getByText('Stand des zweiten Auftrags')).toBeVisible();

  const closing = holdResponse(jobs[1], 'Stand nach Schliessen');
  await closing.registered;
  await open(jobs[1]).click();
  await closing.received;
  await expect(status).toContainText('wird aktualisiert');
  await expect(panel.getByText('Stand des zweiten Auftrags')).toBeVisible();
  await panel.getByRole('button', {name: 'Zurück zur Auftragsliste'}).click();
  const closedResponse = page.waitForResponse('**/api/v1/jobs/two');
  closing.release();
  await (await closedResponse).finished();
  await expect(panel).toBeHidden();
  await expect(page.locator('#jobs article')).toHaveCount(2);
});

test('closing the detail restores keyboard focus to its card or the search field', async ({page}) => {
  const job = {id: 'one', title: 'Testauftrag', repository: 'example/repo', branch: 'main',
    state: 'ready', done: 0, total: 1};
  await connectDashboard(page, [job]);
  const open = page.getByRole('button', {name: 'Öffnen · Testauftrag · example/repo · main'});
  const close = page.getByRole('button', {name: 'Zurück zur Auftragsliste'});
  const heading = page.locator('#detail h2');
  const search = page.getByRole('searchbox');
  await open.focus();
  await page.keyboard.press('Enter');
  await expect(heading).toBeFocused();

  let release, requested;
  const pending = new Promise(resolve => { release = resolve; });
  const received = new Promise(resolve => { requested = resolve; });
  await page.route('**/api/v1/jobs', async route => {
    requested();
    await pending;
    await route.fulfill({json: {jobs: [{...job, state: 'paused'}]}});
  }, {times: 1});
  await page.getByRole('button', {name: 'Aktualisieren', exact: true}).click();
  await received;
  await close.focus();
  await page.keyboard.press('Enter');
  await expect(open).toBeFocused();

  release();
  await expect(page.locator('#jobs article')).toContainText('Pausiert');
  await expect(open).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(heading).toBeFocused();
  await search.fill('kein Treffer');
  await expect(open).toHaveCount(0);
  await close.focus();
  await page.keyboard.press('Space');
  await expect(search).toBeFocused();
  await expect(page.locator('#detail-panel')).toBeHidden();
});

test('inbox uses localized titles and sources with a neutral fallback at 320px', async ({page}) => {
  await page.setViewportSize({width: 320, height: 760});
  const job = {id: 'one', title: 'SynthetischerAuftrag'.repeat(8), repository: 'example/repo',
    branch: 'main', state: 'ready', done: 0, total: 1};
  const kinds = ['automation_review', 'automation_queued', 'automation_future_marker', 'future_marker', 'task_report'];
  const events = kinds.map((kind, i) => ({id: kinds.length - i, kind, job_id: job.id, job_title: job.title,
    detail: 'INTERNER-TESTWERT-' + i, created: '2026-11-29T21:00:00Z'}));
  await connectDashboard(page, [job], events);
  const inbox = page.locator('#inbox');
  const cards = inbox.locator('article');
  await expect(cards.locator('strong')).toHaveText([
    'Freigabe erforderlich', 'In Warteschlange eingereiht', 'Neues Ereignis', 'Neues Ereignis', 'Prüfung erforderlich'
  ]);
  await expect(cards.getByText(/^Quelle:/)).toHaveText([
    'Quelle: Automatisierung', 'Quelle: Automatisierung', 'Quelle: Automatisierung',
    'Quelle: Posteingang', 'Quelle: Auftragsverwaltung'
  ]);
  await expect(inbox).not.toContainText(/future_marker|automation_review|INTERNER-TESTWERT/);
  await expect(cards.first()).toContainText(job.title);
  await expect(cards.first()).toContainText(events[0].created);
  expect(await cards.evaluateAll(items => items.every(card => card.scrollWidth <= card.clientWidth &&
    card.getBoundingClientRect().right <= document.documentElement.clientWidth))).toBe(true);
});

test('older inbox messages can be expanded with the keyboard', async ({page}) => {
  await page.setViewportSize({width: 320, height: 760});
  const events = Array.from({length: 11}, (_, i) => ({id: 11 - i, kind: 'automation_review',
    job_id: 'one', job_title: 'Testauftrag ' + (11 - i), created: '2026-11-29T21:00:00Z'}));
  await connectDashboard(page, [], events);
  const history = page.locator('#inbox-history');
  const toggle = history.locator('summary');
  const oldest = history.getByText('Testauftrag 1', {exact: true});
  await expect(page.locator('#inbox-recent article')).toHaveCount(10);
  await expect(oldest).toBeHidden();
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(oldest).toBeVisible();
  await expect(toggle).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(history.getByRole('button', {name: 'Auftrag öffnen'})).toBeFocused();

  await page.getByRole('button', {name: 'Aktualisieren', exact: true}).click();
  await expect(oldest).toBeVisible();
  await toggle.focus();
  await page.keyboard.press('Space');
  await expect(oldest).toBeHidden();
  await expect(toggle).toBeFocused();
});

test('GitHub evidence shows the exact commit and readable check results at 320px', async ({page}) => {
  await page.setViewportSize({width: 320, height: 760});
  const checkName = 'CI-'.repeat(42);
  const unlinkedName = 'PrüfstatusOhneLink'.repeat(8);
  const job = {id: 'one', title: 'Testauftrag', repository: 'example/repo', branch: 'main',
    state: 'ready', done: 0, total: 1, github: {sha: 'a'.repeat(40),
      checks: [
        {name: checkName, status: 'completed', conclusion: 'success', url: 'https://github.com/example/repo/runs/42'},
        {name: unlinkedName, status: 'completed', conclusion: 'failure'}
      ],
      statuses: [
        {name: 'Testbericht', state: 'pending'},
        {name: 'Ohne Status'}, {name: 'Unbekannter Status', state: 'unmapped_fixture_value'}
      ], partial: true}};
  await connectDashboard(page, [job]);
  await page.getByRole('button', {name: 'Öffnen · Testauftrag · example/repo · main'}).click();
  const evidence = page.locator('#detail section');
  await expect(evidence).toContainText('Commit: ' + job.github.sha);
  await expect(evidence).toContainText(checkName + ' · Bestanden');
  await expect(evidence).toContainText('Testbericht · Ausstehend');
  await expect(evidence).toContainText('Ohne Status · Nicht gemeldet');
  await expect(evidence).toContainText('Unbekannter Status · Unbekannt');
  const check = evidence.getByRole('link', {name: checkName + ' · Bestanden'});
  await expect(check).toHaveAttribute('href', 'https://github.com/example/repo/runs/42');
  await expect(check).toHaveAttribute('target', '_blank');
  await expect(evidence.getByRole('link', {name: /Testbericht/})).toHaveCount(0);
  const unlinked = evidence.getByText(unlinkedName + ' · Fehlgeschlagen', {exact: true});
  await expect(unlinked).toBeVisible();
  await expect(evidence.getByRole('link', {name: new RegExp(unlinkedName)})).toHaveCount(0);
  expect(await unlinked.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await expect(evidence).toContainText('keine Aufgabenfreigabe');
  await expect(evidence).toContainText('Teil der Prüfdaten');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  job.github = {sha: 'b'.repeat(40), checks: [], statuses: []};
  await page.getByRole('button', {name: 'Aktualisieren', exact: true}).click();
  await expect(evidence).toContainText('Commit: ' + job.github.sha);
  await expect(evidence).toContainText('Kein Prüflauf oder Commit-Status im Nachweis vorhanden.');
});

test('a pending task decision suppresses further clicks for that task', async ({page}) => {
  const task = {id: 'task', title: 'Prüfung', acceptance: 'Test grün', state: 'review'};
  const job = {id: 'one', title: 'Auftrag', repository: 'example/repo', branch: 'main',
    state: 'ready', revision: 1, done: 0, total: 1, tasks: [task]};
  await connectDashboard(page, [job]);
  let count = 0, release, received;
  const pending = new Promise(resolve => { release = resolve; });
  const firstRequest = new Promise(resolve => { received = resolve; });
  await page.route('**/api/v1/jobs/one/tasks/task', async route => {
    count++;
    received();
    await pending;
    await route.fulfill({status: 503, json: {error: 'Testfehler'}});
  });
  await page.getByRole('button', {name: 'Öffnen · Auftrag · example/repo · main'}).click();
  const detail = page.locator('#detail');
  const approve = detail.getByRole('button', {name: 'Manuell freigeben'});
  const block = detail.getByRole('button', {name: 'Blocker melden'});
  await approve.focus();
  await page.keyboard.press('Enter');
  await firstRequest;
  await expect(approve).toBeDisabled();
  await expect(block).toBeDisabled();
  await page.keyboard.press('Enter');
  task.report = 'Neu geladener Bericht';
  await page.getByRole('button', {name: 'Aktualisieren', exact: true}).click();
  await expect(detail).toContainText(task.report);
  await expect(block).toBeDisabled();
  await block.dispatchEvent('click');
  release();
  await expect(page.locator('#status')).toHaveText('Testfehler');
  await expect(approve).toBeEnabled();
  await expect(block).toBeEnabled();
  expect(count).toBe(1);
});

test('review-only filter finds pending decisions independently of inbox history', async ({page}) => {
  await page.setViewportSize({width: 320, height: 760});
  const task = {id: 'task', title: 'Ergebnis prüfen', acceptance: 'Test läuft durch', state: 'review', report: 'Chromium grün'};
  const common = {repository: 'example/repo', branch: 'main', state: 'ready', done: 0, total: 1};
  const jobs = [
    {...common, id: 'review', title: 'Bericht prüfen', has_review: 1, tasks: [task]},
    {...common, id: 'ready', title: 'Bereit ohne Bericht'},
    {...common, id: 'stopped', title: 'Gestoppt mit offenem Bericht', state: 'stopped', has_review: 1},
  ];
  await connectDashboard(page, jobs);
  const filters = page.locator('.job-filters');
  const checkbox = filters.getByRole('checkbox', {name: 'Freigabe erforderlich'});
  await checkbox.focus();
  await page.keyboard.press('Space');
  await expect(checkbox).toBeChecked();
  const cards = page.locator('#jobs article');
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText(jobs[0].title);
  await cards.getByRole('button', {name: /Öffnen/}).click();
  const detail = page.locator('#detail');
  await expect(detail).toContainText(task.acceptance);
  await expect(detail).toContainText(task.report);
  await expect(detail.getByRole('button', {name: 'Manuell freigeben'})).toBeVisible();

  await filters.getByRole('combobox', {name: 'Zustand'}).selectOption('paused');
  await expect(cards).toHaveCount(0);
  await expect(page.locator('#job-results')).toHaveText('Keine Aufträge entsprechen den Filtern.');
  await filters.getByRole('button', {name: 'Filter löschen'}).click();
  await expect(checkbox).not.toBeChecked();
  await expect(cards).toHaveCount(3);
});

test('review links lead to the matching acceptance criterion and decision', async ({page}) => {
  const tasks = [
    {id: 'a', title: 'UI prüfen', acceptance: '320 Pixel', report: 'Viewport geprüft', state: 'review'},
    {id: 'b', title: 'Bericht prüfen', acceptance: 'Teststatus angegeben', report: 'Suite grün', state: 'review'},
    {id: 'c', title: 'Weitere Arbeit', acceptance: 'Plan vorhanden', state: 'pending'},
  ];
  const job = {id: 'one', title: 'Auftrag', repository: 'example/repo', branch: 'main',
    state: 'ready', done: 0, total: tasks.length, has_review: 1, tasks};
  await connectDashboard(page, [job]);
  await page.getByRole('button', {name: 'Öffnen · Auftrag · example/repo · main'}).click();
  const nav = page.getByRole('navigation', {name: 'Offene Freigaben'});
  await expect(nav.getByRole('link')).toHaveText(['UI prüfen', 'Bericht prüfen']);
  await nav.getByRole('link', {name: 'Bericht prüfen'}).focus();
  await page.keyboard.press('Enter');
  const target = page.locator('#detail article').filter({hasText: 'Teststatus angegeben'});
  await expect(target.getByRole('heading', {name: 'Bericht prüfen'})).toBeFocused();
  await expect(target).toContainText('Suite grün');
  await expect(target.getByRole('button', {name: 'Manuell freigeben'})).toBeVisible();
});

test('progress distinguishes active, queued, review and approved tasks', async ({page}) => {
  await page.setViewportSize({width: 320, height: 760});
  const tasks = ['active', 'review', 'review', 'queued', 'done'].map((state, index) => ({
    id: 'task-' + index, title: 'Aufgabe ' + index, acceptance: 'Ergebnis geprüft', state
  }));
  const job = {id: 'one', title: 'Testauftrag', repository: 'example/repo', branch: 'main',
    state: 'ready', done: 1, total: tasks.length, has_review: 1, tasks};
  await connectDashboard(page, [job]);
  const card = page.locator('#jobs article');
  await expect(card).toContainText('1 von 5 freigegeben');
  await card.getByRole('button', {name: /Öffnen/}).click();
  const progress = page.getByRole('list', {name: 'Aufgabenfortschritt'});
  await expect(progress.getByRole('listitem')).toHaveText([
    '1 in Arbeit', '1 in der Warteschlange', '2 warten auf Prüfung', '1 von 5 freigegeben'
  ]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('a blocker card links to the task that supplied the displayed reason', async ({page}) => {
  await page.setViewportSize({width: 320, height: 760});
  const tasks = [
    {id: 'other', title: 'Andere Aufgabe', acceptance: 'Ergebnis A', state: 'blocked', report: 'Erster Blocker'},
    {id: 'target', title: 'Betroffene Aufgabe', acceptance: 'Ergebnis B', state: 'blocked', report: 'Antwort erforderlich'}
  ];
  const job = {id: 'one', title: 'Testauftrag', repository: 'example/repo', branch: 'main',
    state: 'blocked', done: 0, total: 2, block_reason: 'Antwort erforderlich', tasks};
  await connectDashboard(page, [job]);
  const link = page.getByRole('button', {name: 'Blocker öffnen · Testauftrag'});
  await expect(page.locator('#jobs article')).toContainText('Blockiert: Antwort erforderlich');
  await link.focus();
  await page.keyboard.press('Enter');
  const target = page.locator('#detail article').filter({hasText: 'Ergebnis B'});
  await expect(target.getByRole('heading', {name: 'Betroffene Aufgabe'})).toBeFocused();
  await expect(target).toContainText('Antwort erforderlich');
});

test('a pending task names only the prerequisites that still need approval', async ({page}) => {
  await page.setViewportSize({width: 320, height: 760});
  const tasks = [
    {id: 'a', task_key: 'a', title: 'Vorbereitung', acceptance: 'Plan geprüft', state: 'done'},
    {id: 'b', task_key: 'b', title: 'Prüflauf', acceptance: 'Ergebnis vorhanden', state: 'review'},
    {id: 'c', task_key: 'c', title: 'Auswertung', acceptance: 'Ergebnis auswerten', state: 'pending', dependencies: ['a', 'b']}
  ];
  const job = {id: 'one', title: 'Testauftrag', repository: 'example/repo', branch: 'main',
    state: 'ready', done: 1, total: tasks.length, tasks};
  await connectDashboard(page, [job]);
  await page.getByRole('button', {name: /Öffnen · Testauftrag/}).click();
  const detail = page.locator('#detail');
  await expect(detail).toContainText('Bereit · example/repo @ main');
  await expect(detail).toContainText('In Prüfung · Ergebnis vorhanden');
  const dependent = detail.locator('article').filter({hasText: 'Ergebnis auswerten'});
  await expect(dependent).toContainText('Offen · Ergebnis auswerten');
  await expect(dependent).toContainText('Wartet auf Freigabe von: Prüflauf');
  await expect(dependent).not.toContainText('Vorbereitung');

  tasks[1].state = 'done';
  await page.getByRole('button', {name: 'Aktualisieren', exact: true}).click();
  await expect(dependent.getByText('Wartet auf Freigabe von:', {exact: false})).toHaveCount(0);
});

test('the detail explains why an otherwise ready next task waits', async ({page}) => {
  await page.setViewportSize({width: 320, height: 760});
  const first = {id: 'first', title: 'Vorherigen Bericht prüfen', acceptance: 'Bericht liegt vor', state: 'review'};
  const second = {id: 'second', title: 'Nächsten Bericht vorbereiten', acceptance: 'Entwurf liegt vor', state: 'pending'};
  const job = {id: 'one', title: 'Testauftrag', repository: 'example/repo', branch: 'main',
    state: 'ready', done: 0, total: 2, tasks: [first, second]};
  await connectDashboard(page, [job]);
  await page.getByRole('button', {name: 'Öffnen · Testauftrag · example/repo · main'}).click();
  const detail = page.locator('#detail');
  const hint = detail.locator('.manual-next-wait');
  const next = detail.getByRole('button', {name: 'Nächste Aufgabe vorbereiten'});
  const refresh = () => page.getByRole('button', {name: 'Aktualisieren', exact: true}).click();
  await expect(next).toHaveCount(0);
  await expect(hint).toHaveText('Vor dem nächsten manuellen Schritt: „Vorherigen Bericht prüfen“ wartet auf Freigabe.');
  expect(await hint.evaluate(element => element.scrollWidth <= element.clientWidth &&
    element.getBoundingClientRect().right <= innerWidth)).toBe(true);

  first.state = 'queued';
  await refresh();
  await expect(hint).toContainText('steht in der Warteschlange');
  await expect(next).toHaveCount(0);

  first.state = 'done';
  await refresh();
  await expect(hint).toHaveCount(0);
  await expect(next).toBeVisible();
});

test('the inbox keeps its last reviews visible and explains a failed background refresh', async ({page}) => {
  await page.setViewportSize({width: 320, height: 760});
  await page.clock.install();
  const event = {id: 1, kind: 'task_report', job_id: 'one', job_title: 'Erste Freigabe',
    created: '2026-11-30T07:30:00Z'};
  const events = [event];
  await connectDashboard(page, [], events);
  const inbox = page.locator('#inbox');
  const notice = inbox.getByRole('status');
  await expect(inbox).toContainText('Erste Freigabe');
  await expect(page.locator('#status')).toHaveText('Bereit.');

  await page.route('**/api/v1/events', route => route.fulfill({status: 503, json: {error: 'Testausfall'}}), {times: 1});
  const failed = page.waitForResponse(response => response.url().endsWith('/api/v1/events') && response.status() === 503);
  await page.clock.fastForward(31_000);
  await failed;
  await expect(notice).toHaveText('Posteingang konnte nicht aktualisiert werden. Die zuletzt geladenen Meldungen bleiben sichtbar.');
  await expect(inbox).toContainText('Erste Freigabe');
  expect(await notice.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth)).toBe(true);

  events.unshift({...event, id: 2, job_title: 'Neue Freigabe'});
  await page.clock.fastForward(31_000);
  await expect(inbox).toContainText('Neue Freigabe');
  await expect(notice).toBeEmpty();
});

test('inbox refresh keeps keyboard focus on the same event or its history control', async ({page}) => {
  await page.setViewportSize({width: 320, height: 760});
  await page.clock.install();
  const events = Array.from({length: 9}, (_, i) => ({id: 9-i, kind: 'task_report', job_id: 'one',
    job_title: 'Freigabe ' + (9-i), created: '2026-11-30T07:30:00Z'}));
  await connectDashboard(page, [], events);
  await expect(page.locator('#status')).toHaveText('Bereit.');
  const inbox = page.locator('#inbox');
  const opener = inbox.locator('article').filter({hasText: 'Freigabe 1'}).getByRole('button', {name: 'Auftrag öffnen'});
  await opener.focus();
  const refresh = async (id, title) => {
    events.unshift({...events[0], id, job_title: title});
    await page.clock.fastForward(31_000);
    await expect(inbox).toContainText(title);
  };
  await refresh(10, 'Neuer Prüfbericht');
  await expect(opener).toBeFocused();
  await refresh(11, 'Weitere Rückfrage');
  const history = page.locator('#inbox-history');
  await expect(history.locator('summary')).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(history.getByRole('button', {name: 'Auftrag öffnen'})).toBeFocused();
});

test('opening an inbox job with Enter visibly focuses the loaded detail', async ({page}) => {
  await page.setViewportSize({width: 320, height: 760});
  await page.clock.install();
  const job = {id: 'one', title: 'Freigabe prüfen', repository: 'example/repo', branch: 'main',
    state: 'paused', done: 0, total: 1};
  const events = [{id: 1, kind: 'task_report', job_id: job.id, job_title: job.title,
    created: '2026-11-30T07:30:00Z'}];
  await connectDashboard(page, [job], events);
  await expect(page.locator('#status')).toHaveText('Bereit.');

  let release, received;
  const pending = new Promise(resolve => { release = resolve; });
  const requested = new Promise(resolve => { received = resolve; });
  await page.route('**/api/v1/jobs/one', async route => {
    received();
    await pending;
    await route.fulfill({json: {job, tasks: []}});
  }, {times: 1});

  const opener = page.locator('#inbox').getByRole('button', {name: 'Auftrag öffnen'});
  await opener.focus();
  const original = await opener.elementHandle();
  try {
    await page.keyboard.press('Enter');
    await requested;
    await expect(page.locator('#detail-status')).toContainText('wird geladen');
    await expect(opener).toBeFocused();

    await page.clock.fastForward(31_000);
    await expect.poll(() => original.evaluate(element => element.isConnected)).toBe(false);
    await expect(opener).toBeFocused();
  } finally {
    release();
  }

  const heading = page.locator('#detail').getByRole('heading', {name: job.title, exact: true});
  await expect(heading).toBeFocused();
  await expect(heading).toHaveCSS('outline-style', 'solid');
  await expect(heading).toBeInViewport();
});

test('a local test receipt names the environment and marks stale or timed-out evidence', async ({page}) => {
  await page.setViewportSize({width: 320, height: 760});
  const job = {id: 'one', title: 'Lokale Prüfung', repository: 'example/repo', branch: 'main',
    state: 'ready', done: 0, total: 1};
  await connectDashboard(page, [job]);
  let receipt = {state: 'finished', commit: 'a'.repeat(40), currentSource: false, scope: 'test_arguments',
    result: {passed: true, exitCode: 0, host: 'win32', container: 'linux'}};
  await page.route('**/api/v1/jobs/one', route => route.fulfill({json: {job, tasks: [], localVerification: receipt}}));
  await page.getByRole('button', {name: 'Öffnen · Lokale Prüfung · example/repo · main'}).click();
  const evidence = page.getByRole('region', {name: 'Lokaler Prüfbeleg'});
  await expect(evidence).toContainText('Geprüfter Commit: ' + receipt.commit);
  await expect(evidence).toContainText('Windows als Host, Linux-Container.');
  await expect(evidence).toContainText('Prüfumfang: Node-Testaufruf mit expliziten Argumenten.');
  await expect(evidence).toContainText('Veraltet:');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  receipt = {state: 'cancelled', reason: 'timeout', currentSource: null, result: null};
  await page.getByRole('button', {name: 'Aktualisieren', exact: true}).click();
  await expect(evidence).toContainText('Ergebnis: Zeitlimit erreicht');
  await expect(evidence).not.toContainText('Exit-Code');

  receipt = {state: 'finished', commit: 'b'.repeat(40), currentSource: true, scope: 'test_discovery', result: null};
  await page.getByRole('button', {name: 'Aktualisieren', exact: true}).click();
  await expect(evidence).toContainText('Ergebnis: Kein Prüfergebnis gemeldet');
  await expect(evidence).toContainText('Geprüfter Commit: ' + receipt.commit);
  await expect(evidence).toContainText('Prüfumfang: Node-Tests mit automatischer Testsuche.');
  await expect(evidence).not.toContainText('Veraltet:');

  receipt = {...receipt, result: {passed: false, exitCode: 1}};
  await page.getByRole('button', {name: 'Aktualisieren', exact: true}).click();
  await expect(evidence).toContainText('Ergebnis: Fehlgeschlagen');
  await expect(evidence).toContainText('Exit-Code: 1');
});

test('provider waits count each job once per reason and wrap at 320px', async ({page}) => {
  await page.setViewportSize({width: 320, height: 760});
  await page.emulateMedia({reducedMotion: 'reduce'});
  const jobs = [{
    id: 'one', title: 'Erster Auftrag', repository: 'example/repo', branch: 'main',
    state: 'paused', done: 10, total: 9999,
    assignments: [{wait: 'usage_limit'}, {wait: 'usage_limit'}, {wait: 'request_limit'}, {wait: 'provider_hold'}]
  }, {
    id: 'two', title: 'Zweiter Auftrag', repository: 'example/repo', branch: 'review',
    state: 'paused', done: 5, total: 9999,
    assignments: [{wait: 'usage_limit'}, {wait: 'provider_hold'}]
  }];
  await connectDashboard(page, jobs);
  const summary = page.locator('#summary');
  await expect(summary).toContainText('Anbieterkontingent erreicht: 2 Aufträge warten');
  await expect(summary).toContainText('Anfragegrenze des Anbieters erreicht: 1 Auftrag wartet');
  await expect(summary).toContainText('Anbieter gesperrt: 2 Aufträge warten');
  expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true);
  expect(await summary.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('switching local job details shows the new title while the detail is loading', async ({page}) => {
  const jobs = ['Erster Auftrag', 'Zweiter Auftrag'].map((title, id) => ({
    id: String(id), title, repository: 'example/repo', branch: 'review', state: 'ready', done: 0, total: 0
  }));
  await connectDashboard(page, jobs);
  const detail = page.locator('#detail');
  const status = page.locator('#detail-status');
  await page.getByRole('button', {name: /Öffnen · Erster Auftrag/}).click();
  await expect(detail.getByText(jobs[0].title, {exact: true})).toBeVisible();
  const reply = Promise.withResolvers();
  await page.route('**/api/v1/jobs/1', async route => {
    await reply.promise;
    await route.fulfill({json: {job: jobs[1], tasks: []}});
  }, {times: 1});
  try {
    await page.getByRole('button', {name: /Öffnen · Zweiter Auftrag/}).click();
    await expect(status).toContainText('wird geladen');
    await expect(status).toContainText(jobs[1].title);
    await expect(detail.getByText(jobs[0].title, {exact: true})).toBeHidden();
  } finally {
    reply.resolve();
  }
  await expect(detail.getByRole('heading', {name: jobs[1].title, exact: true})).toBeVisible();
});

test('shared German job states match between the local list and detail', async ({page}) => {
  const labels = {paused: 'Pausiert', completed: 'Abgeschlossen', stopped: 'Gestoppt'};
  const jobs = Object.keys(labels).map(state => ({
    id: state, state, title: 'Auftrag ' + state, repository: 'example/repo', branch: 'review', done: 0, total: 0
  }));
  await connectDashboard(page, jobs);
  for (const [index, job] of jobs.entries()) {
    const card = page.locator('#jobs article').nth(index);
    await expect(card).toContainText(labels[job.state] + ' ·');
    await card.getByRole('button', {name: /Öffnen/}).click();
    await expect(page.locator('#detail .job-context').first()).toHaveText(labels[job.state] + ' · example/repo @ review');
  }
});
