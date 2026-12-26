import { execFileSync } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { git, sourceIdentity } from './bundle.mjs';
import { readJson } from './io.mjs';

try {

const [runId, notesFile, ...assets] = process.argv.slice(2);
if (!/^\d+$/.test(runId ?? '') || !notesFile) {
  throw new Error('Supply RELEASE_RUN and RELEASE_NOTES from the verified GitHub workflow.');
}
for (const file of [notesFile, ...assets]) {
  if (!(await stat(resolve(file))).isFile()) throw new Error(`Release input is not a file: ${file}`);
}

const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8', timeout: 120_000 }).trim();
const { version } = await readJson('package.json');
const { commit } = sourceIdentity();
const tag = `v${version}`;
const { nameWithOwner } = JSON.parse(gh('repo', 'view', '--json', 'nameWithOwner'));
const refs = git('ls-remote', '--tags', 'origin', `refs/tags/${tag}`, `refs/tags/${tag}^{}`).split('\n');
const hosted = (refs.find(line => line.endsWith('^{}')) ?? refs[0]).split('\t')[0];
if (hosted !== commit) throw new Error('The GitHub release tag differs from the clean checkout.');

const run = JSON.parse(gh('api', `repos/${nameWithOwner}/actions/runs/${runId}`));
if (run.head_sha !== commit || run.head_branch !== tag || run.event !== 'push' ||
    run.path?.split('@')[0] !== '.github/workflows/full-acceptance.yml' || run.conclusion !== 'success') {
  throw new Error('The full GitHub acceptance workflow did not pass for this release tag.');
}
const release = gh('release', 'create', tag, '--repo', nameWithOwner, '--verify-tag',
  '--title', `Frontier Count ${version}`, '--notes-file', resolve(notesFile), ...assets.map(file => resolve(file)));
console.log(release);
} catch (error) {
  const reason = error && error.message ? error.message : String(error);
  console.error(reason);
  process.exitCode = 1;
}
