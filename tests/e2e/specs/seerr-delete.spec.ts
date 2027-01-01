import { test, expect } from '@playwright/test';
import { prepareAccount, login, readSeerrKey } from '../fixtures/app.js';
import { configureSeerr } from '../fixtures/library.js';

test('E08: cancelling preserves a request and confirmation deletes it in real Seerr', async ({ request, page }) => {
  await prepareAccount(request);
  await configureSeerr(request);
  await login(page);
  await page.goto('/requests');
  await expect(page.getByText('Inception', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Delete', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Decline', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('textbox')).toBeFocused();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Decline/ })
    .click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByText('Inception', { exact: true })).toBeHidden();
  await page.getByRole('button', { name: 'Remove filter “Request Status”', exact: true }).click();
  await expect(page.getByText('Declined', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
  await page.reload();
  await expect(page.getByText('Inception', { exact: true })).toBeVisible();
  const upstream = async () => {
    const response = await request.get('http://seerr:5055/api/v1/request?take=10', { headers: { 'X-Api-Key': readSeerrKey() } });
    expect(response.ok()).toBe(true);
    return (await response.json()) as { results: { id: number; status: number }[] };
  };
  const original = await upstream();
  expect(original.results).toHaveLength(1);
  expect(original.results[0].status).toBe(3);
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByText('Inception', { exact: true })).toBeHidden();
  expect((await upstream()).results).toHaveLength(0);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Remove filter “Request Status”', exact: true })).toHaveCount(0);
  await expect(page.getByText('No data available', { exact: true })).toBeVisible();
});
