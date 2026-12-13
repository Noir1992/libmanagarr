import { expect, test } from '@playwright/test';
import { credentials, instanceSettings, instanceSection, login, prepareAccount } from '../fixtures/app.js';
import { configureLibrary } from '../fixtures/library.js';
import { backupTab, exportBackup, selectArchive, validateArchive } from '../fixtures/backup.js';
import { agents, deliver, payload, secret, setupWebhook } from '../fixtures/arr-push.js';

test('E20: encrypted backup restores webhook credentials, download observations and callback review state', async ({ request, page }) => {
  test.setTimeout(240_000);
  await prepareAccount(request);
  const instances = await configureLibrary(request);
  await login(page);
  await instanceSettings(page);
  await setupWebhook(page, 'sonarr');
  await setupWebhook(page, 'radarr');
  const originalAgent = (await agents(request, 'radarr'))[0];
  const token = secret(originalAgent);
  await deliver(request, instances, 'radarr', { ...payload('radarr', 'grab'), downloadId: 'restore-job' }, token);
  const archive = await exportBackup(page);
  await deliver(request, instances, 'radarr', { ...payload('radarr', 'download'), downloadId: 'restore-job' }, token);
  await instanceSettings(page);
  await instanceSection(page, 'Radarr').getByRole('button', { name: 'Remove', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove only here', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  expect(await agents(request, 'radarr')).toHaveLength(1);
  await backupTab(page);
  await selectArchive(page, archive);
  expect((await validateArchive(page)).ok()).toBe(true);
  await page.getByLabel('Current password*', { exact: true }).last().fill(credentials.password);
  page.once('dialog', async (dialog) => {
    await dialog.accept();
  });
  const applied = page.waitForResponse((response) => /\/api\/backups\/import\/.+\/apply$/.test(response.url()));
  await page.getByRole('button', { name: 'Restore and restart', exact: true }).click();
  expect((await applied).ok()).toBe(true);
  await expect
    .poll(
      async () => {
        try {
          const response = await page.request.get('/api/settings/instances', { timeout: 2000 });
          if (!response.ok()) return '';
          const state = await response.json();
          return state.radarrInstances[0]?.id;
        } catch {
          return '';
        }
      },
      { timeout: 60_000 },
    )
    .toBe(instances.radarrInstances[0].id);
  await expect
    .poll(
      async () => {
        try {
          await page.goto('/library');
          return await page.locator('app-download-activity .download-activity-label').first().textContent({ timeout: 3000 });
        } catch {
          return '';
        }
      },
      { timeout: 60_000 },
    )
    .toBe('Downloading');
  const restoredSettings = await (await page.request.get('/api/settings/instances')).json();
  expect(JSON.stringify(restoredSettings)).not.toContain(token);
  expect(secret((await agents(page.request, 'radarr'))[0])).toBe(token);
  const endpoint = `/api/settings/radarr/${instances.radarrInstances[0].id}/webhook`;
  const changedOrigin = await (
    await page.request.get(`${endpoint}?applicationOrigin=${encodeURIComponent('http://restored-host:8080')}`)
  ).json();
  expect(changedOrigin.configured).toBe(false);
  expect(changedOrigin.callbackMatches).toBe(false);
  expect(changedOrigin.agentId).toBe(originalAgent.id);
  await deliver(page.request, instances, 'radarr', { ...payload('radarr', 'download'), downloadId: 'restore-job' }, token);
  await expect(page.locator('app-download-activity')).toHaveCount(0);
  await instanceSettings(page);
  await setupWebhook(page, 'radarr');
  expect(await agents(page.request, 'radarr')).toHaveLength(1);
  expect(secret((await agents(page.request, 'radarr'))[0])).toBe(token);
});
