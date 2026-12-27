import { expect, type Page, type APIRequestContext } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const artifactPath = (name: string) => join(process.env.E2E_ARTIFACT_DIR ?? '/artifacts', name);

const accounts: { administrator: { username: string; password: string } } = JSON.parse(
  readFileSync(new URL('./accounts.json', import.meta.url), 'utf8'),
);
export const credentials = { username: accounts.administrator.username, password: accounts.administrator.password };
export const apiKey = '0123456789abcdef0123456789abcdef';
export const baseline: { seriesTitle: string; movieTitle: string; specialEpisode: number; seriesId: number; movieId: number } = JSON.parse(
  readFileSync(new URL('../seeds/baseline.json', import.meta.url), 'utf8'),
);
export function readSeerrKey(): string {
  return JSON.parse(readFileSync('/state/seerr/settings.json', 'utf8')).main.apiKey;
}

export async function mutation(request: APIRequestContext, method: 'post' | 'put', path: string, data: unknown) {
  expect((await request.get('/api/auth/csrf')).ok()).toBeTruthy();
  const state = await request.storageState();
  const token = state.cookies.find((cookie) => cookie.name === 'XSRF-TOKEN')?.value;
  expect(token).toBeTruthy();
  const result = await request[method](path, { data, headers: { 'X-XSRF-TOKEN': decodeURIComponent(token!) } });
  expect(result.ok(), `${method} ${path}: ${await result.text()}`).toBeTruthy();
  return result;
}

export async function prepareAccount(request: APIRequestContext) {
  await mutation(request, 'post', '/api/auth/setup', { ...credentials, confirmPassword: credentials.password, language: 'En' });
}

export async function login(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Username', { exact: true }).fill(credentials.username);
  await page.getByLabel('Password', { exact: true }).fill(credentials.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/library$/);
}

export async function instanceSettings(page: Page) {
  await page.goto('/settings');
  await selectConnectionsTab(page);
}

export async function selectConnectionsTab(page: Page) {
  await page.getByRole('tab', { name: 'Connections', exact: true }).click();
  // Material enables the controls while their tab content is still sliding into place.
  const panel = page.getByRole('tabpanel', { name: 'Connections', exact: true });
  await expect(panel.locator('.mat-mdc-tab-body-content')).toHaveCSS('transform', 'none');
}

export function instanceSection(page: Page, kind: 'Sonarr' | 'Radarr') {
  return page
    .getByRole('heading', { name: `${kind} instances`, exact: true })
    .locator('..')
    .locator('..');
}

export async function addInstance(page: Page, kind: 'Sonarr' | 'Radarr') {
  const section = instanceSection(page, kind);
  await section.getByRole('button', { name: 'Add instance' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name*', { exact: true }).fill(`E2E ${kind}`);
  await dialog.getByLabel('Base URL*', { exact: true }).fill(`http://${kind.toLowerCase()}:${kind === 'Sonarr' ? 8989 : 7878}`);
  await dialog.getByLabel('API key*', { exact: true }).fill(apiKey);
  const saved = page.waitForResponse(
    (response) => response.url().toLowerCase().includes(`/api/settings/${kind.toLowerCase()}/0`) && response.request().method() === 'PUT',
  );
  await dialog.getByRole('button', { name: 'Test', exact: true }).click();
  await dialog.getByRole('button', { name: 'Create', exact: true }).click();
  expect((await saved).ok()).toBeTruthy();
  await expect(dialog).toBeHidden();
  await expect(section.getByRole('article').getByRole('button')).toBeEnabled();
}

export async function syncInstance(page: Page, kind: 'Sonarr' | 'Radarr') {
  const response = page.waitForResponse(
    (response) => response.url().endsWith('/api/settings/sync') && response.request().method() === 'POST',
  );
  const dialog = await editConnection(page, kind);
  await dialog.getByRole('button', { name: 'Sync', exact: true }).click();
  expect((await response).ok()).toBeTruthy();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toBeHidden();
}

export async function editConnection(page: Page, kind: 'Sonarr' | 'Radarr' | 'Seerr') {
  const tile =
    kind === 'Seerr' ? page.getByRole('article', { name: 'Seerr', exact: true }) : instanceSection(page, kind).getByRole('article');
  await tile.getByRole('button').click();
  return page.getByRole('dialog');
}

export async function saveConnection(page: Page) {
  const dialog = page.getByRole('dialog');
  const save = dialog.getByRole('button', { name: 'Save', exact: true });
  await expect(save).toBeEnabled();
  await save.click();
  await expect(dialog).toBeHidden();
}

export async function removeConnection(page: Page, kind: 'Radarr' | 'Sonarr', choice?: 'Remove only here' | 'Remove webhook') {
  const tile = instanceSection(page, kind).getByRole('article').last();
  await tile.getByRole('button').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove', exact: true }).click();
  if (choice) await page.getByRole('dialog', { name: 'Remove webhook' }).getByRole('button', { name: choice, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}
