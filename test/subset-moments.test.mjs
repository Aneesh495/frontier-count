import assert from 'node:assert/strict';
import test from 'node:test';
import { finiteProjectionMoments } from '../src/subset-moments.mjs';
import { finiteProjection } from '../src/subset-projection.mjs';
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

test('six-axis exact moments match direct labelled assignment enumeration',()=>{
  const n=8,subsets=[
    [0,1,2,3], [2,4,6], [0,3,5,7], [1,2,3,4,5,6],
    [0,1,2,3], [7]
  ];
  const projection=finiteProjection(n,subsets,[],[0,1,2,3,4,5]);
  assert.equal(projection.status,'exact');
  const rowCount=projection.rows.length;
  assert.ok(rowCount>1);
  console.log(`six-axis ${rowCount} exact rows: literal weighted products ${78*rowCount}; triangular ${27*rowCount}`);
  for(const axes of [[0,1,2,3,4,5],[5,3,2,0,4,1],[],[5]]) {
    for(const conditions of [[],[[0,2]],[[3,3]],[[0,0],[4,1]]]) {
      const selected=[];
      for(let mask=0;mask<(1<<n);mask++){
        const sums=subsets.map(s=>s.reduce((a,i)=>a+Number(Boolean(mask&(1<<i))),0));
        if(conditions.every(([i,k])=>sums[i]===k)) selected.push(axes.map(i=>BigInt(sums[i])));
      }
      const result=finiteProjectionMoments(n,subsets,conditions,axes);
      assert.equal(result.status,'exact');
      const count=BigInt(selected.length);
      assert.equal(result.total,count);
      if(count===0n){assert.equal(result.mean,null);assert.equal(result.covariance,null);continue;}
      const first=axes.map((_,i)=>selected.reduce((a,x)=>a+x[i],0n));
      for(let i=0;i<axes.length;i++){
        ratio(result.mean[i],first[i],count);
        for(let j=0;j<axes.length;j++){
          const cross=selected.reduce((a,x)=>a+x[i]*x[j],0n);
          ratio(result.covariance[i][j],count*cross-first[i]*first[j],count*count);
          if(i!==j){
            assert.deepEqual(result.covariance[i][j],result.covariance[j][i]);
            assert.notStrictEqual(result.covariance[i][j],result.covariance[j][i]);
          }
        }
      }
    }
  }
});
