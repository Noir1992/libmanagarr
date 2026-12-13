import { signal, WritableSignal } from '@angular/core';
import type { MockInstance } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import { AppI18nService } from '../../../services/app-i18n.service';
import { AppSettingsService } from '../../../services/app-settings.service';
import { SettingsArrInstancesTabWidget } from './settings-arr-instances-tab.widget';
import { ArrWebhookApiService } from '../../../services/arr-webhook-api.service';
import { MatDialog } from '@angular/material/dialog';
import { of } from 'rxjs';

describe('SettingsInstancesTabWidget', () => {
  let fixture: ComponentFixture<SettingsArrInstancesTabWidget>;
  let snackBarOpenFromComponentSpy: MockInstance;
  let sonarrInstancesSignal: WritableSignal<
    {
      id: string;
      name: string;
      baseUrl: string;
      apiKey: string;
    }[]
  >;
  let radarrInstancesSignal: WritableSignal<
    {
      id: string;
      name: string;
      baseUrl: string;
      apiKey: string;
    }[]
  >;
  let seerrInstanceSignal: WritableSignal<{
    id: string;
    baseUrl: string;
    apiKey: string;
  } | null>;

  const sonarrInstances = [
    {
      id: 'sonarr-1',
      name: 'Instance',
      baseUrl: 'http://localhost',
      apiKey: 'secret',
    },
  ];

  const radarrInstances = [
    {
      id: 'radarr-1',
      name: 'Instance',
      baseUrl: 'http://localhost',
      apiKey: 'secret',
    },
  ];

  const i18nStub: Pick<AppI18nService, 't'> = {
    t: (key: string): string =>
      ({
        'settings.instancesTab': 'Instances',
        'settings.instancesTab.description': 'Instance settings',
        'settings.sonarr': 'Sonarr',
        'settings.radarr': 'Radarr',
        'settings.seerr': 'Seerr',
        'settings.addInstance': 'Add instance',
        'common.noInstanceConfigured': 'No instance configured',
        'settings.instanceName': 'Name',
        'settings.instanceUrl': 'URL',
        'settings.instanceUrl.info': 'URL info',
        'settings.instanceApiKey': 'API key',
        'settings.instanceApiKey.info': 'API key info',
        'settings.deleteSuccess': 'Deleted',
        'settings.deleteError': 'Delete error',
        'settings.unsavedChangesNewInstance': 'New instance',
        'common.info': 'info',
      })[key] ?? key,
  } as Pick<AppI18nService, 't'>;

  let settingsServiceStub: Pick<
    AppSettingsService,
    | 'loadInstances'
    | 'loadSeerrInstance'
    | 'deleteSonarrInstance'
    | 'deleteRadarrInstance'
    | 'deleteSeerrInstance'
    | 'sonarrInstances'
    | 'radarrInstances'
    | 'seerrInstance'
    | 'isSyncing'
  >;

  beforeEach(async () => {
    sonarrInstancesSignal = signal([...sonarrInstances]);
    radarrInstancesSignal = signal([...radarrInstances]);
    seerrInstanceSignal = signal(null);
    settingsServiceStub = {
      loadInstances: vi.fn().mockResolvedValue(undefined),
      loadSeerrInstance: vi.fn().mockResolvedValue(undefined),
      deleteSonarrInstance: vi.fn().mockImplementation(async (index: number) => {
        sonarrInstancesSignal.update((current) => current.filter((_, currentIndex) => currentIndex !== index));
      }),
      deleteRadarrInstance: vi.fn().mockImplementation(async (index: number) => {
        radarrInstancesSignal.update((current) => current.filter((_, currentIndex) => currentIndex !== index));
      }),
      deleteSeerrInstance: vi.fn().mockImplementation(async () => {
        seerrInstanceSignal.set(null);
      }),
      sonarrInstances: sonarrInstancesSignal,
      radarrInstances: radarrInstancesSignal,
      seerrInstance: seerrInstanceSignal,
      isSyncing: () => false,
    };

    await TestBed.configureTestingModule({
      imports: [SettingsArrInstancesTabWidget],
      providers: [
        {
          provide: ArrWebhookApiService,
          useValue: {
            get: vi.fn().mockResolvedValue({ configured: false, reachable: true, hasStoredIdentity: false, agentId: null }),
            remove: vi.fn().mockResolvedValue(undefined),
          },
        },
        { provide: AppI18nService, useValue: i18nStub },
        { provide: AppSettingsService, useValue: settingsServiceStub },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SettingsArrInstancesTabWidget);
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();
    snackBarOpenFromComponentSpy = vi.spyOn(fixture.debugElement.injector.get(MatSnackBar), 'openFromComponent');
  });

  it('renders both instance sections', () => {
    const compiled: HTMLElement = fixture.nativeElement as HTMLElement;

    expect(compiled.textContent).toContain('Instance settings');
    expect(compiled.textContent).toContain('Sonarr');
    expect(compiled.textContent).toContain('Radarr');
  });

  it('shows an empty state in both instance containers when no instances are configured', async () => {
    sonarrInstancesSignal.set([]);
    radarrInstancesSignal.set([]);
    const emptyFixture: ComponentFixture<SettingsArrInstancesTabWidget> = TestBed.createComponent(SettingsArrInstancesTabWidget);
    emptyFixture.detectChanges();
    await emptyFixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
    emptyFixture.detectChanges();

    const compiled: HTMLElement = emptyFixture.nativeElement as HTMLElement;
    const emptyStates: NodeListOf<HTMLElement> = compiled.querySelectorAll('.instance-empty-state');

    expect(emptyStates).toHaveLength(2);
    expect(emptyStates[0]?.textContent).toContain('No instance configured');
    expect(emptyStates[1]?.textContent).toContain('No instance configured');
    expect(compiled.querySelector('app-settings-arr-instance-card')).toBeNull();
  });

  it('adds a Sonarr instance locally', async () => {
    const initialLength: number = fixture.componentInstance['sonarrInstancesForm'].length;
    const addButton: HTMLButtonElement = fixture.nativeElement.querySelectorAll('.card-header .secondary-button')[1];
    addButton.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.componentInstance['sonarrInstancesForm']).toHaveLength(initialLength + 1);
  });

  it('removes a Radarr instance through the backend service', async () => {
    await fixture.componentInstance['removeRadarrInstanceAsync'](0);
    await fixture.whenStable();
    fixture.detectChanges();

    expect(settingsServiceStub.deleteRadarrInstance).toHaveBeenCalledTimes(1);
    expect(snackBarOpenFromComponentSpy).toHaveBeenCalled();
    expect(fixture.componentInstance['radarrInstancesForm']).toHaveLength(0);
  });

  it('removes a new Sonarr instance locally without calling the backend', async () => {
    await fixture.componentInstance['addSonarrInstanceAsync']();

    await fixture.componentInstance['removeSonarrInstanceAsync'](1);
    await fixture.whenStable();
    fixture.detectChanges();

    expect(settingsServiceStub.deleteSonarrInstance).not.toHaveBeenCalled();
    expect(fixture.componentInstance['sonarrInstancesForm']).toHaveLength(1);
  });

  it('cancelling removal with a stored hook keeps both the instance and its ARR agent', async () => {
    const webhooks = TestBed.inject(ArrWebhookApiService);
    vi.mocked(webhooks.get).mockResolvedValue({
      configured: true,
      reachable: true,
      hasStoredIdentity: true,
      agentId: 7,
      agentName: 'LibManagarr',
      callbackMatches: true,
      ownershipConflict: false,
      eventNames: [],
      duplicates: 0,
      callbackUrl: 'http://app/api/integrations/arr-events/sonarr-1',
    });
    vi.spyOn(TestBed.inject(MatDialog), 'open').mockReturnValue({ afterClosed: () => of(undefined) } as never);
    await fixture.componentInstance['removeSonarrInstanceAsync'](0);
    expect(settingsServiceStub.deleteSonarrInstance).not.toHaveBeenCalled();
    expect(webhooks.remove).not.toHaveBeenCalled();
    expect(fixture.componentInstance['sonarrInstancesForm']).toHaveLength(1);
  });

  it.each(['instanceOnly', 'removeAgent'])('honours the %s choice when deleting an instance', async (choice) => {
    const webhooks = TestBed.inject(ArrWebhookApiService);
    vi.mocked(webhooks.get).mockResolvedValue({
      configured: true,
      reachable: true,
      hasStoredIdentity: true,
      agentId: 7,
      agentName: 'LibManagarr',
      callbackMatches: true,
      ownershipConflict: false,
      eventNames: [],
      duplicates: 0,
      callbackUrl: 'http://app/api/integrations/arr-events/sonarr-1',
    });
    vi.spyOn(TestBed.inject(MatDialog), 'open').mockReturnValue({ afterClosed: () => of(choice) } as never);
    await fixture.componentInstance['removeSonarrInstanceAsync'](0);
    expect(settingsServiceStub.deleteSonarrInstance).toHaveBeenCalledExactlyOnceWith(0);
    expect(webhooks.remove).toHaveBeenCalledTimes(choice === 'removeAgent' ? 1 : 0);
  });

  it('an unreachable ARR cannot prevent instance deletion after cleanup is requested', async () => {
    const webhooks = TestBed.inject(ArrWebhookApiService);
    vi.mocked(webhooks.get).mockResolvedValue({
      configured: false,
      reachable: false,
      hasStoredIdentity: true,
      agentId: 7,
      agentName: null,
      callbackMatches: false,
      ownershipConflict: false,
      eventNames: [],
      duplicates: 0,
      callbackUrl: 'http://app/api/integrations/arr-events/sonarr-1',
    });
    vi.mocked(webhooks.remove).mockRejectedValue(new Error('ARR unavailable'));
    vi.spyOn(TestBed.inject(MatDialog), 'open').mockReturnValue({ afterClosed: () => of('removeAgent') } as never);
    await fixture.componentInstance['removeSonarrInstanceAsync'](0);
    expect(webhooks.remove).toHaveBeenCalledExactlyOnceWith('Sonarr', 'sonarr-1');
    expect(settingsServiceStub.deleteSonarrInstance).toHaveBeenCalledExactlyOnceWith(0);
    expect(snackBarOpenFromComponentSpy).toHaveBeenCalled();
    expect(fixture.componentInstance['sonarrInstancesForm']).toHaveLength(0);
  });

  it('discards pending instance edits when navigation is confirmed', () => {
    const confirmTarget: typeof globalThis & {
      confirm: (message?: string) => boolean;
    } = globalThis as typeof globalThis & {
      confirm: (message?: string) => boolean;
    };
    vi.spyOn(confirmTarget, 'confirm').mockReturnValue(true);

    fixture.componentInstance['sonarrInstancesForm'].at(0).controls.name.setValue('Changed');
    fixture.componentInstance['sonarrInstancesForm'].at(0).controls.name.markAsDirty();

    expect(fixture.componentInstance.canDeactivate()).toBe(true);
    expect(fixture.componentInstance['sonarrInstancesForm'].at(0).controls.name.getRawValue()).toBe('Instance');
    expect(fixture.componentInstance['sonarrInstancesForm'].dirty).toBe(false);
  });

  it('renders the Seerr section with its own configuration card', () => {
    const compiled: HTMLElement = fixture.nativeElement as HTMLElement;

    expect(compiled.textContent).toContain('Seerr');
    expect(compiled.querySelectorAll('app-settings-seerr-card')).toHaveLength(1);
  });

  it('removes the Seerr configuration through the backend service', async () => {
    seerrInstanceSignal.set({ id: 'seerr-1', baseUrl: 'http://localhost:5055', apiKey: 'secret' });

    await fixture.componentInstance['removeSeerrInstanceAsync']();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(settingsServiceStub.deleteSeerrInstance).toHaveBeenCalledTimes(1);
    expect(snackBarOpenFromComponentSpy).toHaveBeenCalled();
    expect(fixture.componentInstance['seerrFormState']().controls.id.getRawValue()).toBe('');
  });
});
