import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeTopology } from '../src/topology.mjs';

test('programmatic grid and graph arrays must be dense canonical values', () => {
  for (const spec of [
    {kind:'rect',width:2,height:2,mask:new Array(1)},
    {kind:'rect',width:2,height:2,wrap:[,true]},
    {kind:'graph',size:4,edges:new Array(1)},
    {kind:'graph',size:4,edges:[[0, ,]]}
  ]) assert.throws(()=>makeTopology(spec));
  const graph=makeTopology({kind:'graph',size:4,edges:[[3,0],[2,1]]});
  assert.deepEqual(graph.spec.edges,[[0,3],[1,2]]);
  assert.deepEqual(makeTopology(JSON.parse(JSON.stringify(graph.spec))).adjacency,graph.adjacency);
});
