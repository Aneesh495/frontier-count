// Finite projection and conditioning of a labelled coefficient table.
// The original axis order is preserved unless the projection explicitly
// requests a different order. No probabilities or rounded statistics.
import { projectedSubsetDistribution } from './subset-distribution.mjs';

function validateAxes(subsets, condition, axes) {
  if (!Array.isArray(subsets) || !Array.isArray(condition) ||
      !Array.isArray(axes)) throw new TypeError('expected axis arrays');
  const validAxis = axis => Number.isInteger(axis) && axis >= 0 && axis < subsets.length;
  const seen = new Set();
  for (const entry of condition) {
    if (!Array.isArray(entry) || entry.length !== 2)
      throw new RangeError('invalid condition pair');
    const [axis, value] = entry;
    if (!validAxis(axis) || seen.has(axis) || !Array.isArray(subsets[axis]) ||
        !Number.isInteger(value) || value < 0 || value > subsets[axis].length)
      throw new RangeError('invalid or duplicated condition axis');
    seen.add(axis);
  }
  if (Array.from(axes).some(axis => !validAxis(axis)) || new Set(axes).size !== axes.length)
    throw new RangeError('invalid or duplicated projection axis');
}

export function finiteProjection(n, subsets, condition, axes, options) {
  validateAxes(subsets, condition, axes);
  const retained = [...new Set([...condition.map(([axis]) => axis), ...axes])].sort((a,b) => a-b);
  const conditioned = condition.map(([axis,value]) => [retained.indexOf(axis),value]);
  const projectedAxes = axes.map(axis => retained.indexOf(axis));
  const distribution = projectedSubsetDistribution(n, subsets, retained, options);
  if (distribution.status !== 'exact') return distribution;
  const rows = new Map();
  let accepted = 0n;
  for (const { sums, count } of distribution.rows) {
    if (conditioned.some(([axis, value]) => sums[axis] !== value)) continue;
    const vector = projectedAxes.map(axis => sums[axis]);
    const key = vector.join(',');
    const prior = rows.get(key);
    if (prior) prior.count += count;
    else rows.set(key, { sums: vector, count });
    accepted += count;
  }
  const projected = [...rows.values()].sort((a, b) => {
    for (let i = 0; i < a.sums.length; i++) {
      if (a.sums[i] !== b.sums[i]) return a.sums[i] - b.sums[i];
    }
    return 0;
  });
  if (projected.reduce((sum, row) => sum + row.count, 0n) !== accepted)
    throw new Error('projection does not conserve conditioned count');
  return { status: 'exact', rows: projected, total: accepted,
    unconditioned: distribution.total, work: distribution.work };
}
