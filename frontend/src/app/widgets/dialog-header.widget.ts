import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogRef } from '@angular/material/dialog';
import { AppI18nService } from '../services/app-i18n.service';

@Component({
  selector: 'app-dialog-header',
  imports: [MatButtonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'dialog-header' },
  template: `<ng-content />
    <button
      type="button"
      mat-icon-button
      class="material-symbols-outlined close-button"
      [attr.aria-label]="i18n.t('common.close')"
      [disabled]="disabled()"
      (click)="dismiss()"
    >
      close
    </button>`,
  styles: `
    :host {
      display: flex;
      align-items: center;
      padding-inline-end: var(--theme-dialog-padding-inline);
    }
  `,
})
export class DialogHeaderWidget {
  protected readonly i18n = inject(AppI18nService);
  private readonly dialog = inject(MatDialogRef);
  readonly disabled = input(false);
  readonly result = input<false>();
  protected dismiss(): void {
    if (this.result() === false) this.dialog.close(false);
    else this.dialog.close();
  }
}
