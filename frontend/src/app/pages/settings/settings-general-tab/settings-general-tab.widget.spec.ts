import { tooltipMessage } from '../../../testing/tooltip-message';
import { DateDisplayFormat, TimeDisplayFormat } from '../../../interfaces/general/date-time-format';
import { SizeUnitSystem } from '../../../interfaces/general/size-unit-system';
import { signal, WritableSignal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { TitleSortingSettingsCardWidget } from './title-sorting-settings-card/title-sorting-settings-card.widget';
import { MatDialog } from '@angular/material/dialog';
import { of } from 'rxjs';
import { AppLanguage } from '../../../interfaces/general/app-language';
import { AppAccentColor } from '../../../interfaces/general/app-accent-color';
import { AppTheme } from '../../../interfaces/general/app-theme';
import { LoggingSettings } from '../../../interfaces/settings/logging-settings';
import { AppI18nService } from '../../../services/app-i18n.service';
import { AppSettingsService, ValidationProblemError } from '../../../services/app-settings.service';
import { SettingsGeneralTabWidget } from './settings-general-tab.widget';

describe('SettingsGeneralTabWidget', () => {
  let fixture: ComponentFixture<SettingsGeneralTabWidget>;
  let storedAccent: WritableSignal<AppAccentColor>;

  const i18nStub: Pick<AppI18nService, 't' | 'tForLanguage'> = {
    t: (key: string): string =>
      ({
        'settings.general.appearance': 'Appearance',
        'settings.general.localeUnits': 'Locale & units',
        'settings.titleSorting.title': 'Title sorting',
        'settings.general.description': 'General settings',
        'settings.language': 'Language',
        'settings.general.language.info': 'Language info',
        'settings.theme': 'Theme',
        'settings.general.theme.info': 'Theme info',
        'settings.language.self': 'English',
        'theme.light': 'Light',
        'theme.dark': 'Dark',
        'theme.system': 'System',
        'settings.saveError': 'Save error',
        'settings.logs.title': 'Logs',
        'settings.logs.path': 'Log path',
        'settings.logs.path.info': 'Log path info',
        'settings.logs.retentionDays': 'Retention days',
        'settings.logs.retentionDays.info': 'Retention days info',
        'settings.logs.minimumLevel': 'Minimum level',
        'settings.logs.minimumLevel.info': 'Minimum level info',
        'settings.logs.validation.required': 'This value is required.',
        'settings.logs.validation.range': 'Enter a value within the allowed range.',
        'settings.logs.validation.invalid': 'Enter a valid value.',
        'settings.logs.saving': 'Saving',
        'common.info': 'info',
      })[key] ?? key,
    tForLanguage: (_language: AppLanguage, key: string): string =>
      ({
        'settings.language.self': 'English',
      })[key] ?? key,
    setPreviewLanguage: vi.fn(),
  } as Pick<AppI18nService, 't' | 'tForLanguage'>;

  beforeEach(async () => {
    const dateFormat = signal<DateDisplayFormat>('Auto');
    const timeFormat = signal<TimeDisplayFormat>('Auto');
    const sizeUnitSystem = signal<SizeUnitSystem>('Decimal');
    const languageSignal: WritableSignal<AppLanguage> = signal<AppLanguage>('en');
    storedAccent = signal<AppAccentColor>('blue');
    const themeSignal: WritableSignal<AppTheme> = signal<AppTheme>('system');
    const loggingSignal: WritableSignal<LoggingSettings> = signal<LoggingSettings>({
      path: './logs',
      retentionDays: 30,
      minimumLevel: 'Information',
    });
    const settingsServiceStub: Pick<
      AppSettingsService,
      | 'loadLoggingSettings'
      | 'saveGeneral'
      | 'saveLoggingSettings'
      | 'logging'
      | 'language'
      | 'accentColor'
      | 'theme'
      | 'dateFormat'
      | 'timeFormat'
      | 'sizeUnitSystem'
      | 'titleSorting'
    > = {
      accentColor: storedAccent,
      sizeUnitSystem,
      dateFormat,
      timeFormat,
      loadLoggingSettings: vi.fn().mockResolvedValue(undefined),
      saveGeneral: vi
        .fn()
        .mockImplementation(
          async (value: {
            language: AppLanguage;
            accentColor: AppAccentColor;
            theme: AppTheme;
            sizeUnitSystem: SizeUnitSystem;
            dateFormat: DateDisplayFormat;
            timeFormat: TimeDisplayFormat;
          }) => {
            languageSignal.set(value.language);
            themeSignal.set(value.theme);
            storedAccent.set(value.accentColor);
            sizeUnitSystem.set(value.sizeUnitSystem);
            dateFormat.set(value.dateFormat);
            timeFormat.set(value.timeFormat);
          },
        ),
      saveLoggingSettings: vi.fn().mockResolvedValue(undefined),
      logging: loggingSignal,
      language: languageSignal,
      theme: themeSignal,
      titleSorting: signal({ enabled: false, ignoredLeadingWords: [] }),
    };
    const dialogStub: Pick<MatDialog, 'open'> = {
      open: vi.fn().mockReturnValue({
        afterClosed: () => of(true),
      }),
    };

    await TestBed.configureTestingModule({
      imports: [SettingsGeneralTabWidget],
      providers: [
        { provide: AppI18nService, useValue: i18nStub },
        { provide: AppSettingsService, useValue: settingsServiceStub },
        { provide: MatDialog, useValue: dialogStub },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SettingsGeneralTabWidget);
    fixture.detectChanges();
  });

  it('renders the general tab labels', () => {
    const compiled: HTMLElement = fixture.nativeElement as HTMLElement;

    const cards = compiled.querySelectorAll('.card');
    expect(Array.from(cards, (card) => card.querySelector('.card-header')?.textContent?.trim())).toEqual([
      'Appearance',
      'Locale & units',
      'Title sorting',
      'Logs',
    ]);
    expect(cards[0].querySelector('#theme-select')).toBeTruthy();
    expect(cards[1].querySelector('#language-select')).toBeTruthy();
    expect(cards[1].querySelectorAll('mat-select')).toHaveLength(4);
    expect(compiled.textContent).toContain('General settings');
    expect(compiled.textContent).toContain('Language');
    expect(compiled.textContent).toContain('Theme');
  });

  it('hydrates a stored accent without scheduling a save', async () => {
    const settings = vi.mocked(TestBed.inject(AppSettingsService));
    storedAccent.set('green');
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(fixture.componentInstance['settingsForm'].controls.accentColor.value).toBe('green');
    expect(settings.saveGeneral).not.toHaveBeenCalled();
  });

  it('shows the chosen swatch immediately, then saves once after the debounce', async () => {
    const settings = vi.mocked(TestBed.inject(AppSettingsService));
    await fixture.whenStable();
    fixture.detectChanges();
    const select = fixture.nativeElement.querySelector('#accent-color-select');
    expect(select.textContent).toContain('settings.accentColor.blue');
    expect(select.querySelector('.accent-swatch').getAttribute('aria-hidden')).toBe('true');
    const control = fixture.componentInstance['settingsForm'].controls.accentColor;
    control.setValue('pink');
    control.setValue('teal');
    fixture.detectChanges();
    expect(select.textContent).toContain('settings.accentColor.teal');
    expect(settings.saveGeneral).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(settings.accentColor()).toBe('teal'));
    expect(settings.saveGeneral).toHaveBeenCalledTimes(1);
    expect(control.pristine).toBe(true);
  });

  it.each(['accentColor', 'general.accentColor'])('shows %s errors and discards edits without a late PUT', async (path) => {
    const settings = vi.mocked(TestBed.inject(AppSettingsService));
    const widget = fixture.componentInstance;
    const control = widget['settingsForm'].controls.accentColor;
    settings.saveGeneral.mockRejectedValueOnce(new ValidationProblemError('Invalid', { [path]: ['Invalid color'] }));
    control.setValue('green');
    await vi.waitFor(() => expect(widget['fieldFeedbackMessage']('accentColor')).toBe('Invalid color'));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('#accent-color-select.has-error')).toBeTruthy();
    expect(control.value).toBe('green');
    expect(widget['collectUnsavedChangeDescriptions']()).toContain('settings.accentColor');
    control.setValue('pink');
    widget['discardUnsavedChanges']();
    expect(control.value).toBe('blue');
    expect(control.pristine).toBe(true);
    expect(widget['fieldFeedbackMessage']('accentColor')).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(settings.saveGeneral).toHaveBeenCalledTimes(1);
  });

  it('serializes overlapping saves and protects a more recent edit during debounce', async () => {
    const settings = vi.mocked(TestBed.inject(AppSettingsService));
    const widget = fixture.componentInstance;
    const { accentColor, theme } = widget['settingsForm'].controls;
    const save = settings.saveGeneral.getMockImplementation()!;
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    settings.saveGeneral.mockImplementationOnce(async (value) => {
      await pending;
      await save(value);
    });
    accentColor.setValue('teal');
    await vi.waitFor(() => expect(settings.saveGeneral).toHaveBeenCalledTimes(1));
    expect(widget.canDeactivate()).toBe(false);
    accentColor.setValue('pink');
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(settings.saveGeneral).toHaveBeenCalledTimes(1);
    theme.setValue('dark');
    finish();
    await vi.waitFor(() => expect(settings.accentColor()).toBe('teal'));
    fixture.detectChanges();
    expect(accentColor.value).toBe('pink');
    expect(accentColor.dirty).toBe(true);
    expect(theme.value).toBe('dark');
    await vi.waitFor(() => expect(settings.accentColor()).toBe('pink'));
    expect(settings.saveGeneral).toHaveBeenCalledTimes(2);
    expect(settings.saveGeneral).toHaveBeenLastCalledWith(expect.objectContaining({ accentColor: 'pink', theme: 'dark' }));
    expect(widget['settingsForm'].pristine).toBe(true);
    expect(settings.theme()).toBe('dark');
  });

  it('autosaves general changes through the backend service', async () => {
    const settingsService = vi.mocked(TestBed.inject(AppSettingsService));

    fixture.componentInstance['settingsForm'].controls.language.setValue('de');
    await new Promise((resolve) => setTimeout(resolve, 350));

    expect(settingsService.saveGeneral).toHaveBeenCalledTimes(1);
    expect(fixture.componentInstance['generalFieldFeedbackState']().language).toBe('success');
  });

  it('autosaves the unit selection and restores it when changes are discarded', async () => {
    await fixture.whenStable();
    fixture.detectChanges();
    const settings = vi.mocked(TestBed.inject(AppSettingsService));
    expect(fixture.nativeElement.querySelector('#size-unit-select').textContent).toContain('settings.sizeUnits.decimal');
    fixture.componentInstance['settingsForm'].controls.sizeUnitSystem.setValue('Binary');
    await vi.waitFor(() =>
      expect(settings.saveGeneral).toHaveBeenCalledWith({
        language: 'en',
        theme: 'system',
        accentColor: 'blue',
        sizeUnitSystem: 'Binary',
        dateFormat: 'Auto',
        timeFormat: 'Auto',
      }),
    );
    expect(settings.sizeUnitSystem()).toBe('Binary');
    fixture.componentInstance['settingsForm'].controls.sizeUnitSystem.setValue('Decimal');
    fixture.componentInstance['settingsForm'].controls.sizeUnitSystem.markAsDirty();
    fixture.componentInstance['discardUnsavedChanges']();
    expect(fixture.componentInstance['settingsForm'].controls.sizeUnitSystem.value).toBe('Binary');
  });

  it('autosaves both display formats and reports validation errors', async () => {
    const settings = vi.mocked(TestBed.inject(AppSettingsService));
    const controls = fixture.componentInstance['settingsForm'].controls;
    controls.dateFormat.setValue('YearMonthDay');
    await vi.waitFor(() => expect(settings.dateFormat()).toBe('YearMonthDay'));
    await fixture.whenStable();
    controls.timeFormat.markAsDirty();
    controls.timeFormat.setValue('Hour24');
    await vi.waitFor(() => expect(settings.timeFormat()).toBe('Hour24'));
    expect(settings.saveGeneral).toHaveBeenLastCalledWith(expect.objectContaining({ dateFormat: 'YearMonthDay', timeFormat: 'Hour24' }));
    settings.saveGeneral.mockRejectedValue(new ValidationProblemError('Invalid', { dateFormat: ['Invalid date format'] }));
    controls.dateFormat.setValue('DayMonthYear');
    await vi.waitFor(() => expect(fixture.componentInstance['fieldFeedbackMessage']('dateFormat')).toBe('Invalid date format'));
  });

  it('shows a server validation error below the language select', async () => {
    const settingsService = vi.mocked(TestBed.inject(AppSettingsService));
    settingsService.saveGeneral.mockRejectedValue(
      new ValidationProblemError('Validation failed', {
        'settings.language': ['Language is already used.'],
      }),
    );

    fixture.componentInstance['settingsForm'].controls.language.setValue('de');
    await new Promise((resolve) => setTimeout(resolve, 350));
    await fixture.whenStable();
    fixture.detectChanges();

    const compiled: HTMLElement = fixture.nativeElement as HTMLElement;

    expect(fixture.componentInstance['fieldFeedbackMessage']('language')).toBe('Language is already used.');
    expect(tooltipMessage(compiled.querySelector('#language-select.has-error'))).toBe('Language is already used.');
    expect(compiled.querySelector('.field-error')).toBeTruthy();
    expect(compiled.textContent).toContain('Language is already used.');
  });

  it('discards pending general changes when navigation is confirmed', () => {
    const confirmTarget: typeof globalThis & {
      confirm: (message?: string) => boolean;
    } = globalThis as typeof globalThis & {
      confirm: (message?: string) => boolean;
    };
    vi.spyOn(confirmTarget, 'confirm').mockReturnValue(true);

    fixture.componentInstance['settingsForm'].controls.language.setValue('de');
    fixture.componentInstance['settingsForm'].controls.language.markAsDirty();

    expect(fixture.componentInstance.canDeactivate()).toBe(true);
    expect(fixture.componentInstance['settingsForm'].controls.language.getRawValue()).toBe('en');
    expect(fixture.componentInstance['settingsForm'].dirty).toBe(false);
  });

  it('protects and discards unsaved title rules on navigation', () => {
    const card = fixture.debugElement.query(By.directive(TitleSortingSettingsCardWidget))
      .componentInstance as TitleSortingSettingsCardWidget;
    card['form'].controls.ignoredLeadingWords.setValue('A');
    card['form'].controls.ignoredLeadingWords.markAsDirty();
    const confirm = vi.spyOn(globalThis, 'confirm').mockReturnValue(false);
    expect(fixture.componentInstance.canDeactivate()).toBe(false);
    expect(confirm.mock.lastCall![0]).toContain('Title sorting');
    expect(card['form'].controls.ignoredLeadingWords.value).toBe('A');
    confirm.mockReturnValue(true);
    expect(fixture.componentInstance.canDeactivate()).toBe(true);
    expect(card['form'].controls.ignoredLeadingWords.value).toBe('');
    expect(card.hasUnsavedChanges()).toBe(false);
  });

  it('blocks navigation while title rules are saving without prompting', () => {
    const card = fixture.debugElement.query(By.directive(TitleSortingSettingsCardWidget))
      .componentInstance as TitleSortingSettingsCardWidget;
    card['saving'].set(true);
    const confirm = vi.spyOn(globalThis, 'confirm');
    expect(fixture.componentInstance.canDeactivate()).toBe(false);
    expect(confirm).not.toHaveBeenCalled();
    card['saving'].set(false);
    expect(fixture.componentInstance.canDeactivate()).toBe(true);
  });
});
