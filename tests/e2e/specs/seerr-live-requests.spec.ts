import { expect, test } from '@playwright/test';
import { createServer, request as upstreamRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { editConnection, saveConnection, instanceSettings, login, mutation, prepareAccount, readSeerrKey } from '../fixtures/app.js';

const parsePayload = (payload: string | Record<string, unknown>): unknown => (typeof payload === 'string' ? JSON.parse(payload) : payload);

test('E21: central polling, webhook setup, live pending list and fallback after disabling', async ({ request, page }) => {
  test.setTimeout(300_000);
  const headers = { 'X-Api-Key': readSeerrKey() };
  let countReads = 0;
  let webhookTests = 0;
  let webhookWrites = 0;
  let lastCountAt = 0;
  // Observe the real backend-to-Seerr boundary, including the absence of polling in webhook mode.
  const proxy = createServer((incoming, outgoing) => {
    if (incoming.url === '/api/v1/settings/notifications/webhook/test' && incoming.method === 'POST') webhookTests++;
    if (incoming.url === '/api/v1/settings/notifications/webhook' && incoming.method === 'POST') webhookWrites++;
    if (incoming.url === '/api/v1/request/count') {
      countReads++;
      lastCountAt = Date.now();
    }
    const upstream = upstreamRequest(
      `http://seerr:5055${incoming.url}`,
      { method: incoming.method, headers: incoming.headers },
      (response) => {
        outgoing.writeHead(response.statusCode ?? 502, response.headers);
        response.pipe(outgoing);
      },
    );
    upstream.on('error', () => {
      outgoing.writeHead(502);
      outgoing.end();
    });
    incoming.pipe(upstream);
  });
  await new Promise<void>((resolve) => proxy.listen(0, '0.0.0.0', resolve));
  const address = proxy.address();
  expect(typeof address).toBe('object');
  const port = (address as AddressInfo).port;
  let createdId: number | undefined;
  const createdIds = new Set<number>();
  try {
    const defaultsResponse = await request.get('http://seerr:5055/api/v1/settings/notifications/webhook', { headers });
    expect(defaultsResponse.ok()).toBeTruthy();
    const defaultPayload = parsePayload((await defaultsResponse.json()).options.jsonPayload as string | Record<string, unknown>);
    const seeded = await request.get('http://seerr:5055/api/v1/request?take=10', { headers });
    for (const row of (await seeded.json()).results as { id: number }[]) {
      expect((await request.delete(`http://seerr:5055/api/v1/request/${row.id}`, { headers })).ok()).toBeTruthy();
    }
    await prepareAccount(request);
    await mutation(request, 'put', '/api/settings/seerr', { baseUrl: `http://runner:${port}`, apiKey: readSeerrKey() });
    await login(page);
    await page.goto('/requests');
    await expect(page.locator('.notification-info')).toHaveCount(0);
    const users = await request.get('http://seerr:5055/api/v1/user?take=20', { headers });
    const requester = ((await users.json()).results as { id: number; email: string }[]).find(
      (user) => user.email === 'requester@example.test',
    );
    expect(requester).toBeDefined();
    const create = async () => {
      const response = await request.post('http://seerr:5055/api/v1/request', {
        headers: { ...headers, 'X-API-User': String(requester!.id) },
        data: { mediaType: 'movie', mediaId: 27205 },
      });
      expect(response.ok()).toBeTruthy();
      const row = (await response.json()) as { id: number; status: number };
      expect(row.status).toBe(1);
      createdId = row.id;
      createdIds.add(row.id);
    };

    // No browser refresh: only the central fallback can discover this external request.
    await create();
    await expect(page.locator('.notification-info')).toHaveText('info', { timeout: 80_000 });
    await expect(page.locator('a[href="/requests"] .navigation-count')).toHaveText('1');
    await expect(page.getByText('Inception', { exact: true })).toBeVisible();
    await instanceSettings(page);
    const dialog = await editConnection(page, 'Seerr');
    const callback = dialog.getByLabel('Webhook Base URL');
    await expect(callback).toHaveCount(0);
    await dialog.getByRole('switch', { name: 'Webhooks' }).click();
    await expect(callback).toHaveValue(new URL(page.url()).origin);
    await saveConnection(page);
    expect(webhookTests).toBe(1);
    expect(webhookWrites).toBe(1);
    await expect(page.getByRole('article', { name: 'Seerr' }).getByText('On', { exact: true })).toBeVisible();
    await editConnection(page, 'Seerr');
    await expect(callback).toHaveValue(new URL(page.url()).origin);
    await saveConnection(page);
    expect(webhookTests).toBe(2);
    await mutation(request, 'post', '/api/settings/tasks/webhookCheck/run', null);
    expect(await (await request.get('/api/settings/webhook-issues')).json()).toEqual([]);
    expect(webhookTests).toBe(3);
    expect(webhookWrites).toBe(1);
    await page.goto('/requests');
    await expect(page.getByText('Inception', { exact: true })).toBeVisible();
    await expect.poll(() => Date.now() - lastCountAt).toBeGreaterThan(500);
    const configuredReads = countReads;
    const intervalEnd = Date.now() + 65_000;
    await expect
      .poll(() => ({ elapsed: Date.now() >= intervalEnd, reads: countReads }), { timeout: 70_000, intervals: [1000] })
      .toEqual({ elapsed: true, reads: configuredReads });

    const wrong = await request.post('/api/seerr/events', {
      headers: { Authorization: 'wrong-secret' },
      data: { notification_type: 'MEDIA_PENDING' },
    });
    expect(wrong.status()).toBe(404);
    expect(countReads).toBe(configuredReads);
    const declined = await request.post(`http://seerr:5055/api/v1/request/${createdId}/decline`, { headers });
    expect(declined.ok()).toBeTruthy();
    await expect(page.locator('.notification-info')).toHaveCount(0, { timeout: 30_000 });
    // The mark on the bell stands for the queue too, so the requests claim is read where it is on its own.
    await expect(page.locator('a[href="/requests"] .navigation-count')).toHaveCount(0);
    await expect(page.getByText('Inception', { exact: true })).toBeHidden();
    expect((await request.delete(`http://seerr:5055/api/v1/request/${createdId}`, { headers })).ok()).toBeTruthy();
    createdIds.delete(createdId!);
    createdId = undefined;
    await create();
    await expect(page.locator('.notification-info')).toHaveText('info', { timeout: 30_000 });
    await expect(page.locator('a[href="/requests"] .navigation-count')).toHaveText('1');
    await expect(page.getByText('Inception', { exact: true })).toBeVisible();

    await instanceSettings(page);
    await editConnection(page, 'Seerr');
    await dialog.getByRole('switch', { name: 'Webhooks' }).click();
    await saveConnection(page);
    expect(webhookTests).toBe(3);
    await expect(page.getByRole('article', { name: 'Seerr' }).getByText('Off', { exact: true })).toBeVisible();
    const removedWebhook = await request.get('http://seerr:5055/api/v1/settings/notifications/webhook', { headers });
    expect(removedWebhook.ok()).toBeTruthy();
    const removedConfiguration = (await removedWebhook.json()) as {
      enabled: boolean;
      options: { webhookUrl: string; authHeader: string; jsonPayload: string | Record<string, unknown> };
    };
    expect(removedConfiguration.enabled).toBe(false);
    expect(removedConfiguration.options.webhookUrl).toBe('');
    expect(removedConfiguration.options.authHeader).toBe('');
    expect(parsePayload(removedConfiguration.options.jsonPayload)).toEqual(defaultPayload);
    await page.goto('/requests');
    await expect(page.getByText('Inception', { exact: true })).toBeVisible();
    expect((await request.post(`http://seerr:5055/api/v1/request/${createdId}/decline`, { headers })).ok()).toBeTruthy();
    await expect(page.locator('.notification-info')).toHaveCount(0, { timeout: 80_000 });
    await expect(page.locator('a[href="/requests"] .navigation-count')).toHaveCount(0);
    await expect(page.getByText('Inception', { exact: true })).toBeHidden();
  } finally {
    for (const id of createdIds) await request.delete(`http://seerr:5055/api/v1/request/${id}`, { headers });
    proxy.closeAllConnections();
    await new Promise<void>((resolve, reject) => proxy.close((error) => (error ? reject(error) : resolve())));
  }
});
