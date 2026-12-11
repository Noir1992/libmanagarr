import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile, copyFile, chmod, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { arr, until, credentials, apiKey } from './http.mjs';
import { downloadClientHarness } from './qbittorrent-harness.mjs';

const artifacts = '/artifacts';
const config = '/app-state/config/settings.json';
const ids = { sonarr: '019c0000-0000-7000-8000-000000000001', radarr: '019c0000-0000-7000-8000-000000000002' };
if (process.argv.includes('--prepare')) {
  await mkdir('/app-state/config', { recursive: true });
  await writeFile(
    config,
    JSON.stringify({
      sonarrInstances: [
        {
          id: ids.sonarr,
          name: 'Probe Sonarr',
          baseUrl: 'http://sonarr:8989',
          apiKey: '0123456789abcdef0123456789abcdef',
          webhookToken: randomBytes(32).toString('base64url'),
        },
      ],
      radarrInstances: [
        {
          id: ids.radarr,
          name: 'Probe Radarr',
          baseUrl: 'http://radarr:7878',
          apiKey: '0123456789abcdef0123456789abcdef',
          webhookToken: randomBytes(32).toString('base64url'),
        },
      ],
    }),
  );
  console.log('Fresh application settings prepared with test-only per-instance tokens.');
  process.exit(0);
}

const settings = JSON.parse(await readFile(config));
const tokens = { sonarr: settings.sonarrInstances[0].webhookToken, radarr: settings.radarrInstances[0].webhookToken };
const report = { startedAt: new Date().toISOString(), services: {}, checks: [], deliveries: [] };
const modes = new Map();
const clients = new Set();
const server = createServer(async (request, response) => {
  try {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const text = Buffer.concat(chunks).toString('utf8');
    const service = request.url.split('/')[2];
    let payload;
    try {
      payload = JSON.parse(text);
    } catch {
      payload = { raw: text };
    }
    const entry = {
      receivedAt: new Date().toISOString(),
      service,
      path: request.url,
      method: request.method,
      headers: { ...request.headers, 'x-libmanagarr-token': '[redacted]' },
      tokenMatches: request.headers['x-libmanagarr-token'] === tokens[service],
      payload,
    };
    report.deliveries.push(entry);
    const mode = modes.get(service) ?? 'forward';
    if (mode === 'timeout') {
      response.on('close', () => {
        entry.connectionClosedAt = new Date().toISOString();
      });
      return;
    }
    if (mode === 'fail') {
      entry.responseStatus = 500;
      response.writeHead(500).end();
      return;
    }
    const result = await fetch(`http://app:8080/api/integrations/arr-events/${ids[service]}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-LibManagarr-Token': request.headers['x-libmanagarr-token'] ?? '' },
      body: text,
      signal: AbortSignal.timeout(10_000),
    });
    entry.responseStatus = result.status;
    response.writeHead(result.status).end();
  } catch (error) {
    report.listenerError = error.message;
    response.writeHead(500).end();
  }
});
server.on('connection', (socket) => {
  clients.add(socket);
  socket.on('close', () => clients.delete(socket));
});
server.listen(8099, '0.0.0.0');
await once(server, 'listening');

const cookies = new Map();
let csrf;
async function app(path, { method = 'GET', body } = {}) {
  const headers = { 'Content-Type': 'application/json', Cookie: [...cookies].map(([key, value]) => `${key}=${value}`).join('; ') };
  if (csrf) headers['X-XSRF-TOKEN'] = csrf;
  const response = await fetch(`http://app:8080${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(60_000),
  });
  for (const cookie of response.headers.getSetCookie()) {
    const [pair] = cookie.split(';');
    const index = pair.indexOf('=');
    cookies.set(pair.slice(0, index), pair.slice(index + 1));
  }
  csrf = cookies.get('XSRF-TOKEN');
  const text = await response.text();
  assert.ok(response.ok, `${method} ${path}: ${response.status} ${text.slice(0, 500)}`);
  return text ? JSON.parse(text) : undefined;
}
const check = (name, detail) => {
  report.checks.push({ name, detail });
  console.log(`PASS ${name}: ${JSON.stringify(detail)}`);
};
const field = (agent, name, value) => ({ ...agent, fields: agent.fields.map((item) => (item.name === name ? { ...item, value } : item)) });
const created = [];
const downloader = await downloadClientHarness();
const agents = new Map();
const streamStop = new AbortController();
const invalidations = [];
let streamTask;
async function observeChanges() {
  const response = await fetch('http://app:8080/api/settings/symlinks/events', {
    headers: { Cookie: [...cookies].map(([key, value]) => `${key}=${value}`).join('; ') },
    signal: streamStop.signal,
  });
  assert.equal(response.status, 200);
  let buffer = '';
  try {
    for await (const chunk of response.body) {
      buffer += Buffer.from(chunk).toString('utf8');
      let end;
      while ((end = buffer.indexOf('\n\n')) >= 0) {
        const event = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (event.startsWith('data: ')) invalidations.push(JSON.parse(event.slice(6)));
      }
    }
  } catch (error) {
    if (!streamStop.signal.aborted) throw error;
  }
}
async function command(service, body) {
  const started = await arr(service, '/command', { method: 'POST', body });
  await until(
    `${service} ${body.name}`,
    async () => {
      const state = await arr(service, `/command/${started.id}`);
      if (state.status === 'failed') throw new Error(JSON.stringify(state));
      return state.status === 'completed';
    },
    60_000,
  );
}
async function importFile(service, source, title, media, attempt) {
  const folder = `/media/probe/${service}/import-${attempt}`;
  await mkdir(folder, { recursive: true });
  await chmod(folder, 0o777);
  const path = `${folder}/${title}.mkv`;
  await copyFile(source, path);
  await chmod(path, 0o666);
  const decisions = await arr(service, `/manualimport?folder=${encodeURIComponent(folder)}&filterExistingFiles=false`);
  await writeFile(`${artifacts}/${service}-import-${attempt}-decisions.json`, JSON.stringify(decisions, null, 2));
  assert.equal(decisions.length, 1, 'One synthetic import file');
  const item = decisions[0];
  const file = { path, quality: item.quality, languages: item.languages, releaseGroup: 'PROBE', indexerFlags: 0 };
  if (service === 'sonarr') {
    file.seriesId = media.seriesId;
    file.episodeIds = media.episodeIds;
  } else file.movieId = media.movieId;
  const previous = report.deliveries.length;
  await command(service, { name: 'ManualImport', importMode: 'copy', files: [file] });
  const delivery = await until(
    `${service} actual Download event`,
    () =>
      report.deliveries
        .slice(previous)
        .find(
          (value) =>
            value.service === service && value.payload.eventType === 'Download' && (value.payload.episodeFile || value.payload.movieFile),
        ),
    30_000,
  );
  assert.equal(delivery.payload.isUpgrade, attempt > 1);
  assert.equal(delivery.responseStatus, 204);
  check(`${service} actual import ${attempt}`, {
    eventType: delivery.payload.eventType,
    isUpgrade: delivery.payload.isUpgrade,
    downloadId: delivery.payload.downloadId ?? null,
    seriesId: delivery.payload.series?.id,
    episodeIds: delivery.payload.episodes?.map((value) => value.id),
    movieId: delivery.payload.movie?.id,
  });
  if (service === 'sonarr') {
    const complete = await until(
      'Sonarr import-complete event',
      () =>
        report.deliveries
          .slice(previous)
          .find((value) => value.service === service && value.payload.eventType === 'Download' && value.payload.episodeFiles),
      30_000,
    );
    check('sonarr import-complete uses Download', { episodeFileCount: complete.payload.episodeFiles.length });
  }
}
try {
  await until('application readiness', () => app('/api/auth/state'));
  await app('/api/auth/csrf');
  await app('/api/auth/setup', { method: 'POST', body: { ...credentials, confirmPassword: credentials.password } });
  await app('/api/auth/csrf');
  for (const service of ['sonarr', 'radarr']) {
    const status = await until(`${service} readiness`, () => arr(service, '/system/status'));
    report.services[service] = { version: status.version };
    const schemas = await arr(service, '/notification/schema');
    const schema = schemas.find((item) => item.implementation === 'Webhook');
    assert.ok(schema, `${service} Webhook schema`);
    await writeFile(`${artifacts}/${service}-notification-schema.json`, JSON.stringify(schema, null, 2));
    await writeFile(
      `${artifacts}/${service}-downloadclient-schema.json`,
      JSON.stringify(await arr(service, '/downloadclient/schema'), null, 2),
    );
    const swagger = await fetch(`http://${service}:${service === 'sonarr' ? 8989 : 7878}/swagger/v1/swagger.json`);
    if (swagger.ok) await writeFile(`${artifacts}/${service}-swagger.json`, await swagger.text());
    let agent = { ...schema, name: 'LibManagarr isolated probe', tags: [] };
    for (const key of Object.keys(agent)) if (/^on[A-Z]/.test(key)) agent[key] = false;
    for (const key of [
      'onGrab',
      'onDownload',
      'onUpgrade',
      'onImportComplete',
      'onRename',
      'onSeriesAdd',
      'onSeriesDelete',
      'onEpisodeFileDelete',
      'onMovieAdded',
      'onMovieDelete',
      'onMovieFileDelete',
      'onManualInteractionRequired',
    ])
      if (key in agent) agent[key] = true;
    agent = field(agent, 'url', `http://runner:8099/sink/${service}`);
    agent = field(
      agent,
      'method',
      schema.fields.find((item) => item.name === 'method').selectOptions.find((option) => option.name === 'POST').value,
    );
    agent = field(agent, 'headers', [{ key: 'X-LibManagarr-Token', value: tokens[service] }]);
    agent = await arr(service, '/notification', { method: 'POST', body: agent });
    created.push({ service, id: agent.id });
    assert.ok(Number.isInteger(agent.id));
    check(`${service} create with API key`, { id: agent.id, version: status.version });
    const readback = await arr(service, `/notification/${agent.id}`);
    assert.equal(readback.implementation, 'Webhook');
    agent = field(readback, 'url', `http://runner:8099/sink/${service}/updated`);
    agent = await arr(service, `/notification/${agent.id}`, { method: 'PUT', body: agent });
    agents.set(service, agent);
    assert.equal(agent.fields.find((item) => item.name === 'url').value, `http://runner:8099/sink/${service}/updated`);
    check(`${service} update callback`, { id: agent.id });
    const count = report.deliveries.length;
    await arr(service, '/notification/test', { method: 'POST', body: agent });
    const delivery = await until(`${service} Test delivery`, () =>
      report.deliveries.slice(count).find((item) => item.service === service && item.payload.eventType === 'Test'),
    );
    await until(`${service} callback response`, () => delivery.responseStatus);
    assert.equal(delivery.tokenMatches, true);
    assert.equal(delivery.responseStatus, 204);
    check(`${service} Test callback`, {
      eventType: delivery.payload.eventType,
      responseStatus: delivery.responseStatus,
      bodyKeys: Object.keys(delivery.payload),
    });
    const before = await app('/api/settings/');
    assert.equal((before[`${service}Snapshots`] ?? []).length, 0, 'Test callback must not trigger a sync');
  }
  for (const service of ['sonarr', 'radarr'])
    await app('/api/settings/sync', { method: 'POST', body: { kind: service, instanceId: ids[service] } });
  streamTask = observeChanges();
  const sourceMovie = await arr('radarr', '/movie/1');
  const [sourceFile] = await arr('radarr', '/moviefile?movieId=1');
  const source = sourceFile.path ?? join(sourceMovie.path, sourceFile.relativePath);
  const episodes = await arr('sonarr', '/episode?seriesId=2');
  const episode = episodes.find((value) => value.seasonNumber === 1 && !value.hasFile);
  assert.ok(episode, 'Baseline has an unimported episode');
  const series = await arr('sonarr', '/series/2');
  series.monitored = true;
  series.seasons = series.seasons.map((value) => ({ ...value, monitored: true }));
  await arr('sonarr', '/series/2', { method: 'PUT', body: series });
  await arr('sonarr', '/episode/monitor', { method: 'PUT', body: { episodeIds: [episode.id], monitored: true } });
  const sonarrTitle = `Death.Note.S01E${String(episode.episodeNumber).padStart(2, '0')}.1080p.WEB-DL.x264-PROBE`;
  const radarrTitle = 'My.Neighbor.Totoro.1988.1080p.WEB-DL.x264-PROBE';
  for (const service of ['sonarr', 'radarr']) {
    const schemas = await arr(service, '/downloadclient/schema');
    let client = { ...schemas.find((value) => value.implementation === 'TorrentBlackhole'), name: 'Probe Blackhole', enable: true };
    for (const name of ['torrentFolder', 'watchFolder']) {
      const path = `/media/probe/${service}/${name}`;
      await mkdir(path, { recursive: true });
      await chmod(path, 0o777);
      client = field(client, name, path);
    }
    client = field(client, 'saveMagnetFiles', true);
    client = await arr(service, '/downloadclient', { method: 'POST', body: client });
    const before = report.deliveries.length;
    const magnet = `magnet:?xt=urn:btih:${service === 'sonarr' ? '1' : '2'}${'0'.repeat(39)}`;
    const release = await arr(service, '/release/push', {
      method: 'POST',
      body: {
        title: service === 'sonarr' ? sonarrTitle : radarrTitle,
        protocol: 'torrent',
        downloadUrl: magnet,
        magnetUrl: magnet,
        publishDate: new Date().toISOString(),
        size: 2_000_000_000,
        seeders: 10,
        peers: 20,
        downloadClientId: client.id,
      },
    });
    await writeFile(`${artifacts}/${service}-release-result.json`, JSON.stringify(release, null, 2));
    const grabbed = await until(
      `${service} actual Grab`,
      () => report.deliveries.slice(before).find((value) => value.service === service && value.payload.eventType === 'Grab'),
      30_000,
    );
    assert.equal(grabbed.responseStatus, 204);
    const observedLibrary = await app(`/api/${service}/instances/${ids[service]}/library`);
    const grabbedRow = observedLibrary.rows.find((row) => (row.seriesId ?? row.movieId) === 2);
    assert.equal(grabbedRow?.downloadActivity?.state, 'loading');
    assert.equal(grabbedRow.downloadActivity.correlated, false);
    check(`${service} Grab observation visible before sync`, { state: 'loading', correlated: false });
    assert.ok((await readdir(`/media/probe/${service}/torrentFolder`)).some((value) => value.endsWith('.magnet')));
    check(`${service} actual Grab`, {
      eventType: grabbed.payload.eventType,
      downloadId: grabbed.payload.downloadId ?? null,
      seriesId: grabbed.payload.series?.id,
      episodeIds: grabbed.payload.episodes?.map((value) => value.id),
      movieId: grabbed.payload.movie?.id,
    });
  }
  await importFile('sonarr', source, sonarrTitle, { seriesId: 2, episodeIds: [episode.id] }, 1);
  await importFile('radarr', source, radarrTitle, { movieId: 2 }, 1);
  await importFile('sonarr', source, sonarrTitle, { seriesId: 2, episodeIds: [episode.id] }, 2);
  await importFile('radarr', source, radarrTitle, { movieId: 2 }, 2);
  await until(
    'both event-driven snapshots updated',
    async () => {
      const current = await app('/api/settings/');
      const series = current.sonarrSnapshots.find((value) => value.instanceId === ids.sonarr)?.series.find((value) => value.seriesId === 2);
      const movie = current.radarrSnapshots.find((value) => value.instanceId === ids.radarr)?.movies.find((value) => value.movieId === 2);
      return (
        movie?.hasFile && series?.seasons.some((value) => value.episodes.some((item) => item.episodeId === episode.id && item.hasFile))
      );
    },
    90_000,
  );
  check('real webhook triggers backend snapshot sync', { sonarr: true, radarr: true, browserPolling: false });
  for (const service of ['sonarr', 'radarr']) {
    await until(
      `${service} upgraded download observation`,
      async () => {
        const library = await app(`/api/${service}/instances/${ids[service]}/library`);
        return library.rows.find((row) => (row.seriesId ?? row.movieId) === 2)?.downloadActivity?.state === 'upgraded';
      },
      30_000,
    );
    check(`${service} real import/upgrade observation`, { state: 'upgraded', pollingQueue: false });
  }
  await until(
    'library SSE invalidation from event sync',
    () => invalidations.some((value) => value.areas.length === 1 && value.areas[0] === 'library'),
    30_000,
  );
  check('library SSE invalidation', { observed: true });

  // The baseline clips are intentionally tiny samples. Give a LOCAL copy a synthetic 30-minute
  // Matroska duration so the regular automatic-import sample check can exercise its accepted path.
  // This changes only the test container's duration metadata, never the source fixture or real media.
  const trackedBytes = await readFile(source);
  const durationOffset = trackedBytes.subarray(0, 65536).indexOf(Buffer.from([0x44, 0x89, 0x88]));
  assert.ok(durationOffset > 0, 'Synthetic Matroska fixture has an eight-byte Duration element');
  trackedBytes.writeDoubleBE(1_800_000, durationOffset + 3);
  const trackedSource = '/media/probe/tracked-fixture.mkv';
  await writeFile(trackedSource, trackedBytes);

  // Only the downstream transport is simulated. The pinned ARR services emit every payload.
  for (const service of ['sonarr', 'radarr']) {
    const mediaResource = await arr(service, service === 'sonarr' ? '/series/2' : '/movie/2');
    const profile = await arr(service, `/qualityprofile/${mediaResource.qualityProfileId}`);
    profile.upgradeAllowed = true;
    profile.cutoff = 7;
    const allow = (items) => items.map((item) => ({ ...item, allowed: true, ...(item.items ? { items: allow(item.items) } : {}) }));
    profile.items = allow(profile.items);
    await arr(service, `/qualityprofile/${profile.id}`, { method: 'PUT', body: profile });
    const handling = await arr(service, '/config/downloadclient');
    handling.enableCompletedDownloadHandling = true;
    await arr(service, '/config/downloadclient', { method: 'PUT', body: handling });
    const schema = (await arr(service, '/downloadclient/schema')).find((value) => value.implementation === 'QBittorrent');
    assert.ok(schema, `${service} qBittorrent schema`);
    let client = { ...schema, name: 'Tracked protocol client', enable: true, removeCompletedDownloads: false };
    for (const [name, value] of Object.entries({
      host: 'runner',
      port: 8098,
      urlBase: `/${service}`,
      tvCategory: 'e2e',
      movieCategory: 'e2e',
    }))
      if (client.fields.some((item) => item.name === name)) client = field(client, name, value);
    client = await arr(service, '/downloadclient', { method: 'POST', body: client });
    const hash = `${service === 'sonarr' ? 'a' : 'b'}${'1'.repeat(39)}`;
    const title = service === 'sonarr' ? 'Death.Note.S01.1080p.BluRay.x264-TRACKED' : 'My.Neighbor.Totoro.1988.1080p.BluRay.x264-TRACKED';
    const folder = `/media/probe/tracked/${title}`;
    await mkdir(folder, { recursive: true });
    await chmod(folder, 0o777);
    const job = { service, hash, name: title, path: folder, size: 2000000, completed: false };
    downloader.jobs.set(hash, job);
    const start = report.deliveries.length;
    const magnet = `magnet:?xt=urn:btih:${hash}`;
    const trackedResult = await arr(service, '/release/push', {
      method: 'POST',
      body: {
        title,
        protocol: 'torrent',
        downloadUrl: magnet,
        magnetUrl: magnet,
        publishDate: new Date().toISOString(),
        size: service === 'sonarr' ? 20000000000 : 2000000000,
        seeders: 10,
        peers: 20,
        downloadClientId: client.id,
      },
    });
    await writeFile(`${artifacts}/${service}-tracked-release.json`, JSON.stringify(trackedResult, null, 2));
    assert.ok(
      Array.isArray(trackedResult) && trackedResult.some((value) => value.approved),
      `Tracked release must be approved: ${JSON.stringify(trackedResult)}`,
    );
    const grab = await until(`${service} tracked Grab`, () =>
      report.deliveries
        .slice(start)
        .find(
          (value) => value.service === service && value.payload.eventType === 'Grab' && value.payload.downloadId?.toLowerCase() === hash,
        ),
    );
    check(`${service} normal-client correlation`, { downloadIdPresent: true, episodeCount: grab.payload.episodes?.length ?? 0 });
    // A partial season import, or a rejected lower-quality movie, requires manual intervention.
    // An empty directory only produces a transient import-pending warning in these ARR versions.
    const partialName =
      service === 'sonarr'
        ? `Death.Note.S01E${String(grab.payload.episodes[0].episodeNumber).padStart(2, '0')}.1080p.BluRay.x264-TRACKED.mkv`
        : 'My.Neighbor.Totoro.1988.720p.HDTV.x264-TRACKED.mkv';
    await copyFile(trackedSource, `${folder}/${partialName}`);
    await chmod(`${folder}/${partialName}`, 0o666);
    if (service === 'radarr') {
      await copyFile(trackedSource, `${folder}/My.Neighbor.Totoro.1988.720p.HDTV.x264-SECOND.mkv`);
      await chmod(`${folder}/My.Neighbor.Totoro.1988.720p.HDTV.x264-SECOND.mkv`, 0o666);
    }
    job.completed = true;
    await command(service, { name: 'RefreshMonitoredDownloads' });
    await command(service, { name: 'ProcessMonitoredDownloads' });
    await writeFile(`${artifacts}/${service}-tracked-queue.json`, JSON.stringify(await arr(service, '/queue?pageSize=100'), null, 2));
    const manual = await until(
      `${service} actual manual intervention`,
      async () => {
        const event = report.deliveries
          .slice(start)
          .find((value) => value.service === service && value.payload.eventType === 'ManualInteractionRequired');
        if (event) return event;
        await command(service, { name: 'RefreshMonitoredDownloads' });
        await command(service, { name: 'ProcessMonitoredDownloads' });
        return null;
      },
      60_000,
    );
    assert.equal(manual.payload.downloadId.toLowerCase(), hash);
    check(`${service} manual intervention payload`, { downloadIdPresent: true, status: manual.payload.downloadStatus });
    if (service === 'radarr') {
      await rm(`${folder}/${partialName}`);
      await rm(`${folder}/My.Neighbor.Totoro.1988.720p.HDTV.x264-SECOND.mkv`);
    }
    const numbers = service === 'sonarr' ? grab.payload.episodes.map((item) => item.episodeNumber) : [0];
    for (const number of numbers) {
      const filename =
        service === 'sonarr' ? `Death.Note.S01E${String(number).padStart(2, '0')}.1080p.BluRay.x264-TRACKED.mkv` : `${title}.mkv`;
      if (service === 'sonarr' && filename === partialName) continue;
      await copyFile(trackedSource, `${folder}/${filename}`);
      await chmod(`${folder}/${filename}`, 0o666);
    }
    await command(service, { name: 'RefreshMonitoredDownloads' });
    await command(service, { name: 'ProcessMonitoredDownloads' });
    const imported = await until(
      `${service} tracked imports`,
      () => {
        const events = report.deliveries
          .slice(start)
          .filter(
            (value) =>
              value.service === service &&
              value.payload.eventType === 'Download' &&
              value.payload.downloadId?.toLowerCase() === hash &&
              (value.payload.movieFile || value.payload.episodeFile),
          );
        return events.length >= numbers.length ? events : null;
      },
      120_000,
    );
    check(`${service} tracked multi-file completion`, { imports: imported.length, correlated: true });
    await until(
      `${service} completed activity`,
      async () => {
        const library = await app(`/api/${service}/instances/${ids[service]}/library`);
        const state = library.rows.find((row) => (row.seriesId ?? row.movieId) === 2)?.downloadActivity;
        return state?.correlated && ['completed', 'upgraded'].includes(state.state);
      },
      90_000,
    );
    downloader.jobs.delete(hash);
  }
  check('tracked download-client contract', {
    status: 'passed',
    transport: 'qBittorrent Web API simulator; real ARR tracking/import/notifications',
  });

  await Promise.all(
    ['sonarr', 'radarr'].map(async (service) => {
      const base = `http://${service}:${service === 'sonarr' ? 8989 : 7878}/api/v3`;
      const testAgent = async (agent) => {
        const response = await fetch(`${base}/notification/test`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Api-Key': apiKey },
          body: JSON.stringify(agent),
          signal: AbortSignal.timeout(180_000),
        });
        await response.text();
        assert.ok(response.status >= 400, `${service} must reject the failed callback`);
        return response.status;
      };
      const refused = await testAgent(field(agents.get(service), 'url', 'http://runner:1/unreachable'));
      check(`${service} refused callback`, { status: refused, address: 'isolated closed port' });
      modes.set(service, 'timeout');
      const started = Date.now();
      const timedOut = await testAgent(agents.get(service));
      modes.delete(service);
      check(`${service} callback timeout`, {
        status: timedOut,
        elapsedMilliseconds: Date.now() - started,
        deliveryCount: report.deliveries.filter((item) => item.service === service && item.connectionClosedAt).length,
      });
    }),
  );

  for (const service of ['sonarr', 'radarr']) {
    const agent = agents.get(service);
    const minimal = { ...agent, fields: [agent.fields.find((value) => value.name === 'url')] };
    await arr(service, `/notification/${agent.id}`, { method: 'PUT', body: minimal });
    const readback = await arr(service, `/notification/${agent.id}`);
    check(`${service} omitted fields on PUT`, {
      headers: readback.fields.find((value) => value.name === 'headers')?.value ?? null,
      method: readback.fields.find((value) => value.name === 'method')?.value,
    });
    await arr(service, `/notification/${agent.id}`, { method: 'PUT', body: agent });
    modes.set(service, 'fail');
  }
  const failuresStart = report.deliveries.length;
  await arr('sonarr', '/series/1?deleteFiles=false', { method: 'DELETE' });
  await arr('radarr', '/movie/1?deleteFiles=false', { method: 'DELETE' });
  await until(
    'actual failed delete deliveries',
    () =>
      ['sonarr', 'radarr'].every((service) =>
        report.deliveries
          .slice(failuresStart)
          .some((value) => value.service === service && /^(SeriesDelete|MovieDelete)$/.test(value.payload.eventType)),
      ),
    30_000,
  );
  console.log('Observing failed deliveries for 35 seconds.');
  await delay(35_000);
  for (const service of ['sonarr', 'radarr']) {
    check(`${service} HTTP 500 retry observation`, {
      observationSeconds: 35,
      attempts: report.deliveries.slice(failuresStart).filter((value) => value.service === service).length,
    });
    modes.delete(service);
  }
  for (const service of ['sonarr', 'radarr']) {
    const endpoint = `/api/settings/${service}/${ids[service]}/webhook`;
    const first = await app(endpoint, { method: 'POST', body: { callbackBaseUrl: 'http://app:8080' } });
    assert.equal(first.configured, true, 'LibManagarr must observe an authenticated callback');
    const second = await app(endpoint, { method: 'POST', body: { callbackBaseUrl: 'http://app:8080/' } });
    assert.equal(second.configured, true);
    assert.equal(first.agentId, second.agentId, 'Repeat setup must reuse the agent');
    assert.equal((await app(endpoint)).configured, true);
    const publicSettings = await app('/api/settings/instances');
    assert.equal('webhookToken' in publicSettings[`${service}Instances`][0], false);
    const unauthorized = await fetch(`http://app:8080${endpoint}`);
    assert.equal(unauthorized.status, 401);
    await app(endpoint, { method: 'DELETE' });
    const removed = await app(endpoint);
    assert.equal(removed.hasStoredIdentity, false);
    assert.equal(removed.configured, false);
    assert.ok(
      (await arr(service, '/notification')).some((value) => value.id === agents.get(service).id),
      'Unrelated probe agent retained',
    );
    check(`${service} managed webhook API`, { authenticatedTestVerified: true, idempotent: true, removalVerified: true });
  }
  check('notification and event contract', { status: 'passed', network: 'internal', externalDownloads: false });
} finally {
  downloader.close();
  report.downloaderRequests = downloader.requests;
  report.downloaderJobs = [...downloader.jobs.values()];
  for (const { service, id } of created) {
    await arr(service, `/notification/${id}`, { method: 'DELETE' });
    assert.equal(
      (await arr(service, '/notification')).some((item) => item.id === id),
      false,
    );
    check(`${service} delete agent`, { id });
  }
  report.finishedAt = new Date().toISOString();
  streamStop.abort();
  if (streamTask) await streamTask;
  report.invalidations = invalidations;
  await writeFile(`${artifacts}/report.json`, JSON.stringify(report, null, 2));
  server.close();
  for (const socket of clients) socket.destroy();
}
