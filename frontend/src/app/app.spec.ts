import { AccountService } from './services/account.service';
import { SymlinkLiveService } from './services/symlink-live.service';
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

  it.each([false, true])('aligns the version icon and text with the user entry (narrow=%s)', async (narrow) => {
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
    expect(left('.navigation-version mat-icon')).toBe(left('.user-menu mat-icon'));
    expect(left('.navigation-version .navigation-label')).toBe(left('.user-menu .navigation-label'));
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
      const badge = logo.querySelector<HTMLElement>('.logo-info')!;
      expect(badge.textContent?.trim()).toBe('info');
      expect(getComputedStyle(badge).color).toBe('rgb(250, 204, 21)');
      expect(badge.getAttribute('aria-hidden')).toBe('true');
      expect(toggle.getAttribute('aria-label')).toContain('1234 pending requests');
      expect(root.querySelector('a[href="/requests"]')?.getAttribute('aria-label')).toContain('1234');
      expect(root.querySelector('a[href="/requests"] .navigation-count')?.textContent?.trim()).toBe('999+');
      const update = logo.querySelector<HTMLElement>('.logo-update')!;
      expect(getComputedStyle(badge).bottom).toBe('0px');
      expect(getComputedStyle(update).top).toBe('0px');
      expect(badge.getBoundingClientRect().top).toBeGreaterThanOrEqual(update.getBoundingClientRect().bottom);
      toggle.click();
      await fixture.whenStable();
    }
    live.snapshot.set({ generation: 'one', revision: 2, pending: 0, checkedAt: null, status: 'ok' });
    await fixture.whenStable();
    expect(root.querySelector('.logo-info')).toBeNull();
    expect(root.querySelector('a[href="/requests"] .navigation-count')).toBeNull();
  });

  it('marks the queue entry and the logo for a queue alone', async () => {
    TestBed.inject(QueueLiveService).snapshot.set({ count: 1234, stale: false });
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    const toggle = root.querySelector<HTMLButtonElement>('.navigation-toggle')!;
    const logo = root.querySelector<HTMLElement>('.app-logo')!;

    expect(root.querySelector('a[href="/queue"] .navigation-count')?.textContent?.trim()).toBe('999+');
    expect(root.querySelector('a[href="/queue"]')?.getAttribute('aria-label')).toContain('1234 queue items');
    expect(root.querySelector('a[href="/queue"] .navigation-count')?.getAttribute('title')).toContain('1234 queue items');
    expect(root.querySelector('a[href="/requests"] .navigation-count')).toBeNull();
    // The single mark on the logo stands for whichever count is up, so its hint names this one.
    expect(logo.querySelector('.logo-info')?.textContent?.trim()).toBe('info');
    expect(logo.title).toContain('1234 queue items');
    expect(toggle.getAttribute('aria-label')).toContain('1234 queue items');
  });

  it('dimms the queue mark and admits the count is out of date', async () => {
    TestBed.inject(QueueLiveService).snapshot.set({ count: 3, stale: true });
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;

    expect(root.querySelector('a[href="/queue"] .navigation-count')?.classList.contains('is-stale')).toBe(true);
    expect(root.querySelector('.logo-info')?.classList.contains('is-stale')).toBe(true);
    expect(root.querySelector<HTMLElement>('.app-logo')?.title).toContain('3 queue items (out of date)');
  });

  it('leaves the queue mark away while the queue is empty', async () => {
    TestBed.inject(QueueLiveService).snapshot.set({ count: 0, stale: false });
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;

    expect(root.querySelector('a[href="/queue"] .navigation-count')).toBeNull();
    expect(root.querySelector('.logo-info')).toBeNull();
    expect(root.querySelector<HTMLElement>('.app-logo')?.title).toBe('');
  });

  it('raises the update icon only while a newer stable release exists', () => {
    overview.set(overviewWith('1.3.0', false));

    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();

    const versionIcon = () => fixture.nativeElement.querySelector('.navigation-version mat-icon:only-of-type');
    expect(versionIcon()?.textContent?.trim()).toBe('info');
    expect(fixture.nativeElement.querySelector('.logo-update')).toBeNull();

    overview.set(overviewWith('1.3.0', true));
    fixture.detectChanges();

    expect(versionIcon()?.textContent?.trim()).toBe('download');
    expect(fixture.nativeElement.querySelector('.logo-update')?.textContent?.trim()).toBe('download');

    overview.set(overviewWith('1.4.0', false));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.logo-update')).toBeNull();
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
    'combines all active menu hints in the logo tooltip (update=$update, pending=$pending, queue=$queue)',
    async ({ update, pending, queue }) => {
      overview.set(overviewWith('1.3.0', update));
      TestBed.inject(RequestLiveService).snapshot.set({ generation: 'one', revision: 1, pending, checkedAt: null, status: 'ok' });
      TestBed.inject(QueueLiveService).snapshot.set({ count: queue, stale: false });
      const fixture = TestBed.createComponent(App);
      await fixture.whenStable();
      const root: HTMLElement = fixture.nativeElement;
      const toggle = root.querySelector<HTMLButtonElement>('.navigation-toggle')!;
      const logo = root.querySelector<HTMLElement>('.app-logo')!;
      const i18n = TestBed.inject(AppI18nService);
      expect(logo.title.includes(i18n.t('releases.updateAvailable'))).toBe(update);
      expect(logo.title.includes('4 pending requests')).toBe(pending > 0);
      expect(logo.title.includes('2 queue items')).toBe(queue > 0);
      expect(toggle.getAttribute('aria-label')?.includes(i18n.t('releases.updateAvailable'))).toBe(update);
      expect(root.querySelector('.logo-info')?.hasAttribute('title') ?? false).toBe(false);
      // One mark for both counts: it appears for either of them and never twice.
      expect(logo.querySelectorAll('.logo-info')).toHaveLength(pending > 0 || queue > 0 ? 1 : 0);
    },
  );

  it('loads the username after authentication and opens a logout-only menu above it', async () => {
    stubNarrowViewport(false);
    const auth = signal<'loading' | 'authenticated'>('loading');
    TestBed.overrideProvider(AuthService, { useValue: { state: auth } });
    vi.spyOn(TestBed.inject(SymlinkLiveService), 'start').mockImplementation(() => undefined);
    vi.spyOn(TestBed.inject(RequestLiveService), 'start').mockImplementation(() => undefined);
    vi.spyOn(TestBed.inject(QueueLiveService), 'start').mockImplementation(() => undefined);
    const getAccount = vi.spyOn(TestBed.inject(AccountService), 'getAccountAsync').mockResolvedValue({
      username: 'media-admin',
      twoFactorEnabled: false,
      recoveryCodesRemaining: 0,
    });
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    const user = root.querySelector<HTMLButtonElement>('.user-menu')!;
    expect(getAccount).not.toHaveBeenCalled();
    expect(user.textContent).toContain('User menu');

    auth.set('authenticated');
    await fixture.whenStable();
    expect(getAccount).toHaveBeenCalledTimes(1);
    expect(user.textContent).toContain('media-admin');
    user.click();
    await fixture.whenStable();

    const items = document.querySelectorAll('[role="menuitem"]');
    expect(items).toHaveLength(1);
    expect(items[0].textContent).toContain('Log out');
    expect(items[0].getBoundingClientRect().bottom).toBeLessThanOrEqual(user.getBoundingClientRect().top);
  });

  it('closes the mobile drawer so a logout failure stays visible', async () => {
    stubNarrowViewport(true);
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    fixture.nativeElement.querySelector('.navigation-toggle').click();
    await fixture.whenStable();
    expect(isNavigationOpen(fixture)).toBe(true);
    const logout = vi.spyOn(TestBed.inject(AuthService), 'logoutAsync').mockRejectedValue(new Error('network unavailable'));
    await fixture.componentInstance['logoutAsync']();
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
    const userMenuTrigger: Element | null = compiled.querySelector('.user-menu');

    expect(compiled.querySelector('.app-sidebar > .app-header .app-logo + .app-title + .navigation-toggle')).toBeTruthy();
    expect(compiled.querySelector('a[href="/calendar"] + a[href="/requests"]')).toBeTruthy();
    expect(compiled.querySelector('a[href="/settings"] + .user-menu')).toBe(userMenuTrigger);
    expect(compiled.querySelector('.main-navigation')?.lastElementChild?.matches('.navigation-version')).toBe(true);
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
      expect(link.getAttribute('title')).toBeTruthy();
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
