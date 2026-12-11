export const downloadsEn = {
  'downloadStatus.title': 'Download',
  'downloadStatus.loading': 'Downloading',
  'downloadStatus.completed': 'Downloaded',
  'downloadStatus.upgraded': 'Upgraded',
  'downloadStatus.manualIntervention': 'Manual action required',
  'downloadStatus.stale': 'Status unknown',
  'downloadStatus.hint': 'Last observed download activity. This is not a live queue status.',
  'downloadStatus.staleHint': 'No confirmation received for 24 hours. The current download status is unknown.',
} as const;
export type DownloadTranslationKey = keyof typeof downloadsEn;

export const downloadsDe: Record<DownloadTranslationKey, string> = {
  'downloadStatus.title': 'Download',
  'downloadStatus.loading': 'Wird geladen',
  'downloadStatus.completed': 'Geladen',
  'downloadStatus.upgraded': 'Aktualisiert',
  'downloadStatus.manualIntervention': 'Handanlegen nötig',
  'downloadStatus.stale': 'Status unbekannt',
  'downloadStatus.hint': 'Zuletzt beobachtete Download-Aktivität. Dies ist kein Live-Status der Warteschlange.',
  'downloadStatus.staleHint': 'Seit 24 Stunden fehlt eine Bestätigung. Der aktuelle Download-Status ist unbekannt.',
};

export const downloadsFr: Record<DownloadTranslationKey, string> = {
  'downloadStatus.title': 'Téléchargement',
  'downloadStatus.loading': 'En cours',
  'downloadStatus.completed': 'Téléchargé',
  'downloadStatus.upgraded': 'Amélioré',
  'downloadStatus.manualIntervention': 'Intervention nécessaire',
  'downloadStatus.stale': 'Statut inconnu',
  'downloadStatus.hint': 'Dernière activité de téléchargement observée. Ce statut ne représente pas la file en direct.',
  'downloadStatus.staleHint': 'Aucune confirmation depuis 24 heures. Le statut actuel du téléchargement est inconnu.',
};
