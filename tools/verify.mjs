import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { count } from '../src/count.mjs';
import { comparePolicies } from '../src/policy.mjs';
import { Game, configure, replay } from '../src/game.mjs';
import { certifiedCandidate } from '../src/layouts.mjs';
import { exclusion } from '../src/topology.mjs';
import { tinyOracle, verifyForced } from '../src/oracle.mjs';
import { verifyCertificate } from '../src/certify.mjs';
import { measure, readRows, sourceIdentity } from './bundle.mjs';
import { readJson, same } from './io.mjs';
import { referencePolicy } from './reference.mjs';
import { recoverCertifiedInputs } from './recovery.mjs';
import {
  PLAN, PROFILES, DENSITIES, randomConfig, certifiedConfig, openingFor, tinyInput,
  aggregateRandom, aggregateCertified, aggregateTiny, performanceRun
} from './workloads.mjs';

function demand(condition, message) {
  if (!condition) throw new Error(message);
}

async function demoCheck(read) {
  const demo = await read('demo.json');
  const fixture = await readJson('fixtures/wrapped.json');
  demand(same(demo.fixture, fixture), 'demo fixture input mismatch');
  const game = new Game(fixture.config);
  for (const id of fixture.reveals) game.apply({ type: 'reveal', id });
  const observed = game.problem();
  demand(same(demo.problem, observed), 'demo observation input mismatch');
  const truth = tinyOracle(observed);
  demand(demo.models === String(truth.models), 'demo semantic model count mismatch');
  for (const [id, item] of demo.marginals.entries()) {
    demand(observed.visible[id] !== null ? item === null : item?.numerator === String(truth.numerators[id]),
      'demo semantic marginal mismatch');
  }
  demand(demo.marginals.length === observed.visible.length, 'demo marginal coverage mismatch');
  demand(demo.proof.id === fixture.forced && demo.proof.value === 0 &&
    verifyForced(observed, demo.proof) === 'verified' && demo.verified === 'verified', 'demo semantic proof rejected');
  const delta = game.apply({ type: 'reveal', id: demo.proof.id });
  demand(same(delta, demo.delta) && same(game.record(), demo.record) &&
    same(replay(demo.record).fingerprint(), demo.reconstructed), 'demo failed replay');
}

async function certificateCheck(read) {
  const graph = await read('graph.json');
  const fixture = await readJson('fixtures/graph-no-guess.json');
  demand(same(graph.config, fixture.config) && same(graph.certificate.mines, fixture.mines) &&
    graph.certificate.opening === fixture.opening, 'graph fixture input mismatch');
  verifyCertificate(graph.config, graph.certificate);
  const ambiguity = await read('ambiguous.json');
  const brief = await readJson('fixtures/ambiguous.json');
  demand(same(ambiguity.config, brief.config) && ambiguity.opening === brief.opening &&
    ambiguity.status === 'requires-risk', 'ambiguity fixture input mismatch');
  const game = new Game({ ...ambiguity.config, generator: 'custom', mines: ambiguity.mines });
  for (const item of ambiguity.path) {
    demand(item.id === ambiguity.opening && same(game.apply({ type: 'reveal', id: item.id }), item.added),
      'ambiguity path mismatch');
  }
  const observed = game.problem();
  const truth = tinyOracle(observed);
  demand(same(ambiguity.state, observed) && truth.models > 1n && ambiguity.models === String(truth.models) &&
    truth.numerators.every((n, id) => observed.visible[id] !== null || n > 0n), 'ambiguity has a forced safe move');
}

function verifyRandomRow(row, profile, density, index) {
  const config = randomConfig(profile, density, index);
  demand(row.profile === profile && row.density === density && row.index === index && row.seed === config.seed &&
    row.firstClick === config.firstClick, 'random workload input mismatch');
  const game = new Game(config);
  demand(Array.isArray(row.trace) && row.trace.length > 0 && row.trace.length <= game.topology.size, 'random action coverage mismatch');
  for (let step = 0; step < row.trace.length; step++) {
    const [id, n, d, hit] = row.trace[step];
    demand(game.status === (step ? 'playing' : 'ready') && game.visible[id] === null, 'random replay action invalid');
    if (step === 0) {
      demand(id === openingFor(game), 'random opening differs from frozen input');
      const safe = game.firstClick !== 'none';
      demand(n === (safe ? '0' : String(game.total)) && d === (safe ? '1' : String(game.topology.size)), 'opening risk mismatch');
    } else {
      const problem = game.problem();
      const { models, numerators } = tinyOracle(problem);
      demand(n === String(numerators[id]) && d === String(models), 'random semantic risk mismatch');
      const best = numerators.findIndex((num, cell) =>
        problem.visible[cell] === null && numerators.every((candidate, k) =>
          problem.visible[k] !== null || num <= candidate));
      demand(best === id, 'random policy decision mismatch');
    }
    game.apply({ type: 'reveal', id });
    demand(hit === Number(game.status === 'lost'), 'random replay mine outcome mismatch');
  }
  demand(row.unknown === Number(row.status === 'unresolved') && (row.unknown ? game.status === 'playing' : row.status === game.status) &&
    same(row.result, game.fingerprint()) && Number.isFinite(row.ms) && row.ms >= 0, 'random terminal result mismatch');
}

function verifyCertifiedRow(row, profile, index) {
  const config = certifiedConfig(profile, index);
  const game = new Game(config);
  demand(row.profile === profile && row.index === index && row.seed === config.seed && row.opening === openingFor(game),
    'certified workload input mismatch');
  demand(row.status === row.certificate?.status && ['certified', 'unresolved'].includes(row.status), 'certified status mismatch');
  demand(Number.isFinite(row.ms) && row.ms >= 0 && Number.isSafeInteger(row.certificate.attempts) &&
    row.certificate.attempts >= 0 && row.certificate.attempts <= PLAN.certifiedAttempts, 'certified resource record invalid');
  if (row.status === 'certified') {
    demand(row.certificate.attempts >= 1 && row.certificate.opening === row.opening, 'certificate opening input mismatch');
    const conditioned = exclusion(game.topology, game.firstClick, row.opening);
    const candidate = certifiedCandidate(configure(config), conditioned, row.certificate);
    const failed = Object.values(row.certificate.failures).reduce((sum, n) => sum + n, 0);
    if (row.certificate.fallback) {
      const { visited, failures } = row.certificate.fallback;
      demand(row.certificate.attempts === PLAN.certifiedAttempts && failed === PLAN.certifiedAttempts &&
        Object.values(failures).reduce((sum, n) => sum + n, 0) === visited - 1, 'certificate fallback coverage mismatch');
    } else {
      demand(failed + 1 === row.certificate.attempts, 'certificate seeded attempt coverage mismatch');
    }
    demand(same(candidate, row.certificate.mines), 'certificate seeded candidate mismatch');
    verifyCertificate(config, row.certificate);
    for (const move of row.certificate.path) game.apply({ type: 'reveal', id: move.id }, row.certificate);
  }
  demand(same(row.result, game.fingerprint()), 'certified replay mismatch');
}

function verifyTinyRow(row, index) {
  const input = tinyInput(index);
  demand(row.index === index && same(row.config, input.config) && row.opening === input.opening, 'tiny input identity mismatch');
  const game = new Game(row.config);
  game.apply({ type: 'reveal', id: row.opening });
  demand(Boolean(row.terminal) === (game.status === 'won'), 'tiny terminal mismatch');
  if (row.terminal) return;
  const problem = game.problem();
  const reference = referencePolicy(problem);
  demand(same(row.truth, reference), 'tiny semantic regret reference mismatch');
  demand(row.policies.optimal?.wins === reference.wins && row.policies.optimal?.models === reference.worlds &&
    reference.actions[row.policies.optimal.id] === reference.wins, 'tiny optimal policy mismatch');
  const { models, numerators } = tinyOracle(problem);
  demand(Math.abs(Number(numerators[row.policies.greedy.id]) / Number(models) - row.policies.greedy.risk) < 1e-8 &&
    numerators.every((n, id) => problem.visible[id] !== null || n >= numerators[row.policies.greedy.id]),
    'tiny greedy policy mismatch');
  const computed = comparePolicies(game.topology, problem, count(problem), { seed: row.config.seed, maxMs: 3000 });
  demand(same(row.policies, computed), 'tiny policy comparison output mismatch');
}

const BROWSER_SCENARIOS = [
  'desktop-startup', 'wrapped-coupling-proof', 'keyboard-flag-and-undo',
  'replay-playback-restart-and-import', 'contradiction-and-cancellation',
  'custom-map-and-terminal', 'bounded-policy-comparison', 'certified-ui-play',
  'large-field-viewport-culling', 'mobile-touch-zoom-and-resize'
];

async function checkBrowser(read, directory) {
  const browser = await read('browser/browser.json');
  demand(browser.status === 'passed' && same(browser.results.map(item => item.name), BROWSER_SCENARIOS) &&
    browser.results.every(item => item.status === 'passed'), 'browser scenario coverage mismatch');
  demand(browser.results[1].details.models === '8' && browser.results[1].details.components === '2' &&
    browser.results[5].details.progress === '100%' && browser.results[6].details.optimal === .5 &&
    browser.results[6].details.rollout === .5 &&
    browser.results[7].details.progress === '100%' && browser.results[7].details.fallback === true && browser.results[8].details.drawn < 2000 &&
    browser.results[9].details.before * 1.1 < browser.results[9].details.after &&
    Math.abs(browser.results[9].details.before - browser.results[9].details.refit) < .002 &&
    browser.results[9].details.selection.includes('Revealed clue'), 'browser outcome mismatch');
  for (const name of ['desktop', 'wrapped', 'contradiction', 'mobile']) {
    const bytes = await readFile(join(directory, 'browser', `${name}.png`));
    demand(bytes.toString('hex', 0, 8) === '89504e470d0a1a0a' &&
      bytes.readUInt32BE(16) === (name === 'mobile' ? 390 : 1380) &&
      bytes.readUInt32BE(20) === (name === 'mobile' ? 844 : 1000), 'browser capture dimensions mismatch');
  }
}

export async function verifyBundle(directory, { allowPilot = false } = {}) {
  const started = performance.now();
  const read = name => readJson(join(directory, name));
  const manifest = await read('manifest.json');
  demand(manifest.version === 1 && same(manifest.files, await measure(directory)), 'manifest corruption or missing evidence files');
  const actual = sourceIdentity(!allowPilot);
  demand(same(manifest.source, actual) || (allowPilot && manifest.source.commit === actual.commit), 'source identity mismatch');
  const metadata = await read('run.json');
  const full = metadata.mode === 'full';
  demand((full || (allowPilot && metadata.mode === 'pilot')) && metadata.status === 'passed' &&
    same(metadata.plan, PLAN) && same(metadata.source, manifest.source), 'run identity or acceptance profile mismatch');
  const phases = ['test', 'demo', 'random', 'certified', ...(full ? ['recovery'] : []),
    'policy', 'performance', ...(full ? ['browser'] : [])];
  demand(same(Object.keys(metadata.phases), phases) &&
    phases.every(p => metadata.phases[p].exit === 0 && metadata.phases[p].elapsedMs >= 0), 'acceptance phase coverage mismatch');

  await demoCheck(read);
  await certificateCheck(read);
  const randomRows = await readRows(directory, 'random.jsonl');
  const randomSummary = await read('random-summary.json');
  const counts = full ? PLAN.randomPerStratum : 5;
  demand(randomRows.length === Object.keys(PROFILES).length * DENSITIES.length * counts, 'random workload coverage mismatch');
  demand(same(aggregateRandom(randomRows), randomSummary), 'random semantic rollup mismatch');

  const certifiedRows = await readRows(directory, 'certified.jsonl');
  const certifiedSummary = await read('certified-summary.json');
  const certCount = full ? PLAN.certifiedPerGeometry : 4;
  const maximum = full ? PLAN.certifiedSubmissionsPerGeometry : 10;
  demand(certifiedRows.length >= Object.keys(PROFILES).length * certCount &&
    certifiedRows.length <= Object.keys(PROFILES).length * maximum, 'certified workload coverage mismatch');
  demand(same(aggregateCertified(certifiedRows), certifiedSummary), 'certified semantic rollup mismatch');
  let position = 0;
  for (const profile of Object.keys(PROFILES)) {
    let completed = 0;
    let index = 0;
    for (; index < maximum && completed < certCount; index++) {
      const row = certifiedRows[position++];
      demand(row, 'certified workload missing a scheduled input');
      verifyCertifiedRow(row, profile, index);
      if (row.status === 'certified') completed++;
    }
    demand(completed === certCount || index === maximum, 'certified workload ended prematurely');
  }
  demand(position === certifiedRows.length, 'unexpected certified workload input');
  position = 0;
  for (const profile of Object.keys(PROFILES)) {
    for (const density of DENSITIES) {
      for (let index = 0; index < counts; index++) verifyRandomRow(randomRows[position++], profile, density, index);
    }
  }

  const recovery = full ? await read('recovery.json') : null;
  if (recovery) {
    demand(same(recovery, recoverCertifiedInputs()), 'certified recovery evidence mismatch');
    for (const { profile, index, seed, opening, recovered: certificate, result } of recovery.rows) {
      verifyCertifiedRow({ profile, index, seed, opening, certificate, result,
        status: certificate.status, ms: 0 }, profile, index);
    }
  }

  const policyRows = await readRows(directory, 'policy.jsonl');
  demand(policyRows.length === (full ? PLAN.tinyCases : 36), 'tiny policy coverage mismatch');
  demand(same(aggregateTiny(policyRows), await read('policy-summary.json')), 'tiny semantic rollup mismatch');
  policyRows.forEach(verifyTinyRow);

  const measured = await read('performance.json');
  const reproduced = performanceRun();
  const discrete = rows => rows.map(({ name, cells, trials }) => ({ name, cells,
    trials: trials.map(({ status, reason, models, work, methods }) => ({ status, reason, models, work, methods })) }));
  assert.deepEqual(discrete(measured), discrete(reproduced), 'benchmark semantic outcome mismatch');
  if (full) await checkBrowser(read, directory);
  return {
    verified: true, source: actual, run: metadata.run, mode: metadata.mode, random: randomRows.length,
    certificates: certifiedSummary.completed, unresolvedCertificates: certifiedSummary.unresolved.length,
    tiny: policyRows.length, recoveredCertificates: recovery?.recovered ?? 0, browser: full ? BROWSER_SCENARIOS.length : 0, ms: performance.now() - started
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const directory = resolve(process.argv[2] ?? 'evidence/full');
  verifyBundle(directory, { allowPilot: process.argv[3] === '--pilot' })
    .then(result => console.log(JSON.stringify(result, null, 2)))
    .catch(error => { console.error(error.message); process.exitCode = 1; });
}
