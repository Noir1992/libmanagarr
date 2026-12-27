export const webhooksEn = {
  'settings.connections.sync': 'Sync',
  'settings.connections.addTitle': 'Add {kind} instance',
  'settings.connections.editTitle': 'Edit {kind} instance',
  'settings.connections.create': 'Create',
  'settings.connections.tested': 'Connection successful',
  'settings.connections.synced': 'Data synchronized.',
  'settings.connections.hideKey': 'Hide API key',
  'settings.connections.showKey': 'Show API key',
  'settings.connections.retry': 'Retry',
  'settings.push.label': 'Webhooks',
  'settings.push.on': 'On',
  'settings.push.off': 'Off',
  'settings.push.unknown': 'Unknown',
  'settings.push.partial': 'Connection saved. The webhook could not be updated.',
  'settings.push.retry': 'Retry webhook',
  'settings.push.notConfirmed': 'The instance did not confirm the webhook configuration.',
  'settings.push.intro':
    'LibManagarr will create a webhook named “LibManagarr” in this ARR instance under Settings → Connect for the following events:\ngrabs, imports, upgrades, renames, additions, deletions and required manual intervention.',
  'settings.push.interval':
    'If webhooks are enabled for all ARR instances, you can set the interval for the “Update Sonarr/Radarr data” task to 12–24 hours.',
  'settings.push.confirm': 'Save',
  'settings.push.unreachable': 'The instance could not be reached. Its push configuration is unknown. Check the connection and try again.',
  'settings.push.conflict':
    'A matching connection has different credentials. It will not be changed. Resolve this connection in ARR first.',
  'settings.push.duplicates': 'Consolidate duplicate LibManagarr connections into one',
  'settings.push.removeWebhook': 'Remove webhook',
  'settings.push.removeInstanceQuestion': 'Also remove the LibManagarr webhook from this instance?',
  'settings.push.instanceOnly': 'Remove only here',
  'settings.push.cleanupFailed': 'Could not check or remove the webhook. The instance was kept.',
} as const;
export type WebhookTranslationKey = keyof typeof webhooksEn;

export const webhooksDe: Record<WebhookTranslationKey, string> = {
  'settings.connections.sync': 'Sync',
  'settings.connections.addTitle': '{kind}-Instanz hinzufügen',
  'settings.connections.editTitle': '{kind}-Instanz bearbeiten',
  'settings.connections.create': 'Erstellen',
  'settings.connections.tested': 'Verbindung erfolgreich',
  'settings.connections.synced': 'Daten synchronisiert.',
  'settings.connections.hideKey': 'API-Schlüssel ausblenden',
  'settings.connections.showKey': 'API-Schlüssel anzeigen',
  'settings.connections.retry': 'Erneut versuchen',
  'settings.push.label': 'Webhooks',
  'settings.push.on': 'An',
  'settings.push.off': 'Aus',
  'settings.push.unknown': 'Unbekannt',
  'settings.push.partial': 'Verbindung gespeichert. Der Webhook konnte nicht aktualisiert werden.',
  'settings.push.retry': 'Webhook erneut versuchen',
  'settings.push.notConfirmed': 'Die Instanz hat die Webhook-Konfiguration nicht bestätigt.',
  'settings.push.intro':
    'LibManagarr erstellt in dieser ARR-Instanz unter Einstellungen → Verbindungen einen Webhook namens „LibManagarr“ für folgende Ereignisse:\nAbrufe, Importe, Upgrades, Umbenennungen, Hinzufügen, Löschen und erforderliche manuelle Eingriffe.',
  'settings.push.interval':
    'Wenn Webhooks für alle ARR-Instanzen aktiviert sind, kannst du das Intervall der Aufgabe „Sonarr-/Radarr-Daten aktualisieren“ auf 12–24 Stunden einstellen.',
  'settings.push.confirm': 'Speichern',
  'settings.push.unreachable':
    'Die Instanz ist nicht erreichbar. Der Zustand ihrer Push-Verbindung konnte nicht geprüft werden. Prüfe die Verbindung und versuche es erneut.',
  'settings.push.conflict':
    'Eine passende Verbindung hat andere Zugangsdaten. Sie wird nicht verändert. Kläre diese Verbindung zuerst direkt in ARR.',
  'settings.push.duplicates': 'Doppelte LibManagarr-Verbindungen zu einer zusammenfassen',
  'settings.push.removeWebhook': 'Webhook entfernen',
  'settings.push.removeInstanceQuestion': 'Soll auch der LibManagarr-Webhook in dieser Instanz gelöscht werden?',
  'settings.push.instanceOnly': 'Nur hier entfernen',
  'settings.push.cleanupFailed': 'Der Webhook konnte nicht geprüft oder gelöscht werden. Die Instanz bleibt erhalten.',
};

export const webhooksFr: Record<WebhookTranslationKey, string> = {
  'settings.connections.sync': 'Synchro',
  'settings.connections.addTitle': 'Ajouter une instance {kind}',
  'settings.connections.editTitle': 'Modifier l’instance {kind}',
  'settings.connections.create': 'Créer',
  'settings.connections.tested': 'Connexion réussie',
  'settings.connections.synced': 'Données synchronisées.',
  'settings.connections.hideKey': 'Masquer la clé API',
  'settings.connections.showKey': 'Afficher la clé API',
  'settings.connections.retry': 'Réessayer',
  'settings.push.label': 'Webhooks',
  'settings.push.on': 'Activés',
  'settings.push.off': 'Désactivés',
  'settings.push.unknown': 'Inconnu',
  'settings.push.partial': 'Connexion enregistrée. Échec de la mise à jour du webhook.',
  'settings.push.retry': 'Réessayer le webhook',
  'settings.push.notConfirmed': 'La configuration du webhook n’a pas été confirmée.',
  'settings.push.intro':
    'LibManagarr créera un webhook nommé « LibManagarr » dans cette instance ARR sous Paramètres → Connexions pour les événements suivants :\ntéléchargements, imports, améliorations, renommages, ajouts, suppressions et interventions manuelles nécessaires.',
  'settings.push.interval':
    'Si les webhooks sont activés pour toutes les instances ARR, vous pouvez régler l’intervalle de la tâche « Mettre à jour les données Sonarr/Radarr » sur 12–24 heures.',
  'settings.push.confirm': 'Enregistrer',
  'settings.push.unreachable':
    "L'instance est inaccessible. La configuration des notifications est inconnue. Vérifiez la connexion et réessayez.",
  'settings.push.conflict':
    "Une connexion correspondante utilise d'autres identifiants. Elle ne sera pas modifiée. Résolvez cette connexion dans ARR.",
  'settings.push.duplicates': 'Regrouper les connexions LibManagarr en double',
  'settings.push.removeWebhook': 'Supprimer le webhook',
  'settings.push.removeInstanceQuestion': 'Supprimer aussi le webhook LibManagarr de cette instance ?',
  'settings.push.instanceOnly': 'Supprimer seulement ici',
  'settings.push.cleanupFailed': 'Impossible de vérifier ou de supprimer le webhook. L’instance a été conservée.',
};
