// Preserve actual synthetic ARR payloads, never request headers, cookies or application settings.
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, relative, join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { format, resolveConfig } from 'prettier';

const root = fileURLToPath(new URL('..', import.meta.url));
assert.equal(process.argv.length, 3, 'Pass the completed isolated probe report.json path');
const reportPath = resolve(process.argv[2]);
const reportRelative = relative(join(root, 'artifacts'), reportPath);
assert.ok(!reportRelative.startsWith('..') && !reportRelative.includes(':') && basename(reportPath) === 'report.json');
const report = JSON.parse(await readFile(reportPath));
assert.ok(report.checks.some((value) => value.name === 'notification and event contract' && value.detail.status === 'passed'));
assert.ok(report.checks.some((value) => value.name === 'library SSE invalidation' && value.detail.observed));
assert.ok(report.checks.some((value) => value.name === 'tracked download-client contract' && value.detail.status === 'passed'));
const versions = JSON.parse(await readFile(join(root, 'versions.json')));
const destination = join(root, 'fixtures/arr-webhooks');
await mkdir(destination, { recursive: true });
const formatting = { ...(await resolveConfig(destination)), parser: 'json' };
const writeJson = async (path, value) => writeFile(path, await format(JSON.stringify(value), formatting));
const files = [];
for (const service of ['sonarr', 'radarr']) {
  const cases = [
    ['test', (payload) => payload.eventType === 'Test'],
    ['grab', (payload) => payload.eventType === 'Grab'],
    ['download', (payload) => payload.eventType === 'Download' && payload.isUpgrade === false],
    ['upgrade', (payload) => payload.eventType === 'Download' && payload.isUpgrade === true],
    ['delete', (payload) => /^(MovieDelete|SeriesDelete)$/.test(payload.eventType)],
    ['tracked-grab', (payload) => payload.eventType === 'Grab' && typeof payload.downloadId === 'string'],
    [
      'tracked-download',
      (payload) => payload.eventType === 'Download' && typeof payload.downloadId === 'string' && (payload.episodeFile || payload.movieFile),
    ],
    ['manual-intervention', (payload) => payload.eventType === 'ManualInteractionRequired'],
  ];
  if (service === 'sonarr') {
    cases.push(['import-complete', (payload) => payload.eventType === 'Download' && Array.isArray(payload.episodeFiles)]);
    cases.push(['season-import-complete', (payload) => payload.eventType === 'Download' && payload.episodeFiles?.length > 1]);
  }
  for (const [name, matches] of cases) {
    const delivery = report.deliveries.find((value) => value.service === service && matches(value.payload));
    assert.ok(delivery, `Recorded ${service} ${name} delivery`);
    const file = `${service}-${name}.json`;
    await writeJson(join(destination, file), delivery.payload);
    files.push(file);
  }
}
await writeFile(
  join(destination, 'manifest.json'),
  JSON.stringify(
    {
      recordedAt: report.finishedAt,
      sourceReport: reportRelative.replaceAll('\\', '/'),
      applications: Object.fromEntries(
        ['sonarr', 'radarr'].map((service) => [service, { ...report.services[service], image: versions.images[service] }]),
      ),
      mode: 'Internal Docker network; real Blackhole and tracked qBittorrent ARR paths; downloader Web API simulated locally; synthetic baseline files only.',
      limitations: [
        'Blackhole and untracked manual imports omit downloadId.',
        'The qBittorrent protocol is simulated; no peers, external trackers or real torrent transfers are involved.',
        'HTTP 500 retry observation is bounded to 35 seconds.',
      ],
      files,
    },
    null,
    2,
  ) + '\n',
);
console.log(`Recorded ${files.length} payload fixtures in ${destination}`);
