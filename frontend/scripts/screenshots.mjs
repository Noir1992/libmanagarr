import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { list } from 'tar';
import { now, responses } from './screenshot-data.mjs';

// Playwright serves the production build and all API responses in memory.
const origin = 'https://libmanagarr.test';
const build = resolve(import.meta.dirname, '../dist/libmanagarr/browser');
const archive = resolve(import.meta.dirname, '../../tests/e2e/seeds/baseline.tar.gz');
const posters = new Map();
await list({
  file: archive,
  filter: (path) => /^state\/(sonarr|radarr)\/MediaCover\/\d+\/poster-500\.jpg$/.test(path),
  async onEntry(entry) {
    posters.set(entry.path, Buffer.from(await entry.bytes()));
  },
});

async function serve(route, theme) {
  const request = route.request();
  const url = new URL(request.url());
  if (url.origin !== origin) throw new Error('Unexpected request: ' + url.origin);
  if (request.isNavigationRequest()) return route.fulfill({ path: resolve(build, 'index.html') });
  if (!url.pathname.startsWith('/api/')) return route.fulfill({ path: build + url.pathname });
  const key = url.pathname.slice(5).replace(/\/$/, '');
  if (key === 'settings/general') {
    return route.fulfill({ json: { ...responses[key], theme: theme === 'dark' ? 'Dark' : 'Light' } });
  }
  // The queue and request counters wait for the initial event before fetching.
  if (key === 'settings/symlinks/events' || key === 'requests/events') {
    const body =
      key === 'requests/events'
        ? 'event: ready\ndata: {}\n\n'
        : 'data: {"generation":"demo","revision":1,"areas":["queue","activities"]}\n\n';
    return route.fulfill({ contentType: 'text/event-stream', body });
  }
  const poster = key.match(/^(sonarr|radarr)\/instances\/[^/]+\/poster\/(\d+)$/);
  if (poster) {
    const file = `state/${poster[1]}/MediaCover/${poster[2]}/poster-500.jpg`;
    if (!posters.has(file)) throw new Error('Missing poster: ' + file);
    return route.fulfill({ body: posters.get(file), contentType: 'image/jpeg' });
  }
  if (!Object.hasOwn(responses, key)) throw new Error('Missing fixture: ' + key);
  return route.fulfill({ json: responses[key] });
}

const openTitle = (page, title) => page.locator('.media-card').filter({ hasText: title }).locator('img').click();
// Each entry specifies the filename, route, visible content and optional interaction.
const views = [
  ['library', 'library', '.media-card-poster'],
  ['navigation', 'library', '.media-card-poster', (page) => page.locator('.navigation-toggle:visible').click()],
  ['library-table', 'library', 'app-sonarr-table', (page) => page.locator('.view-toggle-button').click()],
  ['filters', 'library', '.filter-card', (page) => page.locator('.filter-toggle-button').click()],
  ['movie', 'library', '[role=dialog]', (page) => openTitle(page, 'Spirited Away')],
  [
    'series',
    'library',
    '.series-dialog-episodes-table',
    async (page, mobile) => {
      await openTitle(page, 'Kabaneri');
      await page.locator('.series-dialog-season-header button').click();
      if (mobile) await page.locator('.series-dialog-episodes-table tbody tr').last().scrollIntoViewIfNeeded();
    },
  ],
  ['requests', 'requests', '.requests-poster-image'],
  ['queue', 'queue', '.queue-table tbody tr'],
  ['calendar', 'calendar', 'app-calendar-entry-card'],
  ['calendar-month', 'calendar', '.calendar-month-title'],
  ['calendar-agenda', 'calendar', '.calendar-agenda-media'],
  [
    'codec-statistics',
    'codec-statistics',
    '.pie-segment',
    async (page, mobile) => {
      if (mobile) await page.locator('.chart-values-toggle').first().click();
    },
  ],
  ['library-trend', 'library-trend', '.trend-history-card'],
  [
    'watch-trend',
    'watch-trend',
    '.trend-table tbody tr',
    async (page, mobile) => {
      const plot = page.getByRole('img', { name: 'Watched Media', exact: true });
      await plot.scrollIntoViewIfNeeded();
      if (mobile) await plot.tap();
      else await plot.hover();
      await page.locator('.trend-table tbody tr').nth(2).waitFor();
      if ((await page.locator('svg.trend-chart').count()) !== 8) throw new Error('Expected all watch charts');
    },
  ],
  ['symlinks', 'symlinks', '#symlinks-suggestions-content .item'],
  ['logs', 'logs', 'tbody tr'],
  ['releases', 'releases', '.release-entry-version'],
  ...['general', 'connections', 'symlinks', 'tasks', 'backup'].map((tab) => [
    tab === 'general' ? 'settings' : 'settings-' + tab,
    'settings?tab=' + tab,
    '.mat-mdc-tab-body-active .tab-content',
    async (page, mobile) => {
      if (tab === 'connections') {
        await page.getByRole('img', { name: 'Sync in progress' }).waitFor();
        await page.getByRole('img', { name: 'Sync queued' }).waitFor();
      }
      if (tab === 'tasks') {
        for (const name of ['Cleanup', 'Release check', 'Webhook check']) {
          const row = page.getByRole('row').filter({ hasText: name });
          await row.waitFor();
          const switches = await row.getByRole('switch').count();
          if (switches !== (name === 'Webhook check' ? 1 : 0)) throw new Error('Unexpected switch count for ' + name);
        }
      }
      if (mobile && ['tasks', 'backup'].includes(tab)) {
        await page.locator('.mat-mdc-tab-header-pagination-after').click();
      }
    },
  ]),
];

async function capture(browser, output, device, theme, [view, path, ready, interact]) {
  // Frame the five seed posters in a single row at desktop zoom.
  const mobile = device === 'mobile';
  const zoom = !mobile && view === 'library';
  const viewport = mobile ? { width: 390, height: 844 } : zoom ? { width: 1280, height: 720 } : { width: 1920, height: 1080 };
  const page = await browser.newPage({
    viewport,
    deviceScaleFactor: zoom ? 1.5 : 1,
    locale: 'en-US',
    timezoneId: 'UTC',
    colorScheme: theme,
    serviceWorkers: 'block',
    reducedMotion: 'reduce',
    isMobile: mobile,
    hasTouch: mobile,
  });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  await page.clock.setFixedTime(new Date(now));
  await page.context().addCookies([{ url: origin, name: 'XSRF-TOKEN', value: 'demo' }]);
  await page.addInitScript((view) => {
    localStorage.setItem('requests:status', 'all');
    if (view.startsWith('calendar-')) localStorage.setItem('calendar:view-mode', view.slice('calendar-'.length));
  }, view);
  await page.route('**/*', async (route) => {
    try {
      await serve(route, theme);
    } catch (error) {
      errors.push(error.message);
      await route.abort();
    }
  });
  console.log(device, theme, view);
  await page.goto(`${origin}/${path}`, { waitUntil: 'networkidle' });
  if (errors.length) throw new Error(errors.join('\n'));
  await interact?.(page, mobile);
  await page.locator(ready).first().waitFor();
  await page.locator(`html[data-theme="${theme}"]`).waitFor();
  if (view !== 'watch-trend') await page.mouse.move(0, 0);
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].filter((img) => img.getBoundingClientRect().top < innerHeight).map((img) => img.decode()));
    await Promise.allSettled(
      document
        .getAnimations()
        .filter((animation) => animation.effect.getTiming().iterations !== Infinity)
        .map((animation) => animation.finished),
    );
  });
  const warning = page.locator(
    'app-loading-section:visible,app-loading-error-section:visible,.feedback.error:visible,.field-error:visible',
  );
  if (await warning.count()) errors.push(await warning.first().innerText());
  if (errors.length) throw new Error(errors.join('\n'));
  await page.screenshot({ path: resolve(output, device, theme, view + '.png'), animations: 'disabled' });
  await page.close();
}

const themes = ['dark', 'light'];
export async function generateScreenshots(output, viewNames) {
  const selected = views.filter(([name]) => !viewNames || viewNames.includes(name));
  const browser = await chromium.launch();
  try {
    for (const device of ['desktop', 'mobile']) {
      for (const theme of themes) await mkdir(resolve(output, device, theme), { recursive: true });
      for (const view of selected) {
        await Promise.all(themes.map((theme) => capture(browser, output, device, theme, view)));
      }
    }
  } finally {
    await browser.close();
  }
}

if (import.meta.main) {
  await generateScreenshots(resolve(import.meta.dirname, '../../docs/screenshots'));
}
