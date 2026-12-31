export const now = '2027-02-17T12:00:00Z';
const at = (hours) => new Date(Date.parse(now) + hours * 3600000).toISOString();
const syncedAt = at(-0.1);
const gb = 1e9;

// IDs match the MediaCover directories in the E2E baseline.
const movies = ['Spirited Away', 'My Neighbor Totoro', 'Death Note Relight 1: Visions of a God'];
const series = ['Kabaneri of the Iron Fortress', 'Death Note'];
const connection = (id) => ({ id, name: id === 'sonarr' ? 'Sonarr' : 'Radarr', baseUrl: `https://${id}.example.org`, apiKey: 'demo' });
const sonarr = connection('sonarr');
const radarr = connection('radarr');
const instances = [sonarr, radarr].map(({ id, name }) => ({
  instanceId: id,
  name,
  application: name,
  loaded: true,
  stale: false,
  fetchedAt: syncedAt,
  error: null,
}));
const filters = {
  genres: ['Animation', 'Fantasy', 'Adventure', 'Mystery'],
  tags: ['Anime'],
  statuses: ['ended', 'released'],
  qualityProfiles: ['HD-1080p', 'Ultra-HD'],
  resolutions: ['1080p', '2160p'],
  audioLanguages: ['Japanese', 'English'],
  subtitleLanguages: ['English', 'German'],
};

function mediaDetails(title, size, uhd = false) {
  return {
    resolution: uhd ? '2160p' : '1080p',
    videoCodec: uhd ? 'HEVC' : 'H.264',
    audioCodec: 'DTS-HD MA',
    dynamicRange: uhd ? 'HDR10' : 'SDR',
    containerFormat: 'MKV',
    videoBitrate: 12400000,
    audioLanguages: filters.audioLanguages,
    subtitleLanguages: filters.subtitleLanguages,
    size,
    durationSeconds: size > 3 * gb ? 7500 : 1440,
    relativePath: `${title}.mkv`,
    createdAt: at(-96),
  };
}

function library(instance, rows) {
  return { syncedAt, instances: [{ instanceId: instance.id, instanceName: instance.name, rows }] };
}
const movieRows = movies.map((movieTitle, i) => {
  const size = [18.7 * gb, null, 7.8 * gb][i];
  const media = size ? mediaDetails(movieTitle, size, i === 0) : null;
  return {
    instanceName: radarr.name,
    movieId: i + 1,
    movieTitle,
    movieTitleSlug: String(i + 1),
    qualityProfileName: i ? 'HD-1080p' : 'Ultra-HD',
    upgradeUntilCustomFormatScore: 1250,
    status: 'released',
    addedAt: at(-120 - i * 72),
    airDateUtc: ['2001-07-20', '1988-04-16', '2007-08-31'][i] + 'T00:00:00Z',
    monitored: true,
    hasFile: !!size,
    hasAired: true,
    customFormatScore: size ? 1250 : null,
    resolution: media?.resolution ?? null,
    size,
    mediaDetails: media,
    genres: i === 2 ? ['Animation', 'Mystery'] : ['Animation', 'Fantasy', 'Adventure'],
    tags: ['Anime'],
  };
});
const kabaneriEpisodes = [
  'Frightened Corpse',
  'Never-Ending Night',
  'Prayer Offer',
  'Flowing Blood',
  'Inescapable Darkness',
  'Gathering Light',
  'Begging the Heavens',
  'The Silent Hunter',
  'Fang of Ruin',
  'The Attacking Weak',
  'Burning Life',
  'Iron Fortress',
];
const seriesRows = series.map((seriesTitle, i) => {
  const totalEpisodes = i ? 37 : 12;
  const fileCount = i ? 24 : 12;
  const episodes = Array.from({ length: totalEpisodes }, (_, j) => {
    const title = (i ? ['Rebirth', 'Confrontation', 'Deal', 'Pursuit', 'Tactics'] : kabaneriEpisodes)[j] ?? `Episode ${j + 1}`;
    return {
      number: j + 1,
      title,
      monitored: true,
      airDateUtc: new Date(Date.parse(i ? '2006-10-04' : '2016-04-08') + j * 604800000).toISOString(),
      hasFile: j < fileCount,
      hasAired: true,
      customFormatScore: j < fileCount ? 850 : null,
      mediaDetails: j < fileCount ? mediaDetails(title, 1.4 * gb) : null,
    };
  });
  return {
    instanceName: sonarr.name,
    seriesId: i + 1,
    seriesTitle,
    seriesTitleSlug: seriesTitle.toLowerCase().replaceAll(' ', '-'),
    qualityProfileName: 'HD-1080p',
    upgradeUntilCustomFormatScore: 1000,
    status: 'ended',
    totalSize: fileCount * 1.4 * gb,
    addedAt: at(-216),
    monitored: true,
    seasons: [{ number: 1, monitored: true, episodes }],
    totalEpisodes,
    airedEpisodes: totalEpisodes,
    fileCount,
    libraryEpisodeCount: totalEpisodes,
    libraryStatus: i ? 'partial' : 'present',
    genres: ['Animation', i ? 'Mystery' : 'Adventure'],
    tags: ['Anime'],
  };
});

const requests = [movies[1], series[1], movies[0], series[0], movies[2]].map((title, i) => {
  const tv = series.includes(title);
  return {
    id: String(20 - i),
    status: ['pending', 'pending', 'available', 'approved', 'available'][i],
    is4kRequest: i === 0 || i === 2,
    type: tv ? 'tv' : 'movie',
    requestedBy: ['Alex', 'Sam', 'Robin', 'Sam', 'Alex'][i],
    requestedAt: at(-i * 26 - 1),
    modifiedAt: at(-i * 26 - 1),
    title,
    posterPath: `/api/${tv ? 'sonarr' : 'radarr'}/instances/${tv ? 'sonarr' : 'radarr'}/poster/${(tv ? series : movies).indexOf(title) + 1}`,
    year: [1988, 2006, 2001, 2016, 2007][i],
    seasons: tv ? [1] : null,
  };
});
const queue = instances.map((instance, i) => ({
  ...instance,
  connectionId: instance.instanceId,
  entries: (i ? [movies[1], 'The Wind Rises', 'The Boy and the Heron'] : ['Death Note', 'Frieren', 'Dungeon Meshi']).map(
    (mediaTitle, j) => {
      const size = (i ? 12 : 2) * gb;
      const state = ['downloading', 'downloading', i ? 'queued' : 'paused'][j];
      return {
        queueId: j + 1,
        releaseTitle: mediaTitle.replaceAll(' ', '.') + (i ? '.2160p.BluRay.HEVC' : `.S01E${['25', '12', '08'][j]}.1080p.WEB-DL`),
        mediaTitle,
        mediaId: (i ? movies : series).indexOf(mediaTitle) + 1 || null,
        year: i ? [1988, 2013, 2023][j] : null,
        seasonNumber: i ? null : 1,
        episodeNumber: i ? null : [25, 12, 8][j],
        languages: ['Japanese', 'English'],
        quality: i ? 'Bluray-2160p' : 'WEBDL-1080p',
        customFormatScore: 1250,
        customFormatNames: ['Dual Audio'],
        size,
        sizeLeft: size * (i ? [0.24, 0.42, 1] : [0.15, 0.68, 0.82])[j],
        state,
        details: { status: state, messages: null, delayedUntil: null },
      };
    },
  ),
}));

// February 2027 starts on a Monday. The same schedule populates all three calendar views.
const weeklySeries = ['Frieren', 'Spy × Family', 'Blue Lock', 'One Piece', 'Dungeon Meshi', 'Solo Leveling', 'Dr. Stone'];
const releases = [
  'Your Name',
  'Suzume',
  'The Wild Robot',
  'Flow',
  'The Red Turtle',
  'Wolf Children',
  'The Boy and the Heron',
  'Summer Wars',
  'The Wind Rises',
  'Paprika',
  'The Secret World of Arrietty',
  'The Cat Returns',
];
const entries = Array.from({ length: 28 }, (_, day) => {
  const weekday = day % 7;
  const week = Math.floor(day / 7);
  const date = at((day - 16) * 24 + 6);
  const common = { releaseDate: date.slice(0, 10), hasFile: day < 16 && weekday !== 4 };
  const episode = {
    ...common,
    ...instances[0],
    id: 'episode-' + day,
    mediaId: day + 1,
    seriesId: weekday + 1,
    title: weeklySeries[weekday],
    seasonNumber: 1,
    episodeNumber: week + 5,
    episodeTitle: null,
    releaseType: 'Episode',
    releaseDateTimeUtc: date,
  };
  const slot = [2, 4, 6].indexOf(weekday);
  if (slot === -1) return [episode];
  const index = week * 3 + slot;
  return [
    episode,
    {
      ...common,
      ...instances[1],
      id: 'movie-' + index,
      mediaId: index + 1,
      seriesId: null,
      title: releases[index],
      seasonNumber: null,
      episodeNumber: null,
      episodeTitle: null,
      releaseType: ['Digital', 'Cinema', 'Physical'][slot],
      releaseDateTimeUtc: at((day - 16) * 24 + 8),
    },
  ];
}).flat();

const distribution = (percentages, ...labels) =>
  labels.map((label, i) => {
    const percentage = percentages[i];
    return { label, count: percentage * 8, percentage, mediaFiles: [], totalSizeBytes: percentage * 20 * gb };
  });
const codecs = {
  containerFormats: distribution([85, 9, 4, 2], 'MKV', 'MP4', 'AVI', 'M4V'),
  resolutions: distribution([58, 27, 10, 5], '1080p', '2160p', '720p', '480p'),
  dynamicRanges: distribution([64, 18, 14, 4], 'SDR', 'HDR10', 'Dolby Vision', 'HDR10+'),
  videoCodecs: distribution([47, 35, 15, 3], 'HEVC', 'H.264', 'AV1', 'VP9'),
  audioCodecs: distribution([34, 30, 27, 9], 'AAC', 'E-AC-3', 'DTS', 'FLAC'),
  videoBitrates: distribution([43, 29, 18, 10], '5–10 Mbps', '2–5 Mbps', '10–20 Mbps', '20+ Mbps'),
  audioLanguages: distribution([69, 21, 6, 4], 'Japanese', 'English', 'German', 'French'),
  subtitleLanguages: distribution([51, 25, 17, 7], 'English', 'German', 'French', 'Spanish'),
  filterValues: filters,
};
let totalMediaFileCount = 662;
let totalSizeBytes = 1650 * gb;
const points = Array.from({ length: 31 }, (_, i) => {
  const deltaMediaFileCount = [4, 2, 12, -3, 6, 9, 0][i % 7];
  totalMediaFileCount += deltaMediaFileCount;
  const deltaSizeBytes = [22, -6, 38, 5, 14, -9, 21, 8, 2, 7][i % 10] * gb;
  totalSizeBytes += deltaSizeBytes;
  return { occurredAt: at((i - 30) * 24 - 1), mediaFileCount: totalMediaFileCount, totalSizeBytes, deltaMediaFileCount, deltaSizeBytes };
});
const history = [...movies, ...series].map((entityTitle, i) => ({
  sourceKey: String(i),
  kind: i < 3 ? 'Radarr' : 'Sonarr',
  instanceName: i < 3 ? 'Radarr' : 'Sonarr',
  occurredAt: at(-3 - i * 5),
  changeType: i % 2 ? 'Updated' : 'Added',
  entityTitle,
  seriesTitle: null,
  filePath: `/media/${entityTitle}.mkv`,
  sizeBytes: 4 * gb,
  deltaSizeBytes: (i % 2 ? 1 : 4) * gb,
}));

const suggestion = {
  id: '1',
  status: 'Pending',
  radarrInstanceId: radarr.id,
  radarrInstanceName: radarr.name,
  radarrMovieId: 3,
  radarrMovieTitle: movies[2],
  radarrFileId: 3,
  radarrFilePath: `/media/movies/${movies[2]}.mkv`,
  sonarrInstanceId: sonarr.id,
  sonarrInstanceName: sonarr.name,
  sonarrSeriesId: 2,
  sonarrSeriesTitle: series[1],
  sonarrSeriesPath: '/media/tv/Death Note',
  sonarrEpisodeId: 38,
  sonarrEpisodeTitle: 'Relight 1: Visions of a God',
  seasonNumber: 0,
  episodeNumber: 1,
  reasons: [],
  alternatives: [],
  stale: false,
  createdAt: at(-2),
  updatedAt: at(-2),
};
const webhook = {
  configured: true,
  reachable: true,
  hasStoredIdentity: true,
  hasWebhook: true,
  agentName: 'LibManagarr',
  callbackMatches: true,
  eventNames: [],
  duplicates: 0,
  callbackUrl: 'https://libmanagarr.example.org/api/webhooks',
};
const tasks = ['arrDataSync', 'cleanup', 'releaseCheck', 'symlinkHealthCheck', 'watchDataSync', 'webhookCheck'].map((taskKey, i) => ({
  taskKey,
  revision: 1,
  canRunManually: true,
  canDisable: true,
  enabled: true,
  readOnly: taskKey === 'cleanup' || taskKey === 'releaseCheck',
  scheduleMode: taskKey === 'cleanup' ? 'DailyAtTime' : 'Interval',
  intervalUnit: 'Hour',
  intervalValue: [1, 24, 12, 6, 1, 24][i],
  timeHour: 0,
  timeMinute: 0,
  everyNDays: 1,
  lastRunAt: at(-0.1 - i),
  nextRunAt: at([1, 24, 12, 6, 1, 24][i] - i - 0.1),
}));
const logs = [
  'Library synchronization completed',
  'Updated 2 series in Sonarr',
  'Updated 3 movies in Radarr',
  'Library synchronization started',
  'Health check completed',
  'Checked for new releases',
  'Scheduled tasks loaded',
  'Application started',
].map((message, i) => ({
  timestamp: at(-0.1 - (i * i) / 6),
  level: 'Information',
  source: ['LibrarySync', 'Sonarr', 'Radarr', 'LibrarySync', 'Symlinks', 'Releases', 'Scheduler', 'LibManagarr'][i],
  message,
}));
const versions = ['26.12.20', '26.11.21'].map((version, i) => ({
  version,
  tag: version,
  publishedAt: i ? '2026-11-21T12:00:00Z' : '2026-12-20T12:00:00Z',
  notes: i
    ? '### Library\n- Browse your collection across Sonarr and Radarr.'
    : '### Highlights\n- Manage queue actions and sort Seerr requests.\n- Choose an accent color and see counts in the collapsed sidebar.\n- Improved keyboard navigation and task feedback.',
  url: `https://github.com/Noir1992/libmanagarr/releases/tag/${version}`,
  isPrerelease: false,
  isCurrent: !i,
  isNewerThanCurrent: false,
}));

const symlinkSettings = {
  enabled: true,
  mediaRoot: '/media',
  storageAreas: [],
  pathMappings: [],
  readerViews: [],
  revision: 1,
  capabilityChecks: [{ storageAreaId: 'media', status: 'Available', checkedAt: syncedAt, stale: false, configRevision: 1 }],
};

export const responses = {
  'media-titles/refresh': { revision: '1' },
  'backups/status': { phase: 'Idle', code: null, changedAt: syncedAt, operationId: null },
  'auth/state': { authenticated: true, language: 'En' },
  'auth/csrf': {},
  'settings/general': { language: 'En' },
  notifications: {
    activities: [
      { type: 'instanceSync', kind: 'Sonarr', instanceId: sonarr.id, state: 'running', startedAt: at(-0.02) },
      { type: 'instanceSync', kind: 'Radarr', instanceId: radarr.id, state: 'queued' },
    ],
    failedTasks: [],
    syncTimes: [],
  },
  'settings/instances': { sonarrInstances: [sonarr], radarrInstances: [radarr] },
  'settings/seerr': { id: 'seerr', baseUrl: 'https://seerr.example.org', apiKey: 'demo' },
  'settings/sonarr/sonarr/webhook': webhook,
  'settings/radarr/radarr/webhook': webhook,
  'settings/seerr/webhook': webhook,
  'settings/logging': { path: '/config/logs', retentionDays: 14, minimumLevel: 'Information' },
  'settings/tasks': tasks,
  'settings/webhook-issues': [],
  'playback/servers': [
    {
      id: 'home',
      name: 'Jellyfin',
      provider: 'jellyfin',
      baseUrl: 'https://jellyfin.example.org',
      apiKey: '',
      userIds: ['alex'],
      libraryIds: ['movies'],
      seerrUsers: {},
    },
  ],
  'playback/status': { connected: true, hasHistory: true, lastObserved: at(0) },
  'playback/timeline': {
    initial: null,
    through: null,
    changes: Array.from({ length: 15 }, (_, index) => {
      const library = { movies: { watched: 18 + index, total: 40 }, episodes: { watched: 24 + index * 2, total: 100 } };
      return {
        occurredAt: at((index - 14) * 24),
        library,
        unmatched: 0,
        removed: [],
        users: [
          {
            id: 'home/alex',
            name: 'Alex · Jellyfin',
            library,
            requests: { movies: { watched: 3 + index, total: 20 }, episodes: { watched: 12 + index, total: 30 } },
          },
          {
            id: 'home/sam',
            name: 'Sam · Jellyfin',
            library: { movies: { watched: index, total: 40 }, episodes: { watched: 6 + index, total: 100 } },
            requests: { movies: { watched: index, total: 15 }, episodes: { watched: 2 + index, total: 20 } },
          },
        ],
      };
    }),
  },
  'settings/symlinks': symlinkSettings,
  'settings/symlinks/capability-check': symlinkSettings,
  'settings/symlinks/count': { count: 1 },
  'settings/symlinks/suggestions': [suggestion],
  'settings/symlinks/links': [],
  'settings/symlinks/rejections': [],
  account: { username: 'Alex', twoFactorEnabled: false, recoveryCodesRemaining: 0 },
  'radarr/instances/library': library(radarr, movieRows),
  'sonarr/instances/library': library(sonarr, seriesRows),
  'radarr/instances/library/filter-values': filters,
  'sonarr/instances/library/filter-values': filters,
  requests: { requests, total: requests.length, page: 1, limit: 20 },
  'requests/count': { generation: 'demo', revision: 1, pending: 2, status: 'ok', checkedAt: syncedAt },
  queue: { fetchedAt: syncedAt, instances: queue },
  'queue/count': { count: 6, stale: false },
  calendar: { fetchedAt: syncedAt, instances, entries },
  'statistics/codecs': codecs,
  'statistics/library-trend': {
    points,
    history,
    totalMediaFileCount,
    totalSizeBytes,
    availableFrom: points[0].occurredAt,
    availableTo: syncedAt,
  },
  logs,
  releases: { currentVersion: versions[0].version, updateAvailable: false, status: 'Ok', checkedAt: syncedAt, versions },
};

export const notificationResponses = {
  ...responses,
  'settings/instances': {
    sonarrInstances: [{ ...sonarr, name: 'Series' }],
    radarrInstances: [{ ...radarr, name: 'Movies' }],
  },
  notifications: {
    activities: [
      { type: 'task', taskKey: 'arrDataSync', state: 'running', startedAt: at(-0.05), progress: { completed: 1, total: 2 } },
      { type: 'instanceSync', kind: 'Radarr', instanceId: radarr.id, state: 'running', startedAt: at(-0.01) },
    ],
    failedTasks: ['webhookCheck'],
    syncTimes: [{ kind: 'radarr', instanceId: radarr.id, syncedAt }],
  },
  releases: {
    ...responses.releases,
    currentVersion: versions[1].version,
    updateAvailable: true,
    versions: versions.map((release, index) => ({ ...release, isCurrent: index === 1, isNewerThanCurrent: index === 0 })),
  },
};
