export interface ArrInstanceSettings {
  id: string;
  webhookCallbackUrl?: string | null;
  name: string;
  baseUrl: string;
  apiKey?: string;
  webhookVerifiedAt?: string | null;
}
