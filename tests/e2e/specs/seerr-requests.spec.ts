import { test, expect } from '@playwright/test';
import { prepareAccount, login, instanceSettings, readSeerrKey } from '../fixtures/app.js';

test('decline a pending real Seerr request through the UI', async ({ request, page }) => {
  await prepareAccount(request);
  await login(page);
  await instanceSettings(page);
  const section = page.getByRole('heading', { name: 'Seerr', exact: true }).locator('..').locator('..');
  await section.getByRole('button', { name: 'Add instance' }).click();
  const editor = page.getByRole('dialog');
  await editor.getByLabel('Base URL*', { exact: true }).fill('http://seerr:5055');
  await editor.getByLabel('API key*', { exact: true }).fill(readSeerrKey());
  const saved = page.waitForResponse((response) => response.url().endsWith('/api/settings/seerr') && response.request().method() === 'PUT');
  await editor.getByRole('button', { name: 'Test', exact: true }).click();
  await editor.getByRole('button', { name: 'Create', exact: true }).click();
  expect((await saved).ok()).toBeTruthy();
  await page.goto('/requests');
  await expect(page.getByText('Inception', { exact: true })).toBeVisible();
  await expect(page.getByText('Pending', { exact: true }).last()).toBeVisible();
  await page.getByRole('button', { name: 'Decline', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox').fill('Declined by browser E2E');
  await dialog.getByRole('button', { name: /Decline/, exact: false }).click();
  // Pending is the default now; switch to All to inspect the declined row and persist the choice.
  await page.getByRole('button', { name: 'Remove filter “Request Status”', exact: true }).click();
  await expect(page.getByText('Declined', { exact: true })).toBeVisible();
  const upstream = await request.get('http://seerr:5055/api/v1/request?take=10', { headers: { 'X-Api-Key': readSeerrKey() } });
  expect(upstream.ok()).toBeTruthy();
  expect((await upstream.json()).results[0].status).toBe(3);
  await page.reload();
  await expect(page.getByText('Declined', { exact: true })).toBeVisible();
});
