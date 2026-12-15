import { constants } from 'node:fs';
import { lstat, readdir, readFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const artifacts = fileURLToPath(new URL('../artifacts', import.meta.url));

// CLI arguments select an existing run. Only read fixed files in real run directories.
async function readRun(directory, pattern, filename, root) {
  if (!(await lstat(root)).isDirectory()) throw new Error('Invalid artifacts directory');
  const runs = await readdir(root, { withFileTypes: true });
  const run = runs.find((entry) => entry.isDirectory() && pattern.test(entry.name) && join(root, entry.name) === directory);
  if (!run) throw new Error('Unknown artifact directory');
  const path = join(root, run.name, filename);
  if (!(await lstat(path)).isFile()) throw new Error('Expected a regular artifact file');
  const data = JSON.parse(await readFile(path, { flag: constants.O_RDONLY | constants.O_NOFOLLOW }));
  return { name: run.name, data };
}

export async function readInvocation(directory, root = artifacts) {
  const { name, data } = await readRun(resolve(directory), /^lme2e-[a-f0-9]{8}-[a-f0-9]{3}$/, 'invocation.json', root);
  if (data.project !== name) throw new Error('Invocation does not match the selected E2E project');
  return data;
}

export async function readProbeReport(path, root = artifacts) {
  const reportPath = resolve(path);
  if (basename(reportPath) !== 'report.json') throw new Error('Expected a probe report.json');
  const { name, data } = await readRun(dirname(reportPath), /^lm-arr-probe-[a-f0-9]{8}$/, 'report.json', root);
  return { report: data, sourceReport: `${name}/report.json` };
}
