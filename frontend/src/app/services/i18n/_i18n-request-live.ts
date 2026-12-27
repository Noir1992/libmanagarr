export const requestLiveEn = {
  'seerr.webhook.intro':
    'LibManagarr will configure the webhook in this Seerr instance under Settings → Notifications → Webhook for the following events:\nnew requests, approvals, declines, availability and failures.',
  'seerr.webhook.interval':
    'With a webhook, request data is updated through notifications. Without a webhook, LibManagarr checks Seerr every 60 seconds.',
  'seerr.webhook.warning':
    'Seerr supports only one webhook configuration. Saving replaces any existing webhook configuration. Seerr confirms the settings but does not test delivery.',
} as const;
export type RequestLiveTranslationKey = keyof typeof requestLiveEn;

export const requestLiveDe: Record<RequestLiveTranslationKey, string> = {
  'seerr.webhook.intro':
    'LibManagarr richtet in dieser Seerr-Instanz unter Einstellungen → Benachrichtigungen → Webhook folgende Benachrichtigungen ein:\nneue Anfragen, Genehmigungen, Ablehnungen, Verfügbarkeit und Fehler.',
  'seerr.webhook.interval':
    'Mit Webhook werden Anfragen über Benachrichtigungen aktualisiert. Ohne Webhook gleicht LibManagarr die Daten alle 60 Sekunden mit Seerr ab.',
  'seerr.webhook.warning':
    'Seerr unterstützt nur eine Webhook-Konfiguration. Beim Speichern wird eine vorhandene Webhook-Konfiguration überschrieben. Seerr bestätigt die Einstellungen, prüft aber die Zustellung nicht.',
};
export const requestLiveFr: Record<RequestLiveTranslationKey, string> = {
  'seerr.webhook.intro':
    'LibManagarr configurera le webhook de cette instance Seerr sous Paramètres → Notifications → Webhook pour les événements suivants :\nnouvelles demandes, approbations, refus, disponibilités et erreurs.',
  'seerr.webhook.interval':
    'Avec un webhook, les demandes sont actualisées par les notifications. Sans webhook, LibManagarr interroge Seerr toutes les 60 secondes.',
  'seerr.webhook.warning':
    'Seerr ne prend en charge qu’une seule configuration de webhook. L’enregistrement remplace toute configuration de webhook existante. Seerr confirme les paramètres sans tester la livraison.',
};
