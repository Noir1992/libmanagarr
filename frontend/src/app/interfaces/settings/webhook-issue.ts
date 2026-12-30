export interface WebhookIssue {
  kind: 'Sonarr' | 'Radarr' | 'Seerr';
  instanceId: string;
  reason: 'InstanceUnreachable' | 'RequestRejected' | 'CallbackNotReceived' | 'WebhookMissing' | 'ConfigurationMismatch';
  detail: string | null;
  firstDetectedAt: string;
  lastCheckedAt: string;
}
