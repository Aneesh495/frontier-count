import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeTopology } from '../src/topology.mjs';
import { certifiedCandidate, seededCandidate, fallbackSpace } from '../src/layouts.mjs';

const model = { topology: makeTopology({ kind: 'rect', width: 3, height: 2 }), total: 2, seed: 'fixture' };
test('candidate identity validates attempt count before reconstructing layout', () => {
  for (const attempts of [0, -1, 1.5, 2001, '1', undefined]) {
    assert.throws(() => certifiedCandidate(model, [0], { attempts }), /Certificate attempts/);
  }
  assert.throws(() => certifiedCandidate(model, [0], null), /Certificate attempts/);
  for (const attempts of [1, 2, 2000]) {
    assert.deepEqual(certifiedCandidate(model, [0], { attempts }), seededCandidate(model, [0], attempts - 1));
  }
});
test('fallback identity rejects forged attempt and non-object fallback', () => {
  const space = fallbackSpace(model, [0]);
  const fallback = { version: 1, layouts: space.layouts, visited: 1 };
  assert.deepEqual(certifiedCandidate(model, [0], { attempts: 2, fallback }), space.candidates().next().value);
  assert.throws(() => certifiedCandidate(model, [0], { attempts: 0, fallback }), /Certificate attempts/);
  assert.throws(() => certifiedCandidate(model, [0], { attempts: 1, fallback: false }), /Invalid fallback/);
});
