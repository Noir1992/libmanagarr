export const navigationCountsEn = {
  'requests.countOne': '{count} pending request',
  'requests.count': '{count} pending requests',
  'requests.countOne.stale': '{count} pending request (out of date)',
  'requests.count.stale': '{count} pending requests (out of date)',
  'queue.countOne': '{count} queue item',
  'queue.count': '{count} queue items',
  'queue.countOne.stale': '{count} queue item (out of date)',
  'queue.count.stale': '{count} queue items (out of date)',
  'symlinks.suggestions.countOne': '{count} pending symlink suggestion',
  'symlinks.suggestions.count': '{count} pending symlink suggestions',
} as const;
export type NavigationCountTranslationKey = keyof typeof navigationCountsEn;

export const navigationCountsDe: Record<NavigationCountTranslationKey, string> = {
  'requests.countOne': '{count} offene Anfrage',
  'requests.count': '{count} offene Anfragen',
  'requests.countOne.stale': '{count} offene Anfrage (veraltet)',
  'requests.count.stale': '{count} offene Anfragen (veraltet)',
  'queue.countOne': '{count} Eintrag in der Queue',
  'queue.count': '{count} Einträge in der Queue',
  'queue.countOne.stale': '{count} Eintrag in der Queue (veraltet)',
  'queue.count.stale': '{count} Einträge in der Queue (veraltet)',
  'symlinks.suggestions.countOne': '{count} offener Symlink-Vorschlag',
  'symlinks.suggestions.count': '{count} offene Symlink-Vorschläge',
};

export const navigationCountsFr: Record<NavigationCountTranslationKey, string> = {
  'requests.countOne': '{count} demande en attente',
  'requests.count': '{count} demandes en attente',
  'requests.countOne.stale': '{count} demande en attente (données anciennes)',
  'requests.count.stale': '{count} demandes en attente (données anciennes)',
  'queue.countOne': '{count} élément dans la file',
  'queue.count': '{count} éléments dans la file',
  'queue.countOne.stale': '{count} élément dans la file (données anciennes)',
  'queue.count.stale': '{count} éléments dans la file (données anciennes)',
  'symlinks.suggestions.countOne': '{count} proposition de lien symbolique en attente',
  'symlinks.suggestions.count': '{count} propositions de liens symboliques en attente',
};
