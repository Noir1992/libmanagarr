import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { MatSelectModule } from '@angular/material/select';
import { AppI18nService } from '../../../../../services/app-i18n.service';
import { Choice } from '../jellyfin-connections.service';
import { JellyfinDraft } from '../jellyfin-draft';

@Component({
  selector: 'app-jellyfin-account-field',
  imports: [MatSelectModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './jellyfin-account-field.html',
})
export class JellyfinAccountField {
  readonly selection = input.required<JellyfinDraft>();
  readonly user = input.required<Choice>();
  readonly locked = input(false);
  protected readonly i18n = inject(AppI18nService);
}
