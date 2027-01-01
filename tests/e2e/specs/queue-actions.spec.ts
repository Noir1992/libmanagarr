import { expect, type Locator, type Page, test } from '@playwright/test';

test.use({ hasTouch: true, serviceWorkers: 'block' });

async function expectActionTooltip(button: Locator, label: string) {
  await button.hover();
  const tooltip = button.page().locator('.mat-mdc-tooltip-surface');
  await expect(tooltip).toBeVisible();
  await expect(tooltip).toHaveText(label);
  await button.page().mouse.move(0, 0);
  await expect(tooltip).toBeHidden();
}

function pack(instanceId: string, title: string) {
  return {
    instanceId,
    connectionId: 'connection-' + instanceId,
    application: 'Sonarr',
    name: instanceId,
    loaded: true,
    stale: false,
    error: null,
    entries: [1, 2, 3].map((queueId) => ({
      queueId,
      releaseTitle: title + '.Pack',
      mediaId: 7,
      mediaTitle: title,
      episodeNumber: queueId,
      seasonNumber: 1,
      year: null,
      state: 'importProblem',
      languages: [],
      quality: 'HD',
      customFormatScore: 0,
      customFormatNames: [] as string[],
      size: 12500,
      sizeLeft: null as number | null,
      details: { status: 'completed', messages: [] },
    })),
  };
}

async function setup(page: Page, fileNames = ['Part.One.mkv', 'Part.Two.mkv'], extraFiles: string[] = [], warningReason = 'Rejected') {
  const instances = [pack('first', 'Beta'), pack('second', 'Alpha')];
  const confirmations: string[] = [];
  const checks: unknown[] = [];
  let imported: string[] = [];
  await page.addInitScript(() => {
    class Events extends EventTarget {
      onmessage?: (message: MessageEvent) => void;
      constructor() {
        super();
        window.addEventListener('queue-snapshot', () =>
          this.onmessage?.(
            new MessageEvent('message', {
              data: JSON.stringify({ generation: 'fixture', revision: Date.now(), areas: ['queue'] }),
            }),
          ),
        );
      }
      close() {}
    }
    Object.assign(window, { EventSource: Events });
  });
  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const respond = (json: unknown) => route.fulfill({ json });
    if (path === '/api/auth/state') return respond({ authenticated: true, language: 'En' });
    if (path === '/api/settings/general') return respond({ language: 'En', theme: 'Light' });
    if (path === '/api/auth/csrf') return route.fulfill({ headers: { 'Set-Cookie': 'XSRF-TOKEN=fixture; Path=/' }, body: '' });
    if (path === '/api/settings/webhook-issues') return respond([]);
    if (path === '/api/notifications') return respond({ activities: [], failedTasks: [], syncTimes: [] });
    if (path === '/api/queue') return respond({ instances });
    if (path === '/api/queue/count') return respond({ count: instances.flatMap((i) => i.entries).length, stale: false });
    if (path.startsWith('/api/queue/actions/')) {
      const payload = req.postDataJSON();
      const instance = instances.find((i) => i.instanceId === (payload?.instanceId ?? path.split('/')[4]))!;
      const movie = instance.application === 'Radarr';
      const file = {
        name: 'double.mkv',
        edit: { fileId: 'file', mediaId: 1, episodeIds: movie ? [] : [11], qualityId: 2, languageIds: [3], releaseGroup: '' },
        reasons: [warningReason],
        size: 800,
        customFormatScore: -10,
      };
      const files = [
        file,
        ...extraFiles.map((name) => ({ ...file, name, size: 100, customFormatScore: 0, edit: { ...file.edit, fileId: name } })),
      ];
      if (movie) files.push({ ...file, name: 'sample.mkv', edit: { ...file.edit, fileId: 'sample' } });
      const group = {
        token: instance.instanceId,
        selected: payload?.queueIds,
        rows: instance.entries,
        pending: false,
        files: payload?.action === 'cancel' ? [] : files.filter((item) => !imported.includes(item.edit.fileId)),
        fileNames,
        error: null,
      };
      if (path.endsWith('/preview'))
        return respond({
          groups: [group],
          options: {
            media: [
              { id: 1, name: 'Beta' },
              { id: 2, name: 'Alpha (2020)' },
              ...Array.from({ length: 10 }, (_, i) => ({ id: i + 3, name: 'Title ' + i })),
            ],
            qualities: [
              { id: 2, name: 'HD' },
              { id: 5, name: 'WEBDL-1080p' },
            ],
            languages: [
              { id: 3, name: 'English' },
              { id: 4, name: 'German' },
              ...Array.from({ length: 7 }, (_, i) => ({ id: i + 5, name: 'Language ' + i })),
            ],
          },
        });
      if (path.includes('/episodes/'))
        return respond([
          { id: 11, name: 'Pilot', season: 1 },
          { id: 12, name: 'Part Two', season: 1 },
          { id: 13, name: 'Return', season: 2 },
        ]);
      if (path.endsWith('/check')) {
        checks.push(payload);
        imported = payload.map((edit: typeof file.edit) => edit.fileId);
        return respond({ ...group, files: payload.map((edit: typeof file.edit) => ({ ...file, edit, reasons: ['Reviewed'] })) });
      }
      if (path.endsWith('/confirm')) {
        confirmations.push(instance.instanceId);
        if (instance.instanceId === 'second') return route.fulfill({ status: 409, json: { code: 'changed' } });
        if (payload.importMode) return respond({ state: 'running', succeeded: [], commandId: 77 });
      }
      return respond({ state: 'success', succeeded: [1, 2, 3], imported });
    }
    return respond({});
  });
  await page.goto('/queue');
  await expect(page.locator('tbody tr')).toHaveCount(6);
  return { instances, confirmations, checks };
}

async function mockLibrary(page: Page) {
  const instance = (id: string) => ({ id, name: id, baseUrl: 'https://' + id + '.example.org' });
  await page.route('**/api/settings/instances', (route) =>
    route.fulfill({ json: { sonarrInstances: [instance('first'), instance('second')], radarrInstances: [instance('first')] } }),
  );
  const series = (id: string, title: string) => ({
    instanceId: id,
    instanceName: id,
    rows: [{ seriesId: 7, seriesTitle: title, seriesTitleSlug: title, seasons: [], status: 'continuing' }],
  });
  await page.route('**/api/sonarr/instances/library', (route) => {
    const filter = route.request().postDataJSON();
    if (filter.mediaId && filter.connectionId !== 'connection-first') return route.fulfill({ status: 409 });
    return route.fulfill({ json: { instances: [series('second', 'Alpha'), series('first', 'Beta')] } });
  });
  await page.route('**/api/radarr/instances/library', (route) => {
    const filter = route.request().postDataJSON();
    const movie = { movieId: 7, movieTitle: 'Beta Movie', movieTitleSlug: 'beta', status: 'released' };
    const rows = filter.radarrInstanceFilter.includes('first') && filter.connectionId === 'connection-first' ? [movie] : [];
    return route.fulfill({ json: { instances: [{ instanceId: 'first', instanceName: 'first', rows }] } });
  });
}

test('opens the matching series or movie in the library even when IDs overlap or the list is filtered', async ({ page }) => {
  const { instances } = await setup(page);
  await mockLibrary(page);
  const dialog = page.getByRole('dialog');
  await page.getByRole('link', { name: 'Open Beta in the library' }).first().click();
  await expect(page).toHaveURL(/\/library$/);
  await expect(dialog.getByRole('heading')).toHaveText('Beta');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.goBack();
  await expect(page).toHaveURL(/\/queue$/);

  instances[0].application = 'Radarr';
  await page.evaluate(() => {
    localStorage.setItem('viewMode:library', 'table');
    window.dispatchEvent(new Event('queue-snapshot'));
  });
  await page.locator('[data-application="Radarr"]').getByRole('link', { name: 'Open Beta in the library' }).first().tap();
  await expect(page).toHaveURL(/\/library$/);
  await expect(dialog.getByRole('heading')).toHaveText('Beta Movie');
});

test('rejects an old queue link even if the new connection has the same series ID', async ({ page }) => {
  const { instances } = await setup(page);
  await mockLibrary(page);
  instances[0].connectionId = 'previous-connection';
  await page.evaluate(() => window.dispatchEvent(new Event('queue-snapshot')));
  const link = page.getByRole('link', { name: 'Open Beta in the library' }).first();
  await expect(link).toHaveAttribute('href', /connectionId=previous-connection/);
  await link.click();
  await expect(page).toHaveURL(/\/library$/);
  await expect(page.getByText(/no longer available in the library/i).first()).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('reports an import failure after following the busy row to the library and returning', async ({ page }) => {
  const { confirmations } = await setup(page);
  await mockLibrary(page);
  let inLibrary = false;
  await page.route('**/api/queue/actions/first', (route) =>
    route.fulfill({ json: { state: inLibrary ? 'failed' : 'running', succeeded: [], imported: [] } }),
  );
  const row = page.locator('tbody tr').filter({ hasText: 'Beta' }).first();
  await row.getByRole('button', { name: 'Adjust for import' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Import', exact: true }).click();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(row.getByRole('status')).toContainText('In progress');
  await row.getByRole('link', { name: 'Open Beta in the library' }).click();
  await expect(dialog.getByRole('heading')).toHaveText('Beta');
  const outcome = page.waitForResponse('**/api/queue/actions/first');
  inLibrary = true;
  await outcome;
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.goBack();
  await expect(row.getByRole('status')).toHaveText('Action failed.');
  expect(confirmations).toEqual(['first']);
});

test('updates download progress in place without dropping the selection', async ({ page }) => {
  const { instances } = await setup(page);
  const item = instances[0].entries[0];
  item.state = item.details.status = 'downloading';
  item.size = 800;
  item.sizeLeft = 600;
  const refresh = () => page.evaluate(() => window.dispatchEvent(new Event('queue-snapshot')));
  await refresh();
  const bar = page.getByRole('progressbar', { name: 'Progress · Beta' });
  await expect(bar).toHaveText('200 B / 800 B');
  await expect(bar).toHaveAttribute('aria-valuenow', '25');
  const checkbox = page.getByRole('row').filter({ has: bar }).getByRole('checkbox');
  await checkbox.check();
  item.sizeLeft = 200;
  await refresh();
  await expect(bar).toHaveText('600 B / 800 B');
  await expect(bar).toHaveAttribute('aria-valuenow', '75');
  await expect(checkbox).toBeChecked();
});

test('keyboard preview lists additional episodes, touch selection survives sort and live changes, partial success updates the badge', async ({
  page,
}) => {
  const { instances, confirmations } = await setup(page);
  const rows = page.locator('tbody tr');
  const dialog = page.getByRole('dialog');
  await rows.first().getByRole('button', { name: 'Remove from queue' }).press('Enter');
  await expect(dialog.getByText('Also affected, not selected')).toHaveCount(2);
  await expect(dialog).toContainText('1x03');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(confirmations).toEqual([]);
  await rows.filter({ hasText: 'Beta' }).first().getByRole('checkbox').tap();
  await page.locator('th.mat-column-series').click();
  await page.locator('th.mat-column-series').click();
  await expect(rows.filter({ hasText: 'Beta' }).first().getByRole('checkbox')).toBeChecked();
  const refresh = () => page.evaluate(() => window.dispatchEvent(new Event('queue-snapshot')));
  instances[1].entries.pop();
  await refresh();
  await expect(rows).toHaveCount(5);
  await expect(page.locator('a[href="/queue"] .navigation-count').first()).toHaveText('5');
  await expect(rows.filter({ hasText: 'Beta' }).first().getByRole('checkbox')).toBeChecked();
  await page.getByRole('checkbox', { name: /Select all/ }).tap();
  await page
    .locator('[data-application="Sonarr"] .queue-section-header')
    .getByRole('button', { name: /Remove from queue/ })
    .tap();
  await dialog.getByRole('button', { name: 'Remove', exact: true }).tap();
  await expect(dialog).toContainText('out of date');
  expect(confirmations.sort()).toEqual(['first', 'second']);
  await dialog.getByRole('button', { name: 'Close' }).tap();
  await expect(page.locator('tbody input:checked')).toHaveCount(2);
  instances[0].entries = [];
  instances[1].entries.pop();
  await refresh();
  await expect(page.locator('tbody input:checked')).toHaveCount(1);
  await expect(page.locator('a[href="/queue"] .navigation-count').first()).toHaveText('1');
});

test('bulk removal is scoped to the table and an empty queue keeps its column headers', async ({ page }) => {
  const { instances, confirmations } = await setup(page);
  const refresh = () => page.evaluate(() => window.dispatchEvent(new Event('queue-snapshot')));
  instances[0].application = 'Radarr';
  await refresh();
  const movies = page.locator('[data-application="Radarr"]');
  const series = page.locator('[data-application="Sonarr"]');
  const removeMovies = movies.locator('.queue-section-header button');
  const removeSeries = series.locator('.queue-section-header button');
  await expect(movies.locator('tbody input')).toHaveCount(3);
  await expect(removeMovies).toHaveAccessibleName('Remove from queue · Movies');
  await expect(removeSeries).toHaveAccessibleName('Remove from queue · Series');
  await expect(removeMovies).toBeDisabled();
  await expect(removeSeries).toBeDisabled();
  await expect(page.getByText('0 selected')).toHaveCount(0);

  await movies.locator('thead input').check();
  await expect(removeMovies).toBeEnabled();
  await expect(removeSeries).toBeDisabled();
  await series.locator('tbody input').first().check();
  await expect(removeSeries).toBeEnabled();
  await removeMovies.click();
  const dialog = page.getByRole('dialog', { name: 'Remove from Queue (first)' });
  await dialog.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(confirmations).toEqual(['first']);
  await expect(removeMovies).toBeDisabled();
  await expect(removeSeries).toBeEnabled();

  const columnCount = await movies.locator('thead th').count();
  instances[0].entries = [];
  await refresh();
  await expect(movies.locator('tbody tr')).toHaveCount(1);
  await expect(movies.locator('thead th')).toHaveCount(columnCount);
  await expect(movies.locator('thead input')).toBeDisabled();
  await expect(movies.locator('tbody td')).toHaveAttribute('colspan', String(columnCount));
  await expect(movies.locator('tbody td')).toHaveText('The queue is empty.');
  await expect(series.locator('tbody input:checked')).toHaveCount(1);
});

test('the import table sorts files and keeps the selected file and warnings with their rows', async ({ page }) => {
  await setup(page, undefined, ['alpha.mkv']);
  await page.locator('tbody tr').filter({ hasText: 'Beta' }).first().getByRole('button', { name: 'Adjust for import' }).click();
  const dialog = page.getByRole('dialog', { name: /Adjust for import/ });
  const table = dialog.getByRole('table');
  await expect(table.locator('.filename')).toHaveText(['alpha.mkv', 'double.mkv']);
  await expect(table.getByRole('columnheader', { name: 'File', exact: true })).toHaveAttribute('aria-sort', 'ascending');
  await table.getByRole('checkbox', { name: 'double.mkv' }).check();
  const sizeSort = table.getByRole('columnheader', { name: 'Size', exact: true }).getByRole('button');
  await sizeSort.press('Enter');
  await sizeSort.press('Enter');
  await expect(table.locator('.filename')).toHaveText(['double.mkv', 'alpha.mkv']);
  const first = table.locator('tbody tr').first();
  await expect(first.getByRole('checkbox', { name: 'double.mkv' })).toBeChecked();
  await expect(first.locator('.mat-column-size')).toHaveText('800 B');
  await expect(first.locator('.mat-column-customFormatScore')).toHaveText('-10');
  await expect(first.getByRole('cell').last().getByRole('button', { name: 'Rejected' })).toBeVisible();
  await expect(table.getByRole('columnheader').last()).toBeEmpty();
});

test('long custom format lists scroll to the last badge within a mobile viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 600 });
  const { instances } = await setup(page);
  instances[0].entries[0].customFormatNames = Array.from({ length: 60 }, (_, i) => 'Custom Format ' + i);
  await page.evaluate(() => window.dispatchEvent(new Event('queue-snapshot')));
  await page.locator('.queue-score button').tap();
  const panel = page.getByRole('tooltip');
  const last = panel.getByText('Custom Format 59');
  await expect(last).not.toBeInViewport();
  await panel.locator('.info-popover-content').evaluate((element) => (element.scrollTop = element.scrollHeight));
  await expect(last).toBeInViewport({ ratio: 1 });
  const bounds = (await panel.boundingBox())!;
  expect(bounds.y).toBeGreaterThanOrEqual(5);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(595);
});

async function openLongImportWarning(page: Page) {
  const reason =
    'Not a Custom Format. This episode could not be matched automatically. Review the selected series and episode before importing this file.';
  await setup(page, undefined, [], reason);
  await page.locator('tbody tr').filter({ hasText: 'Beta' }).first().getByRole('button', { name: 'Adjust for import' }).click();
  const warning = page.getByRole('dialog').getByRole('button', { name: reason });
  const tooltip = page.getByRole('tooltip');
  const arrow = tooltip.locator('.info-popover-arrow');

  return { warning, tooltip, arrow };
}

test('long import warnings open at the triangle on desktop', async ({ page }) => {
  const { warning, tooltip, arrow } = await openLongImportWarning(page);
  await warning.click();
  await expect(tooltip).toHaveClass(/info-popover--left/);
  const desktopIcon = (await warning.boundingBox())!;
  const desktopArrow = (await arrow.boundingBox())!;
  expect(Math.abs(desktopIcon.x - (desktopArrow.x + desktopArrow.width))).toBeLessThan(12);
  await page.keyboard.press('Escape');
  await expect(tooltip).toBeHidden();
});

test('long import warnings open at the triangle in the scrolled mobile table', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { warning, tooltip, arrow } = await openLongImportWarning(page);
  await warning.scrollIntoViewIfNeeded();
  await expect(warning).toBeInViewport({ ratio: 1 });
  await warning.tap();
  await expect(tooltip).toHaveClass(/info-popover--(above|below)/);
  const mobileIcon = (await warning.boundingBox())!;
  const mobilePanel = (await tooltip.boundingBox())!;
  const mobileArrow = (await arrow.boundingBox())!;
  const arrowCenter = mobileArrow.x + mobileArrow.width / 2;
  expect(Math.abs(arrowCenter - (mobileIcon.x + mobileIcon.width / 2))).toBeLessThan(4);
  expect(arrowCenter).toBeLessThan(mobilePanel.x + mobilePanel.width);
});

test('one Import click checks the selected files, starts the command and closes only after success', async ({ page }) => {
  const { checks, confirmations } = await setup(page);
  const open = page.locator('tbody tr').filter({ hasText: 'Beta' }).first().getByRole('button', { name: 'Adjust for import' });
  const dialog = page.getByRole('dialog');
  await open.tap();
  await expect(dialog.getByRole('columnheader', { name: 'Episode', exact: true })).toBeVisible();
  await expect(dialog.getByText('Rejected')).toBeHidden();
  const warning = dialog.getByRole('button', { name: 'Rejected' });
  await expect(warning).toHaveText('warning');
  await warning.tap();
  await expect(page.getByRole('tooltip')).toHaveText('Rejected');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Close' }).tap();
  expect(confirmations).toEqual([]);
  await page.setViewportSize({ width: 390, height: 844 });
  await open.tap();
  const start = dialog.getByRole('button', { name: 'Import', exact: true });
  await expect(dialog.locator('mat-dialog-actions button').last()).toHaveText('Import');
  await expect(start).toBeVisible();
  await expect(dialog.getByRole('checkbox')).toHaveCount(0);
  await expect(start).toBeEnabled();
  await dialog.getByRole('button', { name: 'Episode · Pilot' }).tap();
  const picker = page.getByRole('dialog', { name: 'Episodes' });
  await picker.getByRole('combobox', { name: 'Season', exact: true }).tap();
  await page.getByRole('option', { name: 'Season 1', exact: true }).tap();
  await expect(picker.getByText('Return')).toHaveCount(0);
  await expect(picker.getByRole('checkbox', { name: 'Pilot' })).toBeChecked();
  await picker.getByRole('checkbox', { name: 'Part Two' }).tap();
  await picker.getByRole('button', { name: 'Apply' }).tap();
  await expect(picker).toBeHidden();
  await expect(dialog.getByRole('button', { name: 'Episode · Pilot, Part Two' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Check selected files' })).toHaveCount(0);
  expect(checks).toEqual([]);
  expect(confirmations).toEqual([]);
  const request = page.waitForRequest((req) => req.url().endsWith('/confirm'));
  await start.tap();
  expect((await request).postDataJSON().importMode).toBe('auto');
  await expect(start).toBeDisabled();
  await expect(start.locator('app-feedback-icon .spinning')).toBeVisible();
  await expect(dialog.getByText('In progress', { exact: false })).toBeHidden();
  await expect(dialog.getByRole('button', { name: 'Reviewed' })).toBeVisible();
  expect(checks).toEqual([[expect.objectContaining({ episodeIds: [11, 12] })]]);
  await expect(dialog).toBeHidden();
  expect(confirmations).toEqual(['first']);
});

test('bulk editing updates only the selected files and distributes episodes in file order', async ({ page }) => {
  const { checks, confirmations } = await setup(page, undefined, ['second.mkv', 'skip.mkv']);
  await page.locator('tbody tr').filter({ hasText: 'Beta' }).first().getByRole('button', { name: 'Adjust for import' }).click();
  const dialog = page.getByRole('dialog', { name: /Adjust for import/ });
  await expect(dialog.getByText('Automatic import. Sonarr decides whether to copy or move files.')).toBeVisible();
  const bulk = dialog.getByRole('combobox', { name: 'Edit selected files…' });
  await expect(bulk).toBeDisabled();
  await dialog.getByRole('checkbox', { name: 'double.mkv' }).check();
  await dialog.getByRole('checkbox', { name: 'second.mkv' }).check();
  await bulk.click();
  await page.getByRole('option', { name: 'Quality', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Quality', exact: true }).locator('button.choice').first()).toBeFocused();
  await page.getByRole('button', { name: 'WEBDL-1080p' }).click();
  await expect(dialog.getByText('WEBDL-1080p')).toHaveCount(2);
  await expect(bulk).toHaveText('Edit selected files…');
  await expect(dialog.locator('tbody tr').last().getByText('HD')).toBeVisible();
  await bulk.click();
  await page.getByRole('option', { name: 'Languages', exact: true }).click();
  const languages = page.getByRole('dialog', { name: 'Languages' });
  await languages.getByRole('checkbox', { name: 'German' }).check();
  await languages.getByRole('button', { name: 'Apply' }).click();
  for (const name of ['double.mkv', 'second.mkv']) {
    const row = dialog.getByRole('row').filter({ hasText: name });
    await expect(row.locator('.badges .badge')).toHaveText(['English', 'German']);
  }
  await bulk.click();
  await page.getByRole('option', { name: 'Episode', exact: true }).click();
  const episodes = page.getByRole('dialog', { name: 'Episodes' });
  await episodes.getByRole('checkbox', { name: 'Part Two' }).check();
  const apply = episodes.getByRole('button', { name: 'Apply' });
  await expect(apply).toBeDisabled();
  await episodes.getByRole('checkbox', { name: 'Pilot' }).check();
  await expect(episodes.getByRole('status')).toContainText('double.mkv → Pilot');
  await expect(episodes.getByRole('status')).toContainText('second.mkv → Part Two');
  await apply.click();
  await dialog.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(dialog.locator('tbody td.filename')).toHaveText(['skip.mkv']);
  await expect(dialog.getByRole('checkbox')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Import', exact: true })).toBeEnabled();
  expect(confirmations).toEqual(['first']);
  expect(checks).toEqual([
    [
      { fileId: 'file', mediaId: 1, episodeIds: [11], qualityId: 5, languageIds: [3, 4], releaseGroup: '' },
      { fileId: 'second.mkv', mediaId: 1, episodeIds: [12], qualityId: 5, languageIds: [3, 4], releaseGroup: '' },
    ],
  ]);
});

test('bulk series changes clear episodes only for the selected files on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { confirmations } = await setup(page, undefined, ['second.mkv', 'skip.mkv']);
  await page.locator('tbody tr').filter({ hasText: 'Beta' }).first().getByRole('button', { name: 'Adjust for import' }).click();
  const dialog = page.getByRole('dialog', { name: /Adjust for import/ });
  await dialog.getByRole('checkbox', { name: 'double.mkv' }).check();
  await dialog.getByRole('checkbox', { name: 'second.mkv' }).check();
  const bulk = dialog.getByRole('combobox', { name: 'Edit selected files…' });
  const start = dialog.getByRole('button', { name: 'Import', exact: true });
  await bulk.tap();
  await page.getByRole('option', { name: 'Series', exact: true }).tap();
  await page.getByRole('button', { name: 'Alpha (2020)' }).click();
  await expect(start).toBeDisabled();
  await expect(dialog.getByRole('button', { name: /Episode.*Choose/ })).toHaveCount(2);
  await expect(dialog.locator('tbody tr').last().getByText('Pilot')).toBeVisible();
  expect(confirmations).toEqual([]);
});

test('movie import checks only selected files with their latest assignments', async ({ page }) => {
  const { instances, checks, confirmations } = await setup(page);
  instances[0].application = 'Radarr';
  await page.evaluate(() => window.dispatchEvent(new Event('queue-snapshot')));
  await page.locator('[data-application="Radarr"] tbody tr').first().getByRole('button', { name: 'Adjust for import' }).click();
  const dialog = page.getByRole('dialog', { name: /Adjust for import/ });
  await expect(dialog.getByRole('columnheader', { name: 'Episode' })).toHaveCount(0);
  const files = dialog.locator('tbody tr');
  await expect(files).toHaveCount(2);
  const file = files.first();
  await dialog.getByRole('checkbox', { name: 'Select all files' }).check();
  await expect(file.getByRole('checkbox')).toBeChecked();
  await dialog.getByRole('checkbox', { name: 'sample.mkv' }).uncheck();
  await file.getByRole('button', { name: /Movie/ }).click();
  const movie = page.getByRole('dialog', { name: 'Movie', exact: true });
  await expect(movie.getByRole('searchbox')).toBeFocused();
  await movie.getByRole('searchbox').fill('alpha');
  await movie.getByRole('button', { name: 'Alpha (2020)' }).press('Enter');
  await expect(file.getByText('Alpha (2020)')).toBeVisible();
  await file.getByRole('button', { name: /Quality/ }).click();
  await page.getByRole('button', { name: 'WEBDL-1080p' }).click();
  await file.getByRole('button', { name: /Languages/ }).click();
  const languages = page.getByRole('dialog', { name: 'Languages' });
  await languages.getByRole('searchbox').fill('germ');
  await languages.getByRole('checkbox', { name: 'German' }).check();
  await languages.getByRole('button', { name: 'Clear search' }).click();
  await expect(languages.getByRole('checkbox', { name: 'English' })).toBeChecked();
  await languages.getByRole('button', { name: 'Apply' }).click();
  await expect(file.locator('.badges .badge')).toHaveText(['English', 'German']);
  await file.getByRole('button', { name: /Release Group/ }).click();
  const group = page.getByRole('dialog', { name: 'Release Group', exact: true });
  await expect(group.getByRole('textbox', { name: 'Release Group' })).toBeFocused();
  await group.getByRole('textbox', { name: 'Release Group' }).fill('  Example  ');
  await group.getByRole('button', { name: 'Apply' }).click();
  await expect(file.getByRole('button', { name: 'Release Group · Example' })).toBeVisible();
  expect(checks).toEqual([]);
  await dialog.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(dialog.locator('tbody td.filename')).toHaveText(['sample.mkv']);
  await expect(dialog.getByRole('checkbox')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Import', exact: true })).toBeEnabled();
  expect(checks).toEqual([[{ fileId: 'file', mediaId: 2, episodeIds: [], qualityId: 5, languageIds: [3, 4], releaseGroup: 'Example' }]]);
  expect(confirmations).toEqual(['first']);
});

test('a stale preview stops the import and offers to refresh it', async ({ page }) => {
  const { confirmations } = await setup(page);
  await page.route('**/api/queue/actions/first/check', (route) => route.fulfill({ status: 409, json: { code: 'changed' } }));
  await page.locator('tbody tr').filter({ hasText: 'Beta' }).first().getByRole('button', { name: 'Adjust for import' }).click();
  const dialog = page.getByRole('dialog');
  const start = dialog.getByRole('button', { name: 'Import', exact: true });
  await start.click();
  await expect(dialog.getByRole('alert')).toContainText('out of date');
  await expect(start).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Refresh preview' })).toBeEnabled();
  expect(confirmations).toEqual([]);
});

test('closing the dialog while the file check is pending never submits a command', async ({ page }) => {
  const { confirmations } = await setup(page);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/queue/actions/first/check', async (route) => {
    await pending;
    await route.fallback();
  });
  await page.locator('tbody tr').filter({ hasText: 'Beta' }).first().getByRole('button', { name: 'Adjust for import' }).click();
  const dialog = page.getByRole('dialog');
  const start = dialog.getByRole('button', { name: 'Import', exact: true });
  await start.click();
  await expect(start).toBeDisabled();
  await expect(start.locator('app-feedback-icon .spinning')).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
  const response = page.waitForResponse((r) => r.url().endsWith('/check'));
  release();
  await (await response).finished();
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
  expect(confirmations).toEqual([]);
});

test('switching series clears episodes and a failed import stays visible', async ({ page }) => {
  await setup(page);
  await page.route('**/api/queue/actions/first/episodes/2', (route) =>
    route.fulfill({ json: [{ id: 42, name: '2x01 · Premiere', season: 2 }] }),
  );
  await page.route('**/api/queue/actions/first/confirm', (route) =>
    route.fulfill({ json: { state: 'failed', succeeded: [], imported: [] } }),
  );
  await page.locator('tbody tr').filter({ hasText: 'Beta' }).first().getByRole('button', { name: 'Adjust for import' }).click();
  const dialog = page.getByRole('dialog', { name: /Adjust for import/ });
  await dialog.getByRole('button', { name: 'Series · Beta' }).click();
  await page.getByRole('button', { name: 'Alpha (2020)' }).click();
  await expect(dialog.getByRole('button', { name: 'Import', exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: /Episode.*Choose/ }).click();
  const picker = page.getByRole('dialog', { name: 'Episodes' });
  await expect(picker.getByText('Pilot')).toHaveCount(0);
  await picker.getByRole('checkbox', { name: /Premiere/ }).check();
  await picker.getByRole('button', { name: 'Apply' }).click();
  await expect(picker).toBeHidden();
  await dialog.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Action failed.');
  const start = dialog.getByRole('button', { name: 'Import', exact: true });
  await expect(start).toBeDisabled();
  await expect(start.locator('app-feedback-icon .spinning')).toBeHidden();
});

test('an unconfirmed result stays open and confirmation uses the new preview token', async ({ page }) => {
  const { confirmations } = await setup(page);
  await page.route('**/api/queue/actions/first/check', (route) =>
    route.fulfill({
      json: {
        token: 'reviewed',
        files: [{ edit: route.request().postDataJSON()[0], reasons: [] }],
        error: null,
      },
    }),
  );
  await page.route('**/api/queue/actions/reviewed/confirm', (route) =>
    route.fulfill({ json: { state: 'unconfirmed', succeeded: [], imported: [] } }),
  );
  await page.locator('tbody tr').filter({ hasText: 'Beta' }).first().getByRole('button', { name: 'Adjust for import' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('Import could not be verified');
  expect(confirmations).toEqual([]);
});

test('closing a running import keeps the affected row locked until the result arrives', async ({ page }) => {
  const { confirmations } = await setup(page);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/queue/actions/first', async (route) => {
    await pending;
    await route.fallback();
  });
  const row = page.locator('tbody tr').filter({ hasText: 'Beta' }).first();
  const open = row.getByRole('button', { name: 'Adjust for import' });
  await open.click();
  const dialog = page.getByRole('dialog');
  const confirmed = page.waitForResponse((response) => response.url().endsWith('/confirm'));
  const start = dialog.getByRole('button', { name: 'Import', exact: true });
  await start.click();
  await confirmed;
  await expect(start.locator('app-feedback-icon .spinning')).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(open).toBeDisabled();
  await expect(row.getByRole('status')).toContainText('In progress');
  release();
  await expect(open).toBeEnabled();
  expect(confirmations).toEqual(['first']);
});

test('removal lists file names and sends the selected client and blocklist options', async ({ page }) => {
  await setup(page);
  const row = page.locator('tbody tr').filter({ hasText: 'Beta' }).first();
  const edit = row.getByRole('button', { name: 'Adjust for import' });
  const remove = row.getByRole('button', { name: 'Remove from queue' });
  await expect(edit).toHaveText('edit');
  await expect(remove).toHaveText('cancel');
  await expectActionTooltip(edit, 'Adjust for import');
  await expectActionTooltip(remove, 'Remove from queue');
  await remove.click();
  const dialog = page.getByRole('dialog', { name: 'Remove from Queue (first)' });
  await expect(dialog.getByText('Are you sure you want to remove the following items from the Queue?')).toBeVisible();
  await expect(dialog.getByRole('listitem')).toHaveText(['Part.One.mkv', 'Part.Two.mkv']);
  const client = dialog.getByRole('switch', { name: 'Remove from Download Client' });
  const blocklist = dialog.getByRole('switch', { name: 'Blocklist' });
  const search = dialog.getByRole('switch', { name: 'Start new search' });
  const warning = dialog.getByText('This will remove the download and the file(s) from the download client.');
  await expect(client).toBeChecked();
  await expect(warning).toBeVisible();
  await expect(blocklist).not.toBeChecked();
  await expect(search).toBeDisabled();
  const content = dialog.locator('mat-dialog-content');
  await expect.poll(() => content.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => content.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0);
  await client.tap();
  await expect(warning).toBeHidden();
  await expect.poll(() => content.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0);
  await blocklist.tap();
  await search.tap();
  await blocklist.tap();
  await expect(search).toBeDisabled();
  await expect(search).not.toBeChecked();
  await blocklist.tap();
  const confirmation = page.waitForRequest('**/queue/actions/first/confirm');
  await dialog.getByRole('button', { name: 'Remove', exact: true }).tap();
  expect((await confirmation).postDataJSON()).toMatchObject({ removeFromClient: false, blocklist: true, search: false });
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('long removal lists scroll inside the dialog while the actions stay visible', async ({ page }) => {
  await setup(
    page,
    Array.from({ length: 60 }, (_, i) => 'Part.' + i + '.mkv'),
  );
  await page.locator('tbody tr').first().getByRole('button', { name: 'Remove from queue' }).click();
  const dialog = page.getByRole('dialog');
  const content = dialog.locator('mat-dialog-content');
  await expect(dialog.getByRole('listitem')).toHaveCount(60);
  await expect.poll(() => content.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(0);
  await expect(dialog.getByRole('button', { name: 'Remove', exact: true })).toBeInViewport();
  await content.evaluate((el) => (el.scrollTop = el.scrollHeight));
  await expect(dialog.getByRole('switch', { name: 'Start new search' })).toBeInViewport();
  await expect(dialog.getByRole('heading')).toBeInViewport();
  await expect.poll(() => dialog.locator('.mat-mdc-dialog-surface').evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0);
});

test('waiting releases and downloads share an uninterrupted removal list', async ({ page }) => {
  const { instances } = await setup(page);
  await page.route('**/queue/actions/preview', (route) =>
    route.fulfill({
      json: {
        options: null,
        groups: instances[0].entries.map((row) => ({
          token: String(row.queueId),
          selected: [row.queueId],
          rows: [row],
          pending: row.queueId === 2,
          files: [],
          fileNames: row.queueId === 2 ? [] : ['Part.' + row.queueId + '.mkv'],
          error: null,
        })),
      },
    }),
  );
  const removed: number[] = [];
  await page.route('**/queue/actions/*/confirm', (route) => {
    const id = Number(route.request().url().split('/').at(-2));
    removed.push(id);
    return route.fulfill({ json: { state: 'success', succeeded: [id] } });
  });
  for (const checkbox of await page.getByRole('checkbox', { name: /Beta/ }).all()) await checkbox.check();
  await page
    .locator('[data-application="Sonarr"] .queue-section-header')
    .getByRole('button', { name: /Remove from queue/ })
    .click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('list')).toHaveCount(1);
  await expect(dialog.locator('.summary')).toHaveCount(0);
  await expect(dialog.getByRole('listitem')).toHaveText(['Part.1.mkv', 'Beta.Pack', 'Part.3.mkv']);
  await expect(dialog).not.toContainText('Remove this waiting release from the queue.');
  await dialog.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(removed).toEqual([1, 2, 3]);
});

test('delayed rows start the selected release directly and switch back to edit on the queue update', async ({ page }) => {
  const { instances } = await setup(page);
  const refresh = () => page.evaluate(() => window.dispatchEvent(new Event('queue-snapshot')));
  const entry = instances[0].entries[1];
  entry.state = 'delayed';
  entry.details.status = 'delay';
  const grabs: unknown[] = [];
  let release!: () => void;
  const accepted = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/queue/actions/grab', async (route) => {
    grabs.push(route.request().postDataJSON());
    await accepted;
    await route.fulfill({ status: 204 });
  });
  await refresh();
  const row = page.locator('tbody tr').filter({ hasText: 'Beta' }).filter({ hasText: '1x02' });
  const start = row.getByRole('button', { name: 'Download now' });
  const edit = row.getByRole('button', { name: 'Adjust for import' });
  await expect(start).toHaveText('download');
  await expectActionTooltip(start, 'Download now');
  await expect(edit).toHaveCount(0);
  const remove = row.getByRole('button', { name: 'Remove from queue' });
  const selected = row.getByRole('checkbox');
  const all = page.getByRole('checkbox', { name: /Select all/ });
  const bulk = page.locator('[data-application="Sonarr"] .queue-section-header button');
  await selected.check();
  await expect(bulk).toBeEnabled();
  await start.tap();
  await expect(start).toBeDisabled();
  await expect(start.locator('mat-icon.spinning')).toHaveText('progress_activity');
  await expect(row).not.toContainText('In progress');
  await expect(remove).toBeDisabled();
  await expect(selected).toBeDisabled();
  await expect(selected).not.toBeChecked();
  await expect(bulk).toBeDisabled();
  await all.check();
  await expect(page.locator('tbody input:checked')).toHaveCount(5);
  await expect(selected).not.toBeChecked();
  await all.uncheck();
  await expect(page.locator('tbody input:checked')).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect
    .poll(() => grabs)
    .toEqual([{ application: 'Sonarr', instanceId: 'first', connectionId: 'connection-first', queueId: 2, releaseTitle: 'Beta.Pack' }]);
  entry.state = 'downloading';
  entry.details.status = 'downloading';
  await refresh();
  await expect(row.locator('.queue-status-label')).toHaveText('Downloading');
  await expect(start.locator('mat-icon.spinning')).toBeVisible();
  await expect(selected).toBeDisabled();
  release();
  await expect(edit).toBeEnabled();
  await expect(remove).toBeEnabled();
  await expect(selected).toBeEnabled();
  await expect(selected).not.toBeChecked();
  await expect(start).toHaveCount(0);
});

test('a failed delayed download unlocks the row without restoring its selection', async ({ page }) => {
  const { instances } = await setup(page);
  const movie = instances[0];
  movie.application = 'Radarr';
  movie.entries = movie.entries.slice(0, 1);
  movie.entries[0].state = 'delayed';
  movie.entries[0].details.status = 'delay';
  let reject!: () => void;
  const pending = new Promise<void>((resolve) => {
    reject = resolve;
  });
  await page.route('**/queue/actions/grab', async (route) => {
    await pending;
    await route.fulfill({ status: 409, json: { code: 'changed' } });
  });
  await page.evaluate(() => window.dispatchEvent(new Event('queue-snapshot')));
  const movies = page.locator('[data-application="Radarr"]');
  const all = movies.locator('thead input');
  const row = movies.locator('tbody tr');
  const download = row.getByRole('button', { name: 'Download now' });
  await all.check();
  await download.click();
  await expect(all).toBeDisabled();
  await expect(all).not.toBeChecked();
  await expect(row.getByRole('checkbox')).not.toBeChecked();
  reject();
  await expect(row.getByRole('status')).toContainText('Could not confirm the download start');
  await expect(download).toBeEnabled();
  await expect(download).toHaveText('download');
  await expect(row.getByRole('button', { name: 'Remove from queue' })).toBeEnabled();
  await expect(row.getByRole('checkbox')).toBeEnabled();
  await expect(row.getByRole('checkbox')).not.toBeChecked();
  await expect(all).toBeEnabled();
  await expect(all).not.toBeChecked();
});

test.describe('Android touch scrolling', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36',
  });

  test('allows native swipes starting on a queue title', async ({ page }) => {
    await setup(page);
    const title = page.locator('.queue-media-title').first();
    await expect(title).toBeVisible();
    await title.evaluate((element) => element.scrollIntoView({ block: 'center', inline: 'center' }));
    const scroll = page.locator('.queue-scroll').first();
    const before = await scroll.evaluate((element) => element.scrollLeft);
    const box = (await title.boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const touch = await page.context().newCDPSession(page);
    try {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      for (let offset = 10; offset <= 90; offset += 10) {
        await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - offset, y }] });
      }
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await expect.poll(() => scroll.evaluate((element) => element.scrollLeft)).toBeGreaterThan(before);
    } finally {
      await touch.detach();
    }
  });
});
