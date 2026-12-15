import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { form, FormField, required } from '@angular/forms/signals';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatInputModule } from '@angular/material/input';
import { AppI18nService } from '../../../../services/app-i18n.service';
import { SeerrWebhookApiService, SeerrWebhookStatus } from '../../../../services/seerr-webhook-api.service';
import { FeedbackIconWidget } from '../../../../widgets/feedback-icon/feedback-icon.widget';
import { InfoIconWidget } from '../../../../widgets/info-icon/info-icon.widget';
import { normalizeBaseUrl } from '../../../../utils/base-utils';

@Component({
  imports: [FormField, MatDialogModule, MatButtonModule, MatInputModule, FeedbackIconWidget, InfoIconWidget],
  selector: 'app-seerr-webhook-dialog',
  styleUrls: ['../arr-webhook-dialog/arr-webhook-dialog.component.scss', './seerr-webhook-dialog.scss'],
  templateUrl: './seerr-webhook-dialog.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SeerrWebhookDialog {
  protected readonly i18n = inject(AppI18nService);
  protected readonly status = inject<SeerrWebhookStatus | null>(MAT_DIALOG_DATA);
  private readonly ref = inject(MatDialogRef<SeerrWebhookDialog, boolean>);
  private readonly api = inject(SeerrWebhookApiService);
  protected readonly hasWebhook = this.status?.configured || this.status?.hasWebhook;
  protected readonly model = signal({
    callbackBaseUrl: this.status?.callbackUrl?.replace(/\/api\/seerr\/events\/?$/, '') ?? window.location.origin,
  });
  protected readonly fields = form(this.model, (schema) => required(schema.callbackBaseUrl));
  protected readonly pendingAction = signal<'save' | 'remove' | null>(null);
  protected readonly busy = computed(() => this.pendingAction() !== null);
  protected readonly failure = signal('');

  protected close(): void {
    if (!this.busy()) this.ref.close();
  }

  private callbackUrl(): string {
    try {
      const callback = new URL(this.model().callbackBaseUrl.trim());
      if (!['http:', 'https:'].includes(callback.protocol) || callback.search || callback.hash || callback.username || callback.password)
        throw new Error('Invalid callback base URL');
      callback.pathname = `${normalizeBaseUrl(callback.pathname)}/api/seerr/events`;
      return callback.toString();
    } catch {
      throw new Error(this.i18n.t('seerr.webhook.invalidCallback'));
    }
  }

  protected async save(remove = false): Promise<void> {
    if (this.busy() || (!remove && this.fields().invalid())) return;
    this.pendingAction.set(remove ? 'remove' : 'save');
    this.ref.disableClose = true;
    this.failure.set('');
    try {
      if (remove) await this.api.remove();
      else {
        const status = await this.api.configure(this.callbackUrl());
        if (!status.configured) {
          this.failure.set(this.i18n.t('seerr.webhook.notConfirmed'));
          return;
        }
      }
      this.ref.close(true);
    } catch (error) {
      this.failure.set(error instanceof Error ? error.message : this.i18n.t('settings.saveError'));
    } finally {
      this.pendingAction.set(null);
      this.ref.disableClose = false;
    }
  }
}
