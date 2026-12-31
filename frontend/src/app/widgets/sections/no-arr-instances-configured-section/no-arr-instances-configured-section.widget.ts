import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { AppI18nService } from '../../../services/app-i18n.service';
import { TranslationKey } from '../../../services/i18n/_i18n-key';

@Component({
  selector: 'app-no-arr-instances-configured-section',
  imports: [MatIcon, RouterLink],
  templateUrl: './no-arr-instances-configured-section.widget.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './no-arr-instances-configured-section.widget.scss',
})
export class NoArrInstancesConfiguredSectionWidget {
  protected readonly i18n = inject(AppI18nService);
  readonly messageKey = input<TranslationKey>('common.noArrInstances');
  readonly actionKey = input<TranslationKey>('common.goToArrInstanceSettings');
  readonly settingsTab = input('connections');
}
