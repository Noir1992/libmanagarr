import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scenarios, parseOptions, selectScenarios, verifyScenarioFiles } from './scenarios.mjs';

test('full contains all 27 scenarios including queue actions, live Seerr requests and every core scenario', () => {
  assert.equal(parseOptions([]).suite, 'full');
  assert.equal(selectScenarios({}).length, 27);
  const core = selectScenarios({ suite: 'core' });
  const full = selectScenarios({ suite: 'full' });
  assert.equal(core.length, 13);
  assert.equal(full.length, 27);
  assert.equal(full.find((item) => item.id === 'E23').name, 'live-sync-status');
  assert.deepEqual(full.at(-1), {
    id: 'E22',
    services: [],
    mutates: [],
    name: 'queue-actions',
    suite: 'full',
    spec: 'specs/queue-actions.spec.ts',
    initialState: 'fresh-app-and-verified-seed',
  });
  assert.deepEqual(full.at(-2), {
    id: 'E21',
    services: ['seerr'],
    mutates: ['seerr'],
    name: 'seerr-live-requests',
    suite: 'full',
    spec: 'specs/seerr-live-requests.spec.ts',
    initialState: 'fresh-app-and-verified-seed',
  });
  for (const scenario of core) assert.ok(full.includes(scenario));
  assert.deepEqual(
    core.slice(0, 4).map((item) => item.id),
    ['S01', 'S02', 'S03', 'S04'],
  );
});
test('selects exactly one scenario when explicitly requested', () => {
  assert.deepEqual(
    selectScenarios(parseOptions(['--scenario', 'E09'])).map((item) => item.name),
    ['seerr-recovery'],
  );
  assert.equal(parseOptions(['--suite=full', '--debug']).debug, true);
});
test('rejects unknown, empty and ambiguous selections', () => {
  assert.throws(() => parseOptions(['--suite', 'typo']), /Unknown suite/);
  assert.throws(() => parseOptions(['--scenario']), /Missing value/);
  assert.throws(() => parseOptions(['--unknown']), /Unknown option/);
  assert.throws(() => parseOptions(['--bootstrap', '--scenario=E01']), /Bootstrap cannot/);
  assert.throws(() => selectScenarios({ scenario: 'unknown' }), /No scenarios/);
  assert.throws(() => selectScenarios({}, []), /No scenarios/);
});
test('rejects duplicate cases and missing specs before any stack starts', async () => {
  assert.throws(() => selectScenarios({}, [scenarios[0], scenarios[0]]), /Duplicate scenario/);
  await assert.rejects(
    verifyScenarioFiles(selectScenarios({ scenario: 'E12' }), async () => false),
    /Missing required spec: E12/,
  );
  await assert.doesNotReject(
    verifyScenarioFiles(selectScenarios({ scenario: 'E01' }), async (path) => path === 'specs/auth-invalid-login.spec.ts'),
  );
});

test('rejects missing service contracts and undeclared upstream dependencies', () => {
  assert.throws(() => selectScenarios({}, [{ ...scenarios[0], services: undefined }]), /Missing state contract/);
  assert.throws(() => selectScenarios({}, [{ ...scenarios[0], services: ['unknown'] }]), /Unknown service/);
  assert.throws(() => selectScenarios({}, [{ ...scenarios[0], mutates: ['radarr'] }]), /Invalid mutation/);
});
