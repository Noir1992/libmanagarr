import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { generateScreenshots } from './screenshots.mjs';

test('capture the library, a dialog and settings in both themes and viewport sizes', async (t) => {
  const output = await mkdtemp(join(tmpdir(), 'libmanagarr-screenshots-'));
  t.after(() => rm(output, { recursive: true, force: true }));
  const views = ['library', 'series', 'settings-tasks', 'settings-connections', 'watch-trend'];
  await generateScreenshots(output, views);

  for (const [device, dimensions] of Object.entries({ desktop: [1920, 1080], mobile: [390, 844] })) {
    for (const view of views) {
      const readImage = async (theme) => {
        const path = join(output, device, theme, view + '.png');
        const png = await readFile(path);
        assert.equal(png.toString('hex', 0, 8), '89504e470d0a1a0a', path);
        assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], dimensions, path);
        return png;
      };
      const dark = await readImage('dark');
      const light = await readImage('light');
      assert.ok(!dark.equals(light), `Identical themes for ${device}/${view}`);
    }
  }
});
