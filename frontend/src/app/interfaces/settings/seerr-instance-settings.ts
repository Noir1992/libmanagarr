export interface SeerrInstanceSettings {
  id: string;
  connectionRevision?: string;
  baseUrl: string;
  apiKey: string;
  webhookConfigured?: boolean | null;
}
