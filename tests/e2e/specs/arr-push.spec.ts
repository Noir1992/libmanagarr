import { expect, test } from '@playwright/test';
import { instanceSettings, instanceSection, login, mutation, prepareAccount } from '../fixtures/app.js';
import { arrRequest, configureLibrary, expected } from '../fixtures/library.js';
import { agents, deliver, payload, secret, setupWebhook } from '../fixtures/arr-push.js';

test('E19: browser webhook setup, live library activity, retries and explicit removal', async ({ request, page }) => {
  test.setTimeout(240_000);
  await prepareAccount(request);
  const instances = await configureLibrary(request);
  await page.addInitScript(() => {
    const NativeEventSource = window.EventSource;
    const sources = new Set<EventSource>();
    window.EventSource = class extends NativeEventSource {
      constructor(url: string | URL, options?: EventSourceInit) {
        super(url, options);
        if (String(url).endsWith('/symlinks/events')) sources.add(this);
      }
    };
    Object.defineProperty(window, 'disconnectTestEventStream', {
      value: () => {
        for (const source of sources) {
          source.close();
          source.dispatchEvent(new Event('error'));
          sources.delete(source);
        }
      },
    });
  });
  await login(page);
  await instanceSettings(page);
  // A refused callback stays editable and can be retried without creating duplicate connections.
  await instanceSection(page, 'Sonarr').getByRole('button', { name: 'Set up webhook', exact: true }).click();
  await page.getByLabel('Callback base address', { exact: true }).fill('http://runner:1');
  await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText(/HTTP|callback|ARR/i);
  await page.getByLabel('Callback base address', { exact: true }).fill('http://app:8080');
  await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await setupWebhook(page, 'sonarr');
  await setupWebhook(page, 'radarr');
  const sonarrAgents = await agents(request, 'sonarr');
  const radarrAgents = await agents(request, 'radarr');
  expect(sonarrAgents).toHaveLength(1);
  expect(radarrAgents).toHaveLength(1);
  expect(sonarrAgents[0].implementation).toBe('Webhook');
  const tokens = { sonarr: secret(sonarrAgents[0]), radarr: secret(radarrAgents[0]) };
  let streams = 0;
  const symlinkReads: string[] = [];
  page.on('request', (entry) => {
    if (entry.url().endsWith('/symlinks/events')) streams++;
    if (/\/symlinks\/(links|suggestions|rejections)$/.test(entry.url())) symlinkReads.push(entry.url());
  });
  await page.goto('/library');
  await expect(page.getByRole('heading', { name: 'Library (5)', exact: true })).toBeVisible();
  const movie = page.getByRole('article').filter({ has: page.getByRole('link', { name: 'My Neighbor Totoro', exact: true }) });
  const series = page.getByRole('article').filter({ has: page.getByRole('link', { name: 'Death Note', exact: true }) });
  for (const kind of ['sonarr', 'radarr'] as const) {
    await deliver(request, instances, kind, payload(kind, 'test'), tokens[kind]);
    await deliver(request, instances, kind, { ...payload(kind, 'grab'), downloadId: 'ignored' }, 'wrong-token');
  }
  await expect(page.locator('app-download-activity')).toHaveCount(0);
  await deliver(
    request,
    instances,
    'radarr',
    { ...payload('radarr', 'grab'), movie: { id: 999999 }, downloadId: 'unknown' },
    tokens.radarr,
  );
  await expect(page.locator('app-download-activity')).toHaveCount(0);
  await Promise.all(
    (['sonarr', 'radarr'] as const).map((kind) =>
      deliver(request, instances, kind, { ...payload(kind, 'grab'), downloadId: `browser-${kind}` }, tokens[kind]),
    ),
  );
  await expect(movie.locator('app-download-activity .download-activity-label')).toHaveText('Downloading');
  await expect(series.locator('app-download-activity .download-activity-label')).toHaveText('Downloading');
  for (const card of [movie, series]) {
    await expect(
      card
        .locator('.media-card-detail-row')
        .filter({ hasText: 'Library status' })
        .locator('app-download-activity .download-activity-label'),
    ).toHaveText('Downloading');
    await expect(card.locator('.media-card-details > app-download-activity')).toHaveCount(0);
  }
  await deliver(request, instances, 'radarr', { ...payload('radarr', 'download'), downloadId: 'browser-radarr' }, tokens.radarr);
  await expect(movie.locator('app-download-activity')).toHaveCount(0);
  // Duplicate/late Grab cannot reopen the completed movie while Sonarr remains independently active.
  await deliver(request, instances, 'radarr', { ...payload('radarr', 'grab'), downloadId: 'browser-radarr' }, tokens.radarr);
  await expect(movie.locator('app-download-activity')).toHaveCount(0);
  await expect(series.locator('app-download-activity .download-activity-label')).toHaveText('Downloading');
  await deliver(request, instances, 'sonarr', { ...payload('sonarr', 'upgrade'), downloadId: 'browser-sonarr' }, tokens.sonarr);
  await expect(series.locator('app-download-activity')).toHaveCount(0);
  await movie.click();
  await expect(page.getByRole('dialog').locator('app-download-activity')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await series.click();
  await expect(
    page.getByRole('dialog').locator('.series-dialog-info-row').filter({ hasText: 'Library status' }).locator('app-download-activity'),
  ).toHaveCount(0);
  await expect(
    page
      .getByRole('dialog')
      .locator('dt')
      .filter({ hasText: /^Download$/ }),
  ).toHaveCount(0);
  await page.keyboard.press('Escape');
  expect(streams).toBe(1);
  expect(symlinkReads).toHaveLength(0);
  // Parallel episodes cannot hide one another, even though they share a series and download id.
  const firstEpisode = { id: 23, episodeNumber: 2, seasonNumber: 1 };
  const secondEpisode = { id: 24, episodeNumber: 3, seasonNumber: 1 };
  await deliver(
    request,
    instances,
    'sonarr',
    { ...payload('sonarr', 'grab'), episodes: [firstEpisode, secondEpisode], downloadId: 'parallel' },
    tokens.sonarr,
  );
  await expect(series.locator('app-download-activity .download-activity-label')).toHaveText('Downloading');
  await series.click();
  const seasonToggle = page.getByRole('dialog').getByRole('button', { name: 'Season 1', exact: true });
  await expect(seasonToggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('dialog').locator('.series-dialog-episodes-table')).toHaveCount(0);
  await seasonToggle.click();
  await expect(seasonToggle).toHaveAttribute('aria-expanded', 'true');
  const episodeRows = page.getByRole('dialog').locator('.series-dialog-episodes-table tbody tr');
  const episodeRow = (number: number) =>
    episodeRows.filter({ has: page.locator('.episode-details-button').filter({ hasText: new RegExp(`^\\s*${number}\\s*$`) }) });
  await expect(episodeRow(2).getByRole('button', { name: 'Downloading', exact: true })).toBeVisible();
  await expect(episodeRow(3).getByRole('button', { name: 'Downloading', exact: true })).toBeVisible();
  await deliver(
    request,
    instances,
    'sonarr',
    { ...payload('sonarr', 'download'), episodes: [firstEpisode], downloadId: 'parallel' },
    tokens.sonarr,
  );
  // The modal hides background cards from the accessibility tree. Assert its live status
  // inside the visible dialog, then check the card after closing it.
  await expect(
    page.getByRole('dialog').locator('.series-dialog-info-row').filter({ hasText: 'Library status' }).locator('.download-activity-label'),
  ).toHaveText('Downloading');
  await expect(episodeRow(2).locator('app-download-activity')).toHaveCount(0);
  await expect(episodeRow(3).getByRole('button', { name: 'Downloading', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(series.locator('app-download-activity .download-activity-label')).toHaveText('Downloading');
  await deliver(
    request,
    instances,
    'sonarr',
    { ...payload('sonarr', 'download'), episodes: [secondEpisode], downloadId: 'parallel' },
    tokens.sonarr,
  );
  await expect(series.locator('app-download-activity')).toHaveCount(0);
  // A transport reconnect re-reads current observations without creating a second simultaneous stream.
  await page.evaluate(() => (window as unknown as { disconnectTestEventStream: () => void }).disconnectTestEventStream());
  await deliver(request, instances, 'radarr', { ...payload('radarr', 'grab'), downloadId: 'after-reconnect' }, tokens.radarr);
  await expect.poll(() => streams).toBeGreaterThan(1);
  await expect(movie.locator('app-download-activity .download-activity-label')).toHaveText('Downloading');
  await deliver(request, instances, 'radarr', { ...payload('radarr', 'download'), downloadId: 'after-reconnect' }, tokens.radarr);
  await expect(movie.locator('app-download-activity')).toHaveCount(0);
  // A received observation remains visible when snapshot synchronization fails.
  await mutation(request, 'put', '/api/settings/radarr/0', { ...instances.radarrInstances[0], baseUrl: 'http://runner:1' });
  await deliver(request, instances, 'radarr', { ...payload('radarr', 'grab'), downloadId: 'sync-failure' }, tokens.radarr);
  await expect(movie.locator('app-download-activity .download-activity-label')).toHaveText('Downloading');
  await request.get('/api/auth/csrf');
  const cookie = (await request.storageState()).cookies.find((value) => value.name === 'XSRF-TOKEN')!.value;
  const failedSync = await request.post('/api/settings/sync', {
    data: { kind: 'radarr', instanceId: instances.radarrInstances[0].id },
    headers: { 'X-XSRF-TOKEN': decodeURIComponent(cookie) },
  });
  expect(failedSync.ok()).toBe(false);
  await expect(movie.locator('app-download-activity .download-activity-label')).toHaveText('Downloading');
  await mutation(request, 'put', '/api/settings/radarr/0', instances.radarrInstances[0]);
  await deliver(request, instances, 'radarr', { ...payload('radarr', 'download'), downloadId: 'sync-failure' }, tokens.radarr);
  await expect(movie.locator('app-download-activity')).toHaveCount(0);
  await page.getByRole('button', { name: 'Toggle view', exact: true }).click();
  await expect(page.getByRole('columnheader', { name: 'Download', exact: true })).toHaveCount(0);
  await expect(
    page.getByRole('link', { name: 'My Neighbor Totoro', exact: true }).locator('..').locator('app-download-activity'),
  ).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Death Note', exact: true }).locator('..').locator('app-download-activity')).toHaveCount(0);
  // ARR exposes no cancellation webhook. These known ids are absent from its real queue;
  // the queue worker must clear them through the normal grace/recheck path.
  for (const kind of ['sonarr', 'radarr'] as const) {
    await deliver(request, instances, kind, { ...payload(kind, 'grab'), downloadId: `cancelled-${kind}` }, tokens[kind]);
  }
  await expect(page.getByRole('button', { name: 'Downloading', exact: true })).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Downloading', exact: true })).toHaveCount(0, { timeout: 150_000 });
  await instanceSettings(page);
  await instanceSection(page, 'Sonarr').getByRole('button', { name: 'Edit webhook', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  expect(await agents(request, 'sonarr')).toHaveLength(0);
  await instanceSection(page, 'Radarr').getByRole('button', { name: 'Remove', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Also remove from ARR', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  expect(await agents(request, 'radarr')).toHaveLength(0);
  // Stored identity still produces a cleanup choice when ARR can no longer be reached.
  await mutation(request, 'put', '/api/settings/sonarr/1', { ...instances.sonarrInstances[0], id: undefined, name: 'Unreachable copy' });
  const added = await (await request.get('/api/settings/instances')).json();
  const extra = added.sonarrInstances[1];
  await mutation(request, 'post', `/api/settings/sonarr/${extra.id}/webhook`, { callbackBaseUrl: 'http://app:8080' });
  const leftover = (await agents(request, 'sonarr'))[0];
  await mutation(request, 'put', '/api/settings/sonarr/1', { ...extra, baseUrl: 'http://runner:1' });
  await instanceSettings(page);
  await instanceSection(page, 'Sonarr').getByRole('button', { name: 'Remove', exact: true }).last().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Also remove from ARR', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(instanceSection(page, 'Sonarr').getByLabel('Name*', { exact: true })).toHaveCount(1);
  expect((await agents(request, 'sonarr'))[0].id).toBe(leftover.id);
  expect((await arrRequest(request, 'sonarr', `/notification/${leftover.id}`, 'delete')).ok()).toBe(true);
  await page.goto('/library');
  await expect(page.getByRole('heading', { name: 'Library (2)', exact: true })).toBeVisible();
  await expect(page.getByText(expected.series[0].title, { exact: true }).first()).toBeVisible();
});
