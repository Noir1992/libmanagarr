import assert from 'node:assert/strict';
import { test } from 'node:test';
import { downloadClientHarness } from '../bootstrap/qbittorrent-harness.mjs';

test('unknown download client paths stay in diagnostics and out of the response', async (t) => {
  const harness = await downloadClientHarness(0, '127.0.0.1');
  t.after(() => harness.close());
  const response = await fetch(`http://127.0.0.1:${harness.port}/sonarr/missing-route`);
  assert.equal(response.status, 404);
  assert.equal(response.headers.get('content-type'), 'text/plain');
  assert.equal(await response.text(), 'Unexpected harness request');
  assert.equal(harness.requests[0].path, '/missing-route');
});
