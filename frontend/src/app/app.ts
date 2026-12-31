import { AppSettingsService } from './services/app-settings.service';
import { NotificationMenuWidget } from './widgets/notification-menu/notification-menu.widget';
import { WebhookIssuesService } from './services/webhook-issues.service';
import { MatTooltip } from '@angular/material/tooltip';
import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  OnInit,
  OnDestroy,
  Signal,
  signal,
  viewChild,
  WritableSignal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { isActive, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AppI18nService } from './services/app-i18n.service';
import { AuthService } from './services/auth.service';
import { ReleasesService } from './services/releases.service';
import { SymlinkLiveService } from './services/symlink-live.service';
import { SymlinkService } from './services/symlink.service';
import { RequestLiveService } from './services/request-live.service';
import { QueueRefreshService } from './services/queue-refresh.service';
import { QueueLiveService } from './services/queue-live.service';
import { PullToRefreshWidget } from './widgets/pull-to-refresh/pull-to-refresh.widget';
import { bindFavicon } from './utils/favicon';

const NARROW_VIEWPORT_QUERY: string = '(max-width: 820px)';
const SCROLL_TO_TOP_THRESHOLD: number = 300;
const NAVIGATION_OPEN_STORAGE_KEY: string = 'navigation:open';

@Component({
  selector: 'app-root',
  imports: [
    NotificationMenuWidget,
    MatTooltip,
    NgTemplateOutlet,
    RouterLink,
    RouterLinkActive,
    RouterOutlet,
    MatButtonModule,
    MatIconModule,
    PullToRefreshWidget,
  ],
  templateUrl: './app.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './app.scss',
})
export class App implements OnInit, OnDestroy {
  private readonly i18n: AppI18nService = inject(AppI18nService);
  private readonly settings = inject(AppSettingsService);
  private readonly webhookIssues = inject(WebhookIssuesService);
  private readonly authService: AuthService = inject(AuthService);
  private readonly releasesService: ReleasesService = inject(ReleasesService);
  private readonly symlinks = inject(SymlinkService);
  private readonly symlinkLive = inject(SymlinkLiveService);
  private readonly requestLive = inject(RequestLiveService);
  private readonly queueActive = isActive('/queue', inject(Router), { paths: 'exact' });
  private readonly queueUpdates = inject(QueueRefreshService);
  private readonly queueLive = inject(QueueLiveService);
  private readonly requestCountLabel = computed(() => {
    const count = this.requestLive.pending() ?? 0;
    const stale = this.requestLive.stale();
    return this.i18n.tCount(
      count,
      stale ? 'requests.countOne.stale' : 'requests.countOne',
      stale ? 'requests.count.stale' : 'requests.count',
      {
        count: String(count),
      },
    );
  });
  private readonly queueCountLabel = computed(() => {
    const count = this.queueLive.count();
    const stale = this.queueLive.stale();
    return this.i18n.tCount(count, stale ? 'queue.countOne.stale' : 'queue.countOne', stale ? 'queue.count.stale' : 'queue.count', {
      count: String(count),
    });
  });
  protected readonly menuLabel = computed(() => {
    const hint = this.navigationTooltip()?.replaceAll('\n', ', ');
    return this.navigationToggleLabel() + (hint ? ', ' + hint : '');
  });
  protected readonly navigationTooltip = computed(() => {
    const hints: string[] = [];
    if (this.updateAvailable()) hints.push(this.updateAvailableHint());
    for (const item of this.navigationCounts()) {
      if (item.countLabel) hints.push(item.countLabel);
    }
    return hints.length ? hints.join('\n') : null;
  });
  protected readonly navigationCounts = computed(() => this.navigationItems().filter((item) => item.badge));
  protected readonly navigationBadge = computed(() => this.navigationCounts().length > 0);
  protected readonly navigationBadgeStale = computed(() => this.navigationCounts().some((item) => item.stale));
  protected readonly navigationItems = computed(() => [
    { path: '/library', icon: 'movie', label: this.i18n.t('navigation.library') },
    { path: '/codec-statistics', icon: 'av1', label: this.i18n.t('navigation.codecStats') },
    { path: '/library-trend', icon: 'timeline', label: this.i18n.t('navigation.libraryTrend') },
    { path: '/watch-trend', icon: 'monitoring', label: this.i18n.t('watch.title') },
    { path: '/calendar', icon: 'calendar_month', label: this.i18n.t('navigation.calendar') },
    {
      path: '/requests',
      icon: 'subscriptions',
      label: this.i18n.t('navigation.requests'),
      badge: (this.requestLive.pending() ?? 0) > 0 ? this.requestLive.badge() : null,
      countLabel: this.requestCountLabel(),
      stale: this.requestLive.stale(),
    },
    {
      path: '/queue',
      icon: 'queue',
      label: this.i18n.t('navigation.queue'),
      badge: this.queueLive.count() > 0 ? this.queueLive.badge() : null,
      countLabel: this.queueCountLabel(),
      stale: this.queueLive.stale(),
    },
    {
      path: '/symlinks',
      icon: 'link',
      label: this.i18n.t('navigation.symlinks'),
      badge: this.symlinks.pendingCount() >= 1000 ? '999+' : this.symlinks.pendingCount() || null,
      countLabel: this.i18n.tCount(this.symlinks.pendingCount(), 'symlinks.suggestions.countOne', 'symlinks.suggestions.count', {
        count: String(this.symlinks.pendingCount()),
      }),
    },
    { path: '/logs', icon: 'text_snippet', label: this.i18n.t('navigation.logs') },
  ]);
  private narrowMediaQuery?: MediaQueryList;
  protected readonly navigationOpen: WritableSignal<boolean> = signal<boolean>(false);
  protected readonly narrowViewport: WritableSignal<boolean> = signal<boolean>(false);
  protected readonly scrollToTopVisible: WritableSignal<boolean> = signal<boolean>(false);
  private readonly contentScroll = viewChild('contentScroll', { read: ElementRef<HTMLElement> });
  protected readonly settingsLabel: Signal<string> = computed((): string => this.i18n.t('navigation.settings'));
  protected readonly releasesLabel: Signal<string> = computed((): string => this.i18n.t('navigation.releases'));
  protected readonly versionLabel: Signal<string> = computed((): string => this.i18n.t('navigation.version'));
  protected readonly runningVersion: Signal<string> = this.releasesService.currentVersion;
  protected readonly updateAvailable: Signal<boolean> = this.releasesService.updateAvailable;
  protected readonly updateAvailableHint: Signal<string> = computed((): string => this.i18n.t('releases.updateAvailable'));
  protected readonly navigationToggleLabel: Signal<string> = computed((): string => this.i18n.t('navigation.toggle'));
  protected readonly scrollToTopLabel: Signal<string> = computed((): string => this.i18n.t('common.scrollToTop'));
  protected readonly logoutLabel: Signal<string> = computed((): string => this.i18n.t('navigation.logout'));
  protected readonly logoutError = signal<string | null>(null);
  protected readonly logoutBusy = signal(false);
  protected readonly showShell: Signal<boolean> = computed(
    (): boolean => this.authService.state() === 'loading' || this.authService.state() === 'authenticated',
  );

  // The version label belongs to the shell, so it is read once per session and only after the
  // session is known — an anonymous probe would answer 401 for nothing.
  protected readonly releasesProbeEffect = effect(() => {
    if (this.authService.state() === 'authenticated') {
      void this.releasesService.loadOnceAsync();
    }
  });

  constructor() {
    bindFavicon(() => this.authService.state() === 'authenticated', this.updateAvailable, this.navigationBadge);

    effect((onCleanup) => {
      if (this.authService.state() !== 'authenticated') return;
      // Notifications fall back to instance IDs if metadata is unavailable.
      void this.settings.loadInstances().catch(() => undefined);
      this.symlinkLive.start();
      const unsubscribe = this.symlinkLive.subscribeArea('webhookIssues', () => this.webhookIssues.load());
      this.requestLive.start();
      this.queueLive.start();
      onCleanup(() => {
        unsubscribe();
        this.webhookIssues.clear();
        this.settings.clearInstances();
        this.symlinkLive.stop();
        this.requestLive.stop();
        this.queueLive.stop();
      });
    });
  }

  ngOnInit(): void {
    if (typeof globalThis.matchMedia !== 'function') {
      this.navigationOpen.set(true);

      return;
    }

    this.narrowMediaQuery = globalThis.matchMedia(NARROW_VIEWPORT_QUERY);
    this.applyNarrowViewport(this.narrowMediaQuery.matches);
    this.narrowMediaQuery.addEventListener('change', this.handleNarrowViewportChange);
  }

  ngOnDestroy(): void {
    this.narrowMediaQuery?.removeEventListener('change', this.handleNarrowViewportChange);
  }

  protected toggleNavigation(): void {
    this.navigationOpen.update((isOpen: boolean): boolean => !isOpen);
    if (!this.narrowViewport()) {
      globalThis.localStorage.setItem(NAVIGATION_OPEN_STORAGE_KEY, String(this.navigationOpen()));
    }
  }

  protected closeNavigation(): void {
    // A wide viewport keeps the navigation open; only the narrow drawer closes itself after navigation.
    if (this.narrowViewport()) {
      this.navigationOpen.set(false);
    }
  }

  protected onContentScroll(): void {
    const scrollHost: HTMLElement | undefined = this.contentScroll()?.nativeElement;

    this.scrollToTopVisible.set((scrollHost?.scrollTop ?? 0) > SCROLL_TO_TOP_THRESHOLD);
  }

  protected refreshPage(): void {
    // A document reload would discard status polling for confirmed queue actions.
    if (this.queueActive()) this.queueUpdates.refresh();
    else this.reloadPage();
  }

  protected reloadPage(): void {
    globalThis.location.reload();
  }

  protected scrollToTop(): void {
    this.contentScroll()?.nativeElement.scrollTo({ top: 0, behavior: 'smooth' });
  }

  protected async logoutAsync(): Promise<void> {
    if (this.logoutBusy()) return;
    this.logoutBusy.set(true);
    this.logoutError.set(null);
    try {
      await this.authService.logoutAsync();
      globalThis.location.assign('/login');
    } catch {
      this.closeNavigation();
      this.logoutError.set(this.i18n.t('auth.logoutFailed'));
    } finally {
      this.logoutBusy.set(false);
    }
  }

  private readonly handleNarrowViewportChange: (event: MediaQueryListEvent) => void = (event: MediaQueryListEvent): void => {
    this.applyNarrowViewport(event.matches);
  };

  private applyNarrowViewport(isNarrow: boolean): void {
    this.narrowViewport.set(isNarrow);
    this.navigationOpen.set(isNarrow ? false : globalThis.localStorage.getItem(NAVIGATION_OPEN_STORAGE_KEY) !== 'false');
  }
}
