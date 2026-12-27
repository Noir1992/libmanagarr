import { test, expect } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import {
  artifactPath,
  prepareAccount,
  login,
  editConnection,
  instanceSettings,
  selectConnectionsTab,
  instanceSection,
  mutation,
  apiKey,
} from '../fixtures/app.js';

test('connection failure is visible and succeeds after service restart', async ({ request, page }) => {
  await prepareAccount(request);
  await mutation(request, 'put', '/api/settings/sonarr/0', { name: 'E2E Sonarr', baseUrl: 'http://sonarr:8989', apiKey });
  await login(page);
  await instanceSettings(page);
  const section = await editConnection(page, 'Sonarr');
  const testButton = section.getByRole('button', { name: 'Test', exact: true });
  await testButton.click();
  await expect(section.getByText(/Connection could not be established/)).toBeVisible({ timeout: 60_000 });
  await writeFile(artifactPath('restart-sonarr'), 'ready');
  await expect
    .poll(
      async () => {
        try {
          return (await request.get('http://sonarr:8989/api/v3/system/status', { headers: { 'X-Api-Key': apiKey }, timeout: 2000 })).ok();
        } catch {
          return false;
        }
      },
      { timeout: 60_000 },
    )
    .toBe(true);
  const response = page.waitForResponse(
    (response) => response.url().toLowerCase().includes('/api/settings/sonarr/0') && response.request().method() === 'PUT',
  );
  await testButton.click();
  await expect(testButton).toHaveAttribute('aria-description', 'Connection successful');
  await section.getByRole('button', { name: 'Save', exact: true }).click();
  expect((await response).ok()).toBeTruthy();
  await expect(section.getByText(/Connection could not be established/)).toBeHidden();
  await page.reload();
  await selectConnectionsTab(page);
  await expect(instanceSection(page, 'Sonarr').getByRole('article', { name: 'E2E Sonarr' })).toBeVisible();
});
