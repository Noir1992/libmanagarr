import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { form, FormField, required } from '@angular/forms/signals';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatInputModule } from '@angular/material/input';
import { ArrApplicationKind } from '../../../../interfaces/general/arr-application-kind';
import { ArrWebhookStatus } from '../../../../interfaces/settings/arr-webhook-status';
import { AppI18nService } from '../../../../services/app-i18n.service';
import { ArrWebhookApiService } from '../../../../services/arr-webhook-api.service';
import { FeedbackIconWidget } from '../../../../widgets/feedback-icon/feedback-icon.widget';
import { InfoIconWidget } from '../../../../widgets/info-icon/info-icon.widget';

export interface ArrWebhookDialogData {
  kind: ArrApplicationKind;
  instanceId: string;
  status: ArrWebhookStatus | null;
  mode: 'configure' | 'removeInstance';
}
export type ArrWebhookDialogResult = true | 'instanceOnly' | 'removeAgent';

@Component({
  imports: [FormField, MatDialogModule, MatButtonModule, MatInputModule, FeedbackIconWidget, InfoIconWidget],
  selector: 'app-arr-webhook-dialog',
  styleUrl: './arr-webhook-dialog.component.scss',
  templateUrl: './arr-webhook-dialog.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ArrWebhookDialogComponent {
  protected readonly i18n = inject(AppI18nService);
  protected readonly data = inject<ArrWebhookDialogData>(MAT_DIALOG_DATA);
  private readonly ref = inject<MatDialogRef<ArrWebhookDialogComponent, ArrWebhookDialogResult>>(MatDialogRef);
  private readonly api = inject(ArrWebhookApiService);
  protected readonly pendingAction = signal<'save' | 'remove' | null>(null);
  protected readonly busy = computed(() => this.pendingAction() !== null);
  protected readonly failure = signal('');
  protected readonly model = signal({
    callbackBaseUrl: this.data.status?.callbackUrl?.replace(/\/api\/integrations\/arr-events\/[^/]+$/, '') ?? window.location.origin,
    consolidateDuplicates: false,
  });
  protected readonly fields = form(this.model, (schema) => required(schema.callbackBaseUrl));

  protected close(result?: ArrWebhookDialogResult): void {
    if (!this.busy()) this.ref.close(result);
  }

  protected async save(remove = false): Promise<void> {
    if (
      this.busy() ||
      (!remove && (this.fields().invalid() || ((this.data.status?.duplicates ?? 0) > 0 && !this.model().consolidateDuplicates)))
    )
      return;
    this.pendingAction.set(remove ? 'remove' : 'save');
    this.failure.set('');
    this.ref.disableClose = true;
    try {
      if (remove) await this.api.remove(this.data.kind, this.data.instanceId);
      else await this.api.configure(this.data.kind, this.data.instanceId, this.model().callbackBaseUrl, this.model().consolidateDuplicates);
      this.ref.close(true);
    } catch (error) {
      this.failure.set(error instanceof Error ? error.message : this.i18n.t('settings.saveError'));
    } finally {
      this.pendingAction.set(null);
      this.ref.disableClose = false;
    }
  }
}
