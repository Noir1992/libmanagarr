// Run catalogued browser scenarios against fresh, loopback-only Docker services using the installed
// host browser. This avoids rebuilding a Playwright runner when its Linux image is not cached.
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { mkdir, readFile, writeFile, cp } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { createServer } from "node:net";
import { execute } from "../tests/e2e/scripts/process.mjs";
import {
  validateBaseline,
  seedFileNames,
} from "../tests/e2e/scripts/baseline.mjs";
import { selectScenarios } from "../tests/e2e/scripts/scenarios.mjs";
import { createRequire } from "node:module";

const { chromium } = createRequire(new URL("../frontend/package.json", import.meta.url))("playwright");

const repo = fileURLToPath(new URL("..", import.meta.url));
const root = join(repo, "tests/e2e");
const names = process.argv.slice(2);
const selected = (
  names.length ? names : ["arr-push", "arr-webhook-restore", "backup-restore"]
).map((scenario) => selectScenarios({ scenario })[0]);
if (
  selected.some(
    (scenario) =>
      !["arr-push", "arr-webhook-restore", "backup-restore"].includes(
        scenario.name,
      ),
  )
)
  throw new Error(
    "This isolated browser runner supports only the ARR/restore scenarios.",
  );
const versions = JSON.parse(await readFile(join(root, "versions.json")));
const accounts = JSON.parse(
  await readFile(join(root, "fixtures/accounts.json")),
);
const files = Object.fromEntries(
  await Promise.all(
    seedFileNames.map(async (name) => [
      name,
      await readFile(join(root, "seeds", name)),
    ]),
  ),
);
validateBaseline(
  JSON.parse(await readFile(join(root, "seeds/manifest.json"))),
  await readFile(join(root, "seeds/baseline.tar.gz")),
  versions,
  { accounts, files },
);
const run = `lm-arr-browser-${randomUUID().slice(0, 8)}`;
const artifacts = join(root, "artifacts", run);
const publish = join(artifacts, "app");
await mkdir(artifacts, { recursive: true });
await execute("node", ["node_modules/@angular/cli/bin/ng.js", "build"], {
  cwd: join(repo, "frontend"),
});
const targets = join(artifacts, "publish.targets");
await writeFile(
  targets,
  '<Project><Target Name="ExcludeLocalData" BeforeTargets="AssignTargetPaths"><ItemGroup><Content Remove="data/**" /><None Remove="data/**" /></ItemGroup></Target></Project>',
);
await execute(
  "dotnet",
  [
    "publish",
    "backend/LibManagarr.Api/LibManagarr.Api.csproj",
    "--no-restore",
    "-o",
    publish,
    "-p:UseAppHost=false",
    `-p:CustomAfterMicrosoftCommonTargets=${targets}`,
  ],
  { cwd: repo },
);
await mkdir(join(publish, "data"), { recursive: true });
await cp(
  join(repo, "frontend/dist/libmanagarr/browser"),
  join(publish, "wwwroot"),
  { recursive: true },
);
const override = join(artifacts, "browser.compose.json");
const freePort = () =>
  new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      server.close(() => resolve(String(port)));
    });
  });
const hostPorts = {
  app: await freePort(),
  sonarr: await freePort(),
  radarr: await freePort(),
};
const binding = (service, target) => [
  {
    target,
    published: hostPorts[service],
    host_ip: "127.0.0.1",
    protocol: "tcp",
  },
];
await writeFile(
  override,
  JSON.stringify(
    {
      services: {
        app: {
          entrypoint: ["dotnet", "/app/LibManagarr.Api.dll"],
          working_dir: "/app",
          environment: {
            LIBMANAGARR_CONFIG_DIR: "/config",
            HTTP_PORTS: "8080",
          },
          volumes: [
            { type: "bind", source: publish, target: "/app", read_only: true },
          ],
        },
        runner: {
          command: ["node", "bootstrap/browser-proxy.mjs"],
          networks: ["test", "browser"],
          ports: [
            ...binding("app", 8090),
            ...binding("sonarr", 8091),
            ...binding("radarr", 8092),
          ],
          volumes: [
            { type: "bind", source: root, target: "/work", read_only: true },
          ],
        },
      },
      networks: { browser: { internal: false } },
    },
    null,
    2,
  ),
);
const env = {
  ...process.env,
  E2E_APP_IMAGE: "mcr.microsoft.com/dotnet/sdk:10.0",
  E2E_RUNNER_IMAGE: "node:22",
  E2E_SONARR_IMAGE: versions.images.sonarr,
  E2E_RADARR_IMAGE: versions.images.radarr,
  E2E_SEERR_IMAGE: versions.images.seerr,
  E2E_OFFLINE: "true",
  E2E_ARTIFACTS: artifacts,
  E2E_CHROMIUM_EXECUTABLE: chromium.executablePath(),
  CI: "true",
};
const args = [
  "compose",
  "-f",
  join(root, "compose.yaml"),
  "-f",
  override,
  "-p",
  run,
];
const compose = (...values) =>
  execute("docker", [...args, ...values], { cwd: repo, env });
const port = async (service, internal) => {
  const output = await execute(
    "docker",
    [...args, "port", service, String(internal)],
    { cwd: repo, env, capture: true },
  );
  const matches = [...new Set(output.match(/127\.0\.0\.1:\d+/g) ?? [])];
  if (matches.length !== 1)
    throw new Error(`Unexpected published port for ${service}: ${output}`);
  return matches[0];
};
const results = [];
async function runScenario(scenario) {
  console.log(`Starting ${scenario.id}: ${scenario.name}`);
  await compose("up", "-d", "--pull", "never", "runner");
  await compose(
    "exec",
    "-T",
    "runner",
    "tar",
    "-xzf",
    "seeds/baseline.tar.gz",
    "-C",
    "/",
  );
  await compose("up", "-d", "--pull", "never", "app", "sonarr", "radarr");
  const browserEnv = {
    ...env,
    E2E_BASE_URL: `http://${await port("runner", 8090)}`,
    E2E_SONARR_URL: `http://${await port("runner", 8091)}`,
    E2E_RADARR_URL: `http://${await port("runner", 8092)}`,
    E2E_ARTIFACT_DIR: join(artifacts, scenario.name),
  };
  await mkdir(browserEnv.E2E_ARTIFACT_DIR, { recursive: true });
  await writeFile(
    join(browserEnv.E2E_ARTIFACT_DIR, "urls.json"),
    JSON.stringify(
      {
        app: browserEnv.E2E_BASE_URL,
        sonarr: browserEnv.E2E_SONARR_URL,
        radarr: browserEnv.E2E_RADARR_URL,
      },
      null,
      2,
    ),
  );
  await compose(
    "exec",
    "-T",
    "runner",
    "node",
    "bootstrap/verify.mjs",
    "--services=sonarr,radarr",
  );
  await execute(
    "node",
    ["node_modules/@playwright/test/cli.js", "test", scenario.spec],
    {
      cwd: root,
      env: browserEnv,
      logFile: join(browserEnv.E2E_ARTIFACT_DIR, "browser.log"),
    },
  );
  results.push({ scenario: scenario.id, name: scenario.name, passed: true });
  await compose("down", "--volumes", "--remove-orphans", "--timeout", "10");
}

try {
  // Each scenario shares the Compose project and must finish teardown before the next starts.
  await selected.reduce((previous, scenario) => previous.then(() => runScenario(scenario)), Promise.resolve());
} catch (error) {
  await writeFile(join(artifacts, "failure.txt"), error.stack ?? String(error));
  process.exitCode = 1;
  console.error(error.message);
} finally {
  const logs = await execute(
    "docker",
    [...args, "logs", "--no-color", "--tail", "150", "app", "sonarr", "radarr"],
    { cwd: repo, env, capture: true },
  );
  await writeFile(join(artifacts, "services.log"), logs);
  await compose("down", "--volumes", "--remove-orphans", "--timeout", "10");
  await writeFile(
    join(artifacts, "results.json"),
    JSON.stringify(results, null, 2),
  );
  console.log(`Browser evidence: ${artifacts}`);
}
