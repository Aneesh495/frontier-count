import assert from 'node:assert/strict';
import test from 'node:test';
import { subsetDistribution } from '../src/subset-distribution.mjs';

// Independent labelled assignment oracle, using no grouping or generating functions.
function enumerate(n, subsets) {
  const found = new Map();
  for (let assignment = 0; assignment < 2 ** n; assignment++) {
    const sums = subsets.map(subset => subset.reduce((s, index) =>
      s + Math.floor(assignment / 2 ** index) % 2, 0));
    const id = sums.join(',');
    found.set(id, (found.get(id) ?? 0n) + 1n);
  }
  return found;
}

function check(n, subsets) {
  const expected = enumerate(n, subsets);
  const actual = subsetDistribution(n, subsets);
  assert.equal(actual.status, 'exact');
  assert.equal(actual.total, 2n ** BigInt(n));
  assert.equal(actual.rows.length, expected.size);
  for (const { sums, count } of actual.rows)
    assert.equal(count, expected.get(sums.join(',')));
}

test('subset distribution exhausts all 256 ordered pairs of subsets on four bits', () => {
  const subsets = Array.from({ length: 16 }, (_, m) =>
    Array.from({ length: 4 }, (_, i) => i).filter(i => m & (1 << i)));
  for (const a of subsets) for (const b of subsets) check(4, [a, b]);
});

test('subset distribution matches labelled enumeration on 128 three-subset systems', () => {
  let seed = 179;
  for (let sample = 0; sample < 128; sample++) {
    const subsets = Array.from({ length: 3 }, () =>
      Array.from({ length: 8 }, (_, i) => i).filter(() => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed >>> 30 & 1;
      }));
    check(8, subsets);
  }
});

test('subset distribution handles 1024 bits and repeated/empty subsets exactly', () => {
  const members = Array.from({ length: 512 }, (_, i) => i);
  const result = subsetDistribution(1024, [members, members, []]);
  assert.equal(result.status, 'exact');
  assert.equal(result.total, 2n ** 1024n);
  assert.equal(result.rows.length, 513);
  assert.deepEqual(result.rows[0], { sums: [0, 0, 0], count: 2n ** 512n });
  assert.deepEqual(result.rows[512], { sums: [512, 512, 0], count: 2n ** 512n });
  assert.equal(result.rows[1].count, 512n * 2n ** 512n);
  let middle = 1n;
  for (let j = 1n; j <= 256n; j++) middle = middle * (256n + j) / j;
  assert.equal(result.rows[256].count, middle * 2n ** 512n);
  assert.deepEqual(subsetDistribution(0, [[]]).rows, [{ sums: [0], count: 1n }]);
});

test('subset distribution caps are explicit and never return partial tables', () => {
  assert.equal(subsetDistribution(4, [[0, 1], [2, 3]], { maxWork: 11 }).status, 'unknown');
  assert.deepEqual(subsetDistribution(4, [[0, 1]], { maxWork: 0 }),
    { status: 'unknown', reason: 'work', work: 0 });
  const result = subsetDistribution(4, [[0, 1], [2, 3]], { maxStates: 2 });
  assert.equal(result.reason, 'states');
  assert.equal('rows' in result, false);
  assert.equal('total' in result, false);
  for (const invalid of [[0, [[0]]], [4, [[1, 1]]], [4, [[4]]], [4, []], [1025, [[]]]])
    assert.throws(() => subsetDistribution(...invalid), RangeError);
});
