import { AuthService } from './services/auth.service';
import type { MockInstance } from 'vitest';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { computed, signal, WritableSignal } from '@angular/core';
import { provideRouter } from '@angular/router';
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

  it('shows the running version in the navigation and names it for screen readers', () => {
    overview.set(overviewWith('1.3.0', false));

    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();

    const versionEntry: Element | null = fixture.nativeElement.querySelector('.navigation-version');

    expect(versionEntry?.getAttribute('href')).toContain('/releases');
    expect(versionEntry?.getAttribute('aria-label')).toBe("What's new");
    expect(versionEntry?.querySelector('.navigation-version-label')?.textContent).toContain('Version:');
    expect(versionEntry?.querySelector('.navigation-version-value')?.textContent).toContain('1.3.0');
  });

  it.each([false, true])('shows the full accessible pending count with both badges (narrow=%s)', async (narrow) => {
    stubNarrowViewport(narrow);
    overview.set(overviewWith('1.3.0', true));
    const live = TestBed.inject(RequestLiveService);
    live.snapshot.set({ generation: 'one', revision: 1, pending: 1234, checkedAt: null, status: 'ok' });
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    const toggle = root.querySelector<HTMLButtonElement>('.navigation-toggle')!;
    for (let i = 0; i < 2; i++) {
      const badge = toggle.querySelector<HTMLElement>('.navigation-toggle-info')!;
      expect(badge.textContent?.trim()).toBe('info');
      expect(getComputedStyle(badge).color).toBe('rgb(250, 204, 21)');
      expect(badge.getAttribute('aria-hidden')).toBe('true');
      expect(toggle.getAttribute('aria-label')).toContain('1234 pending requests');
      expect(root.querySelector('a[href="/requests"]')?.getAttribute('aria-label')).toContain('1234');
      expect(root.querySelector('a[href="/requests"] .navigation-count')?.textContent?.trim()).toBe('999+');
      const update = toggle.querySelector<HTMLElement>('.navigation-toggle-badge')!;
      expect(getComputedStyle(badge).bottom).toBe('0px');
      expect(getComputedStyle(update).top).toBe('0px');
      expect(badge.getBoundingClientRect().top).toBeGreaterThanOrEqual(update.getBoundingClientRect().bottom);
      toggle.click();
      await fixture.whenStable();
    }
    live.snapshot.set({ generation: 'one', revision: 2, pending: 0, checkedAt: null, status: 'ok' });
    await fixture.whenStable();
    expect(toggle.querySelector('.navigation-toggle-info')).toBeNull();
    expect(root.querySelector('a[href="/requests"] .navigation-count')).toBeNull();
  });

  it('marks the queue entry and the menu icon for a queue alone', async () => {
    TestBed.inject(QueueLiveService).snapshot.set({ count: 1234, stale: false });
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    const toggle = root.querySelector<HTMLButtonElement>('.navigation-toggle')!;

    expect(root.querySelector('a[href="/queue"] .navigation-count')?.textContent?.trim()).toBe('999+');
    expect(root.querySelector('a[href="/queue"]')?.getAttribute('aria-label')).toContain('1234 queue items');
    expect(root.querySelector('a[href="/queue"] .navigation-count')?.getAttribute('title')).toContain('1234 queue items');
    expect(root.querySelector('a[href="/requests"] .navigation-count')).toBeNull();
    // The single mark on the menu icon stands for whichever count is up, so its hint names this one.
    expect(toggle.querySelector('.navigation-toggle-info')?.textContent?.trim()).toBe('info');
    expect(toggle.title).toContain('1234 queue items');
    expect(toggle.getAttribute('aria-label')).toContain('1234 queue items');
  });

  it('dimms the queue mark and admits the count is out of date', async () => {
    TestBed.inject(QueueLiveService).snapshot.set({ count: 3, stale: true });
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;

    expect(root.querySelector('a[href="/queue"] .navigation-count')?.classList.contains('is-stale')).toBe(true);
    expect(root.querySelector('.navigation-toggle-info')?.classList.contains('is-stale')).toBe(true);
    expect(root.querySelector<HTMLButtonElement>('.navigation-toggle')?.title).toContain('3 queue items (out of date)');
  });

  it('leaves the queue mark away while the queue is empty', async () => {
    TestBed.inject(QueueLiveService).snapshot.set({ count: 0, stale: false });
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;

    expect(root.querySelector('a[href="/queue"] .navigation-count')).toBeNull();
    expect(root.querySelector('.navigation-toggle-info')).toBeNull();
    expect(root.querySelector<HTMLButtonElement>('.navigation-toggle')?.title).toBe('');
  });

  it('raises the update icon only while a newer stable release exists', () => {
    overview.set(overviewWith('1.3.0', false));

    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();

    const hiddenIcon: Element | null = fixture.nativeElement.querySelector('.navigation-version-icon');

    expect(hiddenIcon?.classList.contains('is-visible')).toBe(false);
    expect(fixture.nativeElement.querySelector('.navigation-toggle-badge')).toBeNull();

    overview.set(overviewWith('1.3.0', true));
    fixture.detectChanges();

    const visibleIcon: Element | null = fixture.nativeElement.querySelector('.navigation-version-icon');

    expect(visibleIcon?.classList.contains('is-visible')).toBe(true);
    expect(visibleIcon?.textContent?.trim()).toBe('download');
    expect(fixture.nativeElement.querySelector('.navigation-toggle-badge')?.textContent?.trim()).toBe('download');

    overview.set(overviewWith('1.4.0', false));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.navigation-toggle-badge')).toBeNull();
    expect(visibleIcon?.classList.contains('is-visible')).toBe(false);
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
    'combines all active menu hints in the tooltip (update=$update, pending=$pending, queue=$queue)',
    async ({ update, pending, queue }) => {
      overview.set(overviewWith('1.3.0', update));
      TestBed.inject(RequestLiveService).snapshot.set({ generation: 'one', revision: 1, pending, checkedAt: null, status: 'ok' });
      TestBed.inject(QueueLiveService).snapshot.set({ count: queue, stale: false });
      const fixture = TestBed.createComponent(App);
      await fixture.whenStable();
      const root: HTMLElement = fixture.nativeElement;
      const toggle = root.querySelector<HTMLButtonElement>('.navigation-toggle')!;
      const i18n = TestBed.inject(AppI18nService);
      expect(toggle.title.includes(i18n.t('releases.updateAvailable'))).toBe(update);
      expect(toggle.title.includes('4 pending requests')).toBe(pending > 0);
      expect(toggle.title.includes('2 queue items')).toBe(queue > 0);
      expect(toggle.getAttribute('aria-label')?.includes(i18n.t('releases.updateAvailable'))).toBe(update);
      expect(root.querySelector('.navigation-toggle-info')?.hasAttribute('title') ?? false).toBe(false);
      // One mark for both counts: it appears for either of them and never twice.
      expect(root.querySelectorAll('.navigation-toggle-info').length).toBe(pending > 0 || queue > 0 ? 1 : 0);
    },
  );

  // The frame is the entry's own identity, so the rules resolving in the browser are the proof:
  // it is always tinted, an update only reveals the icon, and the tint follows the theme.
  it('keeps the version entry framed and reveals only the update icon', () => {
    const originalTheme: string | undefined = document.documentElement.dataset['theme'];

    try {
      overview.set(overviewWith('1.3.0', false));
      document.documentElement.dataset['theme'] = 'light';
      const fixture: ComponentFixture<App> = TestBed.createComponent(App);
      fixture.detectChanges();

      const entry: HTMLElement = fixture.nativeElement.querySelector('.navigation-version');
      const icon: HTMLElement = fixture.nativeElement.querySelector('.navigation-version-icon');
      const calmBackground: string = getComputedStyle(entry).backgroundColor;
      const calmBorder: string = getComputedStyle(entry).borderTopColor;

      expect(calmBackground).not.toBe('rgba(0, 0, 0, 0)');
      expect(getComputedStyle(icon).visibility).toBe('hidden');

      overview.set(overviewWith('1.3.0', true));
      fixture.detectChanges();

      expect(getComputedStyle(icon).visibility).toBe('visible');
      expect(getComputedStyle(entry).backgroundColor).toBe(calmBackground);
      expect(getComputedStyle(entry).borderTopColor).toBe(calmBorder);

      // The frame border carries the theme tint and is not transitioned, so it reports the swap
      // immediately; the background fades in over 140ms on anchors and still reports its old
      // colour to a synchronous read, so it cannot prove the theme change here.
      document.documentElement.dataset['theme'] = 'dark';

      expect(getComputedStyle(entry).borderTopColor).not.toBe(calmBorder);
    } finally {
      if (originalTheme === undefined) delete document.documentElement.dataset['theme'];
      else document.documentElement.dataset['theme'] = originalTheme;
    }
  });

  it('shows a logout failure without claiming the session ended', async () => {
    const fixture = TestBed.createComponent(App);
    const logout = vi.spyOn(TestBed.inject(AuthService), 'logoutAsync').mockRejectedValue(new Error('network unavailable'));
    await fixture.componentInstance['logoutAsync']();
    await fixture.whenStable();
    expect(logout).toHaveBeenCalledTimes(1);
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
    const fixture: ComponentFixture<App> = TestBed.createComponent(App);
    fixture.detectChanges();

    const compiled: HTMLElement = fixture.nativeElement as HTMLElement;
    const navigationItem: Element | null = compiled.querySelector('.navigation-item');
    const userMenuTrigger: Element | null = compiled.querySelector('.user-menu');

    expect(compiled.querySelector('.app-header')).toBeTruthy();
    expect(compiled.querySelector('.app-sidebar')).toBeTruthy();
    expect(compiled.querySelector('.app-title')?.textContent).toContain('LibManagarr');
    expect(navigationItem?.textContent).toContain('Library');
    expect(userMenuTrigger).toBeTruthy();
  });

  it('should open the navigation by default on a wide viewport', () => {
    stubNarrowViewport(false);
    const fixture: ComponentFixture<App> = TestBed.createComponent(App);
    fixture.detectChanges();

    expect(isNavigationOpen(fixture)).toBe(true);
  });

  it('should keep the navigation closed by default on a narrow viewport', () => {
    stubNarrowViewport(true);
    const fixture: ComponentFixture<App> = TestBed.createComponent(App);
    fixture.detectChanges();

    expect(isNavigationOpen(fixture)).toBe(false);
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
    expect(compiled.querySelector('.app-sidebar')?.hasAttribute('inert')).toBe(true);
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

    toggleButton?.click();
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

  it('should render the navigation backdrop on an open narrow drawer', () => {
    stubNarrowViewport(true);
    const fixture: ComponentFixture<App> = TestBed.createComponent(App);
    fixture.detectChanges();

    const toggleButton: HTMLButtonElement | null = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      '.navigation-toggle',
    );
    toggleButton?.click();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.navigation-backdrop')).toBeTruthy();
  });

  it('should not render the navigation backdrop on a wide viewport', () => {
    stubNarrowViewport(false);
    const fixture: ComponentFixture<App> = TestBed.createComponent(App);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.navigation-backdrop')).toBeNull();
  });

  it('should toggle the mobile navigation state', () => {
    stubNarrowViewport(true);
    const fixture: ComponentFixture<App> = TestBed.createComponent(App);
    fixture.detectChanges();

    const compiled: HTMLElement = fixture.nativeElement as HTMLElement;
    const toggleButton: HTMLButtonElement | null = compiled.querySelector<HTMLButtonElement>('.navigation-toggle');

    toggleButton?.click();
    fixture.detectChanges();
    expect(isNavigationOpen(fixture)).toBe(true);
    expect(compiled.querySelector('.app-sidebar')?.hasAttribute('inert')).toBe(false);

    toggleButton?.click();
    fixture.detectChanges();
    expect(isNavigationOpen(fixture)).toBe(false);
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
