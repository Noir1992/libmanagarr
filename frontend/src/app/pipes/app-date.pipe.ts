import { Pipe, PipeTransform, inject } from '@angular/core';
import { AppSettingsService } from '../services/app-settings.service';

@Pipe({
  name: 'appDate',
  pure: false,
})
export class AppDatePipe implements PipeTransform {
  private readonly appSettingsService: AppSettingsService = inject(AppSettingsService);

  transform(value: string | number | Date | null | undefined, format: string = 'mediumDate'): string {
    if (value == null) {
      return '-';
    }

    return this.appSettingsService.formatDate(value, format);
  }
}
