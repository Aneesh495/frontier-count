import assert from 'node:assert/strict';
import test from 'node:test';
import { Game, replay } from '../src/game.mjs';
import { makeTopology, exclusion } from '../src/topology.mjs';
import { count } from '../src/count.mjs';
import { tinyOracle, verifyForced } from '../src/oracle.mjs';
import { certifyLayout, verifyCertificate, synthesizeAmbiguous, generateCertified } from '../src/certify.mjs';
import { comparePolicies } from '../src/policy.mjs';
import { deal, random } from '../src/random.mjs';
import { wrappedDemo } from '../tools/demo.mjs';

export function crossCheck(problem, options) {
  const exact = count(problem, options);
  const reference = tinyOracle(problem);
  if (!reference.models) {
    assert.equal(exact.status, 'contradiction');
    return exact;
  }
  assert.equal(exact.status, 'exact', exact.reason);
  assert.equal(BigInt(exact.models), reference.models);
  let sum = 0n;
  for (let id = 0; id < problem.visible.length; id++) {
    if (problem.visible[id] !== null) continue;
    const actual = exact.marginals[id];
    const numerator = reference.numerators[id];
    assert.equal(BigInt(actual.numerator), numerator);
    assert.equal(actual.forced, numerator === 0n ? 0 : numerator === reference.models ? 1 : null);
    sum += numerator;
  }
  assert.equal(sum, reference.models * BigInt(problem.total));
  return exact;
}

function visibleProblem(topology, mineMask, seen, excluded = []) {
  const adjacency = topology.adjacency;
  const hidden = id => (mineMask >>> id) & 1;
  const total = topology.cells.reduce((sum, { id }) => sum + hidden(id), 0);
  const visible = adjacency.map((row, id) => (seen >>> id) & 1
    ? row.reduce((sum, next) => sum + hidden(next), 0)
    : null);
  return { adjacency, total, visible, excluded };
}

test('exhaustive assignments, observation subsets and conditioned openings on small topologies', () => {
  const candidates = [
    { kind: 'rect', width: 3, height: 2 },
    { kind: 'rect', width: 2, height: 3, wrap: [true, true], mask: [1] },
    { kind: 'hex', width: 3, height: 2 },
    { kind: 'hex', width: 2, height: 2, wrap: [true, true] },
    { kind: 'graph', size: 6, edges: [[0, 1], [0, 3], [1, 2], [3, 4]] }
  ];
  let checked = 0;
  for (const spec of candidates) {
    const topology = makeTopology(spec);
    for (let id = 0; id < topology.size; id++) {
      assert.equal(new Set(topology.adjacency[id]).size, topology.adjacency[id].length);
      assert.ok(!topology.adjacency[id].includes(id));
      assert.ok(topology.adjacency[id].every(next => topology.adjacency[next].includes(id)));
    }
    for (let mines = 0; mines < (1 << topology.size); mines++) {
      for (let revealed = 0; revealed < (1 << topology.size); revealed++) {
        if ((mines & revealed) !== 0) continue;
        crossCheck(visibleProblem(topology, mines, revealed));
        checked++;
      }
      for (let opening = 0; opening < topology.size; opening++) {
        for (const profile of ['cell', 'halo']) {
          const excluded = exclusion(topology, profile, opening);
          if (excluded.some(id => (mines >>> id) & 1)) continue;
          crossCheck(visibleProblem(topology, mines, 1 << opening, excluded));
          checked++;
        }
      }
    }
  }
  assert.equal(checked, 3342);
});

test('bad graphs, masks and impossible openings fail without mutating live state', () => {
  for (const edges of [[[0, 0]], [[0, 3]], [[0, 1], [1, 0]], [[0]], [[-1, 1]]]) {
    assert.throws(() => makeTopology({ kind: 'graph', size: 3, edges }));
  }
  assert.throws(() => makeTopology({ kind: 'rect', width: 2, height: 1, mask: [1, 1] }), /duplicate/);
  const config = { topology: { kind: 'rect', width: 3, height: 3 }, total: 3, firstClick: 'halo' };
  const game = new Game(config);
  assert.throws(() => game.apply({ type: 'reveal', id: 4 }), /excludes too many/);
  assert.equal(game.first, null);
  assert.equal(game.mines, null);
  assert.deepEqual(game.moves, []);
  game.apply({ type: 'reveal', id: 0 });
  assert.ok(game.excluded.every(id => !game.mines.includes(id)));
  assert.equal(new Game({ ...config, total: 9, firstClick: 'none' }).status, 'won');
});

test('identical observations on different hidden boards produce one posterior', () => {
  const config = { topology: { kind: 'graph', size: 3, edges: [[0, 1], [0, 2]] },
    total: 1, firstClick: 'cell', generator: 'custom' };
  const a = new Game({ ...config, mines: [1] });
  const b = new Game({ ...config, mines: [2] });
  for (const game of [a, b]) game.apply({ type: 'reveal', id: 0 });
  a.apply({ type: 'flag', id: 1 });
  assert.deepEqual(a.problem(), b.problem());
  const result = crossCheck(a.problem());
  assert.equal(result.models, '2');
  assert.deepEqual(result.marginals.slice(1).map(m => m.numerator), ['1', '1']);
  assert.deepEqual(result.proofs, []);
  assert.equal(result.marginals[1].p, null);
  assert.equal(verifyForced(a.problem(), { id: 1, value: 0 }), 'invalid');
});

test('disconnected components and untouched cells couple through the total', async () => {
  const demo = await wrappedDemo();
  const result = crossCheck(demo.problem);
  assert.equal(result.components.length, 2);
  assert.ok(result.components.every(part => part.polynomial.length === 2));
  assert.deepEqual(result.offFrontier, [demo.proof.id]);
  assert.equal(result.marginals[demo.proof.id].numerator, '0');
  assert.equal(verifyForced(demo.problem, { id: demo.proof.id, value: 1 }), 'invalid');
  assert.equal(replay(demo.record).status, 'playing');
  assert.throws(() => replay({ ...demo.record, result: { ...demo.record.result, digest: '00000000' } }), /outcome/);
});

test('untouched symmetry and arbitrary precision without materializing the whole placement space', () => {
  const topology = makeTopology({ kind: 'rect', width: 35, height: 34 });
  const problem = { adjacency: topology.adjacency, visible: new Array(topology.size).fill(null), total: 401 };
  const result = count(problem);
  assert.equal(result.status, 'exact');
  assert.ok(BigInt(result.models) > 2n ** 512n);
  assert.equal(new Set(result.marginals).size, 1);
  assert.equal(BigInt(result.marginals[0].numerator) * BigInt(topology.size), 401n * BigInt(result.models));
});

test('variable elimination and cardinality branches agree with the oracle', () => {
  const topology = makeTopology({ kind: 'graph', size: 15,
    edges: Array.from({ length: 7 }, (_, i) => [[8 + i, i], [8 + i, i + 1]]).flat() });
  const problem = { adjacency: topology.adjacency, total: 4, visible: [...Array(8).fill(null), ...Array(7).fill(1)] };
  const enumerated = crossCheck(problem, { engine: 'enumerate' });
  const eliminated = crossCheck(problem, { engine: 'eliminate' });
  assert.equal(eliminated.components[0].width, 1);
  assert.deepEqual(enumerated.components[0].polynomial, eliminated.components[0].polynomial);
});

test('contradictions and resource cuts produce no fabricated marginals', () => {
  const game = new Game({ topology: { kind: 'rect', width: 3, height: 3 }, total: 0 });
  game.apply({ type: 'premise', id: 0, value: 1 });
  const contradiction = crossCheck(game.problem());
  assert.equal(contradiction.status, 'contradiction');
  game.apply({ type: 'premise', id: 0, value: null });
  assert.equal(count(game.problem()).models, '1');
  const limited = count(game.problem(), { maxWork: 1 });
  assert.equal(limited.status, 'unknown');
  assert.equal(limited.marginals, undefined);
});

test('proof paths finish and reject altered revelations', async () => {
  const config = { topology: { kind: 'graph', size: 4, edges: [[0, 1], [1, 2], [2, 3]] },
    total: 1, firstClick: 'halo', seed: 'cert-test' };
  const proof = certifyLayout(config, [3], 0);
  assert.equal(verifyCertificate(config, proof).status, 'won');
  const forged = structuredClone(proof);
  forged.path[0].added = [];
  assert.throws(() => verifyCertificate(config, forged), /observation mismatch/);
  assert.equal(generateCertified(config, 0, { attempts: 8 }).status, 'certified');
  const ambiguous = synthesizeAmbiguous({ ...config, firstClick: 'cell',
    topology: { kind: 'graph', size: 3, edges: [[0, 1], [0, 2]] } }, 0);
  assert.equal(ambiguous.status, 'requires-risk');
  assert.equal(ambiguous.models, '2');
});

test('expected win accounts for both indistinguishable hidden worlds and flood', () => {
  const game = new Game({ topology: { kind: 'graph', size: 3, edges: [[0, 1], [0, 2]] },
    total: 1, firstClick: 'cell', seed: 'same' });
  game.apply({ type: 'reveal', id: 0 });
  const result = comparePolicies(game.topology, game.problem());
  assert.equal(result.greedy.risk, .5);
  assert.equal(result.optimal.win, .5);
  assert.equal(result.rollout.survival, .5);
  assert.equal(result.optimal.models, 2);
  const rng = random('same');
  assert.deepEqual(game.mines, deal(3, 1, [0], rng));
});

test('reveal, flag, rollback and reload preserve the public state', () => {
  const game = new Game({ topology: { kind: 'rect', width: 3, height: 2 }, total: 1, seed: 'row' });
  game.apply({ type: 'flag', id: 0 });
  game.apply({ type: 'reveal', id: 1 });
  const restored = replay(game.record());
  assert.deepEqual(restored.fingerprint(), game.fingerprint());
  assert.equal(replay(game.record(), 1).status, 'ready');
  assert.ok(replay(game.record(), 1).flags.has(0));
});

test('the game and replay reject fabricated no-guess paths before installing a placement', () => {
  const config = { topology: { kind: 'graph', size: 4, edges: [[0, 1], [1, 2], [2, 3]] },
    total: 1, firstClick: 'halo', generator: 'certified', seed: 'boundary' };
  const certificate = certifyLayout(config, [3], 0);
  const forged = structuredClone(certificate);
  forged.path[0].added.pop();
  const game = new Game(config);
  assert.throws(() => game.apply({ type: 'reveal', id: 0 }, forged), /observation mismatch/);
  assert.equal(game.status, 'ready');
  assert.equal(game.mines, null);
  assert.equal(game.moves.length, 0);
  game.apply({ type: 'reveal', id: 0 }, certificate);
  assert.throws(() => replay({ ...game.record(), certificate: forged }), /observation mismatch/);
  const exported = game.record();
  exported.certificate.path[0].added.pop();
  assert.deepEqual(game.record().certificate, certificate);
  assert.deepEqual(replay(game.record()).fingerprint(), game.fingerprint());
});

test('bounded fallback finds an eligible path that seeded retries missed', async () => {
  const { certifiedConfig, openingFor } = await import('../tools/workloads.mjs');
  const config = certifiedConfig('graph', 2);
  const game = new Game(config);
  const opening = openingFor(game);
  const sampled = generateCertified(config, opening, { fallbackLayouts: 0 });
  const recovered = generateCertified(config, opening);
  assert.equal(sampled.status, 'unresolved');
  assert.equal(sampled.failures['requires-risk'], 64);
  assert.equal(recovered.status, 'certified');
  assert.deepEqual(recovered.failures, sampled.failures);
  assert.equal(recovered.fallback.layouts, 1001);
  assert.ok(recovered.fallback.visited <= recovered.fallback.layouts);
  assert.equal(verifyCertificate(config, recovered).status, 'won');
});

test('exported replay is an independent snapshot of game configuration and actions', () => {
  const game = new Game({ topology: { kind: 'rect', width: 3, height: 3 },
    total: 1, firstClick: 'none', generator: 'custom', mines: [8] });
  game.apply({ type: 'flag', id: 8 });
  const original = JSON.stringify(game.record());
  const exported = game.record();
  exported.config.mines[0] = 0;
  exported.config.topology.width = 1;
  exported.moves[0].id = 0;
  assert.equal(JSON.stringify(game.record()), original);
  assert.deepEqual(replay(game.record()).fingerprint(), game.fingerprint());
});

test('layout budgets count unique eligible cells and reject impossible deal sizes', async () => {
  const {fallbackSpace} = await import('../src/layouts.mjs');
  const topology = makeTopology({kind:'rect',width:3,height:2});
  const model = {topology,total:2,seed:'layout-controls'};
  assert.throws(() => deal(6,-1,[],random('bad')), /mine|total|integer/i);
  assert.throws(() => deal(6,2,[6],random('bad')), /exclu/i);
  assert.throws(() => fallbackSpace(model,[0,0]), /exclu/i);
  assert.equal(fallbackSpace({...model,total:5},[0,1]),null);
  const space = fallbackSpace(model,[0,1]);
  const candidates = [...space.candidates()];
  assert.equal(space.layouts,6);
  assert.equal(candidates.length,6);
  assert.equal(new Set(candidates.map(row => JSON.stringify(row))).size,6);
});
