import assert from 'node:assert/strict';
import test from 'node:test';
import { add, ratio } from '../src/polynomial.mjs';

test('shifted self-add uses the original exact polynomial coefficients', () => {
  const poly = new Map([[0, 2n], [1, 3n]]);
  assert.equal(add(poly, poly, 1, 3), poly);
  assert.deepEqual([...poly], [[0, 2n], [1, 5n], [2, 3n]]);
  const sparse = new Map([[1, 7n], [4, 2n]]);
  add(sparse, sparse, 2, 5);
  assert.deepEqual([...sparse], [[1, 7n], [4, 2n], [3, 7n]]);
});

test('exact probability ratios round correctly even beyond ordinary integer range', () => {
  const huge = 1n << 2000n;
  assert.equal(ratio(huge + 1n, huge * 2n), 0.5);
  assert.equal(ratio(1n, 3n), 1 / 3);
  assert.equal(ratio(1n, 1n << 1074n), Number.MIN_VALUE);
  assert.equal(ratio(1n, 1n << 1075n), 0);
  assert.equal(ratio(3n, 1n << 1075n), 2 * Number.MIN_VALUE);
  assert.equal(ratio(1n, 10_000_000_000n), 1e-10);
  assert.equal(ratio((1n << 54n) - 1n, 1n << 54n), 1);
  assert.throws(() => ratio(1n, 0n), RangeError);
  assert.throws(() => ratio(3n, 2n), RangeError);
});
