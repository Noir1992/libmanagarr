import type { AppLanguage } from '../../interfaces/general/app-language';

const connections = {
  sync: { en: 'Sync', de: 'Sync', fr: 'Synchro' },
  addTitle: { en: 'Add {kind} instance', de: '{kind}-Instanz hinzufügen', fr: 'Ajouter une instance {kind}' },
  editTitle: { en: 'Edit {kind} instance', de: '{kind}-Instanz bearbeiten', fr: 'Modifier l’instance {kind}' },
  create: { en: 'Create', de: 'Erstellen', fr: 'Créer' },
  tested: { en: 'Connection successful', de: 'Verbindung erfolgreich', fr: 'Connexion réussie' },
  synced: { en: 'Data synchronized.', de: 'Daten synchronisiert.', fr: 'Données synchronisées.' },
  hideKey: { en: 'Hide API key', de: 'API-Schlüssel ausblenden', fr: 'Masquer la clé API' },
  showKey: { en: 'Show API key', de: 'API-Schlüssel anzeigen', fr: 'Afficher la clé API' },
  retry: { en: 'Retry', de: 'Erneut versuchen', fr: 'Réessayer' },
};

const push = {
  label: { en: 'Webhooks', de: 'Webhooks', fr: 'Webhooks' },
  on: { en: 'On', de: 'An', fr: 'Activés' },
  off: { en: 'Off', de: 'Aus', fr: 'Désactivés' },
  baseUrl: { en: 'Webhook Base URL', de: 'Webhook-Basis-URL', fr: 'URL de base du webhook' },
  baseUrlInfo: {
    en: 'Use the address this instance can reach LibManagarr at, including any reverse proxy path. The webhook endpoint is added automatically.',
    de: 'Adresse, unter der diese Instanz LibManagarr erreicht, inklusive eines möglichen Reverse-Proxy-Pfads. Der Webhook-Endpunkt wird automatisch ergänzt.',
    fr: 'Adresse de LibManagarr accessible depuis cette instance, y compris le chemin du proxy inverse. Le chemin du webhook est ajouté automatiquement.',
  },
  invalidBaseUrl: {
    en: 'Enter an HTTP or HTTPS base URL without credentials, query parameters or a fragment.',
    de: 'Gib eine HTTP- oder HTTPS-Basis-URL ohne Zugangsdaten, Abfrageparameter oder Fragment ein.',
    fr: 'Saisissez une URL HTTP ou HTTPS sans identifiants, paramètres de requête ni fragment.',
  },
  partial: {
    en: 'Connection saved. The webhook could not be updated.',
    de: 'Verbindung gespeichert. Der Webhook konnte nicht aktualisiert werden.',
    fr: 'Connexion enregistrée. Échec de la mise à jour du webhook.',
  },
  retry: { en: 'Retry webhook', de: 'Webhook erneut versuchen', fr: 'Réessayer le webhook' },
  noResponse: {
    en: 'The browser received no response from LibManagarr. Check the connection to the API.',
    de: 'Der Browser hat keine Antwort von LibManagarr erhalten. Prüfe die Verbindung zur API.',
    fr: 'Le navigateur n’a reçu aucune réponse de LibManagarr. Vérifiez la connexion à l’API.',
  },
  requestFailed: {
    en: 'The webhook request failed (HTTP {status}). Check the API and reverse proxy logs.',
    de: 'Die Webhook-Anfrage ist fehlgeschlagen (HTTP {status}). Prüfe die Protokolle von API und Reverse Proxy.',
    fr: 'La requête du webhook a échoué (HTTP {status}). Consultez les journaux de l’API et du proxy inverse.',
  },
  unexpectedResponse: {
    en: 'The webhook API returned an unexpected response (HTTP {status}). Check proxy routing and redirects.',
    de: 'Unerwartete Antwort der Webhook-API (HTTP {status}). Prüfe die Proxy-Weiterleitung und mögliche Umleitungen.',
    fr: 'Réponse inattendue de l’API du webhook (HTTP {status}). Vérifiez le routage du proxy et les redirections.',
  },
  notConfirmed: {
    en: 'The instance did not confirm the webhook configuration.',
    de: 'Die Instanz hat die Webhook-Konfiguration nicht bestätigt.',
    fr: 'La configuration du webhook n’a pas été confirmée.',
  },
  intro: {
    en: 'LibManagarr will create a webhook named “LibManagarr” in this ARR instance under Settings → Connect for the following events:\ngrabs, imports, upgrades, renames, additions, deletions and required manual intervention.',
    de: 'LibManagarr erstellt in dieser ARR-Instanz unter Einstellungen → Verbindungen einen Webhook namens „LibManagarr“ für folgende Ereignisse:\nAbrufe, Importe, Upgrades, Umbenennungen, Hinzufügen, Löschen und erforderliche manuelle Eingriffe.',
    fr: 'LibManagarr créera un webhook nommé « LibManagarr » dans cette instance ARR sous Paramètres → Connexions pour les événements suivants :\ntéléchargements, imports, améliorations, renommages, ajouts, suppressions et interventions manuelles nécessaires.',
  },
  interval: {
    en: 'If webhooks are enabled for all ARR instances, you can set the interval for the “Update Sonarr/Radarr data” task to 12–24 hours.',
    de: 'Wenn Webhooks für alle ARR-Instanzen aktiviert sind, kannst du das Intervall der Aufgabe „Sonarr-/Radarr-Daten aktualisieren“ auf 12–24 Stunden einstellen.',
    fr: 'Si les webhooks sont activés pour toutes les instances ARR, vous pouvez régler l’intervalle de la tâche « Mettre à jour les données Sonarr/Radarr » sur 12–24 heures.',
  },
  confirm: { en: 'Save', de: 'Speichern', fr: 'Enregistrer' },
  duplicates: {
    en: 'Consolidate duplicate LibManagarr connections into one',
    de: 'Doppelte LibManagarr-Verbindungen zu einer zusammenfassen',
    fr: 'Regrouper les connexions LibManagarr en double',
  },
  removeWebhook: { en: 'Remove webhook', de: 'Webhook entfernen', fr: 'Supprimer le webhook' },
  removeInstanceQuestion: {
    en: 'Also remove the LibManagarr webhook from this instance?',
    de: 'Soll auch der LibManagarr-Webhook in dieser Instanz gelöscht werden?',
    fr: 'Supprimer aussi le webhook LibManagarr de cette instance ?',
  },
  instanceOnly: { en: 'Remove only here', de: 'Nur hier entfernen', fr: 'Supprimer seulement ici' },
  cleanupFailed: {
    en: 'Could not check or remove the webhook. The instance was kept.',
    de: 'Der Webhook konnte nicht geprüft oder gelöscht werden. Die Instanz bleibt erhalten.',
    fr: 'Impossible de vérifier ou de supprimer le webhook. L’instance a été conservée.',
  },
};

function localize<Prefix extends string, Key extends string>(
  prefix: Prefix,
  messages: Record<Key, Record<AppLanguage, string>>,
  language: AppLanguage,
) {
  const result = {} as Record<`${Prefix}.${Key}`, string>;
  for (const key of Object.keys(messages) as Key[]) {
    result[`${prefix}.${key}`] = messages[key][language];
  }
  return result;
}

function webhookTranslations(language: AppLanguage) {
  return {
    ...localize('settings.connections', connections, language),
    ...localize('settings.push', push, language),
  };
}

export const webhooksEn = webhookTranslations('en');
export const webhooksDe = webhookTranslations('de');
export const webhooksFr = webhookTranslations('fr');
export type WebhookTranslationKey = keyof typeof webhooksEn;
