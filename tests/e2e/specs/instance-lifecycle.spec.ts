import { test, expect } from '@playwright/test';
import {
  prepareAccount,
  login,
  editConnection,
  saveConnection,
  instanceSettings,
  removeConnection,
  selectConnectionsTab,
  instanceSection,
} from '../fixtures/app.js';
import { configureLibrary, expected, arrRequest, type Instances } from '../fixtures/library.js';

test('E06: invalid edits preserve saved settings and deleting an instance preserves its source', async ({ request, page }) => {
  await prepareAccount(request);
  const original = await configureLibrary(request);
  await login(page);
  await instanceSettings(page);
  const section = instanceSection(page, 'Sonarr');
  const dialog = await editConnection(page, 'Sonarr');
  await page.mouse.click(5, 5);
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('API key', { exact: true }).fill('invalid-api-key');
  await dialog.getByRole('button', { name: 'Test', exact: true }).click();
  await expect(dialog.getByText(/Connection could not be established/)).toBeVisible();
  const saved = (await (await request.get('/api/settings/instances')).json()) as Instances;
  expect(saved.sonarrInstances[0]).not.toHaveProperty('apiKey');
  expect(saved.sonarrInstances[0]).toEqual(original.sonarrInstances[0]);
  await expect(dialog.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await editConnection(page, 'Sonarr');
  await expect(dialog.getByLabel('API key', { exact: true })).toHaveValue('');
  await dialog.getByLabel('Name*', { exact: true }).fill('Renamed E2E Sonarr');
  const renamed = page.waitForResponse((response) => /\/sonarr\/0$/i.test(response.url()) && response.request().method() === 'PUT');
  await saveConnection(page);
  expect((await renamed).request().postDataJSON()).not.toHaveProperty('apiKey');
  expect((await renamed).ok()).toBe(true);
  await page.reload();
  await selectConnectionsTab(page);
  await expect(section.getByRole('article', { name: 'Renamed E2E Sonarr' })).toBeVisible();
  const removed = page.waitForResponse((response) => /\/sonarr\/0$/i.test(response.url()) && response.request().method() === 'DELETE');
  await removeConnection(page, 'Sonarr');
  expect((await removed).ok()).toBe(true);
  await page.goto('/library');
  await expect(page.getByRole('link', { name: expected.series[0].title, exact: true })).toBeHidden();
  await expect(page.getByRole('link', { name: expected.movies[0].title, exact: true })).toBeVisible();
  const source = await arrRequest(request, 'sonarr', '/series');
  expect(((await source.json()) as { title: string }[]).map((item) => item.title).sort()).toEqual(
    expected.series.map((item) => item.title).sort(),
  );
  expect((await (await arrRequest(request, 'sonarr', `/episodefile?seriesId=${expected.series[0].id}`)).json()) as unknown[]).toHaveLength(
    expected.files.sonarr,
  );
});
