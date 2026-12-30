import { signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { AppI18nService } from '../../../../services/app-i18n.service';
import { AppSettingsService, ValidationProblemError } from '../../../../services/app-settings.service';
import { ArrWebhookApiService, DuplicateWebhookError } from '../../../../services/arr-webhook-api.service';
import { SeerrWebhookApiService } from '../../../../services/seerr-webhook-api.service';
import { ConnectionDialog, ConnectionDialogData } from './connection-dialog';

describe('ConnectionDialog', () => {
  const existing = { id: 'abc', name: 'Movies', baseUrl: 'https://movies' };
  const enabled = {
    configured: true,
    reachable: true,
    foreignConfiguration: false,
    callbackUrl: 'https://example.org/base/api/seerr/events',
  };
  const settings = { testConnection: vi.fn(), saveRadarrInstance: vi.fn(), saveSonarrInstance: vi.fn(), saveSeerrInstance: vi.fn() };
  const arr = { get: vi.fn(), configure: vi.fn(), remove: vi.fn() };
  const seerr = { configure: vi.fn(), remove: vi.fn() };
  const ref = { close: vi.fn() };
  let fixture: ComponentFixture<ConnectionDialog>;
  let dialog: ConnectionDialog;
  let root: HTMLElement;
  function open(data: Partial<ConnectionDialogData> = {}) {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        { provide: MAT_DIALOG_DATA, useValue: { kind: 'Radarr', index: 0, instance: existing, webhookEnabled: false, ...data } },
        { provide: MatDialogRef, useValue: ref },
        { provide: AppSettingsService, useValue: settings },
        { provide: ArrWebhookApiService, useValue: arr },
        { provide: SeerrWebhookApiService, useValue: seerr },
      ],
    });
    fixture = TestBed.createComponent(ConnectionDialog);
    dialog = fixture.componentInstance;
    root = fixture.nativeElement;
    fixture.detectChanges();
  }

  beforeEach(() => {
    vi.resetAllMocks();
    arr.configure.mockResolvedValue(enabled);
    seerr.configure.mockResolvedValue(enabled);
  });

  it.each(['Radarr', 'Sonarr', 'Seerr'] as const)('shows the %s logo and title when adding an instance', (kind) => {
    open({ kind, instance: undefined });
    expect(root.querySelector('h2')?.textContent?.trim()).toBe('Add ' + kind + ' instance');
    expect(root.querySelector('h2 img')?.getAttribute('src')).toBe('/icons/logo_' + kind.toLowerCase() + '.svg');
  });

  it.each([
    ['de', 'Radarr-Instanz hinzufügen', 'Speichern'],
    ['fr', 'Ajouter une instance Radarr', 'Enregistrer'],
    ['en', 'Add Radarr instance', 'Save'],
  ] as const)('resolves connection and webhook labels in %s', (language, title, save) => {
    open({ instance: undefined });
    const i18n = TestBed.inject(AppI18nService);
    i18n.setLanguage(language);
    fixture.detectChanges();
    expect(root.querySelector('h2')?.textContent?.trim()).toBe(title);
    expect(i18n.t('settings.push.confirm')).toBe(save);
  });

  it('locks sync, removal and saving when another tab starts a sync', async () => {
    const sync = vi.fn();
    const remove = vi.fn();
    const running = signal(false);
    open({ actions: { sync, remove, isSyncing: running } });
    const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('.instance-actions button, .save-button'));
    expect(buttons).toHaveLength(3);
    expect(buttons.every((button) => !button.disabled)).toBe(true);
    running.set(true);
    fixture.detectChanges();
    expect(buttons.every((button) => button.disabled)).toBe(true);
    await dialog['runAction']('sync');
    await dialog['runAction']('remove');
    await dialog['save']();
    expect(sync).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(settings.saveRadarrInstance).not.toHaveBeenCalled();
    running.set(false);
    fixture.detectChanges();
    expect(buttons.every((button) => !button.disabled)).toBe(true);
  });

  it('keeps the editor after syncing or cancelling removal and closes after confirmed removal', async () => {
    const sync = vi.fn().mockResolvedValue(undefined);
    const remove = vi.fn().mockResolvedValueOnce('unchanged').mockResolvedValueOnce('removed');
    open({ actions: { sync, remove } });
    expect([...root.querySelectorAll('mat-dialog-actions button')].map((button) => button.textContent?.trim())).toEqual([
      'Remove',
      'Sync',
      'Test',
      'Save',
    ]);
    await dialog['runAction']('sync');
    await dialog['runAction']('remove');
    expect(ref.close).not.toHaveBeenCalled();
    const pending = dialog['runAction']('remove');
    dialog['close']();
    await dialog['runAction']('sync');
    expect(sync).toHaveBeenCalledTimes(1);
    await pending;
    expect(ref.close).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('requests a reload after the webhook alone was removed', async () => {
    open({ actions: { sync: vi.fn(), remove: vi.fn().mockResolvedValue('webhookRemoved') } });
    await dialog['runAction']('remove');
    expect(ref.close).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('shows the removal spinner only once deletion starts', async () => {
    let start!: () => void;
    let finish!: () => void;
    const remove = (onStart: () => void) => {
      start = onStart;
      return new Promise<'unchanged'>((resolve) => (finish = () => resolve('unchanged')));
    };
    open({ actions: { sync: vi.fn(), remove } });
    const pending = dialog['runAction']('remove');
    fixture.detectChanges();
    const button = root.querySelector<HTMLButtonElement>('.instance-actions .danger-button')!;
    expect(button.disabled).toBe(true);
    expect(button.querySelector('.spinning')).toBeNull();
    start();
    fixture.detectChanges();
    expect(button.querySelector('.spinning')).not.toBeNull();
    finish();
    await pending;
    fixture.detectChanges();
    expect(button.disabled).toBe(false);
  });

  it('closes via the header icon without saving', () => {
    open();
    root.querySelector<HTMLButtonElement>('.dialog-header [aria-label="Close"]')!.click();
    expect(ref.close).toHaveBeenCalledExactlyOnceWith(false);
    expect(settings.saveRadarrInstance).not.toHaveBeenCalled();
  });

  it('creates only after an explicit save and uses the default callback', async () => {
    open({ instance: undefined, index: 2 });
    const create = root.querySelector<HTMLButtonElement>('.save-button')!;
    expect(create.textContent).toContain('Create');
    expect(root.querySelector('mat-dialog-actions .test-button')?.textContent).toContain('Test');
    expect(root.querySelector('.instance-actions')).toBeNull();
    expect(create.disabled).toBe(true);
    await dialog['test']();
    expect(settings.testConnection).not.toHaveBeenCalled();
    dialog['form'].patchValue({ ...existing, apiKey: 'key' });
    root.querySelector<HTMLButtonElement>('[role=switch]')!.click();
    fixture.detectChanges();
    expect(root.querySelectorAll('input[type=url]')).toHaveLength(2);
    expect(root.querySelector<HTMLInputElement>('#webhook-base-url')!.value).toBe(window.location.origin);
    await dialog['test']();
    fixture.detectChanges();
    expect(create.disabled).toBe(false);
    expect(settings.saveRadarrInstance).not.toHaveBeenCalled();
    expect(arr.configure).not.toHaveBeenCalled();
    await dialog['save']();
    const payload = settings.testConnection.mock.calls[0][1];
    expect(settings.saveRadarrInstance).toHaveBeenCalledExactlyOnceWith(2, payload);
    expect(arr.configure).toHaveBeenCalledExactlyOnceWith('Radarr', payload.id, window.location.origin, false);
    expect(ref.close).toHaveBeenCalledWith(true);
  });

  it.each(['Radarr', 'Sonarr', 'Seerr'] as const)('allows leaving an untouched or reverted new %s instance', (kind) => {
    open({ kind, instance: undefined });
    expect(dialog.canDeactivate()).toBe(true);
    dialog['form'].controls.baseUrl.setValue('https://new');
    expect(dialog.canDeactivate()).toBe(false);
    dialog['form'].controls.baseUrl.setValue('');
    expect(dialog.canDeactivate()).toBe(true);
  });

  it('protects only changed settings and active saves when editing an existing instance', async () => {
    open({ webhookEnabled: true });
    dialog['visible'].set(true);
    await dialog['test']();
    expect(dialog.canDeactivate()).toBe(true);
    const { name, apiKey } = dialog['form'].controls;
    name.setValue('Renamed');
    expect(dialog.canDeactivate()).toBe(false);
    name.setValue(existing.name);
    apiKey.setValue('new-key');
    expect(dialog.canDeactivate()).toBe(false);
    apiKey.setValue('');
    dialog['enabled'].set(false);
    expect(dialog.canDeactivate()).toBe(false);
    dialog['enabled'].set(true);
    expect(dialog.canDeactivate()).toBe(true);
    const pending = dialog['save']();
    expect(dialog.canDeactivate()).toBe(false);
    await pending;
    expect(dialog.canDeactivate()).toBe(true);
  });

  it('allows renaming and changing webhooks without retesting saved credentials', async () => {
    open();
    const save = root.querySelector<HTMLButtonElement>('.save-button')!;
    expect(save.disabled).toBe(false);
    expect(dialog['testFeedback']()).toBeNull();
    dialog['form'].controls.name.setValue('Renamed');
    dialog['enabled'].set(true);
    await dialog['save']();
    expect(settings.testConnection).not.toHaveBeenCalled();
    expect(settings.saveRadarrInstance).toHaveBeenCalledExactlyOnceWith(0, { ...existing, name: 'Renamed' });
    expect(arr.configure).toHaveBeenCalledExactlyOnceWith('Radarr', existing.id, window.location.origin, false);
  });

  it('re-enables saving when both original credentials are restored', () => {
    open();
    const controls = dialog['form'].controls;
    controls.apiKey.setValue('new-key');
    expect(dialog['canSave']()).toBe(false);
    controls.baseUrl.setValue('https://new');
    controls.apiKey.setValue('');
    expect(dialog['canSave']()).toBe(false);
    controls.baseUrl.setValue(existing.baseUrl);
    expect(dialog['canSave']()).toBe(true);
  });

  it('hides the check mark after 2.2 seconds without invalidating the test', async () => {
    open();
    vi.useFakeTimers();
    try {
      dialog['form'].controls.apiKey.setValue('new-key');
      await dialog['test']();
      fixture.detectChanges();
      expect(dialog['testFeedback']()).toBe('success');
      vi.advanceTimersByTime(2200);
      expect(dialog['testFeedback']()).toBeNull();
      expect(dialog['canSave']()).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('requires a test for changed credentials and keeps it valid when renaming', async () => {
    open({ kind: 'Sonarr' });
    expect(root.querySelector('h2')?.textContent?.trim()).toBe('Edit Sonarr instance');
    const controls = dialog['form'].controls;
    await dialog['test']();
    controls.baseUrl.setValue('https://new');
    await dialog['save']();
    expect(settings.saveSonarrInstance).not.toHaveBeenCalled();
    await dialog['test']();
    controls.apiKey.setValue('new');
    expect(dialog['tested']()).toBe(false);
    await dialog['test']();
    controls.name.setValue('Renamed');
    await dialog['save']();
    expect(settings.saveSonarrInstance).toHaveBeenCalledExactlyOnceWith(0, {
      id: 'abc',
      baseUrl: 'https://new',
      apiKey: 'new',
      name: 'Renamed',
    });
    expect(arr.configure).not.toHaveBeenCalled();
  });

  it('shows loading, failure and success in the test button and clears feedback on credential changes', async () => {
    open();
    const button = root.querySelector<HTMLButtonElement>('.test-button')!;
    expect(button.querySelector('.feedback-icon')).toBeNull();
    settings.testConnection.mockRejectedValueOnce(new Error('Offline'));
    const pending = dialog['test']();
    fixture.detectChanges();
    expect(button.querySelector('.feedback-icon.spinning')).not.toBeNull();
    await pending;
    fixture.detectChanges();
    expect(button.querySelector('.feedback-icon.error')).not.toBeNull();
    await dialog['test']();
    fixture.detectChanges();
    expect(button.querySelector('.feedback-icon.success')).not.toBeNull();
    expect(root.textContent).not.toContain('Connection successful');
    dialog['form'].controls.apiKey.setValue('changed');
    expect(dialog['testFeedback']()).toBeNull();
  });

  it('ignores a stale successful response and blocks double submission', async () => {
    open();
    let resolve!: () => void;
    const promise = new Promise<void>((done) => {
      resolve = done;
    });
    settings.testConnection.mockReturnValue(promise);
    const pending = dialog['test']();
    await dialog['test']();
    dialog['form'].controls.apiKey.setValue('different');
    resolve();
    await pending;
    expect(settings.testConnection).toHaveBeenCalledTimes(1);
    expect(dialog['tested']()).toBe(false);
  });

  it('displays validation and server errors and keeps a failed save editable', async () => {
    open();
    settings.testConnection.mockRejectedValueOnce(new ValidationProblemError('Invalid', { 'instance.baseUrl': ['Bad URL'] }));
    await dialog['test']();
    fixture.detectChanges();
    expect(root.textContent).toContain('Bad URL');
    dialog['form'].controls.baseUrl.setValue('https://valid');
    dialog['form'].controls.apiKey.setValue('replacement');
    await dialog['test']();
    settings.testConnection.mockRejectedValueOnce(new Error('Unreachable'));
    await dialog['test']();
    expect(dialog['tested']()).toBe(false);
    expect(dialog['error']()).toBe('Unreachable');
    await dialog['test']();
    settings.saveRadarrInstance.mockRejectedValueOnce(new Error('Duplicate'));
    await dialog['save']();
    expect(dialog['saved']()).toBe(false);
    expect(dialog['error']()).toBe('Duplicate');
    expect(dialog['testFeedback']()).toBe('success');
    expect(ref.close).not.toHaveBeenCalled();
  });

  it('warns about the Seerr webhook and retries only the webhook after partial success', async () => {
    open({ kind: 'Seerr', instance: undefined });
    expect(root.querySelector('#instance-name')).toBeNull();
    dialog['form'].patchValue({ baseUrl: 'https://seerr', apiKey: 'test' });
    dialog['enabled'].set(true);
    fixture.detectChanges();
    expect(root.textContent).toContain('Saving replaces');
    seerr.configure.mockResolvedValueOnce({ ...enabled, configured: false });
    await dialog['test']();
    await dialog['save']();
    fixture.detectChanges();
    expect(root.textContent).toContain('Connection saved');
    expect(dialog['form'].controls.apiKey.value).toBe('');
    expect(ref.close).not.toHaveBeenCalled();
    await dialog['save']();
    expect(settings.saveSeerrInstance).toHaveBeenCalledExactlyOnceWith({
      id: expect.any(String),
      baseUrl: 'https://seerr',
      apiKey: 'test',
    });
    expect(seerr.configure).toHaveBeenCalledTimes(2);
    expect(seerr.configure).toHaveBeenNthCalledWith(1, window.location.origin + '/api/seerr/events');
    expect(seerr.configure).toHaveBeenNthCalledWith(2, window.location.origin + '/api/seerr/events');
    expect(ref.close).toHaveBeenCalledWith(true);
  });

  it('preserves the stored callback base when updating Seerr credentials', async () => {
    open({ kind: 'Seerr', webhookEnabled: true, instance: { ...existing, webhookCallbackUrl: enabled.callbackUrl } });
    dialog['form'].controls.apiKey.setValue('new');
    await dialog['test']();
    await dialog['save']();
    expect(seerr.configure).toHaveBeenCalledWith(enabled.callbackUrl);
  });

  it.each(['Seerr', 'Sonarr'] as const)('disables the %s webhook only after saving', async (kind) => {
    open({ kind, webhookEnabled: true });
    dialog['enabled'].set(false);
    await dialog['test']();
    expect(arr.remove).not.toHaveBeenCalled();
    expect(seerr.remove).not.toHaveBeenCalled();
    await dialog['save']();
    const expected = kind === 'Seerr' ? seerr.remove : arr.remove;
    expect(expected).toHaveBeenCalledExactlyOnceWith(...(kind === 'Seerr' ? [] : ['Sonarr', 'abc']));
  });

  it('keeps a webhook when the server port changes and requires only the normal credential test', async () => {
    open({ webhookEnabled: true });
    dialog['form'].controls.baseUrl.setValue('https://movies:9443');
    expect(dialog['canSave']()).toBe(false);
    await dialog['test']();
    expect(settings.testConnection).not.toHaveBeenCalled();
    dialog['form'].controls.apiKey.setValue('replacement');
    await dialog['test']();
    await dialog['save']();
    expect(settings.saveRadarrInstance).toHaveBeenCalledWith(0, { ...existing, baseUrl: 'https://movies:9443', apiKey: 'replacement' });
    expect(arr.configure).toHaveBeenCalledWith('Radarr', existing.id, window.location.origin, false);
    expect(arr.remove).not.toHaveBeenCalled();
  });

  it('retests the stored webhook even when only the name changed', async () => {
    open({ webhookEnabled: true, instance: { ...existing, webhookCallbackUrl: 'https://proxy/app/api/integrations/arr-events/abc' } });
    expect(dialog['callback'].value).toBe('https://proxy/app');
    dialog['form'].controls.name.setValue('Renamed');
    await dialog['save']();
    expect(arr.configure).toHaveBeenCalledExactlyOnceWith('Radarr', existing.id, 'https://proxy/app', false);
    expect(settings.testConnection).not.toHaveBeenCalled();
  });

  it('only validates and shows the callback while enabled', async () => {
    open();
    expect(root.querySelector('#webhook-base-url')).toBeNull();
    dialog['enabled'].set(true);
    for (const invalid of ['', 'not a URL', 'ftp://app', 'https://user:pass@app', 'http://app?key=1', 'https://app/#frag']) {
      dialog['callback'].setValue(invalid);
      expect(dialog['canSave']()).toBe(false);
    }
    await dialog['save']();
    expect(settings.saveRadarrInstance).not.toHaveBeenCalled();
    dialog['enabled'].set(false);
    expect(dialog['canSave']()).toBe(true);
    expect(dialog.canDeactivate()).toBe(true);
  });

  it('allows correcting the reverse proxy URL on retry without saving credentials or querying status again', async () => {
    open({ webhookEnabled: true, actions: { sync: vi.fn(), remove: vi.fn() } });
    dialog['callback'].setValue('http://offline');
    expect(dialog.canDeactivate()).toBe(false);
    arr.configure.mockRejectedValueOnce(new Error('Verification failed'));
    await dialog['save']();
    fixture.detectChanges();
    expect(root.querySelector<HTMLInputElement>('#webhook-base-url')!.readOnly).toBe(false);
    dialog['callback'].setValue(' https://example.org/proxy/ ');
    await dialog['save']();
    expect(settings.saveRadarrInstance).toHaveBeenCalledTimes(1);
    expect(arr.get).not.toHaveBeenCalled();
    expect(arr.configure).toHaveBeenLastCalledWith('Radarr', 'abc', 'https://example.org/proxy', false);
    expect(ref.close).toHaveBeenCalledWith(true);
  });

  it.each(['', '/', '///'])('adds the Seerr event path exactly once after a base ending in "%s"', async (suffix) => {
    open({ kind: 'Seerr', webhookEnabled: true, instance: { ...existing, webhookCallbackUrl: enabled.callbackUrl } });
    expect(dialog['callback'].value).toBe('https://example.org/base');
    dialog['callback'].setValue('https://example.org/proxy/other' + suffix);
    await dialog['save']();
    expect(seerr.configure).toHaveBeenCalledWith('https://example.org/proxy/other/api/seerr/events');
  });

  it('offers duplicate consolidation on save only after the backend reports duplicate agents', async () => {
    open({ webhookEnabled: true });
    arr.configure.mockRejectedValueOnce(new DuplicateWebhookError('Duplicates'));
    await dialog['save']();
    expect(dialog['canSave']()).toBe(false);
    fixture.detectChanges();
    root.querySelector<HTMLInputElement>('input[type=checkbox]')!.click();
    await dialog['save']();
    expect(arr.configure).toHaveBeenLastCalledWith('Radarr', 'abc', window.location.origin, true);
  });

  it.each(['Sonarr', 'Radarr', 'Seerr'] as const)('omits the stored %s key from connection tests', async (kind) => {
    open({ kind, instance: { ...existing, apiKey: 'legacy' } });
    expect(dialog['form'].controls.apiKey.value).toBe('');
    await dialog['test']();
    expect(settings.testConnection).toHaveBeenCalledExactlyOnceWith(kind, existing);
  });

  it('keeps API keys masked until requested', () => {
    open();
    const field = root.querySelector<HTMLInputElement>('#instance-api-key')!;
    expect(field.type).toBe('password');
    root.querySelector<HTMLButtonElement>('[aria-label="Show API key"]')!.click();
    fixture.detectChanges();
    expect(field.type).toBe('text');
  });
});
