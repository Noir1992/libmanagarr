export interface SeerrInstanceSettings {
  id: string;
  webhookCallbackUrl?: string | null;
  baseUrl: string;
  apiKey?: string;
  webhookConfigured?: boolean | null;
}
