import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { AppSettingsService } from '../../../../services/app-settings.service';
import { ConnectionDialog } from '../connection-dialog/connection-dialog';
import { JellyfinConnectionsService, JellyfinInstance } from './jellyfin-connections.service';

describe('Jellyfin in the connection editor', () => {
  const existing: JellyfinInstance = {
    id: 'home',
    name: 'Home',
    baseUrl: 'https://jellyfin.test',
    provider: 'jellyfin',
    apiKey: '',
    userIds: ['alex'],
    libraryIds: ['movies'],
    seerrUsers: { alex: '7' },
  };
  const options = { users: [{ id: 'alex', name: 'Alex' }], libraries: [{ id: 'movies', name: 'Movies' }] };
  const hook = '/api/playback/servers/home/webhook';
  function create(instance?: JellyfinInstance) {
    const ref = { close: vi.fn() };
    TestBed.configureTestingModule({
      imports: [ConnectionDialog],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AppSettingsService, useValue: {} },
        { provide: MAT_DIALOG_DATA, useValue: { kind: 'Jellyfin', instance, webhookEnabled: !!instance?.callbackBaseUrl } },
        { provide: MatDialogRef, useValue: ref },
      ],
    });
    const fixture = TestBed.createComponent(ConnectionDialog);
    const http = TestBed.inject(HttpTestingController);
    const dialog = fixture.componentInstance;
    const draft = dialog['jellyfin']!;
    fixture.detectChanges();
    return { fixture, http, dialog, draft, ref };
  }

  it.each([
    [409, 'webhookActive', 'Turn off the webhook'],
    [409, 'changed', 'Connections have changed'],
    [409, 'alreadyConnected', 'already connected'],
    [409, 'differentServer', 'different Jellyfin server'],
    [502, '', 'Check the server URL'],
  ] as const)('explains save errors %s %s', async (status, code, message) => {
    const { http } = create();
    const save = TestBed.inject(JellyfinConnectionsService).save(existing);
    http.expectOne('/api/playback/servers').flush({ code }, { status, statusText: 'Failure' });
    await expect(save).rejects.toThrow(message);
  });

  it('only removes a connection from local state after successful deletion', async () => {
    const { http } = create();
    const service = TestBed.inject(JellyfinConnectionsService);
    service.servers.set([existing]);
    const failed = service.remove(existing.id, true, true);
    http.expectOne('/api/playback/servers/home?localOnly=true&deleteHistory=true').flush(null, { status: 409, statusText: 'Conflict' });
    await expect(failed).rejects.toBeTruthy();
    expect(service.servers()).toEqual([existing]);
    const removed = service.remove(existing.id);
    http.expectOne({ method: 'DELETE', url: '/api/playback/servers/home' }).flush(null);
    await removed;
    expect(service.servers()).toEqual([]);
  });

  async function opened(instance: JellyfinInstance, discovery = options, accounts: object[] = [{ id: '7', name: 'Alex' }]) {
    const context = create(instance);
    context.http.expectOne('/api/playback/test').flush(discovery);
    await vi.waitFor(() => context.http.expectOne('/api/playback/accounts').flush(accounts));
    await vi.waitFor(() => expect(context.dialog['busy']()).toBeNull());
    context.fixture.detectChanges();
    return context;
  }

  it('checks a saved connection on open so that the selection is editable without testing', async () => {
    const { fixture, http, dialog, draft } = await opened(existing);
    const selects = [...(fixture.nativeElement as HTMLElement).querySelectorAll('mat-select')];
    expect(selects).toHaveLength(2);
    expect(selects.map((select) => select.getAttribute('aria-disabled'))).toEqual(['false', 'false']);
    expect(dialog['testFeedback']()).toBeNull();
    expect(dialog.canDeactivate()).toBe(true);
    draft.server.libraryIds = [];
    expect(dialog.canDeactivate()).toBe(false);
    expect(dialog['canSave']()).toBe(false);
    http.verify();
  });

  it('uses the same 30px border box for text fields and selects', async () => {
    const { fixture } = await opened(existing);
    const controls = (fixture.nativeElement as HTMLElement).querySelectorAll('input[matInput], mat-select');
    expect(controls).toHaveLength(5);
    for (const control of controls) {
      expect(control.getBoundingClientRect().height).toBe(30);
    }
  });

  it('does not report removed libraries as unsaved user changes', async () => {
    const { dialog, draft } = await opened({ ...existing, libraryIds: ['movies', 'gone'] });
    expect(draft.server.libraryIds).toEqual(['movies']);
    expect(dialog.canDeactivate()).toBe(true);
  });

  it('reports a failed check on open and still allows testing again', async () => {
    const { fixture, http, dialog, draft } = create(existing);
    http.expectOne('/api/playback/test').flush(null, { status: 502, statusText: 'Offline' });
    await vi.waitFor(() => expect(dialog['busy']()).toBeNull());
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role=alert]').textContent).toContain(dialog['i18n'].t('watch.testError'));
    expect(draft.choices()).toBeNull();
    expect(fixture.nativeElement.querySelector('.test-button').disabled).toBe(false);
    http.verify();
  });

  it('only asks for users that could not be mapped automatically and keeps the others correctable', async () => {
    const users = ['aa-11', 'bb22', 'manual', 'none', 'stale', 'twice'].map((id) => ({ id, name: id }));
    const ids = users.map((user) => user.id);
    const { fixture, dialog, draft } = await opened(
      { ...existing, userIds: ids, seerrUsers: { manual: '7', none: '-', stale: '99' } },
      { ...options, users },
      [
        { id: '7', name: 'Alex' },
        { id: '8', name: 'Sam', jellyfinUserId: 'AA11' },
        { id: '9', name: 'Kim', jellyfinUserId: 'twice' },
        { id: '10', name: 'Kai', jellyfinUserId: 'twice' },
      ],
    );
    const element = fixture.nativeElement as HTMLElement;
    const listed = (root: ParentNode) =>
      [...root.querySelectorAll('[id^=jellyfin-account-][id$=-label]')].map((label) => label.textContent);
    expect(listed(element)).toEqual(['bb22 → Seerr', 'stale → Seerr', 'twice → Seerr']);
    expect(element.textContent).toContain(dialog['i18n'].t('watch.unmappedHint'));
    expect(element.textContent).not.toContain('already mapped');
    expect(element.querySelector('#jellyfin-account-bb22')!.textContent).toContain(dialog['i18n'].t('watch.unassigned'));

    element.querySelector<HTMLButtonElement>('#jellyfin-users + button')!.click();
    const popup = await vi.waitFor(() => {
      const found = document.querySelector('app-jellyfin-mappings-dialog')!;
      expect(found.querySelector('#jellyfin-account-aa-11')?.textContent).toContain('(Sam)');
      return found;
    });
    expect(popup.textContent).toContain(dialog['i18n'].t('watch.mappings'));
    expect(listed(popup)).toEqual(['aa-11 → Seerr', 'manual → Seerr', 'none → Seerr']);
    expect(listed(element)).toHaveLength(3);

    popup.querySelector<HTMLElement>('#jellyfin-account-manual .mat-mdc-select-trigger')!.click();
    const option = await vi.waitFor(() => {
      const found = [...document.querySelectorAll('mat-option')].find((item) => item.textContent?.includes('Kim'));
      expect(found).toBeDefined();
      return found as HTMLElement;
    });
    option.click();
    expect(draft.server.seerrUsers['manual']).toBe('9');

    popup.querySelector<HTMLButtonElement>('[mat-dialog-close]')!.click();
    await vi.waitFor(() => expect(document.querySelector('app-jellyfin-mappings-dialog')).toBeNull());
  });

  it('shows no account selector once every user is mapped', async () => {
    const { fixture, dialog } = await opened(existing);
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('[id^=jellyfin-account-]')).toBeNull();
    expect(element.textContent).not.toContain(dialog['i18n'].t('watch.unmappedHint'));
    expect(element.textContent).not.toContain('already mapped');
    expect(element.querySelector('#jellyfin-users + button')?.textContent?.trim()).toBe('Mappings');
  });

  it('aligns Mappings beside the users and wraps it below the selector in narrow dialogs', async () => {
    const { fixture } = await opened(existing);
    const selection = fixture.nativeElement.querySelector('app-jellyfin-selection') as HTMLElement;
    const users = selection.querySelector('#jellyfin-users')!;
    const button = selection.querySelector('button')!;
    selection.style.width = '440px';
    expect(button.getBoundingClientRect().left).toBeGreaterThan(users.getBoundingClientRect().right);
    expect(button.getBoundingClientRect().top).toBeLessThan(users.getBoundingClientRect().bottom);
    selection.style.width = '290px';
    expect(button.getBoundingClientRect().top).toBeGreaterThan(users.getBoundingClientRect().bottom);
    const bounds = selection.getBoundingClientRect();
    for (const control of [users, button]) {
      const rect = control.getBoundingClientRect();
      expect(rect.left).toBeGreaterThanOrEqual(bounds.left);
      expect(rect.right).toBeLessThanOrEqual(bounds.right);
    }
  });

  it('tests, selects libraries and users, saves then configures the webhook with the returned ID', async () => {
    const { fixture, http, dialog, draft, ref } = create();
    expect(dialog['form'].controls.name.value).toBe('');
    dialog['form'].patchValue({ name: 'Home', baseUrl: existing.baseUrl, apiKey: 'secret' });
    expect(dialog['canSave']()).toBe(false);
    const test = dialog['test']();
    const discover = http.expectOne('/api/playback/test');
    expect(discover.request.body).toMatchObject({ id: '', provider: 'jellyfin' });
    discover.flush(options);
    await vi.waitFor(() => http.expectOne('/api/playback/accounts').flush([{ id: '7', name: 'Alex' }]));
    await test;
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('mat-select')).toHaveLength(3);
    draft.server.userIds = [];
    expect(dialog['canSave']()).toBe(false);
    draft.server.userIds = ['alex'];
    draft.server.seerrUsers['alex'] = '7';
    dialog['enabled'].set(true);
    dialog['callback'].setValue('https://lm.test/');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('input[type="checkbox"]')).toBeNull();
    const save = dialog['save']();
    const put = http.expectOne('/api/playback/servers');
    expect(put.request.body).not.toHaveProperty('enabled');
    expect(put.request.body).toMatchObject({ libraryIds: ['movies'], userIds: ['alex'], seerrUsers: { alex: '7' } });
    put.flush(existing);
    await vi.waitFor(() => {
      const webhook = http.expectOne(hook);
      expect(webhook.request.body).toEqual({ callbackBaseUrl: 'https://lm.test' });
      webhook.flush({ configured: true });
    });
    await save;
    expect(ref.close).toHaveBeenCalledWith(true);
    http.verify();
  });

  it('keeps the editor open when Escape dismisses an expanded selector', async () => {
    const { fixture, ref } = await opened(existing);
    const users: HTMLElement = fixture.nativeElement.querySelector('#jellyfin-users');
    users.querySelector<HTMLElement>('.mat-mdc-select-trigger')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(users.getAttribute('aria-expanded')).toBe('true');
    const escape = () => new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true });
    users.dispatchEvent(escape());
    expect(ref.close).not.toHaveBeenCalled();
    fixture.nativeElement.querySelector('#instance-name').dispatchEvent(escape());
    expect(ref.close).toHaveBeenCalledWith(false);
  });

  it('retains the saved key and mapping if Seerr is down and invalidates choices after URL changes', async () => {
    const { fixture, http, dialog, draft } = create(existing);
    expect(fixture.nativeElement.querySelectorAll('mat-slide-toggle')).toHaveLength(1);
    expect(fixture.nativeElement.querySelector('.webhook-row mat-slide-toggle')).toBeTruthy();
    expect(dialog.canDeactivate()).toBe(true);
    const test = http.expectOne('/api/playback/test');
    expect(test.request.body.apiKey).toBe('');
    test.flush(options);
    await vi.waitFor(() => http.expectOne('/api/playback/accounts').flush(null, { status: 502, statusText: 'Offline' }));
    await vi.waitFor(() => expect(dialog['busy']()).toBeNull());
    expect(draft.accounts()).toBeNull();
    expect(draft.server.seerrUsers).toEqual({ alex: '7' });
    expect(dialog.canDeactivate()).toBe(true);
    draft.server.seerrUsers['alex'] = '-';
    expect(dialog.canDeactivate()).toBe(false);
    expect(existing.seerrUsers['alex']).toBe('7');
    dialog['form'].controls.baseUrl.setValue('https://new.test');
    expect(draft.choices()).toBeNull();
    expect(dialog['needsKey']()).toBe(true);
    expect(dialog['canSave']()).toBe(false);
    http.verify();
  });

  it('keeps webhook retries separate from a successful save', async () => {
    const { http, dialog, ref } = await opened(existing);
    dialog['enabled'].set(true);
    const pending = dialog['save']();
    http.expectOne('/api/playback/servers').flush(existing);
    await vi.waitFor(() => http.expectOne(hook).flush(null, { status: 424, statusText: 'Missing' }));
    await pending;
    expect(dialog['error']()).toContain('plugin');
    expect(ref.close).not.toHaveBeenCalled();
    const retry = dialog['save']();
    http.expectOne(hook).flush({ configured: true });
    await retry;
    expect(ref.close).toHaveBeenCalledWith(true);
    http.verify();
  });

  it('tests credentials without accessing webhooks and removes an existing webhook only on save', async () => {
    const { http, dialog, fixture, ref } = await opened({ ...existing, callbackBaseUrl: 'https://lm.test' });
    expect(fixture.nativeElement.querySelector('[role=status]')).toBeNull();
    const pending = dialog['test']();
    http.expectOne('/api/playback/test').flush(options);
    await vi.waitFor(() => http.expectOne('/api/playback/accounts').flush([]));
    await pending;
    http.expectNone(hook);
    dialog['enabled'].set(false);
    const save = dialog['save']();
    http.expectOne('/api/playback/servers').flush(existing);
    await vi.waitFor(() => http.expectOne({ method: 'DELETE', url: hook }).flush(null, { status: 502, statusText: 'Offline' }));
    await save;
    expect(ref.close).not.toHaveBeenCalled();
    const retry = dialog['save']();
    http.expectOne({ method: 'DELETE', url: hook }).flush(null);
    await retry;
    expect(ref.close).toHaveBeenCalledWith(true);
    http.verify();
  });

  it('creates a connection without any webhook requests when the switch stays off', async () => {
    const { http, dialog, ref } = create();
    dialog['form'].patchValue({ name: 'Home', baseUrl: existing.baseUrl, apiKey: 'key' });
    const pending = dialog['test']();
    http.expectOne('/api/playback/test').flush(options);
    await vi.waitFor(() => http.expectOne('/api/playback/accounts').flush([]));
    await pending;
    const save = dialog['save']();
    http.expectOne('/api/playback/servers').flush(existing);
    await save;
    expect(ref.close).toHaveBeenCalledWith(true);
    http.verify();
  });

  it('checks enabled webhooks again on save and reports missing confirmation', async () => {
    const { http, dialog, ref } = await opened({ ...existing, callbackBaseUrl: 'https://lm.test' });
    const save = dialog['save']();
    http.expectOne('/api/playback/servers').flush(existing);
    await vi.waitFor(() => http.expectOne({ method: 'PUT', url: hook }).flush({ configured: false }));
    await save;
    expect(ref.close).not.toHaveBeenCalled();
    expect(dialog['error']()).toBe(dialog['i18n'].t('settings.push.notConfirmed'));
    http.verify();
  });

  async function openDiagnostics() {
    const { http, fixture } = await opened(existing);
    const host = fixture.nativeElement as HTMLElement;
    http.expectNone('/api/playback/servers/home/diagnostics');
    host.querySelector<HTMLButtonElement>('.diagnose')!.click();
    TestBed.tick();
    const dialog = document.querySelector<HTMLElement>('app-playback-diagnostics-dialog')!;
    const request = http.expectOne('/api/playback/servers/home/diagnostics');
    expect(request.request.method).toBe('GET');
    expect(dialog.textContent).toContain('Home');
    return { http, request, dialog, fixture };
  }

  it('checks one connection on demand, finds issues beyond the first page and filters by reason', async () => {
    const { http, request, dialog, fixture } = await openDiagnostics();
    request.flush([
      ...Array.from({ length: 50 }, (_, index) => ({
        source: 'Jellyfin',
        title: 'Movie ' + index,
        reference: 'abc',
        reason: 'missingTmdb',
      })),
      { source: 'Sonarr', title: 'Arrival S01E05', reference: 'TVDB 123', reason: 'notFound' },
    ]);
    await fixture.whenStable();
    expect(dialog.querySelector('[role=status]')?.textContent).toMatch(/Unmatched entries\s*51/);
    expect(dialog.querySelectorAll('li')).toHaveLength(50);
    dialog.querySelector<HTMLButtonElement>('mat-dialog-content button')!.click();
    TestBed.tick();
    expect(dialog.querySelectorAll('li')).toHaveLength(51);
    const input = dialog.querySelector('input')!;
    for (const word of ['arrival', '123', 'Sonarr', 'library access']) {
      input.value = word;
      input.dispatchEvent(new Event('input'));
      TestBed.tick();
      expect(dialog.querySelectorAll('li')).toHaveLength(1);
      expect(dialog.textContent).toContain('Arrival S01E05');
      expect(dialog.querySelector('[role=status]')?.textContent).toMatch(/1\s*\/\s*51/);
    }
    http.verify();
  });

  it('shows a failed check separately from an empty report and allows retrying', async () => {
    const { http, request, dialog, fixture } = await openDiagnostics();
    request.flush(null, { status: 502, statusText: 'Failure' });
    await fixture.whenStable();
    expect(dialog.querySelector('[role=alert]')?.textContent).toContain('Check failed');
    dialog.querySelector<HTMLButtonElement>('mat-dialog-content button')!.click();
    TestBed.tick();
    http.expectOne('/api/playback/servers/home/diagnostics').flush([]);
    await fixture.whenStable();
    expect(dialog.textContent).toContain('No unmatched entries found');
    expect(dialog.querySelector('[role=alert]')).toBeNull();
    http.verify();
  });
});
