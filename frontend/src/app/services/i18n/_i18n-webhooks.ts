export const webhooksEn = {
  'settings.push.setup': 'Set up webhook',
  'settings.push.configured': 'Edit webhook',
  'settings.push.check': 'Edit webhook',
  'settings.push.title': 'Set up webhook',
  'settings.push.intro':
    'LibManagarr adds a Webhook connection to this instance. It reports grabs, imports, upgrades, renames, additions, deletions, application updates and required manual intervention.',
  'settings.push.writes': 'LibManagarr will create a webhook named “LibManagarr” in this ARR instance under Settings → Connect.',
  'settings.push.callback': 'Callback base address',
  'settings.push.callbackHint': 'Enter the LibManagarr URL that your ARR instances can reach.',
  'settings.push.interval':
    'If webhooks are enabled for all ARR instances, you can set the interval for the “Update Sonarr/Radarr data” task to 12–24 hours.',
  'settings.push.confirm': 'Save',
  'settings.push.remove': 'Remove',
  'settings.push.cancel': 'Cancel',
  'settings.push.unreachable': 'The instance could not be reached. Its push configuration is unknown. Check the connection and try again.',
  'settings.push.conflict':
    'A matching connection has different credentials. It will not be changed. Resolve this connection in ARR first.',
  'settings.push.duplicates': 'Consolidate duplicate LibManagarr connections into one',
  'settings.push.removeInstanceTitle': 'Remove instance',
  'settings.push.removeInstanceQuestion': 'This instance reports to LibManagarr. Should its push connection also be removed from ARR?',
  'settings.push.instanceOnly': 'Remove only here',
  'settings.push.instanceAndAgent': 'Also remove from ARR',
  'settings.push.cleanupFailed': 'Instance removed. Its push connection could not be removed from ARR; remove it there manually.',
} as const;
export type WebhookTranslationKey = keyof typeof webhooksEn;

export const webhooksDe: Record<WebhookTranslationKey, string> = {
  'settings.push.setup': 'Webhook einrichten',
  'settings.push.configured': 'Webhook bearbeiten',
  'settings.push.check': 'Webhook bearbeiten',
  'settings.push.title': 'Webhook einrichten',
  'settings.push.intro':
    'LibManagarr trägt in dieser Instanz eine Webhook-Verbindung ein. Sie meldet Abrufe, Importe, Upgrades, Umbenennungen, Hinzufügen, Löschen, Anwendungsupdates und erforderliche manuelle Eingriffe.',
  'settings.push.writes':
    'LibManagarr erstellt in dieser ARR-Instanz unter Einstellungen → Verbindungen einen Webhook mit dem Namen „LibManagarr“.',
  'settings.push.callback': 'Rückruf-Basisadresse',
  'settings.push.callbackHint': 'Trage die LibManagarr-URL ein, die deine ARR-Instanzen erreichen können.',
  'settings.push.interval':
    'Wenn Webhooks für alle ARR-Instanzen aktiviert sind, kannst du das Intervall der Aufgabe „Sonarr-/Radarr-Daten aktualisieren“ auf 12–24 Stunden einstellen.',
  'settings.push.confirm': 'Speichern',
  'settings.push.remove': 'Entfernen',
  'settings.push.cancel': 'Abbrechen',
  'settings.push.unreachable':
    'Die Instanz ist nicht erreichbar. Der Zustand ihrer Push-Verbindung konnte nicht geprüft werden. Prüfe die Verbindung und versuche es erneut.',
  'settings.push.conflict':
    'Eine passende Verbindung hat andere Zugangsdaten. Sie wird nicht verändert. Kläre diese Verbindung zuerst direkt in ARR.',
  'settings.push.duplicates': 'Doppelte LibManagarr-Verbindungen zu einer zusammenfassen',
  'settings.push.removeInstanceTitle': 'Instanz entfernen',
  'settings.push.removeInstanceQuestion':
    'Diese Instanz meldet sich bei LibManagarr. Soll ihre Push-Verbindung auch in ARR entfernt werden?',
  'settings.push.instanceOnly': 'Nur hier entfernen',
  'settings.push.instanceAndAgent': 'Auch in ARR entfernen',
  'settings.push.cleanupFailed': 'Instanz entfernt. Ihre Push-Verbindung konnte nicht aus ARR entfernt werden; entferne sie dort manuell.',
};

export const webhooksFr: Record<WebhookTranslationKey, string> = {
  'settings.push.setup': 'Configurer le webhook',
  'settings.push.configured': 'Modifier le webhook',
  'settings.push.check': 'Modifier le webhook',
  'settings.push.title': 'Configurer le webhook',
  'settings.push.intro':
    'LibManagarr ajoute une connexion Webhook à cette instance. Elle signale les téléchargements, imports, améliorations, renommages, ajouts, suppressions, mises à jour et interventions nécessaires.',
  'settings.push.writes': 'LibManagarr créera un webhook nommé « LibManagarr » dans cette instance ARR sous Paramètres → Connexions.',
  'settings.push.callback': 'Adresse de base du rappel',
  'settings.push.callbackHint': 'Saisissez l’URL de LibManagarr accessible à vos instances ARR.',
  'settings.push.interval':
    'Si les webhooks sont activés pour toutes les instances ARR, vous pouvez régler l’intervalle de la tâche « Mettre à jour les données Sonarr/Radarr » sur 12–24 heures.',
  'settings.push.confirm': 'Enregistrer',
  'settings.push.remove': 'Supprimer',
  'settings.push.cancel': 'Annuler',
  'settings.push.unreachable':
    "L'instance est inaccessible. La configuration des notifications est inconnue. Vérifiez la connexion et réessayez.",
  'settings.push.conflict':
    "Une connexion correspondante utilise d'autres identifiants. Elle ne sera pas modifiée. Résolvez cette connexion dans ARR.",
  'settings.push.duplicates': 'Regrouper les connexions LibManagarr en double',
  'settings.push.removeInstanceTitle': "Supprimer l'instance",
  'settings.push.removeInstanceQuestion': 'Cette instance communique avec LibManagarr. Faut-il aussi supprimer sa connexion dans ARR ?',
  'settings.push.instanceOnly': 'Supprimer seulement ici',
  'settings.push.instanceAndAgent': 'Supprimer aussi dans ARR',
  'settings.push.cleanupFailed': "Instance supprimée. Sa connexion n'a pas pu être supprimée dans ARR ; supprimez-la manuellement.",
};
