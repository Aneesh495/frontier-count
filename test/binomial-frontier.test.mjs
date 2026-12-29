import assert from 'node:assert/strict';
import test from 'node:test';
import { binomials } from '../src/polynomial.mjs';
import { count } from '../src/count.mjs';

// Independent multiplicative formula, always recomputed directly.
function literal(n, k) {
  if (k < 0 || k > n) return 0n;
  let value = 1n;
  for (let i = 1; i <= k; i++) {
    value = value * BigInt(n - i + 1) / BigInt(i);
  }
  return value;
}

test('neighboring binomial coefficients retain exact values across bidirectional and symmetric requests', () => {
  let work = 0;
  const choose = binomials({ tick() { work++; } });
  for (let n = 0; n <= 36; n++) {
    const columns = Array.from({ length: n + 1 }, (_, k) => k);
    for (const k of [...columns, ...columns.reverse(), -1, n + 1]) {
      assert.equal(choose(n, k), literal(n, k));
    }
  }
  work = 0;
  for (let k = 170; k <= 190; k++) {
    assert.equal(choose(1000, k), literal(1000, k));
  }
  for (let k = 189; k >= 160; k--) {
    assert.equal(choose(1000, k), literal(1000, k));
  }
  assert.ok(work <= 220, `Adjacent entries used ${work} arithmetic steps`);
});

// Each component is two one-mine clues which share a cell. It has
// one degree-one layout and one degree-two layout. Off-frontier cells
// are unconstrained. The literal binomial mixture gives every marginal.
test('many disjoint frontiers retain exact marginals under a bounded work budget', () => {
  const components = 16, free = 2000, total = 1024;
  const size = components * 5 + free;
  const adjacency = Array.from({ length: size }, () => []);
  const visible = Array(size).fill(null);
  const edge = (a,b) => { adjacency[a].push(b); adjacency[b].push(a); };
  for (let i = 0; i < components; i++) {
    const j = i * 5;
    edge(j+3,j); edge(j+3,j+1);
    edge(j+4,j+1); edge(j+4,j+2);
    visible[j+3] = visible[j+4] = 1;
  }
  const mixture = (m, f, need) => {
    let value = 0n;
    for (let r = 0; r <= m; r++) {
      value += literal(m,r) * literal(f,need-m-r);
    }
    return value;
  };
  const expected = mixture(components, free, total);
  const middle = mixture(components-1, free, total-1);
  const outer = mixture(components-1, free, total-2);
  const off = mixture(components, free-1, total-1);
  assert.equal(outer + middle, expected);
  const report = count({ adjacency, visible, total }, { maxWork: 10000, maxMs: 10000 });
  assert.equal(report.status, 'exact', report.reason);
  assert.equal(report.models, String(expected));
  for (let i=0;i<components;i++) {
    const j=i*5;
    assert.equal(report.marginals[j].numerator, String(outer));
    assert.equal(report.marginals[j+1].numerator, String(middle));
    assert.equal(report.marginals[j+2].numerator, String(outer));
    assert.equal(report.marginals[j+3], null);
    assert.equal(report.marginals[j+4], null);
  }
  for (let i=components*5;i<size;i++) {
    assert.equal(report.marginals[i].numerator, String(off));
  }
  assert.ok(report.stats.work <= 10000);
});
