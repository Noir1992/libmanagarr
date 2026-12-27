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
  unknown: { en: 'Unknown', de: 'Unbekannt', fr: 'Inconnu' },
  incomplete: { en: 'Incomplete', de: 'Unvollständig', fr: 'Incomplet' },
  incompleteHint: {
    en: 'An existing LibManagarr webhook may still send events. Turn on Webhooks and save to update it.',
    de: 'Ein vorhandener LibManagarr-Webhook kann noch Ereignisse senden. Aktiviere Webhooks und speichere, um ihn zu aktualisieren.',
    fr: 'Un webhook LibManagarr existant peut encore envoyer des événements. Activez les webhooks et enregistrez pour le mettre à jour.',
  },
  disableFirst: {
    en: 'Disable and save the webhook at the original base URL before changing servers.',
    de: 'Deaktiviere und speichere den Webhook zuerst mit der ursprünglichen Basis-URL, bevor du den Server wechselst.',
    fr: 'Désactivez et enregistrez le webhook avec l’URL d’origine avant de changer de serveur.',
  },
  reload: {
    en: 'Could not verify the saved connection. Close the editor and reload the instance.',
    de: 'Die gespeicherte Verbindung konnte nicht geprüft werden. Schließe den Dialog und lade die Instanz neu.',
    fr: 'Impossible de vérifier la connexion enregistrée. Fermez la fenêtre et rechargez l’instance.',
  },
  partial: {
    en: 'Connection saved. The webhook could not be updated.',
    de: 'Verbindung gespeichert. Der Webhook konnte nicht aktualisiert werden.',
    fr: 'Connexion enregistrée. Échec de la mise à jour du webhook.',
  },
  retry: { en: 'Retry webhook', de: 'Webhook erneut versuchen', fr: 'Réessayer le webhook' },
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
  unreachable: {
    en: 'The instance could not be reached. Its push configuration is unknown. Check the connection and try again.',
    de: 'Die Instanz ist nicht erreichbar. Der Zustand ihrer Push-Verbindung konnte nicht geprüft werden. Prüfe die Verbindung und versuche es erneut.',
    fr: "L'instance est inaccessible. La configuration des notifications est inconnue. Vérifiez la connexion et réessayez.",
  },
  conflict: {
    en: 'A matching connection has different credentials. It will not be changed. Resolve this connection in ARR first.',
    de: 'Eine passende Verbindung hat andere Zugangsdaten. Sie wird nicht verändert. Kläre diese Verbindung zuerst direkt in ARR.',
    fr: "Une connexion correspondante utilise d'autres identifiants. Elle ne sera pas modifiée. Résolvez cette connexion dans ARR.",
  },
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
