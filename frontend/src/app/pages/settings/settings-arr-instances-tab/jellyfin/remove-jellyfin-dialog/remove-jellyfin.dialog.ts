import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { AppI18nService } from '../../../../../services/app-i18n.service';

export interface RemoveJellyfinData {
  name: string;
  last: boolean;
  webhook: boolean;
}

export interface RemoveJellyfinChoice {
  deleteHistory: boolean;
  removeWebhook: boolean;
}

@Component({
  selector: 'app-remove-jellyfin-dialog',
  host: { '(keydown.escape)': 'dialogRef.close()' },
  imports: [MatDialogModule, MatButtonModule, MatCheckboxModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: '../../connection-dialog-header.scss',
  templateUrl: './remove-jellyfin.dialog.html',
})
export class RemoveJellyfinDialog {
  protected readonly dialogRef = inject(MatDialogRef<RemoveJellyfinDialog, RemoveJellyfinChoice>);
  protected readonly data = inject<RemoveJellyfinData>(MAT_DIALOG_DATA);
  protected readonly i18n = inject(AppI18nService);
  protected removeWebhook = this.data.webhook;
}
