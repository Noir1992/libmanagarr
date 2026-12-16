import { AppAccentColor } from '../general/app-accent-color';
import { SizeUnitSystem } from '../general/size-unit-system';
import { AuthProtectionSettings } from './auth-protection-settings';
import { TitleSortingSettings } from './title-sorting-settings';

import { DateDisplayFormat, TimeDisplayFormat } from '../general/date-time-format';

export interface GeneralSettingsBackend {
  dateFormat?: DateDisplayFormat;
  timeFormat?: TimeDisplayFormat;
  language: 'En' | 'De' | 'Fr';
  sizeUnitSystem?: SizeUnitSystem;
  accentColor?: Capitalize<AppAccentColor>;
  theme: 'Light' | 'Dark' | 'System';
  titleSorting?: TitleSortingSettings;
  authProtection?: AuthProtectionSettings;
}
