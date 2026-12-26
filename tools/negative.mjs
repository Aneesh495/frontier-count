import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { manifest, readRows } from './bundle.mjs';
import { readJson, writeJson, writeAtomic, stable } from './io.mjs';
import { aggregateCertified, aggregateRandom } from './workloads.mjs';

try {

const bundle = resolve(process.argv[2] ?? 'evidence/full');
const output = resolve(process.argv[3] ?? 'evidence/negative.json');
const scratchRoot = resolve(process.env.FRONTIER_SCRATCH ?? join(dirname(output), 'scratch'));
await mkdir(scratchRoot, { recursive: true });
const original = await readJson(join(bundle, 'manifest.json'));
const cases = [
  {
    name: 'model-total-forgery', match: /semantic model count mismatch/,
    change: async ({ update }) => update('demo.json', value => { value.models = String(BigInt(value.models) + 1n); })
  },
  {
    name: 'marginal-forgery', match: /semantic marginal mismatch/,
    change: async ({ update }) => update('demo.json', value => { value.marginals[value.proof.id].numerator = '1'; })
  },
  {
    name: 'false-forced-cell', match: /semantic proof rejected/,
    change: async ({ update }) => update('demo.json', value => { value.proof.value = 1; })
  },
  {
    name: 'certificate-flood-forgery', match: /observation mismatch/,
    change: async ({ update }) => update('graph.json', value => { value.certificate.path[0].added = [0]; })
  },
  {
    name: 'rollup-masks-loss', match: /semantic rollup mismatch/,
    change: async ({ update }) => update('random-summary.json', value => { value.overall.losses--; })
  },
  {
    name: 'rehash-wrong-risk-and-rollup', match: /random semantic risk mismatch/,
    change: async ({ dir }) => {
      const rows = await readRows(dir, 'random.jsonl');
      const play = rows.find(row => row.trace.length > 1).trace[1];
      play[1] = play[1] === '0' ? '1' : '0';
      await writeAtomic(join(dir, 'random.jsonl'), rows.map(stable).join('\n') + '\n');
      await writeJson(join(dir, 'random-summary.json'), aggregateRandom(rows));
    }
  },
  {
    name: 'fallback-index-forgery', match: /Invalid fallback candidate identity/,
    change: async ({ dir }) => {
      const rows = await readRows(dir, 'certified.jsonl');
      const { fallback } = rows.find(row => row.certificate.fallback).certificate;
      fallback.visited = fallback.layouts + 1;
      await writeAtomic(join(dir, 'certified.jsonl'), rows.map(stable).join('\n') + '\n');
      await writeJson(join(dir, 'certified-summary.json'), aggregateCertified(rows));
    }
  },
  {
    name: 'wrong-input', match: /fixture input mismatch/,
    change: async ({ update }) => update('demo.json', value => { value.fixture.config.seed = 'unrelated-seed'; })
  },
  {
    name: 'failed-replay', match: /failed replay/,
    change: async ({ update }) => update('demo.json', value => { value.record.result.digest = '12345678'; })
  },
  {
    name: 'deleted-workload-entry', match: /coverage mismatch/,
    change: async ({ dir }) => {
      const rows = await readRows(dir, 'random.jsonl');
      rows.pop();
      await writeAtomic(join(dir, 'random.jsonl'), rows.map(stable).join('\n') + '\n');
    }
  },
  {
    name: 'transport-corruption', match: /manifest corruption/, rehash: false,
    change: async ({ dir }) => writeAtomic(join(dir, 'demo.json'), '{}\n')
  },
  {
    name: 'missing-file', match: /manifest corruption/, rehash: false,
    change: async ({ dir }) => rm(join(dir, 'demo.json'))
  }
];

const results = [];
for (const spec of cases) {
  const staging = await mkdtemp(join(scratchRoot, 'negative-'));
  const dir = join(staging, 'case');
  try {
    await cp(bundle, dir, { recursive: true });
    await spec.change({ dir, async update(name, mutation) {
      const path = join(dir, name);
      const value = await readJson(path);
      mutation(value);
      await writeJson(path, value);
    } });
    if (spec.rehash !== false) await manifest(dir, original.source);
    const started = performance.now();
    const run = spawnSync(process.execPath, ['tools/verify.mjs', dir], { encoding: 'utf8', timeout: 60_000 });
    const rejected = run.status === 1 && spec.match.test(run.stderr);
    results.push({
      name: spec.name, manifestRehashed: spec.rehash !== false, rejected, exit: run.status, signal: run.signal,
      ms: performance.now() - started, stderr: run.stderr, stdout: run.stdout
    });
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}
await writeJson(output, { source: original.source, cases: results });
assert.ok(results.every(item => item.rejected), 'At least one semantic negative control did not reject as expected.');
console.log(stable({ controls: results.length, rejected: results.filter(item => item.rejected).length }));
} catch (error) {
  const reason = error && error.code ? error.code : (error && error.message ? error.message : String(error));
  console.error('Could not run negative controls: ' + reason);
  process.exitCode = 1;
}
