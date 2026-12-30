import { DialogHeaderWidget } from '../../../widgets/dialog-header.widget';
import { ChangeDetectionStrategy, Component, computed, inject, Signal } from '@angular/core';

import { MatDialogModule } from '@angular/material/dialog';
import { AppI18nService } from '../../../services/app-i18n.service';

@Component({
  selector: 'app-forgot-password-dialog',
  imports: [DialogHeaderWidget, MatDialogModule],
  templateUrl: './forgot-password-dialog.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './forgot-password-dialog.component.scss',
})
export class ForgotPasswordDialogComponent {
  private readonly i18n: AppI18nService = inject(AppI18nService);

  protected readonly title: Signal<string> = computed((): string => this.i18n.t('auth.forgotPasswordTitle'));
  protected readonly message: Signal<string> = computed((): string => this.i18n.t('auth.forgotPasswordMessage'));
}
