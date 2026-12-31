import { Routes } from '@angular/router';
import { authGuard, loginGuard, setupGuard } from './guards/auth.guard';
import { CodecStatisticsPage } from './pages/codec-statistics/codec-statistics.page';
import { CalendarPage } from './pages/calendar/calendar.page';
import { LibraryPage } from './pages/library/library.page';
import { LibraryTrendPage } from './pages/library-trend/library-trend.page';
import { LoginPage } from './pages/login/login.page';
import { LogsPage } from './pages/logs/logs.page';
import { RequestsPage } from './pages/requests/requests.page';
import { QueuePage } from './pages/queue/queue.page';
import { SetupPage } from './pages/setup/setup.page';
import { SymlinksPage } from './pages/symlinks/symlinks.page';
import { pendingChangesGuard } from './guards/pending-changes.guard';

export const appRoutes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    redirectTo: 'library',
  },
  {
    path: 'login',
    component: LoginPage,
    canActivate: [loginGuard],
  },
  {
    path: 'setup',
    component: SetupPage,
    canActivate: [setupGuard],
  },
  {
    path: 'library',
    component: LibraryPage,
    canActivate: [authGuard],
  },
  {
    path: 'logs',
    component: LogsPage,
    canActivate: [authGuard],
  },
  {
    path: 'settings',
    loadComponent: () => import('./pages/settings/settings.page').then((module) => module.SettingsPage),
    canActivate: [authGuard],
    canDeactivate: [pendingChangesGuard],
  },
  {
    path: 'codec-statistics',
    component: CodecStatisticsPage,
    canActivate: [authGuard],
  },
  {
    path: 'watch-trend',
    loadComponent: () => import('./pages/watch-trend/watch-trend.page').then((m) => m.WatchTrendPage),
    canActivate: [authGuard],
  },
  {
    path: 'library-trend',
    component: LibraryTrendPage,
    canActivate: [authGuard],
  },
  {
    path: 'requests',
    component: RequestsPage,
    canActivate: [authGuard],
  },
  {
    path: 'calendar',
    component: CalendarPage,
    canActivate: [authGuard],
  },
  {
    path: 'queue',
    component: QueuePage,
    canActivate: [authGuard],
  },
  {
    path: 'releases',
    loadComponent: () => import('./pages/releases/releases.page').then((m) => m.ReleasesPage),
    canActivate: [authGuard],
  },
  {
    path: 'symlinks',
    component: SymlinksPage,
    canActivate: [authGuard],
  },
];
