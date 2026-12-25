import assert from 'node:assert/strict';
import test from 'node:test';
import { add } from '../src/polynomial.mjs';

test('shifted self-add uses the original exact polynomial coefficients', () => {
  const poly = new Map([[0, 2n], [1, 3n]]);
  assert.equal(add(poly, poly, 1, 3), poly);
  assert.deepEqual([...poly], [[0, 2n], [1, 5n], [2, 3n]]);
  const sparse = new Map([[1, 7n], [4, 2n]]);
  add(sparse, sparse, 2, 5);
  assert.deepEqual([...sparse], [[1, 7n], [4, 2n], [3, 7n]]);
});
