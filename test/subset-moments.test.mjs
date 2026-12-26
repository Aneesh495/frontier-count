import assert from 'node:assert/strict';
import test from 'node:test';
import { finiteProjectionMoments } from '../src/subset-moments.mjs';
function ratio(actual,n,d){assert.equal(actual.numerator*d,n*actual.denominator);}
const bits=(n,m)=>Array.from({length:n},(_,i)=>i).filter(i=>m&(1<<i));

test('conditioned subset moments obey exact finite-population covariance across all four-bit masks',()=>{
  const n=4,all=bits(n,15);
  for(let k=0;k<=n;k++)for(let a=0;a<16;a++)for(let b=0;b<16;b++){
    const A=bits(n,a),B=bits(n,b);
    const r=finiteProjectionMoments(n,[all,A,B],[[0,k]],[1,2]);
    assert.equal(r.status,'exact');
    ratio(r.mean[0],BigInt(k*A.length),4n);
    ratio(r.mean[1],BigInt(k*B.length),4n);
    const d=BigInt(n*n*(n-1)),factor=BigInt(k*(n-k));
    const numerator=(x,y)=>factor*BigInt(n*bits(n,x&y).length-bits(n,x).length*bits(n,y).length);
    for(const [i,j,x,y] of [[0,0,a,a],[0,1,a,b],[1,0,b,a],[1,1,b,b]])
      ratio(r.covariance[i][j],numerator(x,y),d);
  }
});

test('conditioning reverses overlap covariance; empty and bounded cases are explicit',()=>{
  const subsets=[[0,1,2,3],[0,1,2],[1,2,3]];
  const u=finiteProjectionMoments(4,subsets,[],[1,2]);
  ratio(u.covariance[0][1],1n,2n);
  const c=finiteProjectionMoments(4,subsets,[[0,2]],[1,2]);
  ratio(c.covariance[0][1],-1n,12n);
  const empty=finiteProjectionMoments(2,[[0],[0]],[[0,0],[1,1]],[0]);
  assert.deepEqual(empty,{status:'exact',total:0n,mean:null,covariance:null});
  const bounded=finiteProjectionMoments(4,subsets,[],[1,2],{maxWork:0});
  assert.equal(bounded.status,'unknown');
  assert.equal('covariance' in bounded,false);
});
