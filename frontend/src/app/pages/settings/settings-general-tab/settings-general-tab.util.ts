import { DateDisplayFormat, TimeDisplayFormat } from '../../../interfaces/general/date-time-format';
import { SizeUnitSystem } from '../../../interfaces/general/size-unit-system';
import { FormControl, ValidationErrors } from '@angular/forms';
import { AppLanguage } from '../../../interfaces/general/app-language';
import { AppAccentColor } from '../../../interfaces/general/app-accent-color';
import { AppTheme } from '../../../interfaces/general/app-theme';

type GeneralFieldValue = AppLanguage | AppAccentColor | AppTheme | SizeUnitSystem | DateDisplayFormat | TimeDisplayFormat;

export const GENERAL_FIELDS = ['language', 'theme', 'accentColor', 'sizeUnitSystem', 'dateFormat', 'timeFormat'] as const;
export type GeneralField = (typeof GENERAL_FIELDS)[number];

export function resolveGeneralFieldFromPath(fieldPath: string): GeneralField | null {
  return GENERAL_FIELDS.find((field) => fieldPath === field || fieldPath.endsWith('.' + field)) ?? null;
}

export function setGeneralFieldValidationError(control: FormControl<GeneralFieldValue>, message: string): void {
  const currentErrors: ValidationErrors = control.errors ?? {};
  control.setErrors({
    ...currentErrors,
    server: [message],
  });
}

export function clearGeneralFieldValidationError(control: FormControl<GeneralFieldValue>): void {
  const errors: ValidationErrors | null = control.errors;
  if (!errors?.['server']) {
    return;
  }

  const nextErrors: ValidationErrors = { ...errors };
  delete nextErrors['server'];
  control.setErrors(Object.keys(nextErrors).length > 0 ? nextErrors : null);
}

export function clearGeneralFieldValidationErrors(controls: Record<GeneralField, FormControl<GeneralFieldValue>>): void {
  for (const field of GENERAL_FIELDS) clearGeneralFieldValidationError(controls[field]);
}

export function applyGeneralValidationProblemErrors(
  controls: Record<GeneralField, FormControl<GeneralFieldValue>>,
  fieldErrors: Record<string, string[]>,
  submitted: Record<GeneralField, GeneralFieldValue>,
): Array<{ field: GeneralField; message: string }> {
  const appliedErrors: Array<{ field: GeneralField; message: string }> = [];

  for (const [fieldPath, messages] of Object.entries(fieldErrors)) {
    const field: GeneralField | null = resolveGeneralFieldFromPath(fieldPath);
    if (!field || controls[field].value !== submitted[field]) {
      continue;
    }

    const message: string | undefined = messages.find((value) => value.trim().length > 0);
    if (!message) {
      continue;
    }

    setGeneralFieldValidationError(controls[field], message);
    appliedErrors.push({ field, message });
  }

  return appliedErrors;
}
