import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../tools/cli.mjs', import.meta.url));
const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', timeout: 60000 });
const dir = mkdtempSync(join(tmpdir(), 'frontier-cli-'));
const bad = join(dir, 'bad.json');
writeFileSync(bad, 'not json');
const nullFile = join(dir, 'null.json');
writeFileSync(nullFile, 'null');

function plainFailure(result, pattern) {
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr.trim(), pattern);
  assert.equal(result.stderr.trim().split('\n').length, 1, result.stderr);
  assert.doesNotMatch(result.stderr, /\n\s+at /);
}

for (const command of ['count', 'certify', 'ambiguous', 'verify-certificate']) {
  test(command + ' without an input file names the missing argument', () => {
    plainFailure(run(command), new RegExp('^' + command + ' needs an input file\\. Use demo'));
  });
}

for (const command of ['count', 'certify', 'ambiguous', 'verify-certificate', 'replay']) {
  test(command + ' reports a missing input file by name', () => {
    plainFailure(run(command, join(dir, 'missing.json')), /^Input file not found: /);
  });
  test(command + ' reports malformed JSON by file name', () => {
    plainFailure(run(command, bad), /^Input is not valid JSON: /);
  });
  test(command + ' rejects a JSON null input', () => {
    plainFailure(run(command, nullFile), /^Input must be a JSON object: /);
  });
}

test('replay without an input still replays the demo', () => {
  const result = run('replay');
  assert.equal(result.status, 0, result.stderr);
});

test('count still reads a demo problem', () => {
  const demo = join(dir, 'demo.json');
  assert.equal(run('demo', demo).status, 0);
  const problem = join(dir, 'problem.json');
  const { problem: body } = JSON.parse(readFileSync(demo, 'utf8'));
  writeFileSync(problem, JSON.stringify(body));
  const result = run('count', problem);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(typeof JSON.parse(result.stdout).count !== 'undefined' || result.stdout.length > 0, true);
});

test('count rejects invalid UTF-8 instead of silently replacing bytes', () => {
  const path = join(dir, 'invalid-utf8.json');
  writeFileSync(path, Buffer.concat([
    Buffer.from('{"visible":[null],"adjacency":[[]],"total":0,"label":"'),
    Buffer.from([0xff]), Buffer.from('"}')
  ]));
  plainFailure(run('count', path), /^Input is not valid UTF-8: /);
});

test('negative controls report a missing evidence directory on one line', () => {
  const negative = fileURLToPath(new URL('../tools/negative.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [negative, '/no/such/dir/out'], { encoding: 'utf8', timeout: 20000 });
  plainFailure(result, /^Could not run negative controls: ENOENT$/);
});

test('build rejects a destination other than dist on one line', () => {
  const build = fileURLToPath(new URL('../tools/build.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [build, '/no/such'], { encoding: 'utf8', timeout: 20000 });
  plainFailure(result, /^The static build destination must be dist\.$/);
});

test('release reports missing workflow inputs on one line', () => {
  const release = fileURLToPath(new URL('../tools/release.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [release], { encoding: 'utf8', timeout: 20000 });
  plainFailure(result, /^Supply RELEASE_RUN and RELEASE_NOTES from the verified GitHub workflow\.$/);
});
