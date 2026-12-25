import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, replay } from '../src/game.mjs';

const config = {topology:{kind:'graph',size:3,edges:[[0,1],[1,2]]},total:1,
  firstClick:'cell',generator:'custom',mines:[2]};

test('editing an analysis snapshot cannot change the live game topology', () => {
  const game = new Game(config);
  const baseline = structuredClone(game.problem());
  const snapshot = game.problem();
  snapshot.adjacency[0].push(2);
  snapshot.adjacency[1].length = 0;
  snapshot.visible[0] = 99;
  assert.deepEqual(game.problem(), baseline);
  const oracle = new Game(config);
  for (const id of [0,1]) {
    assert.deepEqual(game.apply({type:'reveal',id}),oracle.apply({type:'reveal',id}));
  }
  assert.deepEqual(game.fingerprint(), replay(game.record()).fingerprint());
});

test('explicit custom mines are dense and permutation invariant', () => {
  assert.throws(() => new Game({...config,mines:Array(1)}), /Mine ID/);
  const four={...config,topology:{kind:'graph',size:4,edges:[[0,1],[1,2],[2,3]]},total:2};
  const a=new Game({...four,mines:[2,3]});
  const b=new Game({...four,mines:[3,2]});
  assert.deepEqual(a.mines,b.mines);
  assert.deepEqual(a.clues,b.clues);
});
