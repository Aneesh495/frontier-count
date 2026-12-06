import { Game } from '../src/game.mjs';
import { exclusion, makeTopology } from '../src/topology.mjs';
import { count } from '../src/count.mjs';
import { generateCertified, verifyCertificate } from '../src/certify.mjs';
import { comparePolicies, wilson } from '../src/policy.mjs';
import { random } from '../src/random.mjs';
import { FALLBACK_LAYOUTS } from '../src/layouts.mjs';
import { referencePolicy } from './reference.mjs';

export const PROFILES = {
  rect: { kind: 'rect', width: 5, height: 3 },
  hex: { kind: 'hex', width: 4, height: 4 },
  wrap: { kind: 'rect', width: 5, height: 3, wrap: [true, false] },
  mask: { kind: 'hex', width: 5, height: 4, wrap: [false, true], mask: [2, 6, 10, 17] },
  graph: { kind: 'graph', size: 15, edges: [
    [0, 1], [0, 3], [0, 9], [1, 2], [1, 3], [2, 5], [2, 9], [3, 4], [4, 5], [5, 6],
    [5, 7], [6, 8], [7, 8], [8, 9], [10, 11], [11, 12], [11, 13], [13, 14]
  ] }
};
export const DENSITIES = [.10, .22, .37, .64];
export const PLAN = {
  version: 2, seed: 'frontier-frozen-v1',
  profiles: PROFILES, densities: DENSITIES, randomPerStratum: 500, certifiedPerGeometry: 200,
  tinyCases: 320, certifiedAttempts: 64, certifiedSubmissionsPerGeometry: 480,
  exactLimits: { maxWork: 800_000, maxMs: 1_500 },
  generationLimits: { attempts: 64, generationMs: 5_000, fallbackLayouts: FALLBACK_LAYOUTS },
  benchmark: { work: 300_000, ms: 2_000, repetitions: 5 }
};

export function randomConfig(profile, density, i) {
  const topology = PROFILES[profile];
  const model = makeTopology(topology);
  const total = Math.round(model.size * density);
  const profileRule = ['cell', 'halo', 'none'][i % 3];
  const canProtectHalo = model.adjacency.some(row => model.size - row.length - 1 >= total);
  return {
    topology, total, generator: 'uniform',
    firstClick: profileRule === 'halo' && !canProtectHalo ? 'cell' : profileRule,
    seed: `${PLAN.seed}/uniform/${profile}/${density}/${i}`
  };
}

export function openingFor(game, preferHalo = game.firstClick === 'halo') {
  if (!preferHalo) return Math.floor(game.topology.size / 2);
  let best = -1;
  for (const cell of game.topology.cells) {
    const allowed = game.topology.size - exclusion(game.topology, game.firstClick, cell.id).length;
    if (allowed >= game.total && (best < 0 ||
        game.topology.adjacency[cell.id].length > game.topology.adjacency[best].length)) best = cell.id;
  }
  if (best < 0) throw new Error('Frozen campaign contains an impossible opening.');
  return best;
}

export function randomRun(profile, density, index) {
  const config = randomConfig(profile, density, index);
  const game = new Game(config);
  const trace = [];
  let unknown = 0;
  const started = performance.now();
  const safeOpening = game.firstClick !== 'none';
  const opening = openingFor(game);
  game.apply({ type: 'reveal', id: opening });
  trace.push([opening, safeOpening ? '0' : String(game.total), safeOpening ? '1' : String(game.topology.size),
    game.status === 'lost' ? 1 : 0]);

  while (game.status === 'playing') {
    const result = count(game.problem(), PLAN.exactLimits);
    if (result.status !== 'exact') {
      unknown++;
      break;
    }
    const moves = result.marginals.map((entry, id) => ({ entry, id }))
      .filter(item => item.entry && item.entry.forced !== 1);
    if (!moves.length) throw new Error('An unfinished valid board must have a potentially safe action.');
    const best = moves.reduce((current, item) =>
      BigInt(item.entry.numerator) < BigInt(current.entry.numerator) ? item : current);
    game.apply({ type: 'reveal', id: best.id });
    trace.push([best.id, best.entry.numerator, result.models, game.status === 'lost' ? 1 : 0]);
  }
  return {
    profile, density, index, seed: config.seed, firstClick: config.firstClick, trace, unknown,
    status: unknown ? 'unresolved' : game.status, result: game.fingerprint(),
    ms: performance.now() - started
  };
}

export function certifiedConfig(profile, index) {
  const topology = PROFILES[profile];
  const size = makeTopology(topology).size;
  return {
    topology, total: Math.round(size * [.12, .20, .25, .31][index % 4]),
    firstClick: index % 2 ? 'halo' : 'cell', generator: 'certified',
    seed: `${PLAN.seed}/certified/${profile}/${index}`
  };
}

export function certifiedRun(profile, index, limits = PLAN.generationLimits) {
  const config = certifiedConfig(profile, index);
  const game = new Game(config);
  const opening = openingFor(game);
  const started = performance.now();
  const certificate = generateCertified(config, opening, limits);
  const status = certificate.status;
  if (status === 'certified') {
    verifyCertificate(config, certificate);
    for (const { id } of certificate.path) game.apply({ type: 'reveal', id }, certificate);
    if (game.status !== 'won') throw new Error('Certificate did not finish through the player entry point.');
  }
  return { profile, index, seed: config.seed, opening, status, certificate, result: game.fingerprint(), ms: performance.now() - started };
}

export function aggregateRandom(rows) {
  const overall = [];
  const strata = new Map();
  for (const row of rows) {
    const key = `${row.profile}/${row.density}`;
    if (!strata.has(key)) strata.set(key, []);
    overall.push(row);
    strata.get(key).push(row);
  }
  function summarize(games) {
    const bins = Array.from({ length: 10 }, () => ({ n: 0, mines: 0, riskSum: 0 }));
    let guesses = 0;
    let decisions = 0;
    let mines = 0;
    let brier = 0;
    let riskSum = 0;
    for (const row of games) {
      for (const [, numerator, denominator, hit] of row.trace) {
        const risk = Number(numerator) / Number(denominator);
        decisions++;
        if (numerator !== '0') guesses++;
        mines += hit;
        riskSum += risk;
        brier += (risk - hit) ** 2;
        const bin = bins[Math.min(9, Math.floor(risk * 10))];
        bin.n++;
        bin.mines += hit;
        bin.riskSum += risk;
      }
    }
    const wins = games.filter(game => game.status === 'won').length;
    return {
      games: games.length, wins, losses: mines, unresolved: games.filter(game => game.status === 'unresolved').length,
      unknownMoves: games.reduce((sum, game) => sum + game.unknown, 0), decisions, guesses, riskSum,
      brier: decisions ? brier / decisions : null, winInterval: wilson(wins, games.length),
      ms: games.reduce((sum, game) => sum + game.ms, 0), bins
    };
  }
  return { overall: summarize(overall), strata: Object.fromEntries([...strata].map(([key, games]) => [key, summarize(games)])) };
}

export function aggregateCertified(rows) {
  const unresolved = rows.filter(row => row.status !== 'certified');
  return {
    attempted: rows.length, completed: rows.length - unresolved.length,
    unresolved: unresolved.map(({ profile, index, seed, certificate }) => ({ profile, index, seed, certificate })),
    attempts: rows.reduce((sum, row) => sum + row.certificate.attempts, 0),
    fallbackBoards: rows.filter(row => row.status === 'certified' && row.certificate.fallback).length,
    fallbackLayouts: rows.reduce((sum, row) => sum + (row.certificate.fallback?.visited ?? 0), 0),
    decisions: rows.reduce((sum, row) => sum + (row.certificate.path?.length ?? 0), 0),
    guesses: 0, unknownMoves: unresolved.length, risk: 'protected opening and independently proved safe moves',
    calibration: 'unsupported under rejection-filtered placement',
    ms: rows.reduce((sum, row) => sum + row.ms, 0)
  };
}

export function tinyInput(index) {
  const rng = random(`${PLAN.seed}/policy/${index}`);
  const seed = `${PLAN.seed}/tiny/${index}`;
  const kind = index % 3;
  const topology = kind === 2 ? {
    kind: 'graph', size: 8, edges: [[0, 1], [0, 2], [0, 3], [1, 4], [2, 5], [3, 6], [2, 7], [4, 7]]
  } : { kind: kind ? 'hex' : 'rect', width: 3, height: 3, mask: kind ? [2] : [5] };
  const config = { topology, seed, total: 1 + rng.below(4), firstClick: 'cell' };
  const opening = rng.below(makeTopology(topology).size);
  return { config, opening };
}

export function tinyRun(index) {
  const { config, opening } = tinyInput(index);
  const game = new Game(config);
  const seed = config.seed;
  game.apply({ type: 'reveal', id: opening });
  if (game.status === 'won') return { index, config, opening, terminal: true };
  const problem = game.problem();
  const response = comparePolicies(game.topology, problem, count(problem), { seed, maxMs: 3000 });
  const truth = referencePolicy(problem);
  if (response.optimal?.wins !== truth.wins || response.optimal?.models !== truth.worlds) {
    throw new Error(`Policy disagreement on frozen case ${index}.`);
  }
  return { index, config, opening, truth, policies: response };
}

export function aggregateTiny(rows) {
  const states = rows.filter(row => !row.terminal);
  const comparisons = {};
  for (const key of ['local', 'greedy', 'information', 'rollout', 'optimal']) {
    const regrets = [];
    for (const row of states) {
      if (row.policies[key]?.id == null) continue;
      regrets.push((row.truth.wins - row.truth.actions[row.policies[key].id]) / row.truth.worlds);
    }
    const mean = regrets.reduce((sum, x) => sum + x, 0) / regrets.length;
    const se = regrets.length > 1
      ? Math.sqrt(regrets.reduce((sum, x) => sum + (x - mean) ** 2, 0) / (regrets.length - 1) / regrets.length) : null;
    comparisons[key] = { decisions: regrets.length, abstained: states.length - regrets.length,
      meanRegret: Number.isFinite(mean) ? mean : null, standardError: se, positiveRegret: regrets.filter(x => x > 0).length };
  }
  return { cases: rows.length, states: states.length, comparisons };
}

export function performanceRun() {
  const cases = [];
  const broad = makeTopology({ kind: 'rect', width: 200, height: 200, wrap: [true, false] });
  cases.push(['large-no-frontier', { adjacency: broad.adjacency, visible: new Array(broad.size).fill(null), total: 6000 }]);
  const chain = makeTopology({ kind: 'graph', size: 71,
    edges: Array.from({ length: 35 }, (_, i) => [[36 + i, i], [36 + i, i + 1]]).flat() });
  cases.push(['low-width-chain', { adjacency: chain.adjacency, visible: [...Array(36).fill(null), ...Array(35).fill(1)], total: 18 }]);
  const rng = random('dense-frozen-frontier');
  const ids = Array.from({ length: 15 }, (_, i) => i);
  const denseSize = 39;
  const dense = makeTopology({ kind: 'graph', size: denseSize,
    edges: ids.flatMap(id => {
      const targets = new Set();
      while (targets.size < 18) targets.add(15 + rng.below(denseSize - 15));
      return [...targets].map(next => [id, next]);
    })
  });
  const planted = new Set(Array.from({ length: 12 }, (_, id) => id + 15));
  const denseProblem = { adjacency: dense.adjacency, total: 12,
    visible: dense.adjacency.map((row, id) => id < 15 ? row.filter(next => planted.has(next)).length : null) };
  cases.push(['hard-dense-frontier', denseProblem], ['hard-dense-work-cut', denseProblem, 1_500]);

  return cases.map(([name, problem, work = PLAN.benchmark.work]) => ({
    name, cells: problem.visible.length, trials: Array.from({ length: PLAN.benchmark.repetitions }, () => {
      const trial = count(problem, { maxWork: work, maxMs: PLAN.benchmark.ms });
      return { status: trial.status, reason: trial.reason, models: trial.models, work: trial.stats.work, ms: trial.stats.ms,
        methods: trial.components?.map(component => component.method) };
    })
  }));
}
