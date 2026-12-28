import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { AppI18nService } from '../../../../../services/app-i18n.service';
import { JellyfinAccountField } from '../jellyfin-account-field/jellyfin-account-field';
import { Choice } from '../jellyfin-connections.service';
import { JellyfinDraft } from '../jellyfin-draft';

@Component({
  selector: 'app-jellyfin-mappings-dialog',
  imports: [MatDialogModule, MatButtonModule, MatIconModule, JellyfinAccountField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './jellyfin-mappings.dialog.html',
  styleUrl: './jellyfin-mappings.dialog.scss',
})
export class JellyfinMappingsDialog {
  protected readonly i18n = inject(AppI18nService);
  protected readonly data = inject<{ draft: JellyfinDraft; users: Choice[] }>(MAT_DIALOG_DATA);
}
