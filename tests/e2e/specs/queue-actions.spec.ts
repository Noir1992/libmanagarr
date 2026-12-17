import { expect, test, type Page } from '@playwright/test';

test.use({ hasTouch: true, serviceWorkers: 'block' });

function pack(instanceId: string, title: string) {
  return {
    instanceId,
    application: 'Sonarr',
    name: instanceId,
    loaded: true,
    stale: false,
    error: null,
    entries: [1, 2, 3].map((queueId) => ({
      queueId,
      releaseTitle: title + '.Pack',
      mediaTitle: title,
      episodeNumber: queueId,
      seasonNumber: 1,
      year: null,
      state: 'importProblem',
      languages: [],
      quality: 'HD',
      customFormatScore: 0,
      customFormatNames: [],
      size: 12500,
      details: { status: 'completed', messages: [] },
    })),
  };
}

async function setup(page: Page) {
  const instances = [pack('first', 'Beta'), pack('second', 'Alpha')];
  const confirmations: string[] = [];
  const checks: unknown[] = [];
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
    if (path === '/api/queue') return respond({ instances });
    if (path === '/api/queue/count') return respond({ count: instances.flatMap((i) => i.entries).length, stale: false });
    if (path.startsWith('/api/queue/actions/')) {
      const payload = req.postDataJSON();
      const instance = instances.find((i) => i.instanceId === (payload?.instanceId ?? path.split('/')[4]))!;
      const file = {
        name: 'double.mkv',
        edit: { fileId: 'file', mediaId: 1, episodeIds: [11], qualityId: 2, languageIds: [3] },
        reasons: ['Rejected'],
      };
      const group = {
        token: instance.instanceId,
        selected: payload?.queueIds,
        rows: instance.entries,
        pending: false,
        files: [file],
        error: null,
      };
      if (path.endsWith('/preview'))
        return respond({
          groups: [group],
          options: {
            media: [{ id: 1, name: 'Beta' }],
            qualities: [{ id: 2, name: 'HD' }],
            languages: [{ id: 3, name: 'English' }],
          },
        });
      if (path.includes('/episodes/'))
        return respond([
          { id: 11, name: 'Pilot' },
          { id: 12, name: 'Part Two' },
        ]);
      if (path.endsWith('/check')) {
        checks.push(payload);
        return respond({ ...group, files: [{ ...file, edit: payload[0], reasons: ['Reviewed'] }] });
      }
      if (path.endsWith('/confirm')) {
        confirmations.push(instance.instanceId);
        if (instance.instanceId === 'second') return route.fulfill({ status: 409, json: { code: 'changed' } });
        if (payload.importMode) return respond({ state: 'running', succeeded: [], commandId: 77 });
      }
      return respond({ state: 'success', succeeded: [1, 2, 3], imported: ['file'] });
    }
    return respond({});
  });
  await page.goto('/queue');
  await expect(page.locator('tbody tr')).toHaveCount(6);
  return { instances, confirmations, checks };
}

test('keyboard preview lists additional episodes, touch selection survives sort and live changes, partial success updates the badge', async ({
  page,
}) => {
  const { instances, confirmations } = await setup(page);
  const rows = page.locator('tbody tr');
  const dialog = page.getByRole('dialog');
  await rows.first().getByRole('button', { name: 'Cancel' }).press('Enter');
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
  await page.locator('.bulk').getByRole('button', { name: 'Cancel' }).tap();
  await dialog.getByRole('button', { name: 'Confirm cancellation' }).tap();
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

test('manual import needs an explicit file choice, recheck and separate confirmation', async ({ page }) => {
  const { checks, confirmations } = await setup(page);
  const open = page.locator('tbody tr').filter({ hasText: 'Beta' }).first().getByRole('button', { name: 'Adjust for import' });
  const dialog = page.getByRole('dialog');
  await open.tap();
  await expect(dialog.getByText('Rejected')).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).tap();
  expect(confirmations).toEqual([]);
  await page.setViewportSize({ width: 390, height: 844 });
  await open.tap();
  const start = dialog.getByRole('button', { name: 'Start import' });
  await expect(start).toBeDisabled();
  await dialog.getByRole('checkbox', { name: 'double.mkv' }).tap();
  await dialog.getByLabel('Episodes').selectOption([{ label: 'Pilot' }, { label: 'Part Two' }]);
  await dialog.getByRole('button', { name: 'Check selected files' }).tap();
  await expect(dialog.getByText('Reviewed')).toBeVisible();
  expect(checks).toEqual([[expect.objectContaining({ episodeIds: [11, 12] })]]);
  expect(confirmations).toEqual([]);
  await start.tap();
  await expect(dialog).toContainText('In progress');
  await expect(dialog).toContainText('Successful');
  expect(confirmations).toEqual(['first']);
});

test('closing a running import keeps the affected row locked until the result arrives', async ({ page }) => {
  const { confirmations } = await setup(page);
  const row = page.locator('tbody tr').filter({ hasText: 'Beta' }).first();
  const open = row.getByRole('button', { name: 'Adjust for import' });
  await open.click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox', { name: 'double.mkv' }).check();
  await dialog.getByRole('button', { name: 'Check selected files' }).click();
  await dialog.getByRole('button', { name: 'Start import' }).click();
  await expect(dialog).toContainText('In progress');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(open).toBeDisabled();
  await expect(row.getByRole('status')).toContainText('In progress');
  await expect(open).toBeEnabled();
  expect(confirmations).toEqual(['first']);
});
