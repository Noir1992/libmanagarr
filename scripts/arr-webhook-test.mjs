// Isolated write probe. Never reads productive settings or publishes host ports.
import { fileURLToPath } from 'node:url';
import { resolve, join } from 'node:path';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { execute } from '../tests/e2e/scripts/process.mjs';
import { validateBaseline, seedFileNames } from '../tests/e2e/scripts/baseline.mjs';

const repo = fileURLToPath(new URL('..', import.meta.url));
const root = join(repo, 'tests/e2e');
const versions = JSON.parse(await readFile(join(root, 'versions.json')));
const accounts = JSON.parse(await readFile(join(root, 'fixtures/accounts.json')));
const seedFiles = Object.fromEntries(
  await Promise.all(seedFileNames.map(async (name) => [name, await readFile(join(root, 'seeds', name))])),
);
validateBaseline(
  JSON.parse(await readFile(join(root, 'seeds/manifest.json'))),
  await readFile(join(root, 'seeds/baseline.tar.gz')),
  versions,
  { accounts, files: seedFiles },
);
const project = `lm-arr-probe-${randomUUID().slice(0, 8)}`;
const artifacts = join(root, 'artifacts', project);
const publish = join(artifacts, 'app');
await mkdir(artifacts, { recursive: true });
const publishTargets = join(artifacts, 'probe-publish.targets');
await writeFile(
  publishTargets,
  `<Project><Target Name="ExcludeLocalProbeData" BeforeTargets="AssignTargetPaths"><ItemGroup><Content Remove="data/**" /><None Remove="data/**" /></ItemGroup></Target></Project>`,
);
const env = {
  ...process.env,
  E2E_ARTIFACTS: artifacts,
  E2E_OFFLINE: 'true',
  E2E_APP_IMAGE: 'mcr.microsoft.com/dotnet/sdk:10.0',
  E2E_RUNNER_IMAGE: 'node:22',
  E2E_SONARR_IMAGE: versions.images.sonarr,
  E2E_RADARR_IMAGE: versions.images.radarr,
  E2E_SEERR_IMAGE: versions.images.seerr,
};
const override = join(artifacts, 'probe.compose.json');
await writeFile(
  override,
  JSON.stringify(
    {
      services: {
        runner: {
          volumes: [{ type: 'bind', source: root, target: '/work', read_only: true }],
        },
        app: {
          entrypoint: ['dotnet', '/app/LibManagarr.Api.dll'],
          working_dir: '/app',
          environment: {
            LIBMANAGARR_CONFIG_DIR: '/config',
            ASPNETCORE_URLS: 'http://+:8080',
            Logging__EventLog__LogLevel__Default: 'None',
          },
          volumes: [{ type: 'bind', source: publish, target: '/app', read_only: true }],
        },
      },
    },
    null,
    2,
  ),
);
const args = ['compose', '-f', join(root, 'compose.yaml'), '-f', override, '-p', project];
const abort = new AbortController();
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => abort.abort());
const compose = (...command) =>
  execute('docker', [...args, ...command], {
    cwd: repo,
    env,
    capture: command[0] === 'logs',
    logFile: join(artifacts, 'orchestrator.log'),
    signal: ['logs', 'down'].includes(command[0]) ? undefined : abort.signal,
  });
await writeFile(
  join(artifacts, 'invocation.json'),
  JSON.stringify(
    {
      project,
      args,
      env: Object.fromEntries(Object.entries(env).filter(([key]) => key.startsWith('E2E_'))),
    },
    null,
    2,
  ),
);
let active = false;
try {
  for (const image of [env.E2E_APP_IMAGE, env.E2E_RUNNER_IMAGE, env.E2E_SONARR_IMAGE, env.E2E_RADARR_IMAGE])
    await execute('docker', ['image', 'inspect', image, '--format', '{{.Id}}'], { cwd: repo, env });
  console.log('Publishing current backend for the isolated Linux host.');
  await execute(
    'dotnet',
    [
      'publish',
      'backend/LibManagarr.Api/LibManagarr.Api.csproj',
      '--no-restore',
      '-o',
      publish,
      '-p:UseAppHost=false',
      `-p:CustomAfterMicrosoftCommonTargets=${publishTargets}`,
    ],
    {
      cwd: repo,
      env,
      signal: abort.signal,
      logFile: join(artifacts, 'publish.log'),
    },
  );
  const copiedLocalData = await access(join(publish, 'data')).then(
    () => true,
    () => false,
  );
  if (copiedLocalData) throw new Error('Local runtime data must not be copied into the probe deployment.');
  // The read-only deployment needs an empty mountpoint for the separate app-data volume.
  await mkdir(join(publish, 'data'));
  active = true;
  await compose('up', '-d', '--pull', 'never', 'runner');
  await compose('exec', '-T', 'runner', 'tar', '-xzf', 'seeds/baseline.tar.gz', '-C', '/');
  await compose('exec', '-T', 'runner', 'node', 'bootstrap/arr-webhook-probe.mjs', '--prepare');
  await compose('up', '-d', '--pull', 'never', 'sonarr', 'radarr', 'app');
  await compose('exec', '-T', 'runner', 'node', 'bootstrap/arr-webhook-probe.mjs');
  console.log(`ARR probe passed. Evidence: ${resolve(artifacts)}`);
} catch (error) {
  await writeFile(join(artifacts, 'failure.txt'), String(error.stack ?? error));
  process.exitCode = 1;
  console.error(error.message);
} finally {
  if (active) {
    try {
      await compose('logs', '--no-color', '--tail', '200', 'app', 'sonarr', 'radarr');
    } finally {
      await compose('down', '--volumes', '--remove-orphans', '--timeout', '10');
    }
  }
  console.log(`Artifacts: ${artifacts}`);
}
