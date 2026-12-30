#!/usr/bin/env node
// Run from the worktree to check. Keep command output out of the terminal and agent context.
import { execFileSync, spawnSync } from 'node:child_process';
import {
  closeSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { stripVTControlCharacters } from 'node:util';

const groups = ['backend', 'frontend', 'infra', 'e2e'];
const args = process.argv.slice(2);
if (args.some((arg) => !groups.includes(arg))) {
  console.log('Usage: node scripts/ci-local.mjs [backend frontend infra e2e]\nDefault: all groups. Summary: tmp/ci/summary.txt');
  process.exit(args.includes('--help') ? 0 : 2);
}
const selected = new Set(args.length ? args : groups);
// Fixed locations instead of a PATH lookup.
const installed = (name) => ['/usr/bin/', '/usr/local/bin/', '/opt/homebrew/bin/'].map((dir) => dir + name).find(existsSync);
const gitPath = installed('git') ?? '/usr/bin/git';
const git = (...params) => execFileSync(gitPath, params, { encoding: 'utf8' }).trimEnd();
const root = git('rev-parse', '--show-toplevel');
process.chdir(root);
const output = join(root, 'tmp/ci');
mkdirSync(output, { recursive: true, mode: 0o700 });
const run = mkdtempSync(join(output, 'run-'));
const source = join(run, 'source');
const start = Date.now();
const seconds = (since) => Math.round((Date.now() - since) / 1000);
const head = git('rev-parse', '--short', 'HEAD');
const branch = git('branch', '--show-current') || 'detached';
const results = [];
let failures = 0;

function report(status) {
  const lines = [
    `${status} | ${branch} @ ${head} (working tree) | ${seconds(start)}s | ${[...selected].join(', ')}`,
    ...results,
    `Logs: ${relative(root, run)}/ | SonarCloud: GitHub Actions only`,
  ];
  const file = join(run, 'summary.txt');
  const text = lines.join('\n') + '\n';
  writeFileSync(file, text);
  writeFileSync(join(run, 'latest.tmp'), text);
  renameSync(join(run, 'latest.tmp'), join(output, 'summary.txt'));
}

// Only include short, relevant excerpts. Full logs stay local.
function diagnosis(text) {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const errors = lines.filter((line) =>
    /\[FAIL\]|^FAIL\b|\berror\b|^npm ERR!|^✘|^✖|^\[warn\]|^Expected:|^Received:|\.spec\.ts:\d+/i.test(line),
  );
  return [...new Set(errors.length ? errors : lines.slice(-2))]
    .slice(0, 3)
    .map((line) => '  ' + line.replaceAll(source + '/', '').slice(0, 170));
}

function check(name, cwd, command, params, countPattern) {
  report('RUNNING ' + name);
  const log = name + '.log';
  const file = join(run, log);
  const fd = openSync(file, 'w');
  const since = Date.now();
  const result = spawnSync(command, params, {
    cwd: join(source, cwd),
    stdio: ['ignore', fd, fd],
    env: { ...process.env, CI: 'true', VITEST_MAX_WORKERS: process.env.VITEST_MAX_WORKERS || '1' },
  });
  closeSync(fd);
  const text = stripVTControlCharacters(readFileSync(file, 'utf8'));
  const time = seconds(since);
  let count = countPattern?.exec(text)?.[1];
  if (name === 'e2e') {
    const summary = text.match(/^Artifacts: (.+)$/m)?.[1];
    if (summary && existsSync(join(summary, 'summary.json'))) {
      const { completed, selected } = JSON.parse(readFileSync(join(summary, 'summary.json'), 'utf8'));
      count = completed.length + '/' + selected.length;
    }
  }
  if (result.status !== 0) {
    failures++;
    results.push(
      `FAIL ${name} (${time}s, ${result.signal || result.status || 'start error'}) -> ${log}`,
      ...(result.error ? ['  ' + result.error.message] : diagnosis(text)),
    );
  } else {
    const warnings = text.match(/\[WARNING\]/g)?.length || 0;
    results.push(`PASS ${name}${count ? ' ' + count : ''} (${time}s)${warnings ? ' | ' + warnings + ' warnings' : ''}`);
  }
  if (result.signal === 'SIGINT' || result.signal === 'SIGTERM') throw new Error('Interrupted');
  return result.status === 0;
}

try {
  report('RUNNING snapshot');
  // Include new, uncommitted sources, but never copy ignored data or dependencies.
  const paths = git(
    'ls-files',
    '-zc',
    '--others',
    '--exclude-standard',
    '--',
    'backend',
    'frontend',
    'tests/e2e',
    'scripts',
    'test-data',
    'Dockerfile',
    '.dockerignore',
  );
  for (const path of paths.split('\0').filter(Boolean)) {
    if (!existsSync(path)) continue; // locally deleted
    if (!lstatSync(path).isFile()) throw new Error('Unsupported file in snapshot: ' + path);
    const to = join(source, path);
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(path, to);
  }

  const sdk = join(homedir(), '.dotnet/dotnet');
  if (selected.has('backend')) {
    check(
      'backend',
      '.',
      existsSync(sdk) ? sdk : 'dotnet',
      [
        'test',
        'backend/LibManagarr.Backend.sln',
        '-c',
        'Release',
        '--nologo',
        '-v',
        'minimal',
        '--collect:XPlat Code Coverage',
        '--',
        'DataCollectionRunSettings.DataCollectors.DataCollector.Configuration.Format=opencover',
      ],
      /Passed:\s*(\d+)/,
    );
  }

  const npm = JSON.parse(readFileSync(join(source, 'frontend/package.json'), 'utf8')).packageManager;
  const js = (name, dir, cmd, count) => check(name, dir, 'npx', ['--yes', '--package=node@26', '--package=' + npm, '-c', cmd], count);
  if (selected.has('frontend')) {
    if (js('frontend-install', 'frontend', 'npm ci --ignore-scripts')) {
      js('frontend-lint', 'frontend', 'npm run lint');
      js('frontend-format', 'frontend', 'node_modules/.bin/prettier --check .');
      js(
        'frontend-tests',
        'frontend',
        'node_modules/.bin/playwright install chromium --only-shell && npm run test:cov && test -s coverage/libmanagarr/lcov.info',
        /Tests\s+(\d+) passed/,
      );
      js('frontend-build', 'frontend', 'npm run build');
    } else results.push('SKIP frontend checks (install failed)');
  }
  if (selected.has('infra')) {
    if (js('infra-install', 'tests/e2e', 'npm ci --ignore-scripts')) {
      js('infra-tests', 'tests/e2e', 'npm test', /# pass (\d+)/);
      js('infra-types', 'tests/e2e', 'npm run typecheck');
      js('infra-lint', 'tests/e2e', 'npm run lint');
      js('infra-format', 'tests/e2e', 'npm run format:check');
    } else results.push('SKIP infra checks (install failed)');
  }
  if (selected.has('e2e')) {
    const onHost = existsSync('/.flatpak-info') && !installed('docker');
    const prefix = onHost ? ['flatpak-spawn', '--host', 'env', 'CI=true'] : [];
    const [node, ...args] = [...prefix, 'node', '--version'];
    const version = spawnSync(node, args, { encoding: 'utf8' }).stdout;
    const runner = version?.startsWith('v26.')
      ? ['npm', 'run', 'e2e', '--', '--suite', 'full']
      : ['npx', '--yes', '--package=node@26', '--package=' + npm, '-c', 'npm run e2e -- --suite full'];
    const [command, ...params] = [...prefix, ...runner];
    check('e2e', 'tests/e2e', command, params);
    const artifacts = join(source, 'tests/e2e/artifacts');
    if (existsSync(artifacts)) renameSync(artifacts, join(run, 'artifacts'));
  }
} catch (error) {
  failures++;
  results.push('ERROR ' + error.message.split('\n')[0].slice(0, 180));
} finally {
  try {
    rmSync(source, { recursive: true, force: true });
  } catch {
    results.push('WARN temporary build files remain in the run directory');
  }
  const status = failures ? 'FAIL' : 'PASS';
  report(status);
  console.log(status + ' ' + relative(root, join(run, 'summary.txt')));
  process.exitCode = failures ? 1 : 0;
}
