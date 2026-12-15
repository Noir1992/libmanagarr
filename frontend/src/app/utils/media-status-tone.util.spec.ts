import { airStatusTone, fileStatusTone, libraryStatusTone, availabilityTone, scoreTone } from './media-status-tone.util';

describe('media status tones', () => {
  it('maps completed air statuses to success regardless of casing', () => {
    expect(airStatusTone('released')).toBe('success');
    expect(airStatusTone('ended')).toBe('success');
    expect(airStatusTone('Released')).toBe('success');
    expect(airStatusTone('ENDED')).toBe('success');
  });

  it('distinguishes a running season from a continuing series', () => {
    expect(airStatusTone('running')).toBe('warning');
    expect(airStatusTone('continuing')).toBe('info');
  });

  it('maps pending air statuses to warning regardless of casing', () => {
    for (const status of ['announced', 'inCinemas', 'physicalRelease', 'digitalRelease', 'upcoming', 'tba']) {
      expect(airStatusTone(status), status).toBe('warning');
    }
  });

  it('maps deleted to danger', () => {
    expect(airStatusTone('deleted')).toBe('danger');
  });

  it('returns no tone for unknown or missing air statuses', () => {
    expect(airStatusTone('somethingelse')).toBeUndefined();
    expect(airStatusTone(undefined)).toBeUndefined();
  });

  it('maps availability to success or danger and keeps unknown uncolored', () => {
    expect(fileStatusTone(true)).toBe('success');
    expect(fileStatusTone(false)).toBe('danger');
    expect(fileStatusTone(undefined)).toBeUndefined();
  });

  it('maps library statuses to success, warning and danger and keeps unknown uncolored', () => {
    expect(libraryStatusTone('present')).toBe('success');
    expect(libraryStatusTone('partial')).toBe('warning');
    expect(libraryStatusTone('missing')).toBe('danger');
    expect(libraryStatusTone(undefined)).toBeUndefined();
  });
});

describe('shared popup and table tones', () => {
  it('keeps complete seasons green and distinguishes missing monitored, unmonitored and empty seasons', () => {
    expect(availabilityTone(2, 2, false)).toBe('success');
    expect(availabilityTone(1, 2, true)).toBe('danger');
    expect(availabilityTone(1, 2, false)).toBe('warning');
    expect(availabilityTone(0, 0, true)).toBeUndefined();
    expect(availabilityTone(0, 2, undefined)).toBeUndefined();
  });

  it('handles zero and negative scores and leaves absent files or targets uncolored', () => {
    expect(scoreTone(0, 0, true)).toBe('reached');
    expect(scoreTone(-1, 0, true)).toBe('below');
    expect(scoreTone(10, 0, false)).toBeNull();
    expect(scoreTone(null, 0, true)).toBeNull();
    expect(scoreTone(0, null, true)).toBeNull();
  });
});
