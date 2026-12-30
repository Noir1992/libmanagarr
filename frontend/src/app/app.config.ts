import { MAT_TOOLTIP_DEFAULT_OPTIONS, MatTooltipDefaultOptions } from '@angular/material/tooltip';
import { MatDialog } from '@angular/material/dialog';
import { ApplicationConfig, inject, isDevMode, LOCALE_ID, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideHttpClient, withInterceptors, withXhr } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { appRoutes } from './app.routes';
import { authSessionInterceptor } from './interceptors/auth-session.interceptor';
import { csrfTokenInterceptor } from './interceptors/csrf-token.interceptor';
import { AppI18nService } from './services/app-i18n.service';
import { AppSettingsService } from './services/app-settings.service';
import { AuthService } from './services/auth.service';
import { detectBrowserLanguage } from './utils/browser-language-utils';

export const dialogDismissalProvider = provideAppInitializer(() => {
  inject(MatDialog).afterOpened.subscribe((dialog) => {
    // Material couples backdrop dismissal and Escape. Leave dialogs with their own close guards alone.
    if (dialog.disableClose) return;
    dialog.disableClose = true;
    dialog.keydownEvents().subscribe((event) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      dialog.close();
    });
  });
});

export const appConfig: ApplicationConfig = {
  providers: [
    dialogDismissalProvider,
    // Preserve native scrolling and text selection on touch devices.
    {
      provide: MAT_TOOLTIP_DEFAULT_OPTIONS,
      useValue: { showDelay: 0, hideDelay: 0, touchendHideDelay: 1500, touchGestures: 'off' } satisfies MatTooltipDefaultOptions,
    },
    provideBrowserGlobalErrorListeners(),
    provideHttpClient(withXhr(), withInterceptors([csrfTokenInterceptor, authSessionInterceptor])),
    provideRouter(appRoutes),
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
    provideAppInitializer(async (): Promise<void> => {
      const authService: AuthService = inject(AuthService);
      const appSettingsService: AppSettingsService = inject(AppSettingsService);
      const appI18nService: AppI18nService = inject(AppI18nService);

      await authService.initializeAsync();

      if (authService.state() === 'authenticated') {
        await appSettingsService.load();
        return;
      }

      appSettingsService.applyDefaultTheme();
      appI18nService.setLanguage(authService.preferredLanguage() ?? detectBrowserLanguage());
    }),
    {
      provide: LOCALE_ID,
      useFactory: (): string => {
        const appSettingsService: AppSettingsService = inject(AppSettingsService);

        return appSettingsService.localeId();
      },
    },
  ],
};
