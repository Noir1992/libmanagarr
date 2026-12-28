import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { AppI18nService } from '../../../services/app-i18n.service';

@Component({
  selector: 'app-remove-connection-dialog',
  host: { '(keydown.escape)': 'dialogRef.close()' },
  imports: [MatDialogModule, MatButtonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './connection-dialog-header.scss',
  template: `<div class="dialog-header">
      <h2 mat-dialog-title class="dialog-title">{{ i18n.t('settings.push.removeWebhook') }}</h2>
      <button
        type="button"
        mat-icon-button
        class="material-symbols-outlined close-button"
        [aria-label]="i18n.t('common.close')"
        mat-dialog-close
      >
        close
      </button>
    </div>
    <mat-dialog-content>
      {{ i18n.t('settings.push.removeInstanceQuestion') }}
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button type="button" mat-stroked-button class="secondary-button" mat-dialog-close="instanceOnly">
        {{ i18n.t('settings.push.instanceOnly') }}
      </button>
      <button type="button" mat-flat-button class="danger-button" mat-dialog-close="removeAgent">
        {{ i18n.t('settings.push.removeWebhook') }}
      </button>
    </mat-dialog-actions>`,
})
export class RemoveConnectionDialog {
  protected readonly dialogRef = inject(MatDialogRef<RemoveConnectionDialog>);
  protected readonly i18n = inject(AppI18nService);
}
