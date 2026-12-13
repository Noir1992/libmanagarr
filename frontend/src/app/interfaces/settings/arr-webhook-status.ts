export interface ArrWebhookStatus {
  configured: boolean;
  reachable: boolean;
  hasStoredIdentity: boolean;
  agentId: number | null;
  agentName: string | null;
  callbackMatches: boolean;
  ownershipConflict: boolean;
  eventNames: string[];
  duplicates: number;
  callbackUrl: string | null;
}
