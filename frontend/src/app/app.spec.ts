import { AppSettingsService } from './services/app-settings.service';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivityService } from './services/activity.service';
import { WebhookIssuesService } from './services/webhook-issues.service';
import { MatTooltip } from '@angular/material/tooltip';
import { tooltipMessage } from './testing/tooltip-message';
import { SymlinkService } from './services/symlink.service';
import { SymlinkLiveService } from './services/symlink-live.service';
import { AuthService } from './services/auth.service';
import type { MockInstance } from 'vitest';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { computed, signal, WritableSignal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';
import { QueuePage } from './pages/queue/queue.page';
import { QueueApiService } from './services/queue-api.service';
import { ReleaseOverview } from './interfaces/releases/release-overview';
import { ReleaseVersion } from './interfaces/releases/release-version';
import { ReleasesService } from './services/releases.service';
import { RequestLiveService } from './services/request-live.service';
import { QueueLiveService } from './services/queue-live.service';
import { AppI18nService } from './services/app-i18n.service';
import { App } from './app';
import { appRoutes } from './app.routes';

const NAVIGATION_OPEN_STORAGE_KEY: string = 'navigation:open';

describe('App', () => {
  let overview: WritableSignal<ReleaseOverview | null>;
  let releasesService: ReleasesService;

  beforeEach(async () => {
    globalThis.localStorage.removeItem(NAVIGATION_OPEN_STORAGE_KEY);
    overview = signal<ReleaseOverview | null>(null);
    releasesService = {
      overview,
      loading: signal<boolean>(false),
      loadError: signal<string | null>(null),
      versions: computed((): readonly ReleaseVersion[] => overview()?.versions ?? []),
      currentVersion: computed((): string => overview()?.currentVersion ?? ''),
      updateAvailable: computed((): boolean => overview()?.updateAvailable ?? false),
      loadAsync: async (): Promise<void> => undefined,
      loadOnceAsync: async (): Promise<void> => undefined,
    } as unknown as ReleasesService;

    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideHttpClient(withXhr()), provideRouter(appRoutes), { provide: ReleasesService, useValue: releasesService }],
    }).compileComponents();
  });

  it.each([false, true])('aligns the version icon and text with the logout button (narrow=%s)', async (narrow) => {
    stubNarrowViewport(narrow);
    overview.set(overviewWith('1.3.0', false));

    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();

    const root: HTMLElement = fixture.nativeElement;
    if (narrow) {
      root.querySelector<HTMLButtonElement>('.mobile-header .navigation-toggle')!.click();
      await fixture.whenStable();
    }
    const versionEntry = root.querySelector<HTMLElement>('.navigation-version')!;
    const left = (selector: string) => root.querySelector(selector)!.getBoundingClientRect().left;

    expect(versionEntry?.getAttribute('href')).toContain('/releases');
    expect(versionEntry?.getAttribute('aria-label')).toBe("What's new");
    expect(versionEntry.querySelector('.navigation-label')?.textContent).toBe('Version: 1.3.0');
    expect(versionEntry.querySelector('mat-icon')?.textContent?.trim()).toBe('info');
    expect(left('.navigation-version mat-icon')).toBe(left('.navigation-logout mat-icon'));
    expect(left('.navigation-version .navigation-label')).toBe(left('.navigation-logout .navigation-label'));
  });

  it.each([false, true])('shows the full accessible pending count with both badges (narrow=%s)', async (narrow) => {
    stubNarrowViewport(narrow);
    overview.set(overviewWith('1.3.0', true));
    const live = TestBed.inject(RequestLiveService);
    live.snapshot.set({ generation: 'one', revision: 1, pending: 1234, checkedAt: null, status: 'ok' });
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    for (let i = 0; i < 2; i++) {
      const header = root.querySelector(narrow && i === 0 ? '.mobile-header' : '.app-header')!;
      const toggle = header.querySelector<HTMLButtonElement>('.navigation-toggle')!;
      const logo = header.querySelector<HTMLElement>('.app-logo')!;
      expect(toggle.querySelector('mat-icon')).toBeNull();
      expect(logo.checkVisibility()).toBe(true);
      expect(logo.querySelector('mat-icon')).toBeNull();
      expect(root.querySelectorAll('.notification-toggle')).toHaveLength(1);
      const bell = root.querySelector<HTMLElement>(narrow ? '.mobile-header .notification-toggle' : '.app-header .notification-toggle')!;
      const badge = bell.querySelector<HTMLElement>('.notification-info')!;
      expect(badge.textContent?.trim()).toBe('info');
      expect(getComputedStyle(badge).color).toBe('rgb(250, 204, 21)');
      expect(badge.getAttribute('aria-hidden')).toBe('true');
      expect(toggle.getAttribute('aria-label')).toContain('1234 pending requests');
      expect(root.querySelector('a[href="/requests"]')?.getAttribute('aria-label')).toContain('1234');
      expect(root.querySelector('a[href="/requests"] .navigation-count')?.textContent?.trim()).toBe('999+');
      const update = bell.querySelector<HTMLElement>('.notification-update')!;
      expect(getComputedStyle(badge).bottom).toBe('0px');
      for (const indicator of [badge, update]) {
        expect(indicator.getBoundingClientRect().right).toBeCloseTo(bell.getBoundingClientRect().right + 4);
      }
      expect(getComputedStyle(update).top).toBe('0px');
      expect(badge.getBoundingClientRect().top).toBeGreaterThanOrEqual(update.getBoundingClientRect().bottom);
      toggle.click();
      await fixture.whenStable();
    }
    live.snapshot.set({ generation: 'one', revision: 2, pending: 0, checkedAt: null, status: 'ok' });
    await fixture.whenStable();
    expect(root.querySelector('.notification-info')).toBeNull();
    expect(root.querySelector('a[href="/requests"] .navigation-count')).toBeNull();
  });

  it('places smaller request, queue and symlink counts over the bottom right of the collapsed desktop icons', async () => {
    stubNarrowViewport(false);
    TestBed.inject(RequestLiveService).snapshot.set({ generation: 'one', revision: 1, pending: 1234, checkedAt: null, status: 'ok' });
    TestBed.inject(QueueLiveService).snapshot.set({ count: 3, stale: false });
    vi.spyOn(TestBed.inject(SymlinkService), 'pendingCount').mockReturnValue(12);
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();

    const sidebar = fixture.nativeElement.querySelector('.app-sidebar') as HTMLElement;
    sidebar.style.transition = 'none';
    const links = sidebar.querySelectorAll('a[href="/requests"], a[href="/queue"], a[href="/symlinks"]');
    const badge = (link: Element) => link.querySelector('.navigation-count')!.getBoundingClientRect();
    const expandedHeights = Array.from(links, (link) => badge(link).height);
    sidebar.querySelector<HTMLButtonElement>('.navigation-toggle')!.click();
    await fixture.whenStable();

    expect(links).toHaveLength(3);
    links.forEach((link, index) => {
      const icon = link.querySelector('mat-icon')!.getBoundingClientRect();
      expect(tooltipMessage(link.querySelector('.navigation-count'))).toBe('');
      expect(tooltipMessage(link)).toBe(link.getAttribute('aria-label'));
      const count = badge(link);
      expect(count.height).toBeLessThan(expandedHeights[index]);
      expect(count.left).toBeLessThan(icon.right);
      expect(count.right).toBeGreaterThan(icon.right);
      expect(count.top).toBeLessThan(icon.bottom);
      expect(count.bottom).toBeGreaterThan(icon.bottom);
      expect(count.right).toBeLessThanOrEqual(link.getBoundingClientRect().right);
    });
  });

  it('updates the bell, tooltip and accessible menu labels for pending symlink suggestions', async () => {
    stubNarrowViewport(false);
    const pending = signal(1);
    vi.spyOn(TestBed.inject(SymlinkService), 'pendingCount').mockImplementation(() => pending());
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    const bell = root.querySelector<HTMLElement>('.notification-toggle')!;
    const link = root.querySelector('a[href="/symlinks"]')!;
    const badge = () => link.querySelector('.navigation-count');

    expect(bell.querySelector('.notification-info')?.textContent?.trim()).toBe('info');
    expect(tooltipMessage(bell)).toBe('1 pending symlink suggestion');
    expect(badge()?.textContent?.trim()).toBe('1');
    expect(root.querySelector('.navigation-toggle')?.getAttribute('aria-label')).toContain(tooltipMessage(bell));

    pending.set(1234);
    TestBed.inject(QueueLiveService).snapshot.set({ count: 2, stale: false });
    await fixture.whenStable();
    expect(bell.querySelectorAll('.notification-info')).toHaveLength(1);
    expect(tooltipMessage(bell)).toBe('2 queue items\n1234 pending symlink suggestions');
    expect(badge()?.textContent?.trim()).toBe('999+');
    expect(link.getAttribute('aria-label')).toContain('1234 pending symlink suggestions');

    pending.set(0);
    TestBed.inject(QueueLiveService).snapshot.set({ count: 0, stale: false });
    await fixture.whenStable();
    expect(badge()).toBeNull();
    expect(bell.querySelector('.notification-info')).toBeNull();
    expect(tooltipMessage(bell)).toBe('');
  });

  it.each([false, true])('uses singular request and queue labels for one item (stale=%s)', async (stale) => {
    stubNarrowViewport(false);
    TestBed.inject(RequestLiveService).snapshot.set({
      generation: 'one',
      revision: 1,
      pending: 1,
      checkedAt: null,
      status: stale ? 'unreachable' : 'ok',
    });
    TestBed.inject(QueueLiveService).snapshot.set({ count: 1, stale });
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    const triggers = fixture.debugElement.queryAll(By.css('.notification-toggle, .navigation-item, .navigation-count'));
    for (const trigger of triggers) {
      expect(trigger.injector.get(MatTooltip).position).toBe('right');
    }
    const suffix = stale ? ' (out of date)' : '';
    const request = '1 pending request' + suffix;
    const queue = '1 queue item' + suffix;
    expect(tooltipMessage(root.querySelector<HTMLElement>('.notification-toggle'))).toBe(request + '\n' + queue);
    expect(tooltipMessage(root.querySelector<HTMLElement>('a[href="/requests"] .navigation-count'))).toBe(request);
    expect(tooltipMessage(root.querySelector<HTMLElement>('a[href="/queue"] .navigation-count'))).toBe(queue);
  });

  it('marks the queue entry and the bell for a queue alone', async () => {
    stubNarrowViewport(false);
    TestBed.inject(QueueLiveService).snapshot.set({ count: 1234, stale: false });
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    const toggle = root.querySelector<HTMLButtonElement>('.navigation-toggle')!;
    const bell = root.querySelector<HTMLElement>('.notification-toggle')!;

    expect(root.querySelector('a[href="/queue"] .navigation-count')?.textContent?.trim()).toBe('999+');
    expect(root.querySelector('a[href="/queue"]')?.getAttribute('aria-label')).toContain('1234 queue items');
    expect(tooltipMessage(root.querySelector('a[href="/queue"] .navigation-count'))).toContain('1234 queue items');
    expect(root.querySelector('a[href="/requests"] .navigation-count')).toBeNull();
    // The single mark on the bell stands for whichever count is up, so its hint names this one.
    expect(bell.querySelector('.notification-info')?.textContent?.trim()).toBe('info');
    expect(tooltipMessage(bell)).toContain('1234 queue items');
    expect(toggle.getAttribute('aria-label')).toContain('1234 queue items');
  });

  it('dimms the queue mark and admits the count is out of date', async () => {
    TestBed.inject(QueueLiveService).snapshot.set({ count: 3, stale: true });
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;

    expect(root.querySelector('a[href="/queue"] .navigation-count')?.classList.contains('is-stale')).toBe(true);
    expect(root.querySelector('.notification-info')?.classList.contains('is-stale')).toBe(true);
    expect(tooltipMessage(root.querySelector<HTMLElement>('.notification-toggle'))).toContain('3 queue items (out of date)');
  });

  it('leaves the queue mark away while the queue is empty', async () => {
    TestBed.inject(QueueLiveService).snapshot.set({ count: 0, stale: false });
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;

    expect(root.querySelector('a[href="/queue"] .navigation-count')).toBeNull();
    expect(root.querySelector('.notification-info')).toBeNull();
    expect(tooltipMessage(root.querySelector<HTMLElement>('.notification-toggle'))).toBe('');
  });

  it('combines live activity and release dots in the tab icon and restores the logo on sign-out', async () => {
    const auth = signal<'anonymous' | 'authenticated'>('anonymous');
    TestBed.overrideProvider(AuthService, { useValue: { state: auth } });
    vi.spyOn(TestBed.inject(AppSettingsService), 'loadInstances').mockResolvedValue(undefined);
    const requests = TestBed.inject(RequestLiveService);
    const queue = TestBed.inject(QueueLiveService);
    for (const live of [requests, queue, TestBed.inject(SymlinkLiveService)]) {
      vi.spyOn(live, 'start').mockImplementation(() => undefined);
    }
    const suggestions = signal(0);
    vi.spyOn(TestBed.inject(SymlinkService), 'pendingCount').mockImplementation(() => suggestions());

    const link = document.createElement('link');
    link.rel = 'icon';
    link.type = 'image/svg+xml';
    link.href = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"/>');
    const original = link.href;
    document.head.prepend(link);
    try {
      overview.set(overviewWith('1.3.0', true));
      const fixture = TestBed.createComponent(App);
      await fixture.whenStable();
      expect(link.href).toBe(original);
      auth.set('authenticated');
      await vi.waitFor(() => expect(link.href).toMatch(/^data:image\/png/));
      const update = link.href;

      requests.snapshot.set({ generation: 'one', revision: 1, pending: 2, checkedAt: null, status: 'ok' });
      await fixture.whenStable();
      const both = link.href;
      overview.set(overviewWith('1.4.0', false));
      await fixture.whenStable();
      const pending = link.href;
      expect(new Set([original, update, both, pending]).size).toBe(4);

      requests.snapshot.set(null);
      await fixture.whenStable();
      expect(link.href).toBe(original);
      queue.snapshot.set({ count: 1, stale: false });
      await fixture.whenStable();
      expect(link.href).toBe(pending);
      queue.snapshot.set(null);
      suggestions.set(1);
      await fixture.whenStable();
      expect(link.href).toBe(pending);
      auth.set('anonymous');
      await fixture.whenStable();
      expect(link.href).toBe(original);
      expect(link.type).toBe('image/svg+xml');
    } finally {
      link.remove();
    }
  });

  it('raises the update icon only while a newer stable release exists', () => {
    overview.set(overviewWith('1.3.0', false));

    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();

    const versionIcon = () => fixture.nativeElement.querySelector('.navigation-version mat-icon:only-of-type');
    expect(versionIcon()?.textContent?.trim()).toBe('info');
    expect(fixture.nativeElement.querySelector('.notification-update')).toBeNull();

    overview.set(overviewWith('1.3.0', true));
    fixture.detectChanges();

    expect(versionIcon()?.textContent?.trim()).toBe('download');
    expect(fixture.nativeElement.querySelector('.notification-update')?.textContent?.trim()).toBe('download');

    overview.set(overviewWith('1.4.0', false));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.notification-update')).toBeNull();
    expect(versionIcon()?.textContent?.trim()).toBe('info');
  });

  it.each([
    { update: false, pending: 0, queue: 0 },
    { update: true, pending: 0, queue: 0 },
    { update: false, pending: 4, queue: 0 },
    { update: true, pending: 4, queue: 0 },
    { update: false, pending: 0, queue: 2 },
    { update: true, pending: 0, queue: 2 },
    { update: false, pending: 4, queue: 2 },
    { update: true, pending: 4, queue: 2 },
  ])(
    'combines all active menu hints in the bell tooltip (update=$update, pending=$pending, queue=$queue)',
    async ({ update, pending, queue }) => {
      overview.set(overviewWith('1.3.0', update));
      TestBed.inject(RequestLiveService).snapshot.set({ generation: 'one', revision: 1, pending, checkedAt: null, status: 'ok' });
      TestBed.inject(QueueLiveService).snapshot.set({ count: queue, stale: false });
      const fixture = TestBed.createComponent(App);
      await fixture.whenStable();
      const root: HTMLElement = fixture.nativeElement;
      const toggle = root.querySelector<HTMLButtonElement>('.navigation-toggle')!;
      const bell = root.querySelector<HTMLElement>('.notification-toggle')!;
      const i18n = TestBed.inject(AppI18nService);
      expect(tooltipMessage(bell).includes(i18n.t('releases.updateAvailable'))).toBe(update);
      expect(tooltipMessage(bell).includes('4 pending requests')).toBe(pending > 0);
      expect(tooltipMessage(bell).includes('2 queue items')).toBe(queue > 0);
      expect(toggle.getAttribute('aria-label')?.includes(i18n.t('releases.updateAvailable'))).toBe(update);
      expect(root.querySelector('.notification-info')?.hasAttribute('title') ?? false).toBe(false);
      expect(bell.querySelectorAll('.notification-info')).toHaveLength(pending > 0 || queue > 0 ? 1 : 0);
    },
  );

  it('closes the mobile drawer so a logout failure stays visible', async () => {
    stubNarrowViewport(true);
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    fixture.nativeElement.querySelector('.navigation-toggle').click();
    await fixture.whenStable();
    expect(isNavigationOpen(fixture)).toBe(true);
    const logout = vi.spyOn(TestBed.inject(AuthService), 'logoutAsync').mockRejectedValue(new Error('network unavailable'));
    const button = fixture.nativeElement.querySelector('.navigation-logout');
    expect(button.getAttribute('aria-label')).toBe('Log out');
    button.click();
    await fixture.whenStable();
    expect(logout).toHaveBeenCalledTimes(1);
    expect(isNavigationOpen(fixture)).toBe(false);
    expect(fixture.nativeElement.querySelector('[role="alert"]')?.textContent).toContain('Sign-out failed');
  });

  it('should create the app', () => {
    const fixture: ComponentFixture<App> = TestBed.createComponent(App);
    const app: App = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('should render the router outlet shell', async () => {
    const fixture: ComponentFixture<App> = TestBed.createComponent(App);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('router-outlet')).toBeTruthy();
  });

  it('should render the fixed navigation shell', () => {
    stubNarrowViewport(false);
    const fixture: ComponentFixture<App> = TestBed.createComponent(App);
    fixture.detectChanges();

    const compiled: HTMLElement = fixture.nativeElement as HTMLElement;
    const navigationItem: Element | null = compiled.querySelector('.navigation-item');
    const logoutButton: Element | null = compiled.querySelector('.navigation-logout');

    expect(compiled.querySelector('.app-sidebar > .app-header .app-logo + .app-title + app-notification-menu')).toBeTruthy();
    expect(compiled.querySelectorAll('.main-navigation > hr')).toHaveLength(2);
    expect(compiled.querySelector('a[href="/calendar"] + hr + a[href="/requests"]')).toBeTruthy();
    expect(compiled.querySelector('a[href="/symlinks"] + hr + a[href="/logs"]')).toBeTruthy();
    expect(compiled.querySelector('a[href="/settings"] + .navigation-logout')).toBe(logoutButton);
    expect(compiled.querySelector('.main-navigation')?.lastElementChild?.matches('.navigation-version')).toBe(true);
    expect(compiled.querySelector('.app-title')?.textContent).toContain('LibManagarr');
    expect(navigationItem?.textContent).toContain('Library');
    expect(logoutButton).toBeTruthy();
  });

  it('should open the navigation by default on a wide viewport', () => {
    stubNarrowViewport(false);
    const fixture: ComponentFixture<App> = TestBed.createComponent(App);
    fixture.detectChanges();

    expect(isNavigationOpen(fixture)).toBe(true);
  });

  it.each([true, false])('loads names for notifications on sign-in and tolerates missing metadata (available=%s)', async (available) => {
    stubNarrowViewport(false);
    const auth = signal<'anonymous' | 'authenticated'>('anonymous');
    TestBed.configureTestingModule({ providers: [provideHttpClientTesting()] });
    TestBed.overrideProvider(AuthService, { useValue: { state: auth } });
    const http = TestBed.inject(HttpTestingController);
    const live = TestBed.inject(SymlinkLiveService);
    for (const service of [live, TestBed.inject(RequestLiveService), TestBed.inject(QueueLiveService)]) {
      vi.spyOn(service, 'start').mockImplementation(() => undefined);
    }
    const subscribe = vi.spyOn(live, 'subscribeArea');
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    http.expectNone('/api/settings/instances');
    auth.set('authenticated');
    fixture.detectChanges();
    const metadata = http.expectOne('/api/settings/instances');
    const refresh = subscribe.mock.calls[0][1]();
    http.expectOne('/api/settings/webhook-issues').flush([{ kind: 'Sonarr', instanceId: 'one', reason: 'WebhookMissing' }]);
    await refresh;
    if (available) metadata.flush({ sonarrInstances: [{ id: 'one', name: 'Series' }], radarrInstances: [] });
    else metadata.flush(null, { status: 503, statusText: 'Unavailable' });
    await fixture.whenStable();
    fixture.nativeElement.querySelector('.notification-toggle').click();
    await fixture.whenStable();
    expect(document.querySelector('[role="menu"]')?.textContent).toContain(available ? 'Sonarr · Series' : 'Sonarr · one');
  });

  it('opens the releases page from the update notification', async () => {
    stubNarrowViewport(false);
    overview.set(overviewWith('1.3.0', true));
    TestBed.overrideProvider(AuthService, { useValue: { state: signal('authenticated') } });
    for (const service of [TestBed.inject(SymlinkLiveService), TestBed.inject(RequestLiveService), TestBed.inject(QueueLiveService)]) {
      vi.spyOn(service, 'start').mockImplementation(() => undefined);
    }
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    fixture.nativeElement.querySelector('.notification-toggle').click();
    await fixture.whenStable();
    document.querySelector<HTMLAnchorElement>('[role="menu"] a[href="/releases"]')!.click();
    await fixture.whenStable();
    expect(TestBed.inject(Router).url).toBe('/releases');
    expect(fixture.nativeElement.querySelector('app-releases-page')).toBeTruthy();
  });

  it('links an available update to releases without adding a yellow indicator', async () => {
    stubNarrowViewport(false);
    overview.set({
      ...overviewWith('1.3.0', true),
      versions: [
        {
          version: '1.4.0',
          tag: 'v1.4.0',
          publishedAt: '',
          notes: null,
          url: '',
          isPrerelease: false,
          isCurrent: false,
          isNewerThanCurrent: true,
        },
      ],
    });
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const bell: HTMLButtonElement = fixture.nativeElement.querySelector('.notification-toggle');
    expect(bell.getAttribute('aria-label')).toContain('(1)');
    expect(bell.querySelector('.notification-info')).toBeNull();
    bell.click();
    await fixture.whenStable();
    const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
    const link = menu.querySelector('a[href="/releases"]')!;
    expect(getComputedStyle(menu.querySelector('.mat-mdc-menu-content')!).paddingBlock).toBe('0px');
    expect(getComputedStyle(link).paddingInline).toBe('10px');
    expect(link.textContent).toContain('New version available');
    expect(link.textContent).toContain('1.4.0');
    expect(menu.querySelector('button')).toBeNull();
    overview.set(overviewWith('1.4.0', false));
    await fixture.whenStable();
    expect(menu.querySelector('a')).toBeNull();
    expect(menu.textContent).toContain('No active notifications or tasks');
  });

  it('groups problems, updates, actions and tasks with direct links and live progress', async () => {
    stubNarrowViewport(false);
    overview.set(overviewWith('1.3.0', true));
    TestBed.configureTestingModule({ providers: [provideHttpClientTesting()] });
    const startedAt = new Date(Date.now() - 125000).toISOString();
    const activities = signal<ReturnType<ActivityService['activities']>>([
      { type: 'task', taskKey: 'arrDataSync', state: 'running', startedAt, progress: { completed: 2, total: 5 } },
      { type: 'instanceSync', kind: 'Sonarr', instanceId: 'one', state: 'running', startedAt: new Date().toISOString() },
    ]);
    TestBed.overrideProvider(ActivityService, {
      useValue: {
        activities,
        failedTasks: signal(['webhookCheck']),
        syncTimes: signal([{ kind: 'sonarr', instanceId: 'one', syncedAt: new Date(2026, 11, 29, 17, 6).toISOString() }]),
      },
    });
    const loading = TestBed.inject(AppSettingsService).load();
    TestBed.inject(HttpTestingController)
      .expectOne('/api/settings/general')
      .flush({ language: 'En', theme: 'System', dateFormat: 'YearMonthDay', timeFormat: 'Hour24' });
    await loading;
    TestBed.inject(QueueLiveService).snapshot.set({ count: 4, blockedCount: 2, stale: true });
    TestBed.inject(RequestLiveService).snapshot.set({ generation: 'one', revision: 1, pending: 3, checkedAt: null, status: 'unreachable' });
    vi.spyOn(TestBed.inject(SymlinkService), 'pendingCount').mockReturnValue(2);
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    fixture.nativeElement.querySelector('.notification-toggle').click();
    await fixture.whenStable();
    const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
    expect(Array.from(menu.querySelectorAll('.section-title'), (el) => el.textContent?.trim())).toEqual([
      'Problems',
      'Updates',
      'Pending actions',
      'Running tasks',
    ]);
    expect(menu.textContent).toContain('2 blocked downloads');
    expect(menu.textContent).toContain('Instance unreachable');
    expect(menu.textContent).toContain('Data is out of date');
    expect(menu.querySelector('a[href="/settings?tab=tasks"]')?.textContent).toContain('Failed');
    expect(menu.querySelector('a[href="/requests"]')?.textContent).toContain('3 pending requests');
    expect(menu.querySelector('a[href="/symlinks"]')?.textContent).toContain('2 pending symlink suggestions');
    expect(menu.querySelectorAll('a[href="/queue"]')).toHaveLength(2);
    expect(menu.textContent).toContain('Running for 2 min');
    expect(menu.textContent).toContain('Last successful sync: 2026-12-29, 17:06');
    expect(menu.textContent).toContain('2 of 5 processed');
    expect(menu.querySelector('progress')?.position).toBe(0.4);
  });

  it('shows stale data even without a previous count and clears recovered issues', async () => {
    const queue = TestBed.inject(QueueLiveService);
    queue.snapshot.set({ count: 0, stale: true });
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    fixture.nativeElement.querySelector('.notification-toggle').click();
    await fixture.whenStable();
    const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
    expect(menu.querySelector('a[href="/queue"]')?.textContent).toContain('Data is out of date');
    queue.snapshot.set({ count: 1, stale: true, failedReads: [{ kind: 'Sonarr', instanceId: 'offline' }] });
    await fixture.whenStable();
    expect(menu.querySelector('a[href="/settings?tab=connections"]')?.textContent).toContain('Sonarr · offline');
    queue.snapshot.set({ count: 0, stale: false });
    await fixture.whenStable();
    expect(menu.querySelector('.section-title')).toBeNull();
    expect(menu.textContent).toContain('No active notifications or tasks');
  });

  it('groups queued and running instances under the sync task regardless of activity order', async () => {
    stubNarrowViewport(false);
    const activities = signal<ReturnType<ActivityService['activities']>>([
      { type: 'instanceSync', kind: 'Sonarr', instanceId: 'one', state: 'queued' },
      { type: 'task', taskKey: 'webhookCheck', state: 'running' },
      { type: 'task', taskKey: 'arrDataSync', state: 'running' },
      { type: 'instanceSync', kind: 'Sonarr', instanceId: 'another', state: 'queued' },
      { type: 'instanceSync', kind: 'Radarr', instanceId: 'two', state: 'running' },
    ]);
    TestBed.overrideProvider(ActivityService, { useValue: { activities, failedTasks: signal([]), syncTimes: signal([]) } });
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    fixture.nativeElement.querySelector('.notification-toggle').click();
    await fixture.whenStable();
    const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
    const group = menu.querySelector('[role="group"]')!;
    expect(group.textContent).not.toContain('Webhook check');
    const links = group.querySelectorAll('a');
    expect(links).toHaveLength(4);
    expect(links[0].textContent).toContain('Update Sonarr/Radarr data');
    expect(links[0].href).toContain('/settings?tab=tasks');
    expect(links[1].href).toContain('/settings?tab=connections');
    expect(links[1].textContent).toContain('Radarr · two');
    expect(links[2].textContent).toContain('Sonarr · one');
    expect(links[3].textContent).toContain('Sonarr · another');
    expect(group.querySelectorAll('progress')).toHaveLength(2);
    activities.set([{ type: 'task', taskKey: 'arrDataSync', state: 'running' }]);
    await fixture.whenStable();
    expect(menu.querySelectorAll('a')).toHaveLength(1);
    expect(group.querySelectorAll('progress')).toHaveLength(1);
  });

  it('keeps the open notification menu and indicator in sync with current items', async () => {
    stubNarrowViewport(false);
    const activities = signal<ReturnType<ActivityService['activities']>>([]);
    const issues = signal<ReturnType<WebhookIssuesService['issues']>>([]);
    TestBed.overrideProvider(ActivityService, { useValue: { activities, failedTasks: signal([]), syncTimes: signal([]) } });
    TestBed.overrideProvider(WebhookIssuesService, { useValue: { issues } });
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    const bell = root.querySelector<HTMLButtonElement>('.notification-toggle')!;
    const title = root.querySelector<HTMLElement>('.app-title')!;
    expect(title.scrollWidth).toBeLessThanOrEqual(title.clientWidth);
    expect(bell.querySelector('.notification-info')).toBeNull();
    activities.set([
      { type: 'task', taskKey: 'webhookCheck', state: 'running' },
      { type: 'instanceSync', kind: 'Sonarr', instanceId: 'one', state: 'queued' },
    ]);
    await fixture.whenStable();
    expect(bell.querySelectorAll('.notification-info')).toHaveLength(1);
    bell.click();
    await fixture.whenStable();
    const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
    expect(getComputedStyle(menu.querySelector('mat-icon')!).color).toBe('rgb(96, 165, 250)');
    expect(menu.textContent).toContain('Webhook check');
    expect(menu.textContent).toContain('Sync queued');
    expect(menu.querySelectorAll('progress')).toHaveLength(1);
    expect(menu.querySelector('a')?.href).toContain('/settings?tab=tasks');
    activities.set([{ type: 'instanceSync', kind: 'Radarr', instanceId: 'two', state: 'running' }]);
    issues.set([{ kind: 'Seerr', instanceId: 's', reason: 'WebhookMissing', detail: null, firstDetectedAt: '', lastCheckedAt: '' }]);
    await fixture.whenStable();
    TestBed.inject(QueueLiveService).snapshot.set({ count: 1, stale: false });
    await fixture.whenStable();
    expect(bell.querySelectorAll('.notification-info')).toHaveLength(1);
    TestBed.inject(QueueLiveService).snapshot.set({ count: 0, stale: false });
    await fixture.whenStable();
    const icons = menu.querySelectorAll('mat-icon');
    expect(getComputedStyle(icons[0]).color).toBe('rgb(250, 204, 21)');
    expect(getComputedStyle(icons[1]).color).toBe('rgb(96, 165, 250)');
    expect(menu.textContent).toContain('Sync in progress');
    expect(menu.textContent).toContain('Webhook missing or disabled');
    activities.set([]);
    await fixture.whenStable();
    expect(bell.querySelectorAll('.notification-info')).toHaveLength(1);
    expect(menu.querySelector('progress')).toBeNull();
    issues.set([]);
    await fixture.whenStable();
    expect(menu.textContent).toContain('No active notifications or tasks');
    expect(menu.querySelector('a')).toBeNull();
    expect(bell.querySelector('.notification-info')).toBeNull();
  });

  it('shows the mobile header above the page while the drawer is closed', async () => {
    stubNarrowViewport(true);
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    const bounds = (selector: string) => root.querySelector(selector)!.getBoundingClientRect();

    expect(isNavigationOpen(fixture)).toBe(false);
    expect(root.querySelector('.main-navigation')?.checkVisibility({ visibilityProperty: true })).toBe(false);
    expect(root.querySelector('.app-title')?.textContent).toBe('LibManagarr');
    expect(bounds('.navigation-toggle').right).toBeLessThan(bounds('.app-logo').left);
    expect(bounds('.app-logo').right).toBeLessThan(bounds('.app-title').left);
    expect(bounds('.mobile-header').width).toBe(bounds('.app-content').width);
    expect(bounds('.mobile-header').bottom).toBe(bounds('.content-scroll').top);
  });

  it('should collapse the navigation from the toggle on a wide viewport', () => {
    stubNarrowViewport(false);
    const fixture: ComponentFixture<App> = TestBed.createComponent(App);
    fixture.detectChanges();

    const compiled: HTMLElement = fixture.nativeElement as HTMLElement;
    const toggleButton: HTMLButtonElement | null = compiled.querySelector<HTMLButtonElement>('.navigation-toggle');

    toggleButton?.click();
    fixture.detectChanges();

    expect(isNavigationOpen(fixture)).toBe(false);
    expect(compiled.querySelector('[inert]')).toBeNull();
    expect(compiled.querySelector('.app-title')).toBeNull();
    expect(compiled.querySelector('.app-logo')?.checkVisibility()).toBe(true);
    expect(getComputedStyle(compiled.querySelector('.app-header')!).flexDirection).toBe('column');
    const version = compiled.querySelector<HTMLAnchorElement>('.navigation-version')!;
    const settings = compiled.querySelector<HTMLAnchorElement>('.navigation-settings')!;
    expect(version.querySelector('mat-icon')?.textContent?.trim()).toBe('info');
    expect(version.offsetWidth).toBe(settings.offsetWidth);
    expect(version.offsetHeight).toBe(settings.offsetHeight);
    expect(version.scrollHeight).toBe(version.clientHeight);
    expect(getComputedStyle(version).borderRadius).toBe(getComputedStyle(settings).borderRadius);
    const links = compiled.querySelectorAll('.navigation-item');
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      expect(link.querySelector('mat-icon')?.checkVisibility()).toBe(true);
      expect(link.querySelector('.navigation-label')?.checkVisibility()).toBe(false);
      expect(link.getAttribute('aria-label')).toBeTruthy();
      expect(tooltipMessage(link)).toBeTruthy();
    }
  });

  it('keeps the desktop icons in their column throughout the width transition', async () => {
    stubNarrowViewport(false);
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const sidebar = fixture.nativeElement.querySelector('.app-sidebar') as HTMLElement;
    const toggle = sidebar.querySelector<HTMLButtonElement>('.navigation-toggle')!;
    const center = (element: Element) => {
      const { left, width } = element.getBoundingClientRect();
      return left + width / 2;
    };
    const positions = () => Array.from(sidebar.querySelectorAll('.app-logo, .navigation-item mat-icon'), center);
    const rowHeights = () => Array.from(sidebar.querySelectorAll<HTMLElement>('.navigation-item'), (item) => item.offsetHeight);
    const expanded = positions();
    const expandedHeights = rowHeights();
    sidebar.style.transition = 'none';
    sidebar.style.width = '224px';
    toggle.click();
    await fixture.whenStable();

    for (const width of ['224px', '140px', '56px']) {
      sidebar.style.width = width;
      expect(positions()).toEqual(expanded);
      expect(center(toggle)).toBe(expanded[0]);
      expect(center(sidebar.querySelector('.navigation-version mat-icon')!)).toBe(expanded[0]);
    }

    toggle.click();
    await fixture.whenStable();
    for (const width of ['56px', '140px', '224px']) {
      sidebar.style.width = width;
      expect(positions()).toEqual(expanded);
      expect(rowHeights()).toEqual(expandedHeights);
    }
  });

  it('should persist the wide navigation toggle and start closed on the next app start', () => {
    stubNarrowViewport(false);
    const fixture: ComponentFixture<App> = TestBed.createComponent(App);
    fixture.detectChanges();

    const toggleButton: HTMLButtonElement | null = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      '.navigation-toggle',
    );
    toggleButton?.click();
    fixture.detectChanges();

    expect(globalThis.localStorage.getItem(NAVIGATION_OPEN_STORAGE_KEY)).toBe('false');

    const nextFixture: ComponentFixture<App> = TestBed.createComponent(App);
    nextFixture.detectChanges();

    expect(isNavigationOpen(nextFixture)).toBe(false);
  });

  it('should not persist the navigation state on a narrow viewport', () => {
    stubNarrowViewport(true);
    const fixture: ComponentFixture<App> = TestBed.createComponent(App);
    fixture.detectChanges();

    const toggleButton: HTMLButtonElement | null = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      '.navigation-toggle',
    );
    toggleButton?.click();
    fixture.detectChanges();
    expect(isNavigationOpen(fixture)).toBe(true);
    expect(globalThis.localStorage.getItem(NAVIGATION_OPEN_STORAGE_KEY)).toBeNull();

    fixture.nativeElement.querySelector('.app-sidebar .navigation-toggle').click();
    fixture.detectChanges();
    expect(globalThis.localStorage.getItem(NAVIGATION_OPEN_STORAGE_KEY)).toBeNull();
  });

  it('should keep the navigation open after using a menu item on a wide viewport', () => {
    stubNarrowViewport(false);
    const fixture: ComponentFixture<App> = TestBed.createComponent(App);
    fixture.detectChanges();

    const compiled: HTMLElement = fixture.nativeElement as HTMLElement;

    fixture.componentInstance['closeNavigation']();
    fixture.detectChanges();

    expect(isNavigationOpen(fixture)).toBe(true);
    expect(compiled.querySelector('.navigation-backdrop')).toBeNull();
  });

  it('should close the narrow drawer after using a menu item', () => {
    stubNarrowViewport(true);
    const fixture: ComponentFixture<App> = TestBed.createComponent(App);
    fixture.detectChanges();

    const toggleButton: HTMLButtonElement | null = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      '.navigation-toggle',
    );
    toggleButton?.click();
    fixture.detectChanges();
    expect(isNavigationOpen(fixture)).toBe(true);

    fixture.componentInstance['closeNavigation']();
    fixture.detectChanges();

    expect(isNavigationOpen(fixture)).toBe(false);
  });

  it('keeps the mobile drawer and its backdrop above sticky page headers', async () => {
    stubNarrowViewport(true);
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    const header = document.createElement('div');
    header.style.cssText = 'position: sticky; top: 0; z-index: 100; height: 40px';
    root.querySelector('.content-scroll')!.append(header);
    const { left, right, top } = header.getBoundingClientRect();
    const y = top + 20;
    expect(document.elementFromPoint(left + 20, y)).toBe(header);

    root.querySelector<HTMLButtonElement>('.navigation-toggle')!.click();
    await fixture.whenStable();
    await Promise.all(
      root
        .querySelector('.app-sidebar')!
        .getAnimations()
        .map((animation) => animation.finished),
    );

    expect(document.elementFromPoint(left + 20, y)?.closest('.app-sidebar')).toBeTruthy();
    expect(document.elementFromPoint(right - 10, y)?.matches('.navigation-backdrop')).toBe(true);
  });

  it('should not render the navigation backdrop on a wide viewport', () => {
    stubNarrowViewport(false);
    const fixture: ComponentFixture<App> = TestBed.createComponent(App);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.navigation-backdrop')).toBeNull();
  });

  it('slides the mobile drawer over the fixed header and back off screen', async () => {
    stubNarrowViewport(true);
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    const drawer = root.querySelector<HTMLElement>('.app-sidebar')!;
    const header = root.querySelector<HTMLElement>('.mobile-header')!;
    const headerBounds = header.getBoundingClientRect();
    const toggle = async (container: HTMLElement) => {
      container.querySelector<HTMLButtonElement>('.navigation-toggle')!.click();
      await fixture.whenStable();
      await Promise.all(drawer.getAnimations().map((animation) => animation.finished));
      expect(header.getBoundingClientRect()).toEqual(headerBounds);
    };

    expect(drawer.getBoundingClientRect().right).toBe(0);
    await toggle(header);
    expect(drawer.inert).toBe(false);
    expect(header.inert).toBe(true);
    expect(drawer.getBoundingClientRect().left).toBe(0);
    await toggle(drawer);
    expect(drawer.inert).toBe(true);
    expect(header.inert).toBe(false);
    expect(drawer.getBoundingClientRect().right).toBe(0);
    expect(drawer.checkVisibility({ visibilityProperty: true })).toBe(false);
  });

  it('refreshes queue rows and the badge without destroying the page monitoring confirmed actions', async () => {
    const router = TestBed.inject(Router);
    router.resetConfig([{ path: 'queue', component: QueuePage }]);
    const api = TestBed.inject(QueueApiService);
    const rows = vi.spyOn(api, 'fetchQueue').mockReturnValue(of({ fetchedAt: '', instances: [] }));
    const count = vi.spyOn(api, 'fetchCount').mockReturnValue(of({ count: 3, stale: false }));
    const fixture = TestBed.createComponent(App);
    const reload = vi.spyOn(fixture.componentInstance, 'reloadPage').mockImplementation(() => undefined);
    fixture.detectChanges();
    await router.navigateByUrl('/queue?source=test#top');
    fixture.detectChanges();
    const page = fixture.debugElement.query(By.directive(QueuePage)).componentInstance;
    const live = TestBed.inject(QueueLiveService);
    live.start();
    try {
      expect(rows).toHaveBeenCalledOnce();
      expect(count).toHaveBeenCalledOnce();
      fixture.componentInstance['refreshPage']();
      expect(rows).toHaveBeenCalledTimes(2);
      expect(count).toHaveBeenCalledTimes(2);
      expect(reload).not.toHaveBeenCalled();
      expect(fixture.debugElement.query(By.directive(QueuePage)).componentInstance).toBe(page);
    } finally {
      live.stop();
    }
  });

  it('refreshes only on release after a deliberate single-finger pull from the top', () => {
    const fixture = TestBed.createComponent(App);
    const reload = vi.spyOn(fixture.componentInstance, 'reloadPage').mockImplementation(() => undefined);
    fixture.detectChanges();
    const host = makeScrollable(fixture.nativeElement);
    const nested = document.createElement('div');
    nested.style.cssText = 'height: 50px; overflow: auto';
    nested.append(document.createElement('div'));
    (nested.firstChild as HTMLElement).style.height = '300px';
    host.prepend(nested);
    const touch = (type: string, x = 0, y = 0, count = 1) => {
      const touches = Array.from({ length: count }, (_, identifier) => new Touch({ identifier, target: nested, clientX: x, clientY: y }));
      nested.dispatchEvent(new TouchEvent(type, { touches, bubbles: true }));
      fixture.detectChanges();
    };

    for (const element of [host, nested]) {
      element.scrollTop = 30;
      touch('touchstart');
      element.scrollTop = 0;
      touch('touchmove', 0, 120);
      touch('touchend');
    }
    for (const [x, y, count] of [
      [0, 30, 1],
      [200, 120, 1],
      [0, 120, 2],
      [0, -120, 1],
    ]) {
      touch('touchstart');
      touch('touchmove', x, y, count);
      touch('touchend');
    }
    touch('touchstart');
    touch('touchmove', 0, 120);
    touch('touchcancel');
    touch('touchstart');
    touch('touchmove', 0, 120);
    expect(host.querySelector('.pull-to-refresh.ready')).toBeTruthy();
    expect(reload).not.toHaveBeenCalled();
    touch('touchend');
    expect(reload).toHaveBeenCalledOnce();
    expect(host.querySelector('.pull-to-refresh')).toBeNull();
  });

  it('should hide the scroll-to-top button while the content is not scrolled', () => {
    const fixture: ComponentFixture<App> = TestBed.createComponent(App);
    fixture.detectChanges();

    const compiled: HTMLElement = fixture.nativeElement as HTMLElement;

    expect(compiled.querySelector('.scroll-to-top')).toBeNull();
  });

  it('should show the scroll-to-top button once scrolled past the threshold', () => {
    const fixture: ComponentFixture<App> = TestBed.createComponent(App);
    fixture.detectChanges();

    const compiled: HTMLElement = fixture.nativeElement as HTMLElement;
    const scrollHost: HTMLElement = makeScrollable(compiled);

    scrollHost.scrollTop = 301;
    scrollHost.dispatchEvent(new Event('scroll'));
    fixture.detectChanges();

    expect(compiled.querySelector('.scroll-to-top')).toBeTruthy();

    scrollHost.scrollTop = 0;
    scrollHost.dispatchEvent(new Event('scroll'));
    fixture.detectChanges();

    expect(compiled.querySelector('.scroll-to-top')).toBeNull();
  });

  it('should scroll the content back to the top on click', () => {
    const fixture: ComponentFixture<App> = TestBed.createComponent(App);
    fixture.detectChanges();

    const compiled: HTMLElement = fixture.nativeElement as HTMLElement;
    const scrollHost: HTMLElement = makeScrollable(compiled);
    const scrollToSpy: MockInstance = vi.spyOn(scrollHost, 'scrollTo');

    scrollHost.scrollTop = 400;
    scrollHost.dispatchEvent(new Event('scroll'));
    fixture.detectChanges();

    const scrollTopButton: HTMLButtonElement | null = compiled.querySelector<HTMLButtonElement>('.scroll-to-top');
    scrollTopButton?.click();
    fixture.detectChanges();

    expect(scrollToSpy).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
  });

  it('should elevate the scroll-to-top button per theme', () => {
    const fixture: ComponentFixture<App> = TestBed.createComponent(App);
    fixture.detectChanges();

    const compiled: HTMLElement = fixture.nativeElement as HTMLElement;
    const scrollHost: HTMLElement = makeScrollable(compiled);
    const originalTheme: string | undefined = document.documentElement.dataset['theme'];

    scrollHost.scrollTop = 400;
    scrollHost.dispatchEvent(new Event('scroll'));
    fixture.detectChanges();

    const scrollButton: HTMLElement | null = compiled.querySelector<HTMLElement>('.scroll-to-top');
    const sharedBorder = document.createElement('div');
    sharedBorder.style.border = '1px solid var(--theme-border-color)';
    compiled.append(sharedBorder);

    try {
      document.documentElement.dataset['theme'] = 'light';
      const lightStyle: CSSStyleDeclaration = getComputedStyle(scrollButton as HTMLElement);
      const lightBorder: string = lightStyle.borderTopColor;
      const lightSharedBorder = getComputedStyle(sharedBorder).borderTopColor;

      document.documentElement.dataset['theme'] = 'dark';
      const darkStyle: CSSStyleDeclaration = getComputedStyle(scrollButton as HTMLElement);

      // Light keeps the shared border token; dark swaps to the lightened elevated variant.
      expect(lightBorder).toBe(lightSharedBorder);
      expect(darkStyle.borderTopColor).not.toBe(getComputedStyle(sharedBorder).borderTopColor);
      expect(darkStyle.borderTopColor).not.toBe(lightBorder);

      // Both themes must render the elevation shadow.
      expect(lightStyle.boxShadow).not.toBe('none');
      expect(darkStyle.boxShadow).not.toBe('none');
    } finally {
      sharedBorder.remove();
      if (originalTheme === undefined) delete document.documentElement.dataset['theme'];
      else document.documentElement.dataset['theme'] = originalTheme;
    }
  });

  function makeScrollable(compiled: HTMLElement): HTMLElement {
    const scrollHost: HTMLElement = compiled.querySelector<HTMLElement>('.content-scroll') as HTMLElement;
    const spacer: HTMLElement = document.createElement('div');

    scrollHost.style.height = '200px';
    spacer.style.height = '2000px';
    scrollHost.appendChild(spacer);

    return scrollHost;
  }

  function stubNarrowViewport(isNarrow: boolean): void {
    const mediaQueryStub: MediaQueryList = {
      matches: isNarrow,
      addEventListener: (): void => undefined,
      removeEventListener: (): void => undefined,
    } as unknown as MediaQueryList;

    vi.spyOn(globalThis, 'matchMedia').mockReturnValue(mediaQueryStub);
  }

  function isNavigationOpen(fixture: ComponentFixture<App>): boolean {
    const compiled: HTMLElement = fixture.nativeElement as HTMLElement;

    return compiled.querySelector('.app-frame')?.classList.contains('is-navigation-open') ?? false;
  }

  function overviewWith(currentVersion: string, updateAvailable: boolean): ReleaseOverview {
    return {
      currentVersion,
      updateAvailable,
      status: 'Ok',
      checkedAt: '2026-11-02T10:00:00.000Z',
      versions: [],
    };
  }
});
