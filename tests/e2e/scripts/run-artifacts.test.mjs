import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { test } from 'node:test';
import { readInvocation, readProbeReport } from './run-artifacts.mjs';

const project = 'lme2e-01234567-abc';
const probe = 'lm-arr-probe-01234567';

async function fixture(t) {
  const temp = await mkdtemp(join(tmpdir(), 'lme2e-artifacts-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const root = join(temp, 'artifacts');
  await mkdir(join(root, project), { recursive: true });
  await mkdir(join(root, probe));
  return root;
}

test('reads only the selected run and preserves the relative probe report name', async (t) => {
  const root = await fixture(t);
  const directory = join(root, project);
  const path = join(root, probe, 'report.json');
  await writeFile(join(directory, 'invocation.json'), JSON.stringify({ project }));
  await writeFile(path, '{}');
  assert.deepEqual(await readInvocation(directory, root), { project });
  assert.deepEqual(await readProbeReport(relative(process.cwd(), path), root), { report: {}, sourceReport: `${probe}/report.json` });
  await assert.rejects(readProbeReport(join(root, probe, 'other.json'), root), /Expected a probe/);
});

test('rejects paths outside artifacts and invocations targeting a different project', async (t) => {
  const root = await fixture(t);
  await assert.rejects(readInvocation(join(root, '..', project), root), /Unknown artifact/);
  await assert.rejects(readProbeReport(join(root, '..', probe, 'report.json'), root), /Unknown artifact/);
  await writeFile(join(root, project, 'invocation.json'), JSON.stringify({ project: 'lme2e-abcdef12-000' }));
  await assert.rejects(readInvocation(join(root, project), root), /does not match/);
});

test('rejects linked directories and files', { skip: process.platform === 'win32' }, async (t) => {
  const root = await fixture(t);
  const linked = join(root, 'lme2e-01234567-def');
  await symlink(join(root, project), linked);
  await assert.rejects(readInvocation(linked, root), /Unknown artifact/);
  const path = join(root, probe, 'report.json');
  await symlink(join(root, 'other.json'), path);
  await assert.rejects(readProbeReport(path, root), /regular artifact/);
});
