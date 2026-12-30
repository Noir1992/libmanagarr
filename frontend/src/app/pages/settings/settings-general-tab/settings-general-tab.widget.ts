import { MatTooltip } from '@angular/material/tooltip';
import { DateDisplayFormat, TimeDisplayFormat } from '../../../interfaces/general/date-time-format';
import { SizeUnitSystem } from '../../../interfaces/general/size-unit-system';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  OnDestroy,
  OnInit,
  Signal,
  signal,
  ViewChild,
  WritableSignal,
} from '@angular/core';
import { FormControl, FormGroup, NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatSelectModule } from '@angular/material/select';
import { concatMap, debounceTime, map, merge, Observable, Subscription } from 'rxjs';
import { AppLanguage } from '../../../interfaces/general/app-language';
import { APP_ACCENT_COLORS, AppAccentColor } from '../../../interfaces/general/app-accent-color';
import { AppTheme } from '../../../interfaces/general/app-theme';
import { FeedbackState } from '../../../interfaces/general/feedback-state';
import { AppSettingsService, ValidationProblemError } from '../../../services/app-settings.service';
import { FeedbackIconWidget } from '../../../widgets/feedback-icon/feedback-icon.widget';
import { InfoIconWidget } from '../../../widgets/info-icon/info-icon.widget';
import { SettingsUnsavedChangesBase } from '../settings-unsaved-changes.base';
import { LoggingSettingsCardWidget } from './logging-settings-card/logging-settings-card.widget';
import { TitleSortingSettingsCardWidget } from './title-sorting-settings-card/title-sorting-settings-card.widget';
import {
  applyGeneralValidationProblemErrors,
  clearGeneralFieldValidationError,
  clearGeneralFieldValidationErrors,
  GENERAL_FIELDS,
  type GeneralField,
} from './settings-general-tab.util';

type GeneralSettingsFormGroup = FormGroup<{
  dateFormat: FormControl<DateDisplayFormat>;
  timeFormat: FormControl<TimeDisplayFormat>;
  language: FormControl<AppLanguage>;
  accentColor: FormControl<AppAccentColor>;
  theme: FormControl<AppTheme>;
  sizeUnitSystem: FormControl<SizeUnitSystem>;
}>;

function initialFieldState<T>(value: T): Record<GeneralField, T> {
  return { language: value, theme: value, accentColor: value, sizeUnitSystem: value, dateFormat: value, timeFormat: value };
}

@Component({
  selector: 'app-settings-general-tab-widget',
  imports: [
    MatTooltip,
    ReactiveFormsModule,
    MatSelectModule,
    FeedbackIconWidget,
    InfoIconWidget,
    LoggingSettingsCardWidget,
    TitleSortingSettingsCardWidget,
  ],
  templateUrl: './settings-general-tab.widget.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './settings-general-tab.widget.scss',
})
export class SettingsGeneralTabWidget extends SettingsUnsavedChangesBase implements OnInit, OnDestroy {
  private readonly appSettingsService: AppSettingsService = inject(AppSettingsService);
  private readonly formBuilder: NonNullableFormBuilder = inject(NonNullableFormBuilder);
  private readonly subscriptions: Subscription = new Subscription();
  private readonly feedbackTimeouts: Partial<Record<GeneralField, ReturnType<typeof setTimeout>>> = {};
  private editVersion = 0;
  @ViewChild(LoggingSettingsCardWidget)
  private readonly loggingSettingsCardWidget?: LoggingSettingsCardWidget;
  @ViewChild(TitleSortingSettingsCardWidget)
  private readonly titleSortingSettingsCardWidget?: TitleSortingSettingsCardWidget;

  readonly generalDescription: Signal<string> = computed((): string => this.i18n.t('settings.general.description'));
  readonly appearanceHeading = computed(() => this.i18n.t('settings.general.appearance'));
  readonly localeUnitsHeading = computed(() => this.i18n.t('settings.general.localeUnits'));
  readonly languageHeading: Signal<string> = computed((): string => this.i18n.t('settings.language'));
  readonly languageInfoMessage: Signal<string> = computed((): string => this.i18n.t('settings.general.language.info'));
  readonly accentColorHeading = computed(() => this.i18n.t('settings.accentColor'));
  readonly accentColorInfoMessage = computed(() => this.i18n.t('settings.general.accentColor.info'));
  readonly accentColorOptions = APP_ACCENT_COLORS;
  protected accentColorLabel(color: AppAccentColor): string {
    return this.i18n.t(`settings.accentColor.${color}`);
  }
  readonly themeHeading: Signal<string> = computed((): string => this.i18n.t('settings.theme'));
  readonly themeInfoMessage: Signal<string> = computed((): string => this.i18n.t('settings.general.theme.info'));
  protected readonly saveErrorLabel: Signal<string> = computed((): string => this.i18n.t('settings.saveError'));
  readonly languageOptions: readonly AppLanguage[] = ['en', 'de', 'fr'];
  readonly sizeUnitOptions: readonly SizeUnitSystem[] = ['Decimal', 'Binary'];
  readonly sizeUnitHeading = computed(() => this.i18n.t('settings.sizeUnits'));
  readonly sizeUnitInfo = computed(() => this.i18n.t('settings.sizeUnits.info'));
  protected sizeUnitLabel(value: SizeUnitSystem): string {
    return this.i18n.t(value === 'Binary' ? 'settings.sizeUnits.binary' : 'settings.sizeUnits.decimal');
  }
  readonly dateTimeFormatFields = ['dateFormat', 'timeFormat'] as const;
  readonly dateFormatOptions: readonly DateDisplayFormat[] = ['Auto', 'DayMonthYear', 'MonthDayYear', 'YearMonthDay'];
  readonly timeFormatOptions: readonly TimeDisplayFormat[] = ['Auto', 'Hour12', 'Hour24'];
  readonly dateFormatHeading = computed(() => this.i18n.t('settings.dateFormat'));
  readonly timeFormatHeading = computed(() => this.i18n.t('settings.timeFormat'));
  protected formatLabel(value: DateDisplayFormat | TimeDisplayFormat): string {
    switch (value) {
      case 'DayMonthYear':
        return 'DD.MM.YYYY';
      case 'MonthDayYear':
        return 'MM/DD/YYYY';
      case 'YearMonthDay':
        return 'YYYY-MM-DD';
      case 'Hour12':
        return this.i18n.t('settings.timeFormat.hour12');
      case 'Hour24':
        return this.i18n.t('settings.timeFormat.hour24');
      default:
        return this.i18n.t('settings.format.auto');
    }
  }
  readonly themeOptions: readonly AppTheme[] = ['light', 'dark', 'system'];

  protected readonly generalFieldSavingState: WritableSignal<Record<GeneralField, boolean>> = signal(initialFieldState(false));
  protected readonly generalFieldFeedbackState: WritableSignal<Record<GeneralField, FeedbackState>> = signal(initialFieldState(null));
  protected readonly generalFieldErrorState: WritableSignal<Record<GeneralField, string | null>> = signal(initialFieldState(null));
  protected readonly settingsForm: GeneralSettingsFormGroup = this.formBuilder.group({
    dateFormat: this.formBuilder.control<DateDisplayFormat>('Auto'),
    timeFormat: this.formBuilder.control<TimeDisplayFormat>('Auto'),
    language: this.formBuilder.control<AppLanguage>('en'),
    accentColor: this.formBuilder.control<AppAccentColor>('blue'),
    theme: this.formBuilder.control<AppTheme>('system'),
    sizeUnitSystem: this.formBuilder.control<SizeUnitSystem>('Decimal'),
  });
  private readonly settingsSyncEffect = effect(() => {
    const settings = this.confirmedSettings();
    if (this.settingsForm.pristine) this.hydrateForm(settings);
  });

  ngOnInit(): void {
    void this.initializeLoggingSettingsAsync();
    // Every PUT contains the whole form. Debounce edits together and skip queued
    // versions superseded by a newer edit or by discarding pending changes.
    const edits = GENERAL_FIELDS.map((field) => {
      const control = this.settingsForm.controls[field];
      const changes: Observable<unknown> = control.valueChanges;
      return changes.pipe(
        map(() => {
          control.markAsDirty();
          clearGeneralFieldValidationError(control);
          this.setGeneralFieldFeedback(field, null, null);
          return ++this.editVersion;
        }),
      );
    });
    this.subscriptions.add(
      merge(...edits)
        .pipe(
          debounceTime(300),
          concatMap((version) => this.saveGeneralSettingsAsync(version)),
        )
        .subscribe(),
    );
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
    for (const timeout of Object.values(this.feedbackTimeouts)) {
      if (timeout) {
        clearTimeout(timeout);
      }
    }
  }

  protected languageLabel(language: AppLanguage): string {
    return this.i18n.tForLanguage(language, 'settings.language.self');
  }

  protected themeLabel(theme: AppTheme): string {
    switch (theme) {
      case 'light':
        return this.i18n.t('theme.light');
      case 'dark':
        return this.i18n.t('theme.dark');
      default:
        return this.i18n.t('theme.system');
    }
  }

  protected fieldFeedback(field: GeneralField): FeedbackState {
    return this.generalFieldFeedbackState()[field];
  }

  protected fieldFeedbackMessage(field: GeneralField): string | null {
    return this.generalFieldErrorState()[field] ?? this.settingsForm.controls[field].errors?.['server']?.[0] ?? null;
  }

  private async saveGeneralSettingsAsync(version: number): Promise<void> {
    if (version !== this.editVersion || this.settingsForm.pristine || this.settingsForm.invalid) return;

    const { controls } = this.settingsForm;
    const submitted = this.settingsForm.getRawValue();
    const fields = GENERAL_FIELDS.filter((field) => controls[field].dirty);
    for (const field of fields) {
      this.generalFieldSavingState.update((current) => ({ ...current, [field]: true }));
    }

    try {
      await this.appSettingsService.saveGeneral(submitted);
      for (const field of fields) {
        if (controls[field].value !== submitted[field]) continue;
        controls[field].markAsPristine();
        this.triggerGeneralFieldSuccessFeedback(field);
      }
    } catch (error) {
      if (error instanceof ValidationProblemError) {
        for (const { field, message } of applyGeneralValidationProblemErrors(controls, error.fieldErrors, submitted)) {
          this.setGeneralFieldFeedback(field, 'error', message);
        }
        return;
      }

      const message = error instanceof Error && error.message.trim() ? error.message.trim() : this.saveErrorLabel();
      for (const field of fields) {
        if (controls[field].value === submitted[field]) this.setGeneralFieldFeedback(field, 'error', message);
      }
    } finally {
      for (const field of fields) {
        this.generalFieldSavingState.update((current) => ({ ...current, [field]: false }));
      }
    }
  }

  private triggerGeneralFieldSuccessFeedback(field: GeneralField): void {
    this.setGeneralFieldFeedback(field, 'success', null);
    this.scheduleFieldFeedbackClear(field);
  }

  private async initializeLoggingSettingsAsync(): Promise<void> {
    try {
      await this.appSettingsService.loadLoggingSettings();
    } catch {
      // Keep the existing/default logging state until the next successful load.
    }
  }

  private setGeneralFieldFeedback(field: GeneralField, feedback: FeedbackState, message: string | null): void {
    const timeout: ReturnType<typeof setTimeout> | undefined = this.feedbackTimeouts[field];
    if (timeout) {
      clearTimeout(timeout);
      delete this.feedbackTimeouts[field];
    }

    this.generalFieldFeedbackState.update((current) => ({ ...current, [field]: feedback }));
    this.generalFieldErrorState.update((current) => ({ ...current, [field]: message }));
  }

  private scheduleFieldFeedbackClear(field: GeneralField): void {
    this.feedbackTimeouts[field] = setTimeout(() => {
      this.setGeneralFieldFeedback(field, null, null);
    }, 3000);
  }

  protected override isBusy(): boolean {
    return (
      Object.values(this.generalFieldSavingState()).some(Boolean) ||
      this.loggingSettingsCardWidget?.isBusy() === true ||
      this.titleSortingSettingsCardWidget?.isBusy() === true
    );
  }

  protected override hasUnsavedChanges(): boolean {
    return (
      this.settingsForm.dirty ||
      this.loggingSettingsCardWidget?.hasUnsavedChanges() === true ||
      this.titleSortingSettingsCardWidget?.hasUnsavedChanges() === true
    );
  }

  protected override discardUnsavedChanges(): void {
    this.editVersion++;
    this.hydrateForm(this.confirmedSettings());
    this.loggingSettingsCardWidget?.discardUnsavedChanges();
    this.titleSortingSettingsCardWidget?.discardUnsavedChanges();
    this.generalFieldSavingState.set(initialFieldState(false));
    this.generalFieldFeedbackState.set(initialFieldState(null));
    this.generalFieldErrorState.set(initialFieldState(null));
  }

  protected override collectUnsavedChangeDescriptions(): string[] {
    const changedFields: string[] = [];
    if (this.settingsForm.controls.dateFormat.dirty) changedFields.push(this.dateFormatHeading());
    if (this.settingsForm.controls.timeFormat.dirty) changedFields.push(this.timeFormatHeading());

    if (this.settingsForm.controls.language.dirty) {
      changedFields.push(this.i18n.t('settings.language'));
    }

    if (this.settingsForm.controls.theme.dirty) {
      changedFields.push(this.i18n.t('settings.theme'));
    }

    if (this.settingsForm.controls.accentColor.dirty) changedFields.push(this.accentColorHeading());

    if (this.settingsForm.controls.sizeUnitSystem.dirty) {
      changedFields.push(this.i18n.t('settings.sizeUnits'));
    }

    changedFields.push(
      ...(this.loggingSettingsCardWidget?.collectUnsavedChangeDescriptions() ?? []),
      ...(this.titleSortingSettingsCardWidget?.collectUnsavedChangeDescriptions() ?? []),
    );

    return changedFields;
  }

  private confirmedSettings() {
    return {
      dateFormat: this.appSettingsService.dateFormat(),
      timeFormat: this.appSettingsService.timeFormat(),
      language: this.appSettingsService.language(),
      theme: this.appSettingsService.theme(),
      accentColor: this.appSettingsService.accentColor(),
      sizeUnitSystem: this.appSettingsService.sizeUnitSystem(),
    };
  }

  private hydrateForm(settings: ReturnType<GeneralSettingsFormGroup['getRawValue']>): void {
    this.settingsForm.setValue(settings, { emitEvent: false });
    this.settingsForm.markAsPristine();
    clearGeneralFieldValidationErrors(this.settingsForm.controls);
  }
}
