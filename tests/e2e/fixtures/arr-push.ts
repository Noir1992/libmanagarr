import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { instanceSection } from './app.js';
import { arrRequest, type Instances } from './library.js';

export type Kind = 'sonarr' | 'radarr';
export interface Agent {
  id: number;
  implementation: string;
  fields: { name: string; value: unknown }[];
}
export const payload = (kind: Kind, name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(new URL(`./arr-webhooks/${kind}-${name}.json`, import.meta.url), 'utf8'));
export async function agents(request: APIRequestContext, kind: Kind): Promise<Agent[]> {
  const response = await arrRequest(request, kind, '/notification');
  expect(response.ok()).toBe(true);
  return response.json();
}
export async function setupWebhook(page: Page, kind: Kind) {
  const section = instanceSection(page, kind === 'sonarr' ? 'Sonarr' : 'Radarr');
  await section.getByRole('button', { name: /Set up webhook|Edit webhook/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Callback base address', { exact: true }).fill('http://app:8080');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(section.getByRole('button', { name: 'Edit webhook', exact: true })).toBeVisible();
}
export function secret(agent: Agent): string {
  const headers = agent.fields.find((field) => field.name === 'headers')?.value as { key: string; value: string }[];
  return headers.find((header) => header.key === 'X-LibManagarr-Token')!.value;
}
export async function deliver(request: APIRequestContext, instances: Instances, kind: Kind, body: unknown, token: string) {
  const id = instances[`${kind}Instances`][0].id;
  const response = await request.post(`/api/integrations/arr-events/${id}`, {
    data: body,
    headers: { 'X-LibManagarr-Token': token },
  });
  expect(response.status()).toBe(204);
}
