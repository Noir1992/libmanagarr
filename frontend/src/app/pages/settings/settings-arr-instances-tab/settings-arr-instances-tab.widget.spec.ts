import { WebhookIssuesService } from '../../../services/webhook-issues.service';
import { TestBed } from '@angular/core/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { of, Subject } from 'rxjs';
import { AppSettingsService } from '../../../services/app-settings.service';
import { RequestsService } from '../../../services/requests.service';
import { ArrWebhookApiService } from '../../../services/arr-webhook-api.service';
import { SeerrWebhookApiService } from '../../../services/seerr-webhook-api.service';
import { SettingsArrInstancesTabWidget } from './settings-arr-instances-tab.widget';
import { ConnectionDialog } from './connection-dialog/connection-dialog';
import { JellyfinConnectionsService } from './jellyfin/jellyfin-connections.service';
import { RemoveConnectionDialog } from './remove-connection-dialog';

describe('SettingsArrInstancesTabWidget', () => {
  const instance = { id: 'a', name: 'Movies', baseUrl: 'https://movies', apiKey: 'secret' };
  const fetchIssues = vi.fn();
  const issues = {
    issues: vi.fn(),
    load: async () => {
      issues.issues.mockReturnValue(await fetchIssues());
    },
  };
  const settings = {
    formatDate: () => '12:30',
    loadInstances: vi.fn(),
    loadSeerrInstance: vi.fn(),
    radarrInstances: () => [instance, { ...instance, name: 'Family', id: 'b' }],
    sonarrInstances: () => [{ ...instance, name: 'Series', id: 'c', webhookVerifiedAt: '2026-01-01T00:00:00Z' }],
    seerrInstance: vi.fn(),
    isSyncing: vi.fn(),
    syncState: vi.fn(),
    syncInstance: vi.fn(),
    deleteRadarrInstance: vi.fn(),
    deleteSonarrInstance: vi.fn(),
    deleteSeerrInstance: vi.fn(),
  };
  const jellyfin = { servers: vi.fn(), load: vi.fn(), isSyncing: vi.fn(), sync: vi.fn(), remove: vi.fn(), removeWebhook: vi.fn() };
  const arr = { get: vi.fn(), remove: vi.fn() };
  const seerr = { get: vi.fn(), remove: vi.fn() };
  const requests = { loadAsync: vi.fn(), loading: vi.fn(), loadError: vi.fn(), notConfigured: vi.fn() };
  const open = vi.fn();
  const toast = vi.fn();
  const onStart = vi.fn();
  let tab: SettingsArrInstancesTabWidget;
  let root: HTMLElement;
  async function render() {
    TestBed.configureTestingModule({
      providers: [
        { provide: WebhookIssuesService, useValue: issues },
        { provide: JellyfinConnectionsService, useValue: jellyfin },
        { provide: AppSettingsService, useValue: settings },
        { provide: RequestsService, useValue: requests },
        { provide: MatDialog, useValue: { open } },
        { provide: MatSnackBar, useValue: { openFromComponent: toast } },
        { provide: ArrWebhookApiService, useValue: arr },
        { provide: SeerrWebhookApiService, useValue: seerr },
      ],
    });
    const fixture = TestBed.createComponent(SettingsArrInstancesTabWidget);
    tab = fixture.componentInstance;
    root = fixture.nativeElement;
    fixture.detectChanges();
    await vi.waitFor(() => expect(tab['loaded']() || tab['failed']()).toBe(true));
    await fixture.whenStable();
    fixture.detectChanges();
  }
  beforeEach(() => {
    vi.resetAllMocks();
    issues.issues.mockReturnValue([]);
    fetchIssues.mockResolvedValue([]);
    jellyfin.servers.mockReturnValue([]);
    settings.seerrInstance.mockReturnValue({ ...instance, id: 's' });
    open.mockReturnValue({ afterClosed: () => of(undefined) });
  });

  it('labels and locks queued and running instances', async () => {
    settings.syncState.mockImplementation((_: string, id: string) => (id === 'a' ? 'running' : 'queued'));
    settings.isSyncing.mockReturnValue(true);
    await render();
    const loading = root.querySelector('.instance-card:disabled .sync-status[aria-label="Sync in progress"]');
    expect(loading?.querySelector('app-feedback-icon mat-icon')?.textContent?.trim()).toBe('progress_activity');
    expect(root.querySelector('.instance-card:disabled .sync-status[aria-label="Sync queued"] mat-icon')?.textContent?.trim()).toBe(
      'hourglass_empty',
    );
    for (const tile of root.querySelectorAll('.instance-card:disabled')) {
      expect(getComputedStyle(tile).cursor).toBe('default');
    }
  });

  it('shows an accessible warning next to the On badge until the dialog closes after repair', async () => {
    fetchIssues.mockResolvedValueOnce([{ kind: 'Sonarr', instanceId: 'c', reason: 'WebhookMissing', lastCheckedAt: '2026-01-01' }]);
    await render();
    expect(root.querySelectorAll('app-info-icon')).toHaveLength(1);
    const button = root.querySelector<HTMLButtonElement>('article[aria-label="Series"] > app-info-icon button')!;
    expect(button.getAttribute('aria-label')).toContain('12:30');
    const tile = root.querySelector('article[aria-label="Series"] .instance-card')!.getBoundingClientRect();
    const icon = button.getBoundingClientRect();
    const badge = root.querySelector('article[aria-label="Series"] .enabled .badge')!.getBoundingClientRect();
    expect(icon.left).toBeGreaterThan(badge.right);
    expect(icon.left - badge.right).toBeLessThan(16);
    expect(Math.abs(icon.top + icon.height / 2 - (badge.top + badge.height / 2))).toBeLessThan(1);
    expect(icon.left).toBeGreaterThan(tile.left);
    expect(icon.right).toBeLessThan(tile.right);
    expect(icon.top).toBeGreaterThan(tile.top);
    expect(icon.bottom).toBeLessThan(tile.bottom);
    button.focus();
    button.click();
    expect(open).not.toHaveBeenCalled();
    await tab['edit'](tab['groups']()[1], 0);
    TestBed.tick();
    expect(root.querySelector('app-info-icon')).toBeNull();
  });

  it('explains a webhook configuration mismatch on the affected connection', async () => {
    fetchIssues.mockResolvedValueOnce([
      {
        kind: 'Seerr',
        instanceId: 's',
        reason: 'ConfigurationMismatch',
        detail: 'Payload,EnableEvent:MEDIA_PENDING,DisableEvent:ISSUE_CREATED',
        lastCheckedAt: '2026-01-01',
      },
    ]);
    await render();
    const warning = root.querySelector('article[aria-label="Seerr"] app-info-icon button');
    const label = warning?.getAttribute('aria-label');
    expect(label).toContain('JSON payload');
    expect(label).toContain('Enable the event “MEDIA_PENDING”');
    expect(label).toContain('Disable the event “ISSUE_CREATED”');
    expect(label).toContain('12:30');
  });

  it('keeps connections available when issues cannot be loaded', async () => {
    fetchIssues.mockRejectedValueOnce(new Error());
    await render();
    expect(root.querySelectorAll('article')).toHaveLength(4);
  });

  it('displays saved webhook states without contacting remote systems', async () => {
    settings.seerrInstance.mockReturnValue({ ...instance, id: 's', webhookConfigured: true });
    await render();
    expect(root.querySelectorAll('.card')).toHaveLength(4);
    expect(root.querySelectorAll('.add')).toHaveLength(3);
    expect(root.querySelectorAll('article')).toHaveLength(4);
    expect(root.textContent).not.toContain('secret');
    expect(root.querySelectorAll('input')).toHaveLength(0);
    expect([...root.querySelectorAll('.badge')].map((e) => e.textContent?.trim())).toEqual(['Off', 'Off', 'On', 'On']);
    expect(root.querySelectorAll('article button')).toHaveLength(4);
  });

  it.each(['removeAgent', 'instanceOnly'])('opens Jellyfin in the shared editor and removes via %s', async (choice) => {
    const server = { ...instance, provider: 'jellyfin', name: 'Home', callbackBaseUrl: 'https://lm.test' };
    jellyfin.servers.mockReturnValue([server]);
    await render();
    const card = root.querySelectorAll('.card')[3];
    expect(card.querySelector('h2')?.textContent?.trim()).toBe('Jellyfin');
    expect(card.querySelector('img')?.src).toContain('logo_jellyfin.svg');
    expect(card.querySelector('.badge')?.textContent?.trim()).toBe('On');
    card.querySelector<HTMLButtonElement>('.add')!.click();
    expect(open.mock.lastCall?.[1].data).toMatchObject({ kind: 'Jellyfin', index: 1 });
    card.querySelector<HTMLButtonElement>('.instance-card')!.click();
    const data = open.mock.lastCall?.[1].data;
    expect(data).toMatchObject({ kind: 'Jellyfin', instance: server, webhookEnabled: true });
    await data.actions.sync();
    expect(jellyfin.sync).toHaveBeenCalledOnce();
    open.mockReturnValue({ afterClosed: () => of({ removeWebhook: choice === 'removeAgent', deleteHistory: false }) });
    expect(await data.actions.remove(onStart)).toBe('removed');
    expect(jellyfin.removeWebhook.mock.calls).toEqual(choice === 'removeAgent' ? [['a']] : []);
    expect(jellyfin.remove).toHaveBeenCalledExactlyOnceWith('a', choice === 'instanceOnly', false);
    expect(settings.deleteRadarrInstance).not.toHaveBeenCalled();
  });

  it('requires a decision even without a webhook and supports deleting the history', async () => {
    jellyfin.servers.mockReturnValue([{ ...instance, provider: 'jellyfin' }]);
    await render();
    const remove = () => tab['remove'](tab['groups']()[3], 0, onStart);
    expect(await remove()).toBe('unchanged');
    expect(open.mock.lastCall?.[1].data).toEqual({ name: 'Movies', last: true, webhook: false });
    expect(onStart).not.toHaveBeenCalled();
    expect(jellyfin.remove).not.toHaveBeenCalled();
    open.mockReturnValue({ afterClosed: () => of({ removeWebhook: false, deleteHistory: true }) });
    expect(await remove()).toBe('removed');
    expect(jellyfin.removeWebhook).not.toHaveBeenCalled();
    expect(jellyfin.remove).toHaveBeenCalledExactlyOnceWith('a', false, true);
    expect(jellyfin.sync).not.toHaveBeenCalled();
  });

  it('syncs the remaining servers and keeps a successful removal even if sync fails', async () => {
    jellyfin.servers.mockReturnValue([instance, { ...instance, id: 'other' }]);
    await render();
    open.mockReturnValue({ afterClosed: () => of({ removeWebhook: false, deleteHistory: false }) });
    jellyfin.sync.mockRejectedValue(new Error('offline'));
    expect(await tab['remove'](tab['groups']()[3], 0, onStart)).toBe('removed');
    expect(open.mock.lastCall?.[1].data.last).toBe(false);
    expect(jellyfin.sync).toHaveBeenCalledOnce();
    expect(jellyfin.remove).toHaveBeenCalledExactlyOnceWith('a', false, false);
  });

  it('keeps the Jellyfin instance if remote webhook removal fails', async () => {
    jellyfin.servers.mockReturnValue([{ ...instance, provider: 'jellyfin', callbackBaseUrl: 'https://lm.test' }]);
    await render();
    open.mockReturnValue({ afterClosed: () => of({ removeWebhook: true, deleteHistory: true }) });
    jellyfin.removeWebhook.mockRejectedValue(new Error('offline'));
    expect(await tab['remove'](tab['groups']()[3], 0, onStart)).toBe('unchanged');
    expect(jellyfin.remove).not.toHaveBeenCalled();
  });

  it('uses the stored state in the editor even when the external system is unavailable', async () => {
    await render();
    await tab['edit'](tab['groups']()[1], 0);
    expect(open.mock.lastCall?.[1].data.webhookEnabled).toBe(true);
    expect(arr.get).not.toHaveBeenCalled();
    expect(seerr.get).not.toHaveBeenCalled();
  });

  it('opens the editor from the entire tile and keeps it open on backdrop clicks', async () => {
    await render();
    const tile = root.querySelector<HTMLButtonElement>('button.instance-card')!;
    expect(tile.querySelector('.instance-name + .instance-url')?.textContent?.trim()).toBe(instance.baseUrl);
    tile.click();
    const actions = open.mock.lastCall?.[1].data.actions;
    await actions.sync();
    expect(settings.syncInstance).toHaveBeenCalledExactlyOnceWith('Radarr', instance.id);
    expect(await actions.remove(onStart)).toBe('removed');
    expect(open).toHaveBeenCalledExactlyOnceWith(
      ConnectionDialog,
      expect.objectContaining({ disableClose: true, data: expect.objectContaining({ instance }) }),
    );
    expect(settings.deleteRadarrInstance).toHaveBeenCalledExactlyOnceWith(0);
  });

  it('uses the editor for existing and new instances, including the empty Seerr slot', async () => {
    settings.seerrInstance.mockReturnValue(null);
    await render();
    expect(root.querySelectorAll('.add')).toHaveLength(4);
    const groups = tab['groups']();
    await tab['edit'](groups[0], 0);
    expect(open).toHaveBeenCalledWith(ConnectionDialog, expect.objectContaining({ data: expect.objectContaining({ index: 0, instance }) }));
    await tab['edit'](groups[0]);
    expect(open.mock.lastCall?.[1].data.index).toBe(2);
    await tab['edit'](groups[2]);
    expect(open.mock.lastCall?.[1].data.kind).toBe('Seerr');
    expect(tab.canDeactivate()).toBe(true);
  });

  it('checks pending edits instead of treating an open dialog as unsaved', async () => {
    await render();
    const closed = new Subject<void>();
    const canDeactivate = vi.fn().mockReturnValue(true);
    open.mockReturnValue({ componentInstance: { canDeactivate }, afterClosed: () => closed });
    const editing = tab['edit'](tab['groups']()[0], 0);
    expect(tab.canDeactivate()).toBe(true);
    canDeactivate.mockReturnValue(false);
    expect(tab.canDeactivate()).toBe(false);
    closed.next();
    await editing;
    expect(tab.canDeactivate()).toBe(true);
  });

  it('blocks creation on load failure and allows retry', async () => {
    settings.loadInstances.mockRejectedValueOnce(new Error('Offline'));
    await render();
    expect(root.querySelector('[role=alert]')).not.toBeNull();
    expect(root.querySelector('.add')).toBeNull();
    await tab['load']();
    expect(tab['loaded']()).toBe(true);
  });

  it('syncs snapshots or Seerr requests and shows failures', async () => {
    await render();
    await tab['sync']('Radarr', 'b');
    settings.isSyncing.mockReturnValue(true);
    await tab['sync']('Sonarr', 'c');
    expect(settings.syncInstance).toHaveBeenCalledExactlyOnceWith('Radarr', 'b');
    requests.loadError.mockReturnValue('Offline');
    await tab['sync']('Seerr', 's');
    expect(requests.loadAsync).toHaveBeenCalledOnce();
    expect(toast).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ data: { type: 'error', message: 'Offline' } }));
  });

  it('removes unverified connections directly without querying remote ownership', async () => {
    arr.get.mockResolvedValue({ configured: false, hasStoredIdentity: true, agentId: 7, ownershipConflict: true });
    seerr.get.mockResolvedValue({ configured: false, hasWebhook: true });
    await render();
    const groups = tab['groups']();
    arr.get.mockClear();
    seerr.get.mockClear();
    expect(await tab['remove'](groups[0], 1, onStart)).toBe('removed');
    expect(await tab['remove'](groups[2], 0, onStart)).toBe('removed');
    expect(onStart).toHaveBeenCalledTimes(2);
    expect(open).not.toHaveBeenCalled();
    expect(settings.deleteRadarrInstance).toHaveBeenCalledExactlyOnceWith(1);
    expect(settings.deleteSeerrInstance).toHaveBeenCalledOnce();
    expect(arr.get).not.toHaveBeenCalled();
    expect(seerr.get).not.toHaveBeenCalled();
    expect(arr.remove).not.toHaveBeenCalled();
    expect(seerr.remove).not.toHaveBeenCalled();
  });

  it('keeps the webhook if a sync starts during removal confirmation', async () => {
    await render();
    const choice = new Subject<string>();
    open.mockReturnValue({ afterClosed: () => choice });
    const removing = tab['remove'](tab['groups']()[1], 0, onStart);
    settings.isSyncing.mockReturnValue(true);
    choice.next('removeAgent');
    expect(await removing).toBe('unchanged');
    expect(onStart).not.toHaveBeenCalled();
    expect(arr.remove).not.toHaveBeenCalled();
    expect(settings.deleteSonarrInstance).not.toHaveBeenCalled();
  });

  it('uses the locally verified webhook when offline and honours cancel and local-only deletion', async () => {
    arr.get.mockRejectedValue(new Error('Offline'));
    await render();
    const group = tab['groups']()[1];
    arr.get.mockClear();
    expect(await tab['remove'](group, 0, onStart)).toBe('unchanged');
    expect(onStart).not.toHaveBeenCalled();
    expect(open).toHaveBeenCalledWith(RemoveConnectionDialog, expect.objectContaining({ disableClose: true }));
    expect(settings.deleteSonarrInstance).not.toHaveBeenCalled();
    open.mockReturnValue({ afterClosed: () => of('instanceOnly') });
    expect(await tab['remove'](group, 0, onStart)).toBe('removed');
    expect(onStart).toHaveBeenCalledBefore(settings.deleteSonarrInstance);
    expect(settings.deleteSonarrInstance).toHaveBeenCalledExactlyOnceWith(0);
    expect(arr.get).not.toHaveBeenCalled();
    expect(arr.remove).not.toHaveBeenCalled();
  });

  it('reports partial removal when deletion conflicts after webhook cleanup', async () => {
    await render();
    open.mockReturnValue({ afterClosed: () => of('removeAgent') });
    settings.deleteSonarrInstance.mockRejectedValueOnce(new Error('Sync in progress'));
    expect(await tab['remove'](tab['groups']()[1], 0, onStart)).toBe('webhookRemoved');
    expect(arr.remove).toHaveBeenCalledBefore(settings.deleteSonarrInstance);
    expect(toast.mock.lastCall?.[1].data).toEqual({
      type: 'error',
      message: 'The webhook was removed, but deleting the instance failed. Check the refreshed connection list.',
    });
  });

  it('keeps the instance after a failed cleanup and allows retrying', async () => {
    await render();
    arr.get.mockClear();
    arr.remove.mockRejectedValueOnce(new Error('Offline'));
    open.mockReturnValue({ afterClosed: () => of('removeAgent') });
    const group = tab['groups']()[1];
    expect(await tab['remove'](group, 0, onStart)).toBe('unchanged');
    expect(settings.deleteSonarrInstance).not.toHaveBeenCalled();
    expect(onStart).toHaveBeenCalledBefore(arr.remove);
    expect(toast.mock.lastCall?.[1].data).toEqual({
      type: 'error',
      message: 'Could not check or remove the webhook. The instance was kept.',
    });
    expect(await tab['remove'](group, 0, onStart)).toBe('removed');
    expect(arr.get).not.toHaveBeenCalled();
    expect(arr.remove).toHaveBeenCalledWith('Sonarr', 'c');
    expect(settings.deleteSonarrInstance).toHaveBeenCalledExactlyOnceWith(0);
  });

  it.each(['instanceOnly', 'removeAgent'])('only disables the Seerr webhook on explicit request (%s)', async (choice) => {
    settings.seerrInstance.mockReturnValue({ ...instance, id: 's', webhookConfigured: true });
    await render();
    seerr.get.mockClear();
    open.mockReturnValue({ afterClosed: () => of(choice) });
    expect(await tab['remove'](tab['groups']()[2], 0, onStart)).toBe('removed');
    expect(open).toHaveBeenCalledOnce();
    expect(seerr.get).not.toHaveBeenCalled();
    expect(seerr.remove.mock.calls).toEqual(choice === 'removeAgent' ? [[]] : []);
    expect(settings.deleteSeerrInstance).toHaveBeenCalledExactlyOnceWith();
  });

  it('reloads server-owned webhook settings after saving and handles a failed reload', async () => {
    await render();
    open.mockReturnValue({ afterClosed: () => of(true) });
    const groups = tab['groups']();
    await tab['edit'](groups[0], 0);
    expect(settings.loadInstances).toHaveBeenCalledTimes(2);
    expect(arr.get).not.toHaveBeenCalled();
    expect(seerr.get).not.toHaveBeenCalled();
    settings.loadSeerrInstance.mockRejectedValueOnce(new Error('Offline'));
    await tab['edit'](groups[2], 0);
    expect(tab['failed']()).toBe(true);
  });
});

describe('RemoveConnectionDialog', () => {
  it('offers cancellation, local removal and webhook cleanup', () => {
    const close = vi.fn();
    TestBed.configureTestingModule({ providers: [{ provide: MatDialogRef, useValue: { close } }] });
    const fixture = TestBed.createComponent(RemoveConnectionDialog);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector('h2')?.textContent?.trim()).toBe('Remove webhook');
    expect(root.querySelector('mat-dialog-content')?.textContent?.trim()).toBe('Also remove the LibManagarr webhook from this instance?');
    expect(root.querySelector('.dialog-header .close-button')?.getAttribute('aria-label')).toBe('Close');
    expect(root.querySelectorAll('mat-dialog-actions button')).toHaveLength(2);
    expect(root.querySelector('.danger-button')?.textContent?.trim()).toBe('Remove webhook');
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(close).toHaveBeenCalledExactlyOnceWith();
  });
});
