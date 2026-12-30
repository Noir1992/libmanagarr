import { expect, test } from '@playwright/test';
import { createServer, request as upstreamRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { apiKey, editConnection, instanceSettings, login, mutation, prepareAccount, selectConnectionsTab } from '../fixtures/app.js';

test('E23: a manual sync survives reload and locks the instance in both tabs', async ({ request, page, context }) => {
  let resume!: () => void;
  const gate = new Promise<void>((resolve) => (resume = resolve));
  let waiting = false;
  const proxy = createServer((incoming, outgoing) => {
    const upstream = upstreamRequest(`http://radarr:7878${incoming.url}`, { headers: incoming.headers }, (response) => {
      const forward = () => {
        outgoing.writeHead(response.statusCode ?? 502, response.headers);
        response.pipe(outgoing);
      };
      if (incoming.url === '/api/v3/movie') {
        waiting = true;
        void gate.then(forward);
      } else forward();
    });
    upstream.on('error', () => outgoing.writeHead(502).end());
    incoming.pipe(upstream);
  });
  await new Promise<void>((resolve) => proxy.listen(0, '0.0.0.0', resolve));
  try {
    await prepareAccount(request);
    const port = (proxy.address() as AddressInfo).port;
    await mutation(request, 'put', '/api/settings/radarr/0', { name: 'Movies', baseUrl: `http://runner:${port}`, apiKey });
    await login(page);
    await instanceSettings(page);
    const other = await context.newPage();
    await instanceSettings(other);
    const editor = await editConnection(page, 'Radarr');
    await editor.getByRole('button', { name: 'Sync', exact: true }).click();
    await expect.poll(() => waiting).toBe(true);
    await expect(other.locator('.instance-card')).toBeDisabled();
    await page.reload();
    await selectConnectionsTab(page);
    await expect(page.locator('.instance-card')).toBeDisabled();
    await expect(page.getByRole('img', { name: 'Sync in progress' })).toBeVisible();
    resume();
    await expect(page.locator('.instance-card')).toBeEnabled();
    await expect(other.locator('.instance-card')).toBeEnabled();
    await expect(page.getByRole('img', { name: 'Sync in progress' })).toHaveCount(0);
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /Library \([1-9]/ })).toBeVisible();
  } finally {
    resume();
    proxy.close();
  }
});
