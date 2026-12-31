import { TranslationKey } from '../services/i18n/_i18n-key';

const TASK_NAME_KEYS: Readonly<Record<string, TranslationKey>> = {
  webhookCheck: 'webhook.check',
  watchDataSync: 'watch.sync',
  arrDataSync: 'settings.tasks.dataSync.title',
  cleanup: 'settings.tasks.cleanup.title',
  releaseCheck: 'settings.tasks.releaseCheck.title',
  symlinkHealthCheck: 'settings.tasks.healthCheck.title',
};

export function taskName(key: string, translate: (key: TranslationKey) => string): string {
  return Object.hasOwn(TASK_NAME_KEYS, key)
    ? translate(TASK_NAME_KEYS[key])
    : key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_]/g, ' ');
}
