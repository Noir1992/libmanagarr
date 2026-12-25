import { QueueEntry, QueueInstanceStatus } from '../../../interfaces/queue/queue-entry';

export function entry(overrides: Partial<QueueEntry> = {}): QueueEntry {
  return {
    queueId: 1,
    releaseTitle: 'Sample.Release.2026',
    mediaId: null,
    mediaTitle: 'Sample Movie',
    year: 2026,
    seasonNumber: null,
    episodeNumber: null,
    languages: ['German'],
    quality: 'WEBDL-1080p',
    customFormatScore: 12,
    customFormatNames: [],
    size: 1073741824,
    sizeLeft: null,
    state: 'downloading',
    details: { status: 'downloading', messages: null, delayedUntil: null },
    ...overrides,
  };
}

export function instance(overrides: Partial<QueueInstanceStatus> = {}): QueueInstanceStatus {
  return {
    instanceId: 'radarr-1',
    connectionId: 'connection-1',
    name: 'Radarr Main',
    application: 'Radarr',
    loaded: true,
    stale: false,
    error: null,
    fetchedAt: '2026-12-14T10:00:00.000Z',
    entries: [],
    ...overrides,
  };
}

export function sonarr(entries: readonly QueueEntry[]): QueueInstanceStatus {
  return instance({ instanceId: 'sonarr-1', name: 'Sonarr Main', application: 'Sonarr', entries });
}

export function importFile(id = 'file-1') {
  return {
    name: id + '.mkv',
    edit: { fileId: id, mediaId: 7, episodeIds: [11], qualityId: 4, languageIds: [1], releaseGroup: '' },
    reasons: ['Not a Custom Format'],
    size: null,
    customFormatScore: null,
  };
}

export const episodes = [
  { id: 11, name: '1x01 · Pilot', season: 1 },
  { id: 12, name: '1x02 · Bridge', season: 1 },
  { id: 21, name: '2x01 · Return', season: 2 },
  { id: 22, name: '2x02 · Finale', season: 2 },
];

export const options = {
  media: [
    { id: 7, name: 'Original' },
    { id: 8, name: 'Replacement' },
  ],
  qualities: [
    { id: 4, name: 'HD' },
    { id: 5, name: 'UHD' },
  ],
  languages: [
    { id: 1, name: 'English' },
    { id: 2, name: 'German' },
  ],
};
