import { HttpErrorResponse } from '@angular/common/http';
import { AppI18nService } from './app-i18n.service';

export function webhookError(error: unknown, i18n: AppI18nService): Error {
  if (!(error instanceof HttpErrorResponse)) return error instanceof Error ? error : new Error(i18n.t('settings.push.notConfirmed'));
  const { status, error: body } = error;
  if (typeof body?.detail === 'string' && body.detail.trim()) return new Error(body.detail);
  if (!status) return new Error(i18n.t('settings.push.noResponse'));
  if (typeof body?.title === 'string' && body.title.trim()) return new Error('HTTP ' + status + ' — ' + body.title);
  // A reverse proxy can return an HTML login or error page. Do not echo it into the dialog.
  const key = status >= 200 && status < 300 ? 'settings.push.unexpectedResponse' : 'settings.push.requestFailed';
  return new Error(i18n.t(key, { status: String(status) }));
}
