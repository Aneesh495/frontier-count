import { spawnSync } from 'node:child_process';
import { access, mkdir, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { git, sourceIdentity } from './bundle.mjs';
import { readJson, sha256, writeAtomic, writeJson } from './io.mjs';

const evidence = resolve(process.argv[2] ?? 'evidence/full');
const { version, name } = await readJson('package.json');
const output = resolve(process.argv[3] ?? `evidence/${name}-${version}.tar.gz`);
const source = sourceIdentity();
const verified = await readJson(resolve(evidence, 'run.json'));
if (verified.mode !== 'full' || verified.status !== 'passed' || verified.source.commit !== source.commit) {
  throw new Error('Release requires passing evidence for this clean commit.');
}
await mkdir(dirname(output), { recursive: true });
if (await access(output).then(() => true, () => false)) throw new Error('Archive destination already exists.');
const archive = spawnSync('git', ['archive', '--format=tar.gz', `--prefix=${name}-${version}/`, 'HEAD'], {
  timeout: 30_000, maxBuffer: 25_000_000
});
if (archive.status !== 0) throw new Error(String(archive.stderr || 'git archive failed.'));
await writeAtomic(output, archive.stdout);
const bytes = await readFile(output);
await writeJson(`${output}.json`, {
  name, version, source, run: verified.run, bytes: bytes.length,
  sha256: sha256(bytes), git: git('--version'), distribution: 'local source archive'
});
console.log(`Release archive: ${output}`);
