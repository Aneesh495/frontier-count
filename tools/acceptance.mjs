import { spawnSync } from 'node:child_process';
import { cpus, machine, release } from 'node:os';
import { access, mkdir, mkdtemp, rename } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { certifyLayout, synthesizeAmbiguous } from '../src/certify.mjs';
import { manifest, sourceIdentity } from './bundle.mjs';
import { wrappedDemo } from './demo.mjs';
import { recoverCertifiedInputs } from './recovery.mjs';
import { browserRun } from './browser.mjs';
import { readJson, stable, writeAtomic, writeJson } from './io.mjs';
import {
  PLAN, PROFILES, DENSITIES, randomRun, certifiedRun, tinyRun, performanceRun,
  aggregateRandom, aggregateCertified, aggregateTiny
} from './workloads.mjs';

async function main() {
  const mode = process.argv[2] ?? 'full';
  if (!['pilot', 'full'].includes(mode)) throw new Error('Select pilot or full.');
  const full = mode === 'full';
  const destination = resolve(process.argv[3] ?? `evidence/${mode}`);
  const parent = dirname(destination);
  await mkdir(parent, { recursive: true });
  if (await access(destination).then(() => true, () => false)) throw new Error('Evidence destination already exists.');
  const directory = await mkdtemp(join(parent, '.frontier-acceptance-'));
  const source = sourceIdentity(full);
  const started = Date.now();
  const metadata = {
    run: randomUUID(), mode, source, started: new Date(started).toISOString(),
    node: process.version, platform: process.platform, release: release(), architecture: machine(),
    cpu: cpus()[0]?.model, logicalCpus: cpus().length, plan: PLAN, phases: {}
  };
  const run = async (name, fn) => {
    const start = Date.now();
    try {
      const value = await fn();
      metadata.phases[name] = { exit: 0, elapsedMs: Date.now() - start };
      process.stderr.write(`${name} completed in ${Date.now() - start} ms\n`);
      return value;
    } catch (error) {
      metadata.phases[name] = { exit: 1, elapsedMs: Date.now() - start, error: error.message };
      throw error;
    }
  };
  const writeRows = (name, rows) => writeAtomic(join(directory, name),
    rows.map(stable).join('\n') + '\n');

  try {
    await run('test', async () => {
      const command = ['--test', 'test/core.test.mjs'];
      const test = spawnSync(process.execPath, command, { encoding: 'utf8', timeout: 30_000 });
      await writeAtomic(join(directory, 'test.log'), [`node ${command.join(' ')}\n`, test.stdout, test.stderr].join(''));
      if (test.status !== 0) throw new Error(`Unit tests failed or timed out (${test.status ?? test.signal}).`);
    });

    await run('demo', async () => {
      const demo = await wrappedDemo();
      await writeJson(join(directory, 'demo.json'), demo);
      const input = await readJson('fixtures/graph-no-guess.json');
      await writeJson(join(directory, 'graph.json'), { config: input.config,
        certificate: certifyLayout(input.config, input.mines, input.opening) });
      const ambiguity = await readJson('fixtures/ambiguous.json');
      const found = synthesizeAmbiguous(ambiguity.config, ambiguity.opening);
      await writeJson(join(directory, 'ambiguous.json'), { config: ambiguity.config, ...found });
    });

    await run('random', async () => {
      const rows = [];
      for (const profile of Object.keys(PROFILES)) {
        for (const density of DENSITIES) {
          for (let index = 0; index < (full ? PLAN.randomPerStratum : 5); index++) {
            rows.push(randomRun(profile, density, index));
          }
        }
      }
      await writeRows('random.jsonl', rows);
      await writeJson(join(directory, 'random-summary.json'), aggregateRandom(rows));
    });

    await run('certified', async () => {
      const rows = [];
      for (const profile of Object.keys(PROFILES)) {
        const quota = full ? PLAN.certifiedPerGeometry : 4;
        const limit = full ? PLAN.certifiedSubmissionsPerGeometry : 10;
        let certified = 0;
        for (let i = 0; i < limit && certified < quota; i++) {
          const row = certifiedRun(profile, i);
          rows.push(row);
          if (row.status === 'certified') certified++;
        }
      }
      await writeRows('certified.jsonl', rows);
      await writeJson(join(directory, 'certified-summary.json'), aggregateCertified(rows));
    });

    if (full) await run('recovery', async () => {
      await writeJson(join(directory, 'recovery.json'), recoverCertifiedInputs());
    });

    await run('policy', async () => {
      const rows = Array.from({ length: full ? PLAN.tinyCases : 36 }, (_, id) => tinyRun(id));
      await writeRows('policy.jsonl', rows);
      await writeJson(join(directory, 'policy-summary.json'), aggregateTiny(rows));
    });

    await run('performance', async () => {
      await writeJson(join(directory, 'performance.json'), performanceRun());
    });

    if (full) await run('browser', () => browserRun(join(directory, 'browser'),
      resolve(process.env.FRONTIER_SCRATCH ?? join(parent, 'scratch'))));
    metadata.status = 'passed';
  } catch (error) {
    metadata.status = 'failed';
    metadata.error = error.message;
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    metadata.finished = new Date().toISOString();
    metadata.elapsedMs = Date.now() - started;
    metadata.rss = process.resourceUsage().maxRSS * 1024;
    await writeJson(join(directory, 'run.json'), metadata);
    await manifest(directory, source);
    await rename(directory, destination);
    console.log(stable({ output: destination, source, mode, status: metadata.status, elapsedMs: metadata.elapsedMs }));
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
