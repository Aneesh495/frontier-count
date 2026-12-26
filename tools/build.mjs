import { spawnSync } from 'node:child_process';
import { copyFile, cp, mkdir, mkdtemp, readdir, rename, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { writeJson } from './io.mjs';
import { sourceIdentity } from './bundle.mjs';

try {

const destination = resolve(process.argv[2] ?? 'dist');
for (const folder of ['src', 'web', 'tools', 'test']) {
  for (const entry of await readdir(folder)) {
    if (!entry.endsWith('.mjs')) continue;
    const check = spawnSync(process.execPath, ['--check', join(folder, entry)], { encoding: 'utf8' });
    if (check.status !== 0) throw new Error(check.stderr || 'JavaScript syntax check failed.');
  }
}
await mkdir(resolve('scratch'), { recursive: true });
const stage = await mkdtemp(resolve('scratch/build-'));
try {
  for (const folder of ['src', 'web', 'fixtures']) await cp(folder, join(stage, folder), { recursive: true });
  await copyFile('web/index.html', join(stage, 'index.html'));
  await writeJson(join(stage, 'source.json'), { source: sourceIdentity(false) });
  // The build path is local generated output. Never remove an arbitrary caller path.
  if (destination !== resolve('dist')) throw new Error('The static build destination must be dist.');
  await rm(destination, { recursive: true, force: true });
  await rename(stage, destination);
  console.log(`Static build: ${destination}`);
} finally {
  await rm(stage, { recursive: true, force: true });
}
} catch (error) {
  const reason = error && error.code ? error.code : (error && error.message ? error.message : String(error));
  console.error('' + reason);
  process.exitCode = 1;
}
