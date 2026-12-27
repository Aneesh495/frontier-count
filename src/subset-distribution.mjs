// Standalone finite Boolean combinatorics; no game state or policy inputs.
const MAX_BITS = 1024;
const MAX_DIMENSIONS = 6;
const MAX_WORK = 2_000_000;
const MAX_STATES = 100_000;

function integer(value, low, high, label) {
  if (!Number.isSafeInteger(value) || value < low || value > high)
    throw new RangeError(label + ' outside supported bounds');
  return value;
}

function normalize(n, subsets) {
  integer(n, 0, MAX_BITS, 'variable count');
  if (!Array.isArray(subsets) || subsets.length < 1 ||
      subsets.length > MAX_DIMENSIONS)
    throw new RangeError('expected one to six labelled subsets');
  const masks = Array(n).fill(0);
  Array.from(subsets).forEach((subset, dimension) => {
    if (!Array.isArray(subset) || subset.length > n)
      throw new RangeError('invalid subset');
    const seen = new Set();
    for (const id of subset) {
      integer(id, 0, n - 1, 'variable index');
      if (seen.has(id)) throw new RangeError('duplicate index');
      seen.add(id);
      masks[id] |= 1 << dimension;
    }
  });
  const groups = new Map();
  for (const mask of masks) groups.set(mask, (groups.get(mask) ?? 0) + 1);
  return [...groups].sort((a, b) => a[0] - b[0]);
}

function compare(a, b) {
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}

// Coefficients of product over labelled bits of (1 + product of x_i).
// Equal membership masks become binomial factors. Empty memberships retain
// multiplicity, including unconstrained bits. All counts are exact BigInts.
export function subsetDistribution(n, subsets, {
  maxWork = MAX_WORK, maxStates = MAX_STATES
} = {}) {
  integer(maxWork, 0, MAX_WORK, 'work limit');
  integer(maxStates, 1, MAX_STATES, 'state limit');
  const groups = normalize(n, subsets);
  return distributionFromGroups(n, subsets.length, groups, maxWork, maxStates);
}

// Marginalize unobserved labels before expanding the coefficient table.
// Normalize the entire original system first, including unused labels.
export function projectedSubsetDistribution(n, subsets, retained, {
  maxWork = MAX_WORK, maxStates = MAX_STATES
} = {}) {
  integer(maxWork, 0, MAX_WORK, 'work limit');
  integer(maxStates, 1, MAX_STATES, 'state limit');
  const original = normalize(n, subsets);
  if (!Array.isArray(retained) ||
      Array.from(retained).some(axis => !Number.isInteger(axis) || axis < 0 || axis >= subsets.length) ||
      new Set(retained).size !== retained.length)
    throw new RangeError('invalid or duplicated retained axis');
  const groups = new Map();
  for (const [mask, amount] of original) {
    const reduced = retained.reduce((m, axis, i) => m | (((mask >> axis) & 1) << i), 0);
    groups.set(reduced, (groups.get(reduced) ?? 0) + amount);
  }
  return distributionFromGroups(n, retained.length,
    [...groups].sort((a,b) => a[0] - b[0]), maxWork, maxStates);
}

function distributionFromGroups(n, dimensions, groups, maxWork, maxStates) {
  const zero = Array(dimensions).fill(0);
  let states = new Map([[zero.join(','), { sums: zero, count: 1n }]]);
  let work = 0;
  let multiplier = 1n;
  for (const [mask, amount] of groups) {
    if (mask === 0) {
      multiplier <<= BigInt(amount);
      continue;
    }
    const choices = [1n];
    for (let k = 1; k <= amount; k++)
      choices.push(choices[k - 1] * BigInt(amount - k + 1) / BigInt(k));
    const next = new Map();
    for (const { sums, count } of states.values()) {
      for (let k = 0; k <= amount; k++) {
        if (work >= maxWork) return { status: 'unknown', reason: 'work', work };
        work++;
        const vector = sums.map((v, i) => v + ((mask & (1 << i)) ? k : 0));
        const key = vector.join(',');
        const existing = next.get(key);
        if (existing) existing.count += count * choices[k];
        else {
          if (next.size >= maxStates)
            return { status: 'unknown', reason: 'states', work };
          next.set(key, { sums: vector, count: count * choices[k] });
        }
      }
    }
    states = next;
  }
  const rows = [...states.values()].sort((a, b) => compare(a.sums, b.sums))
    .map(({ sums, count }) => ({ sums, count: count * multiplier }));
  const total = 1n << BigInt(n);
  if (rows.reduce((acc, row) => acc + row.count, 0n) !== total)
    throw new Error('coefficient conservation failed');
  return { status: 'exact', rows, total, work };
}
