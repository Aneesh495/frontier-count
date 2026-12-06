import { count } from './count.mjs';
import { budget, Limit } from './constraints.mjs';
import { deal, random } from './random.mjs';
import { fits } from './oracle.mjs';
import { exposure, mineClues } from './reveal.mjs';
import { ratio } from './polynomial.mjs';

export function wilson(successes, samples) {
  if (samples === 0) return null;
  const z = 1.959963984540054;
  const p = successes / samples;
  const adjusted = 1 + z * z / samples;
  const center = (p + z * z / (2 * samples)) / adjusted;
  const radius = z * Math.sqrt(p * (1 - p) / samples + z * z / (4 * samples ** 2)) / adjusted;
  return [Math.max(0, center - radius), Math.min(1, center + radius)];
}

function posterior(problem, topology, solved, limits, meter) {
  const forced = new Map(solved?.proofs?.map(({ id, value }) => [id, value]) ?? []);
  for (const id of problem.excluded ?? []) forced.set(id, 0);
  for (const [id, value] of problem.trusted ?? []) forced.set(id, value);
  for (let id = 0; id < problem.visible.length; id++) {
    if (problem.visible[id] !== null) forced.set(id, 0);
  }
  const free = topology.cells.map(cell => cell.id).filter(id => !forced.has(id));
  const knownMines = [...forced].filter(([, value]) => value).map(([id]) => id);
  const remaining = problem.total - knownMines.length;
  const worlds = [];
  const exhaustive = free.length <= (limits.exactCells ?? 12) && topology.size <= 64;
  let attempted = 0;
  if (remaining < 0 || remaining > free.length) return { exhaustive: true, worlds, attempted };

  function add(layout) {
    attempted++;
    meter.tick(1 + topology.size);
    const hidden = new Uint8Array(topology.size);
    for (const id of layout) hidden[id] = 1;
    if (fits(problem, hidden)) worlds.push(mineClues(topology, layout));
  }

  if (exhaustive) {
    const mined = knownMines.slice();
    function visit(index, left) {
      if (left < 0 || left > free.length - index) return;
      if (left === 0) {
        add(mined);
        return;
      }
      if (index === free.length) return;
      mined.push(free[index]);
      visit(index + 1, left - 1);
      mined.pop();
      visit(index + 1, left);
    }
    visit(0, remaining);
  } else {
    const rng = random(limits.seed ?? 'posterior-v1');
    const maxWorlds = Math.min(limits.samples ?? 96, Math.max(1, Math.floor(250_000 / topology.size)));
    const maxDraws = Math.min(limits.draws ?? 768, Math.max(1, Math.floor(360_000 / topology.size)));
    for (let draw = 0; draw < maxDraws && worlds.length < maxWorlds; draw++) {
      const layout = deal(free.length, remaining, [], rng).map(index => free[index]);
      add(knownMines.concat(layout));
    }
  }
  return { exhaustive, worlds, attempted };
}

function outcomes(topology, visible, worlds, id, meter) {
  const groups = new Map();
  let losses = 0;
  for (const world of worlds) {
    meter.tick();
    if (world.hidden[id]) {
      losses++;
      continue;
    }
    const delta = exposure(topology, world.clues, visible, id);
    const key = delta.map(cell => `${cell}=${world.clues[cell]}`).join(',');
    let group = groups.get(key);
    if (!group) {
      const next = visible.slice();
      for (const cell of delta) next[cell] = world.clues[cell];
      group = { visible: next, worlds: [] };
      groups.set(key, group);
    }
    group.worlds.push(world);
  }
  return { groups, losses };
}

function optimal(topology, problem, worlds, candidates, meter) {
  const memo = new Map();
  function visit(visible, support, unfixed) {
    meter.tick();
    const unknown = visible.reduce((n, value) => n + Number(value === null), 0);
    if (unknown === problem.total) return { wins: support.length, id: null };
    const key = visible.map(value => value === null ? '_' : value).join(',');
    if (memo.has(key)) return memo.get(key);
    const sorted = unfixed.map(id => ({
      id, safe: support.reduce((sum, world) => sum + Number(!world.hidden[id]), 0)
    })).sort((a, b) => b.safe - a.safe || a.id - b.id);
    let wins = 0;
    let action = null;
    for (const { id, safe } of sorted) {
      if (safe <= wins) break;
      let value = 0;
      let possible = safe;
      const { groups } = outcomes(topology, visible, support, id, meter);
      for (const group of groups.values()) {
        const result = visit(group.visible, group.worlds,
          group.visible.flatMap((clue, cell) => clue === null ? [cell] : []));
        value += result.wins;
        possible -= group.worlds.length - result.wins;
        if (possible <= wins) break;
      }
      if (value > wins) {
        wins = value;
        action = id;
      }
    }
    const result = { wins, id: action };
    memo.set(key, result);
    return result;
  }
  const best = visit(problem.visible, worlds, candidates);
  return { id: best.id, win: best.wins / worlds.length, wins: best.wins, models: worlds.length, states: memo.size };
}

function information(topology, visible, worlds, candidates, meter) {
  let best = null;
  for (const { id } of candidates) {
    const { groups, losses } = outcomes(topology, visible, worlds, id, meter);
    const safe = worlds.length - losses;
    let entropy = 0;
    for (const group of groups.values()) {
      const q = group.worlds.length / safe;
      entropy -= q * Math.log2(q);
    }
    const score = entropy * safe / worlds.length;
    const risk = losses / worlds.length;
    if (!best || score > best.score || (score === best.score && risk < best.risk)) {
      best = { id, score, risk, entropy };
    }
  }
  return best;
}

function rollout(topology, problem, training, evaluation, candidates, horizon, meter) {
  function advance(visible, scored, fit, id, depth) {
    const { groups } = outcomes(topology, visible, scored, id, meter);
    const sampled = scored === fit ? groups : outcomes(topology, visible, fit, id, meter).groups;
    let survived = 0;
    let unsupported = 0;
    for (const [key, group] of groups) {
      const unknown = group.visible.flatMap((clue, cell) => clue === null ? [cell] : []);
      if (depth === 1 || unknown.length === problem.total) {
        survived += group.worlds.length;
        continue;
      }
      const usable = sampled.get(key)?.worlds;
      if (!usable?.length) {
        unsupported += group.worlds.length;
        continue;
      }
      let pick = null;
      let fewest = Infinity;
      for (const candidate of unknown) {
        meter.tick(usable.length);
        const losses = usable.reduce((sum, world) => sum + world.hidden[candidate], 0);
        if (losses < fewest) {
          pick = candidate;
          fewest = losses;
        }
        if (!fewest) break;
      }
      const branch = advance(group.visible, group.worlds, usable, pick, depth - 1);
      survived += branch.survived;
      unsupported += branch.unsupported;
    }
    return { survived, unsupported };
  }
  let best = null;
  for (const { id } of candidates) {
    const result = advance(problem.visible, training, training, id, horizon);
    if (!best || result.survived > best.trainingSurvived) best = { id, trainingSurvived: result.survived };
  }
  return { ...best, ...advance(problem.visible, evaluation, training, best.id, horizon) };
}

export function comparePolicies(topology, problem, solved = count(problem), limits = {}) {
  if (solved.status === 'contradiction') return { status: 'contradiction', reason: solved.reason };
  const allowed = limits.allowed ? new Set(limits.allowed) : null;
  const candidates = problem.visible.flatMap((clue, id) => clue === null && (!allowed || allowed.has(id)) ? [{ id }] : []);
  if (problem.visible.filter(clue => clue === null).length === problem.total) return { status: 'terminal', win: 1 };
  if (!candidates.length) return { status: 'terminal' };
  const local = solved.proofs?.find(proof => proof.value === 0 &&
    (!allowed || allowed.has(proof.id)) && proof.reason.type !== 'model-count');
  const forced = solved.proofs?.find(proof => proof.value === 0 && (!allowed || allowed.has(proof.id)));
  const response = {
    status: 'ok',
    local: local ? { id: local.id, kind: 'deduction' } : null,
    greedy: null, information: null, rollout: null, optimal: null
  };
  if (solved.status === 'exact' && solved.prior === 'uniform') {
    for (const item of candidates) item.n = BigInt(solved.marginals[item.id].numerator);
    candidates.sort((a, b) => a.n === b.n ? a.id - b.id : (a.n < b.n ? -1 : 1));
    response.greedy = {
      id: candidates[0].id, risk: ratio(candidates[0].n, BigInt(solved.models)), kind: 'exact'
    };
  } else if (forced) {
    response.greedy = { id: forced.id, risk: 0, kind: 'deduction' };
  }
  if (limits.quick) return response;
  if (problem.prior === 'unsupported') {
    response.reason = 'The layout-selection prior is unsupported. Only logical deductions are shown.';
    return response;
  }

  const meter = budget({ maxWork: 500_000, maxMs: 600, ...limits });
  try {
    const support = posterior(problem, topology, solved, limits, meter);
    const { worlds, attempted, exhaustive } = support;
    response.posterior = { samples: worlds.length, attempted, exhaustive };
    if (!worlds.length) return { ...response, reason: 'No feasible samples within the draw limit.' };
    const kind = exhaustive ? 'exact support' : 'sampled';
    const midpoint = Math.floor(worlds.length / 2);
    const proposals = exhaustive ? worlds : worlds.slice(0, midpoint);
    const validation = exhaustive ? worlds : worlds.slice(midpoint);
    if (!response.greedy && (exhaustive || worlds.length >= 8)) {
      for (const candidate of candidates) {
        meter.tick(proposals.length);
        candidate.losses = proposals.reduce((sum, world) => sum + world.hidden[candidate.id], 0);
      }
      candidates.sort((a, b) => a.losses - b.losses || a.id - b.id);
      const { id } = candidates[0];
      const losses = validation.reduce((sum, world) => sum + world.hidden[id], 0);
      response.greedy = {
        id, risk: losses / validation.length, kind, samples: validation.length,
        interval: exhaustive ? null : wilson(losses, validation.length)
      };
    }

    const shortlist = candidates.slice(0, exhaustive ? 64 : 8);
    const info = information(topology, problem.visible, worlds, shortlist, meter);
    response.information = { ...info, kind, searched: shortlist.length };
    if (exhaustive || worlds.length >= 8) {
      const rng = random(limits.seed ?? 'rollout-v1');
      const training = exhaustive ? Array.from({ length: Math.min(48, worlds.length * 2) },
        () => worlds[rng.below(worlds.length)]) : proposals;
      const evaluation = validation;
      const horizon = Math.min(limits.horizon ?? 3, 5);
      const result = rollout(topology, problem, training, evaluation, shortlist.slice(0, 5), horizon, meter);
      response.rollout = {
        id: result.id, horizon, survival: result.survived / evaluation.length,
        unsupported: result.unsupported, samples: evaluation.length, trainingSamples: training.length,
        interval: exhaustive ? null : wilson(result.survived, evaluation.length),
        kind: exhaustive ? 'sample-trained, exhaustively scored' : 'sample-trained, held-out score'
      };
    }
    if (exhaustive && candidates.length <= (limits.optimalCells ?? 12)) {
      response.optimal = { ...optimal(topology, problem, worlds, candidates.map(item => item.id), meter), kind: 'exact' };
    }
  } catch (error) {
    if (!(error instanceof Limit)) throw error;
    response.reason = error.message;
  }
  return response;
}
