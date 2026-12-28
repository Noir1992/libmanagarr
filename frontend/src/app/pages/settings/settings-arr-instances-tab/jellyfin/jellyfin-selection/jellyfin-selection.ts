import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatSelectModule } from '@angular/material/select';
import { AppI18nService } from '../../../../../services/app-i18n.service';
import { JellyfinAccountField } from '../jellyfin-account-field/jellyfin-account-field';
import { Choice } from '../jellyfin-connections.service';
import { JellyfinDraft } from '../jellyfin-draft';
import { JellyfinMappingsDialog } from '../jellyfin-mappings-dialog/jellyfin-mappings.dialog';

@Component({
  selector: 'app-jellyfin-selection',
  imports: [MatButtonModule, MatSelectModule, JellyfinAccountField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './jellyfin-selection.html',
  styleUrl: './jellyfin-selection.scss',
})
export class JellyfinSelection {
  readonly selection = input.required<JellyfinDraft>();
  readonly locked = input.required<boolean>();
  protected readonly i18n = inject(AppI18nService);
  private readonly dialogs = inject(MatDialog);
  protected readonly selectors = [
    { id: 'libraries', key: 'libraryIds', label: 'watch.libraries' },
    { id: 'users', key: 'userIds', label: 'watch.users' },
  ] as const;

  protected mappings(users: Choice[]) {
    const draft = this.selection();
    const selected = users.filter((user) => draft.server.userIds.includes(user.id));
    return {
      open: selected.filter((user) => draft.needsMapping(user.id)),
      mapped: selected.filter((user) => !draft.needsMapping(user.id)),
    };
  }

  protected showMapped(users: Choice[]) {
    this.dialogs.open(JellyfinMappingsDialog, {
      data: { draft: this.selection(), users },
      width: '560px',
      maxWidth: '95vw',
      autoFocus: 'first-heading',
    });
  }
}
