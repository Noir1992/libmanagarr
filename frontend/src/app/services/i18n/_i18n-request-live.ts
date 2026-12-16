export const requestLiveEn = {
  'requests.countOne': '{count} pending request',
  'requests.count': '{count} pending requests',
  'requests.countOne.stale': '{count} pending request (out of date)',
  'requests.count.stale': '{count} pending requests (out of date)',
  'seerr.webhook.intro':
    'LibManagarr adds a Webhook connection to this instance. It reports new requests, approvals, declines, availability and failures.',
  'seerr.webhook.writes': 'LibManagarr configures the webhook in this Seerr instance under Settings → Notifications → Webhook.',
  'seerr.webhook.interval':
    'With a webhook, request data is updated through notifications. Without a webhook, LibManagarr checks Seerr every 60 seconds.',
  'seerr.webhook.invalidCallback': 'Enter an absolute HTTP(S) base address without credentials, query parameters or a fragment.',
  'seerr.webhook.warning': 'Seerr supports only one webhook configuration. Saving replaces any existing webhook configuration.',
  'seerr.webhook.hint': 'Enter the LibManagarr URL that your Seerr instance can reach.',
  'seerr.webhook.notConfirmed': 'Seerr did not confirm the webhook configuration.',
} as const;
export type RequestLiveTranslationKey = keyof typeof requestLiveEn;

export const requestLiveDe: Record<RequestLiveTranslationKey, string> = {
  'requests.countOne': '{count} offene Anfrage',
  'requests.count': '{count} offene Anfragen',
  'requests.countOne.stale': '{count} offene Anfrage (veraltet)',
  'requests.count.stale': '{count} offene Anfragen (veraltet)',
  'seerr.webhook.intro':
    'LibManagarr trägt in dieser Instanz eine Webhook-Verbindung ein. Sie meldet neue Anfragen, Genehmigungen, Ablehnungen, Verfügbarkeit und Fehler.',
  'seerr.webhook.writes':
    'LibManagarr konfiguriert in dieser Seerr-Instanz unter Einstellungen → Benachrichtigungen → Webhook die Verbindung.',
  'seerr.webhook.interval':
    'Mit Webhook werden Anfragen über Benachrichtigungen aktualisiert. Ohne Webhook gleicht LibManagarr die Daten alle 60 Sekunden mit Seerr ab.',
  'seerr.webhook.invalidCallback': 'Gib eine absolute HTTP(S)-Basisadresse ohne Zugangsdaten, Abfrageparameter oder Fragment ein.',
  'seerr.webhook.warning':
    'Seerr unterstützt nur eine Webhook-Konfiguration. Beim Speichern wird eine vorhandene Webhook-Konfiguration überschrieben.',
  'seerr.webhook.hint': 'Trage die LibManagarr-URL ein, die deine Seerr-Instanz erreichen kann.',
  'seerr.webhook.notConfirmed': 'Seerr hat die Webhook-Konfiguration nicht bestätigt.',
};
export const requestLiveFr: Record<RequestLiveTranslationKey, string> = {
  'requests.countOne': '{count} demande en attente',
  'requests.count': '{count} demandes en attente',
  'requests.countOne.stale': '{count} demande en attente (données anciennes)',
  'requests.count.stale': '{count} demandes en attente (données anciennes)',
  'seerr.webhook.intro':
    'LibManagarr ajoute une connexion Webhook à cette instance. Elle signale les nouvelles demandes, approbations, refus, disponibilités et erreurs.',
  'seerr.webhook.writes': 'LibManagarr configure le webhook dans cette instance Seerr sous Paramètres → Notifications → Webhook.',
  'seerr.webhook.interval':
    'Avec un webhook, les demandes sont actualisées par les notifications. Sans webhook, LibManagarr interroge Seerr toutes les 60 secondes.',
  'seerr.webhook.invalidCallback': 'Saisissez une adresse de base HTTP(S) absolue sans identifiants, paramètres de requête ni fragment.',
  'seerr.webhook.warning':
    'Seerr ne prend en charge qu’une seule configuration de webhook. L’enregistrement remplace toute configuration de webhook existante.',
  'seerr.webhook.hint': 'Saisissez l’URL de LibManagarr accessible à votre instance Seerr.',
  'seerr.webhook.notConfirmed': 'Seerr n’a pas confirmé la configuration du webhook.',
};
