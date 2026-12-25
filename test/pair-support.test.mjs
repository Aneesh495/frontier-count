import assert from 'node:assert/strict';
import {test} from 'node:test';
import {pairSupport} from '../src/pair-support.mjs';
import {fits} from '../src/oracle.mjs';

test('identical marginal halves can be perfectly opposed or equal',()=>{
  const opposite={adjacency:[[],[]],visible:[null,null],total:1};
  const a=pairSupport(opposite,[0,1]);
  assert.deepEqual(a.counts,['0','1','1','0']);
  assert.equal(a.relation,'opposite');
  assert.equal(a.independent,false);
  const eq={adjacency:[[2],[3],[0,4],[1,4],[2,3],[]],
    visible:[null,null,1,1,null,null],total:2};
  // Equations x0+x4=1 and x1+x4=1; free x5 permits both models.
  const b=pairSupport(eq,[0,1]);
  assert.deepEqual(b.counts,['1','0','0','1']);
  assert.equal(b.relation,'equal');
  assert.equal(b.independent,false);
});
test('conditional count agrees with complete independent model scan',()=>{
  for(let n=2;n<=8;n++){
    for(let total=0;total<=n;total++){
      const problem={adjacency:Array.from({length:n},()=>[]),visible:Array(n).fill(null),total};
      const counts=[0,0,0,0];
      for(let mask=0;mask<1<<n;mask++){
        const bits=Array.from({length:n},(_,i)=>(mask>>i)&1);
        if(fits(problem,bits)) counts[2*bits[0]+bits[n-1]]++;
      }
      const r=pairSupport(problem,[0,n-1]);
      assert.equal(r.status,'exact');
      assert.deepEqual(r.counts,counts.map(String));
      assert.equal(r.independent,counts[0]*counts[3]===counts[1]*counts[2]);
    }
  }
});
test('unknown and contradiction never masquerade as empty support',()=>{
  assert.equal(pairSupport({adjacency:[[],[]],visible:[null,null],total:1,trusted:[[0,1],[1,1]]},[0,1],{}).status,'contradiction');
  const p={adjacency:[[],[]],visible:[null,null],total:1};
  assert.equal(pairSupport(p,[0,1],{maxWork:1}).status,'unknown');
  assert.throws(()=>pairSupport(p,[0,0]),/distinct/);
});

test('joint counts against randomized clue graph enumeration',()=>{
  let seed=821;
  const next=n=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)%n);
  for(let trial=0;trial<80;trial++){
    const size=8,adjacency=Array.from({length:size},()=>[]);
    for(let i=0;i<size;i++) for(let j=i+1;j<size;j++) if(next(3)===0){
      adjacency[i].push(j);adjacency[j].push(i);
    }
    const truth=Array.from({length:size},()=>next(2));
    const visible=truth.map((v,i)=>!v&&next(3)===0?adjacency[i].reduce((s,j)=>s+truth[j],0):null);
    const ids=visible.map((v,i)=>v===null?i:-1).filter(i=>i>=0).slice(0,2);
    if(ids.length!==2)continue;
    const problem={adjacency,visible,total:truth.reduce((a,b)=>a+b,0)};
    const counts=[0,0,0,0];
    for(let mask=0;mask<1<<size;mask++){
      const bits=Array.from({length:size},(_,i)=>(mask>>i)&1);
      if(fits(problem,bits))counts[2*bits[ids[0]]+bits[ids[1]]]++;
    }
    const r=pairSupport(problem,ids);
    assert.equal(r.status,'exact');
    assert.deepEqual(r.counts,counts.map(String));
  }
});
