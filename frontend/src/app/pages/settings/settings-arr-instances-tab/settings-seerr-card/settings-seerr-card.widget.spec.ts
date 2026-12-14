import { signal, WritableSignal } from '@angular/core';
import type { Mock, MockInstance } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { of, Subject } from 'rxjs';
import { SeerrWebhookApiService } from '../../../../services/seerr-webhook-api.service';
import { ARR_APPLICATION_KINDS } from '../../../../interfaces/general/arr-application-kind';
import { SeerrInstanceFormGroup } from '../../../../interfaces/settings/seerr-instance-form-group';
import { SeerrInstanceSettings } from '../../../../interfaces/settings/seerr-instance-settings';
import { AppI18nService } from '../../../../services/app-i18n.service';
import { AppSettingsService, ValidationProblemError } from '../../../../services/app-settings.service';
import { SettingsSeerrCardWidget } from './settings-seerr-card.widget';

describe('SettingsSeerrCardWidget', () => {
  let fixture: ComponentFixture<SettingsSeerrCardWidget>;
  let seerrInstanceSignal: WritableSignal<SeerrInstanceSettings | null>;
  let testConnectionSpy: Mock<AppSettingsService['testConnection']>;
  let saveSeerrInstanceSpy: Mock<AppSettingsService['saveSeerrInstance']>;
  let appSettingsServiceStub: Pick<AppSettingsService, 'testConnection' | 'saveSeerrInstance' | 'seerrInstance'>;
  let webhookGet: Mock<SeerrWebhookApiService['get']>;
  const dialog = { open: vi.fn() };

  const configuredInstance: SeerrInstanceSettings = {
    id: 'seerr-1',
    baseUrl: 'http://localhost:5055',
    apiKey: 'secret',
  };

  function createFormGroup(instance?: SeerrInstanceSettings): SeerrInstanceFormGroup {
    return new FormGroup({
      clientKey: new FormControl('seerr', { nonNullable: true }),
      id: new FormControl(instance?.id ?? '', { nonNullable: true }),
      baseUrl: new FormControl(instance?.baseUrl ?? '', { nonNullable: true, validators: [Validators.required] }),
      apiKey: new FormControl(instance?.apiKey ?? '', { nonNullable: true, validators: [Validators.required] }),
      testSucceeded: new FormControl(instance !== undefined, { nonNullable: true }),
      testMessage: new FormControl('', { nonNullable: true }),
      lastTestedFingerprint: new FormControl('', { nonNullable: true }),
    });
  }

  beforeEach(async () => {
    webhookGet = vi
      .fn<SeerrWebhookApiService['get']>()
      .mockResolvedValue({ configured: false, foreignConfiguration: false, callbackUrl: null, reachable: true });
    dialog.open.mockReset();
    dialog.open.mockReturnValue({ afterClosed: () => of(false) });
    seerrInstanceSignal = signal<SeerrInstanceSettings | null>(null);
    testConnectionSpy = vi.fn().mockResolvedValue({ message: '', testedAt: null, isSuccess: true });
    saveSeerrInstanceSpy = vi.fn<AppSettingsService['saveSeerrInstance']>().mockImplementation(async (instance: SeerrInstanceSettings) => {
      seerrInstanceSignal.set({ ...instance });
    });
    appSettingsServiceStub = {
      testConnection: testConnectionSpy,
      saveSeerrInstance: saveSeerrInstanceSpy,
      seerrInstance: seerrInstanceSignal,
    };

    await TestBed.configureTestingModule({
      imports: [ReactiveFormsModule, SettingsSeerrCardWidget],
      providers: [
        { provide: SeerrWebhookApiService, useValue: { get: webhookGet } },
        { provide: MatDialog, useValue: dialog },
        { provide: AppSettingsService, useValue: appSettingsServiceStub },
        {
          provide: AppI18nService,
          useValue: {
            t: (key: string): string =>
              ({
                'settings.instanceName': 'Name',
                'settings.instanceUrl': 'URL',
                'settings.instanceUrl.info': 'URL info',
                'settings.instanceApiKey': 'API key',
                'settings.instanceApiKey.info': 'API key info',
                'settings.testConnection': 'Test connection',
                'settings.push.setup': 'Set up webhook',
                'settings.push.configured': 'Edit webhook',
                'settings.push.check': 'Edit webhook',
                'settings.remove': 'Remove',
                'settings.saveError': 'Save error',
                'settings.connectionChanged': 'Connection changed',
                'settings.instanceNameRequired': 'Name required',
                'settings.instanceApiKeyRequired': 'API key required',
                'settings.tasks.validation.required': 'Required',
                'common.tableLoadError': 'Load error',
                'common.info': 'info',
              })[key] ?? key,
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SettingsSeerrCardWidget);
    fixture.componentRef.setInput('instanceGroup', createFormGroup());
    fixture.componentRef.setInput('isConfigured', false);
    fixture.componentRef.setInput('isDeletingState', false);
    fixture.detectChanges();
  });

  it('renders the two connection fields without a name field and without a remove button while unconfigured', () => {
    const compiled: HTMLElement = fixture.nativeElement as HTMLElement;

    expect(compiled.querySelector('input[formControlName="name"]')).toBeNull();
    expect(compiled.querySelector('input[formControlName="baseUrl"]')).not.toBeNull();
    expect(compiled.querySelector('input[formControlName="apiKey"]')).not.toBeNull();
    expect(compiled.querySelector('.danger-button')).toBeNull();
  });

  const webhookButton = (): HTMLButtonElement =>
    [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('.instance-actions button')].find((button) =>
      button.textContent?.includes('webhook'),
    )!;

  it('uses the ARR button design and offers setup for an unconfigured webhook', async () => {
    fixture.componentRef.setInput('instanceGroup', createFormGroup(configuredInstance));
    fixture.componentRef.setInput('isConfigured', true);
    await fixture.whenStable();
    expect(webhookButton().classList.contains('secondary-button')).toBe(true);
    expect(webhookButton().querySelector('.button-content')).not.toBeNull();
    expect(webhookButton().textContent?.trim()).toBe('Set up webhook');
    expect(webhookButton().disabled).toBe(false);
    expect(webhookGet).toHaveBeenCalledTimes(1);
  });

  it('offers editing for a configured webhook and refreshes its status after closing the dialog', async () => {
    const configured = { configured: true, foreignConfiguration: false, callbackUrl: 'http://app/api/seerr/events', reachable: true };
    webhookGet.mockResolvedValue(configured);
    fixture.componentRef.setInput('instanceGroup', createFormGroup(configuredInstance));
    fixture.componentRef.setInput('isConfigured', true);
    await fixture.whenStable();
    expect(webhookButton().textContent?.trim()).toBe('Edit webhook');
    dialog.open.mockImplementation(() => {
      webhookGet.mockResolvedValue({ ...configured, configured: false, callbackUrl: null, hasWebhook: false });
      return { afterClosed: () => of(true) };
    });
    webhookButton().click();
    await fixture.whenStable();
    expect(dialog.open).toHaveBeenCalledTimes(1);
    expect(webhookGet).toHaveBeenCalledTimes(2);
    expect(fixture.componentInstance['webhookStatus']()?.configured).toBe(false);
    expect(webhookButton().textContent?.trim()).toBe('Set up webhook');
  });

  it('shows loading feedback while checking the webhook and keeps unknown states editable', async () => {
    let reject!: (error: Error) => void;
    webhookGet.mockReturnValue(
      new Promise((_resolve, rejectRead) => {
        reject = rejectRead;
      }),
    );
    fixture.componentRef.setInput('isConfigured', true);
    await fixture.whenStable();
    expect(webhookButton().disabled).toBe(true);
    expect(webhookButton().querySelector('.spinning')).not.toBeNull();
    reject(new Error('unreachable'));
    await expect.poll(() => webhookButton().disabled).toBe(false);
    await fixture.whenStable();
    expect(webhookButton().querySelector('.button-content > span')?.textContent).toBe('Set up webhook');
    expect(webhookButton().disabled).toBe(false);
  });

  it('shows the remove button when configured and emits removeInstance on click', () => {
    fixture.componentRef.setInput('isConfigured', true);
    fixture.detectChanges();
    const removeSpy: MockInstance = vi.spyOn(fixture.componentInstance.removeInstance, 'emit');

    (fixture.nativeElement.querySelector('.danger-button') as HTMLButtonElement).click();

    expect(removeSpy).toHaveBeenCalled();
  });

  it('keeps the card idle throughout an open dialog and does not reload on cancel', async () => {
    const closed = new Subject<boolean>();
    dialog.open.mockReturnValue({ afterClosed: () => closed });
    fixture.componentRef.setInput('instanceGroup', createFormGroup(configuredInstance));
    fixture.componentRef.setInput('isConfigured', true);
    await fixture.whenStable();
    webhookButton().click();
    await fixture.whenStable();
    expect(dialog.open).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ width: '480px', panelClass: 'libmanagarr-dialog-panel' }),
    );
    expect(fixture.componentInstance['webhookBusy']()).toBe(false);
    expect(webhookButton().querySelector('.spinning')).toBeNull();
    expect(webhookGet).toHaveBeenCalledTimes(1);
    closed.next(false);
    closed.complete();
    await fixture.whenStable();
    expect(webhookGet).toHaveBeenCalledTimes(1);
  });

  it.each([
    { configured: false, hasWebhook: false, callbackUrl: 'http://old/api/seerr/events', reachable: true, label: 'Set up webhook' },
    { configured: false, hasWebhook: false, callbackUrl: null, reachable: false, label: 'Set up webhook' },
    { configured: false, hasWebhook: true, callbackUrl: 'http://app/api/seerr/events', reachable: true, label: 'Edit webhook' },
  ])('bases the label on a verified webhook: $label ($hasWebhook, $reachable)', async ({ label, ...status }) => {
    webhookGet.mockResolvedValue({ ...status, foreignConfiguration: false });
    fixture.componentRef.setInput('instanceGroup', createFormGroup(configuredInstance));
    fixture.componentRef.setInput('isConfigured', true);
    await fixture.whenStable();
    expect(webhookButton().textContent?.trim()).toBe(label);
  });

  it('allows the dialog to open after a failed status check so setup can be retried', async () => {
    webhookGet.mockRejectedValue(new Error('unreachable'));
    fixture.componentRef.setInput('isConfigured', true);
    await fixture.whenStable();
    webhookButton().click();
    await fixture.whenStable();
    expect(dialog.open).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ data: null }));
    expect(fixture.componentInstance['webhookBusy']()).toBe(false);
  });

  it('allows managing the webhook after connection edits are reverted', async () => {
    const group = createFormGroup(configuredInstance);
    fixture.componentRef.setInput('instanceGroup', group);
    fixture.componentRef.setInput('isConfigured', true);
    await fixture.whenStable();
    const input: HTMLInputElement = fixture.nativeElement.querySelector('input[formControlName="baseUrl"]');
    input.value = 'http://changed';
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(webhookButton().disabled).toBe(true);
    input.value = configuredInstance.baseUrl;
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(webhookButton().disabled).toBe(false);
  });

  it('saves the instance through the service after a successful connection test', async () => {
    seerrInstanceSignal.set(configuredInstance);
    const group: SeerrInstanceFormGroup = createFormGroup(configuredInstance);
    fixture.componentRef.setInput('instanceGroup', group);
    fixture.componentRef.setInput('isConfigured', true);
    fixture.detectChanges();

    await fixture.componentInstance['testConnectionAsync']();

    expect(testConnectionSpy).toHaveBeenCalledExactlyOnceWith(ARR_APPLICATION_KINDS.SEERR, {
      id: 'seerr-1',
      baseUrl: 'http://localhost:5055',
      apiKey: 'secret',
    });
    expect(saveSeerrInstanceSpy).toHaveBeenCalledExactlyOnceWith(configuredInstance);
    expect(group.controls.testSucceeded.getRawValue()).toBe(true);
    expect(group.dirty).toBe(false);
  });

  it('does not save the instance when the connection test fails', async () => {
    const group: SeerrInstanceFormGroup = createFormGroup(configuredInstance);
    fixture.componentRef.setInput('instanceGroup', group);
    fixture.componentRef.setInput('isConfigured', true);
    fixture.detectChanges();
    testConnectionSpy.mockImplementation(async (): Promise<never> => {
      throw new Error('Connection failed');
    });

    await fixture.componentInstance['testConnectionAsync']();

    expect(saveSeerrInstanceSpy).not.toHaveBeenCalled();
    expect(group.controls.testSucceeded.getRawValue()).toBe(false);
    expect(group.controls.testMessage.getRawValue()).toBe('Connection failed');
  });

  it('maps server validation problems from the connection test onto the fields', async () => {
    const group: SeerrInstanceFormGroup = createFormGroup(configuredInstance);
    fixture.componentRef.setInput('instanceGroup', group);
    fixture.componentRef.setInput('isConfigured', true);
    fixture.detectChanges();
    testConnectionSpy.mockImplementation(async (): Promise<never> => {
      throw new ValidationProblemError('invalid', { 'seerr.baseUrl': ['The baseUrl must be a valid absolute URL.'] });
    });

    await fixture.componentInstance['testConnectionAsync']();

    expect(group.controls.baseUrl.errors?.['server']).toEqual(['The baseUrl must be a valid absolute URL.']);
    expect(saveSeerrInstanceSpy).not.toHaveBeenCalled();
  });

  it('reports a changed connection without testing when required fields are empty', async () => {
    const group: SeerrInstanceFormGroup = createFormGroup();

    await fixture.componentInstance['testConnectionAsync']();

    expect(testConnectionSpy).not.toHaveBeenCalled();
    expect(group.controls.testSucceeded.getRawValue()).toBe(false);
    expect(fixture.componentInstance['connectionFeedbackState']()).toBe('error');
  });
});
