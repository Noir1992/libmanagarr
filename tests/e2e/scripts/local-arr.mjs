import { access, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execute } from './process.mjs';
import { seedFileNames, validateBaseline } from './baseline.mjs';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
const help = `Local ARR tests (run from the repository root):
  npm --prefix tests/e2e run test:arr:check       Check prerequisites only
  npm --prefix tests/e2e run test:arr             Probe, then all three browser scenarios
  npm --prefix tests/e2e run test:arr:probe       Extended 40-check ARR probe only
  npm --prefix tests/e2e run test:arr:browser     E19, E20 and E12 browser scenarios only
  npm --prefix tests/e2e run test:arr:browser -- E19

Tests use cached images and synthetic local media; they never pull images or install tools.
See tests/e2e/README.md, section "Local ARR webhook and download tests".`;

async function main() {
  if (args.includes('--help') || args.includes('-h')) {
    console.log(help);
    return;
  }
  const flags = args.filter((arg) => arg.startsWith('-'));
  if (flags.some((arg) => !['--check', '--probe', '--browser'].includes(arg)) || (args.includes('--probe') && args.includes('--browser')))
    throw new Error(`Unknown or incompatible options.\n${help}`);
  const names = args.filter((arg) => !arg.startsWith('-'));
  if (
    names.length &&
    (!args.includes('--browser') ||
      names.some((name) => !['E19', 'E20', 'E12', 'arr-push', 'arr-webhook-restore', 'backup-restore'].includes(name)))
  )
    throw new Error(`Pass browser scenario names only with --browser.\n${help}`);
  const browser = !args.includes('--probe');
  const probe = !args.includes('--browser');
  const errors = [];
  const check = async (label, action) => {
    try {
      await action();
      console.log(`OK ${label}`);
    } catch (error) {
      errors.push(`${label}: ${error.message}`);
    }
  };
  const capture = (command, values) => execute(command, values, { cwd: repo, capture: true, timeout: 30_000 });
  const requireFile = async (path, instruction) => {
    try {
      await access(path);
    } catch {
      throw new Error(instruction);
    }
  };
  await check('Node.js', async () => {
    if (Number(process.versions.node.split('.')[0]) < 22) throw new Error('Install Node.js 22 or newer.');
  });
  await check('.NET SDK', async () => {
    const sdks = await capture('dotnet', ['--list-sdks']);
    if (!sdks.split('\n').some((line) => Number(line.split('.')[0]) >= 10)) throw new Error('Install the .NET 10 SDK.');
  });
  await check('Backend restore', () =>
    requireFile(
      join(repo, 'backend/LibManagarr.Api/obj/project.assets.json'),
      'Run from the repository root: dotnet restore backend/LibManagarr.Api/LibManagarr.Api.csproj',
    ),
  );
  if (browser) {
    await check('Frontend build tools', () =>
      requireFile(join(repo, 'frontend/node_modules/@angular/cli/bin/ng.js'), 'Run from the repository root: npm --prefix frontend ci'),
    );
    await check('Browser test tools', () =>
      requireFile(join(root, 'node_modules/@playwright/test/cli.js'), 'Run from the repository root: npm --prefix tests/e2e ci'),
    );
    await check('Chromium', async () => {
      await requireFile(join(repo, 'frontend/node_modules/playwright/index.mjs'), 'Run: npm --prefix frontend ci');
      const { chromium } = await import('../../../frontend/node_modules/playwright/index.mjs');
      await requireFile(
        chromium.executablePath(),
        'Run from the repository root: node frontend/node_modules/playwright/cli.js install chromium',
      );
    });
  }
  const versions = JSON.parse(await readFile(join(root, 'versions.json')));
  await check('Synthetic baseline', async () => {
    const files = Object.fromEntries(
      await Promise.all(seedFileNames.map(async (name) => [name, await readFile(join(root, 'seeds', name))])),
    );
    validateBaseline(
      JSON.parse(await readFile(join(root, 'seeds/manifest.json'))),
      await readFile(join(root, 'seeds/baseline.tar.gz')),
      versions,
      { accounts: JSON.parse(await readFile(join(root, 'fixtures/accounts.json'))), files },
    );
  });
  let dockerReady = false;
  await check('Docker Linux engine', async () => {
    const os = await capture('docker', ['info', '--format', '{{.OSType}}']);
    if (os.trim() !== 'linux') throw new Error('Start Docker Desktop with Linux containers.');
    dockerReady = true;
  });
  if (dockerReady) {
    await check('Docker Compose', async () => {
      await capture('docker', ['compose', 'version']);
    });
    for (const image of ['mcr.microsoft.com/dotnet/sdk:10.0', 'node:22', versions.images.sonarr, versions.images.radarr]) {
      await check(`Cached image ${image}`, async () => {
        try {
          await capture('docker', ['image', 'inspect', image, '--format', '{{.Id}}']);
        } catch {
          throw new Error(`Not cached. Fetch it deliberately once: docker pull ${image}`);
        }
      });
    }
  }
  if (errors.length) throw new Error(`Prerequisites missing; no tests started:\n- ${errors.join('\n- ')}`);
  if (args.includes('--check')) {
    console.log('Ready. No tests started.');
    return;
  }
  console.log('Prerequisites passed. Each run uses disposable test volumes; the local preview is retained.');
  if (probe) await execute(process.execPath, [join(repo, 'scripts/arr-webhook-test.mjs')], { cwd: repo });
  if (browser) await execute(process.execPath, [join(repo, 'scripts/arr-browser-test.mjs'), ...names], { cwd: repo });
}

try {
  await main();
} catch (error) {
  console.error(error.message);
  process.exitCode = error.exitCode || 1;
}
