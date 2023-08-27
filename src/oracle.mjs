// This verifier uses the original observation and never imports the production counter.
function conditions(problem) {
  const { adjacency, visible, total, excluded = [], trusted = [] } = problem;
  const target = new Int8Array(visible.length).fill(-1);
  function put(id, value) {
    if (target[id] !== -1 && target[id] !== value) return false;
    target[id] = value;
    return true;
  }
  for (const id of excluded) if (!put(id, 0)) return null;
  for (const [id, value] of trusted) if (!put(id, value)) return null;
  const rows = [];
  for (let cell = 0; cell < visible.length; cell++) {
    if (visible[cell] === null) continue;
    if (!put(cell, 0)) return null;
    rows.push([adjacency[cell], visible[cell]]);
  }
  return { target, rows, total };
}

export function fits(problem, hidden) {
  const setup = conditions(problem);
  if (!setup || hidden.length !== setup.target.length) return false;
  let total = 0;
  for (let id = 0; id < hidden.length; id++) {
    const value = hidden[id];
    if (value !== 0 && value !== 1) return false;
    if (setup.target[id] !== -1 && value !== setup.target[id]) return false;
    total += value;
  }
  return total === setup.total &&
    setup.rows.every(([row, sum]) => row.reduce((count, id) => count + hidden[id], 0) === sum);
}

export function tinyOracle(problem, limit = 20) {
  const size = problem.visible.length;
  if (size > 64) throw new Error('Oracle board exceeds the input limit.');
  const setup = conditions(problem);
  const numerators = new Array(size).fill(0n);
  let models = 0n;
  if (!setup) return { models, numerators };
  const unknown = [];
  const state = Uint8Array.from(setup.target, value => Math.max(0, value));
  let left = setup.total;
  for (let id = 0; id < size; id++) {
    if (setup.target[id] === -1) unknown.push(id);
    else left -= state[id];
  }
  if (unknown.length > Math.min(limit, 22)) throw new Error('Oracle board exceeds the exhaustive limit.');
  function visit(index, remaining) {
    if (remaining < 0 || remaining > unknown.length - index) return;
    if (index === unknown.length) {
      if (!setup.rows.every(([ids, sum]) => ids.reduce((count, id) => count + state[id], 0) === sum)) return;
      models++;
      for (let id = 0; id < size; id++) if (state[id]) numerators[id]++;
      return;
    }
    state[unknown[index]] = 0;
    visit(index + 1, remaining);
    state[unknown[index]] = 1;
    visit(index + 1, remaining - 1);
  }
  visit(0, left);
  return { models, numerators };
}

// Tri-state satisfiability using row scans, global cardinality and bounded backtracking.
export function feasible(problem, pin = null, options = {}) {
  const { maxWork = 500_000, maxMs = 900 } = options;
  const setup = conditions(problem);
  if (!setup) return 'no';
  const { rows, target, total } = setup;
  if (pin) {
    const [id, value] = pin;
    if (target[id] !== -1 && target[id] !== value) return 'no';
    target[id] = value;
  }
  const score = new Uint16Array(target.length);
  for (const [row] of rows) for (const id of row) score[id]++;
  const order = [...score.keys()].filter(id => score[id]).sort((a, b) => score[b] - score[a] || a - b);
  const end = performance.now() + maxMs;
  let work = 0;

  function search(state, depth) {
    if (depth > 220) return 'unknown';
    for (;;) {
      work += state.length;
      let left = total;
      let free = 0;
      for (const bit of state) {
        if (bit === -1) free++;
        else left -= bit;
      }
      if (work > maxWork || performance.now() > end || options.signal?.aborted) return 'unknown';
      if (left < 0 || left > free) return 'no';
      if (left === 0 || left === free) {
        const bit = Number(left > 0);
        for (let id = 0; id < state.length; id++) if (state[id] === -1) state[id] = bit;
      }
      let changed = false;
      for (const [row, sum] of rows) {
        work += row.length + 1;
        let need = sum;
        let open = 0;
        for (const id of row) {
          if (state[id] === -1) open++;
          else need -= state[id];
        }
        if (need < 0 || need > open) return 'no';
        if (open && (need === 0 || need === open)) {
          for (const id of row) if (state[id] === -1) state[id] = Number(need > 0);
          changed = true;
        }
      }
      if (!changed) break;
    }
    const branch = order.find(id => state[id] === -1);
    if (branch === undefined) return 'yes';
    const zero = state.slice();
    zero[branch] = 0;
    const a = search(zero, depth + 1);
    if (a === 'yes') return 'yes';
    state[branch] = 1;
    const b = search(state, depth + 1);
    if (b === 'yes') return 'yes';
    return a === 'unknown' || b === 'unknown' ? 'unknown' : 'no';
  }
  return search(target, 0);
}

export function verifyForced(problem, proof, options = {}) {
  const { id, value } = proof;
  if (!Number.isInteger(id) || id < 0 || id >= problem.visible.length ||
      problem.visible[id] !== null || (value !== 0 && value !== 1)) return 'invalid';
  const live = options.witness ? (fits(problem, options.witness) ? 'yes' : 'no') : feasible(problem, null, options);
  if (live === 'no') return 'invalid';
  if (live === 'unknown') return 'unknown';
  const opposite = feasible(problem, [id, 1 - value], options);
  if (opposite === 'unknown') return 'unknown';
  return opposite === 'no' ? 'verified' : 'invalid';
}
