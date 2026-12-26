import assert from 'node:assert/strict';
import test from 'node:test';
import { finiteProjection } from '../src/subset-projection.mjs';
import { subsetDistribution } from '../src/subset-distribution.mjs';

function oracle(n, subsets, conditions, axes) {
  const rows = new Map();
  let total = 0n;
  for (let code = 0; code < 2 ** n; code++) {
    const vector = subsets.map(ids => ids.reduce((s, i) => s + (code >>> i & 1), 0));
    if (conditions.every(([i, x]) => vector[i] === x)) {
      const key = axes.map(i => vector[i]).join(',');
      rows.set(key, (rows.get(key) ?? 0n) + 1n);
      total++;
    }
  }
  return { rows, total };
}

test('finite projection matches independent enumeration in 1280 conditional cases', () => {
  const subsets = Array.from({ length: 8 }, (_, m) =>
    Array.from({ length: 3 }, (_, i) => i).filter(i => m & 1 << i));
  let controls = 0;
  for (const a of subsets) for (const b of subsets) for (const c of subsets) {
    const s = [a, b, c];
    for (let value = 0; value <= a.length; value++) {
      const expected = oracle(3, s, [[0, value]], [2, 1]);
      const actual = finiteProjection(3, s, [[0, value]], [2, 1]);
      assert.equal(actual.total, expected.total);
      assert.equal(actual.unconditioned, 8n);
      assert.deepEqual(new Map(actual.rows.map(row => [row.sums.join(','), row.count])),
        expected.rows);
      controls++;
    }
  }
  assert.equal(controls, 1280);
});

test('finite projection partitions all assignments and agrees with separately constructed marginal', () => {
  const s = [[0, 1, 2], [1, 2, 3], [0, 3]];
  const direct = subsetDistribution(5, [s[2], s[1]]);
  const all = finiteProjection(5, s, [], [2, 1]);
  assert.deepEqual(all.rows, direct.rows);
  let sum = 0n;
  const combined = new Map();
  for (let k = 0; k <= s[0].length; k++) {
    const r = finiteProjection(5, s, [[0, k]], [2, 1]);
    sum += r.total;
    for (const row of r.rows) {
      const key = row.sums.join(',');
      combined.set(key, (combined.get(key) ?? 0n) + row.count);
    }
  }
  assert.equal(sum, direct.total);
  assert.deepEqual(combined, new Map(direct.rows.map(row => [row.sums.join(','), row.count])));
});

test('finite projection distinguishes contradiction from bounded unknown', () => {
  const s = [[0, 1], [0, 1]];
  assert.deepEqual(finiteProjection(3, s, [[0, 0], [1, 1]], []).rows, []);
  assert.equal(finiteProjection(3, s, [[0, 0], [1, 1]], []).total, 0n);
  assert.deepEqual(finiteProjection(3, s, [[0, 1]], []).rows, [{ sums: [], count: 4n }]);
  const partial = finiteProjection(3, s, [], [0], { maxWork: 0 });
  assert.equal(partial.status, 'unknown');
  assert.equal('rows' in partial, false);
  for (const [conditions, axes] of [[[[0, 0], [0, 1]], [1]], [[], [0, 0]], [[[2, 0]], []], [[[0, 3]], []]])
    assert.throws(() => finiteProjection(3, s, conditions, axes), RangeError);
});

test('irrelevant labelled axes are marginalized before bounded expansion', () => {
  const s = Array.from({length: 6}, (_,i) =>
    Array.from({length: 16}, (_,j) => 16*i+j));
  const budget = {maxWork: 300, maxStates: 20};
  const actual = finiteProjection(96, s, [], [4], budget);
  assert.equal(actual.status, 'exact');
  let coefficient = 1n;
  for (let k=0; k<=16; k++) {
    assert.deepEqual(actual.rows[k], {sums:[k], count:coefficient << 80n});
    coefficient = coefficient * BigInt(16-k) / BigInt(k+1);
  }
  assert.equal(actual.work, 17);
  assert.equal(actual.total, 2n**96n);
  assert.equal(finiteProjection(96,s,[],[4,5],budget).status,'unknown');
  assert.deepEqual(finiteProjection(96,s,[],[],{maxWork:0,maxStates:1}).rows,
    [{sums:[],count:2n**96n}]);
  const invalid = [...s]; invalid[0]=[0,0];
  assert.throws(() => finiteProjection(96,invalid,[],[4],budget),RangeError);
});
