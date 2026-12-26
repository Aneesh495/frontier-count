import { finiteProjection } from './subset-projection.mjs';

function fraction(numerator, denominator) {
  let a = numerator < 0n ? -numerator : numerator, b = denominator;
  while (b) [a,b] = [b,a%b];
  return { numerator: numerator/a, denominator: denominator/a };
}

/** Exact population moments of a finite conditioned, labelled subset table.
 * Empty support has no moments; a bounded projection never yields partial data.
 * No floating-point probabilities or independence assumptions are used.
 */
export function finiteProjectionMoments(n, subsets, condition, axes, options) {
  const projection=finiteProjection(n,subsets,condition,axes,options);
  if(projection.status!=='exact') return projection;
  const total=projection.total;
  if(total===0n) return {status:'exact',total,mean:null,covariance:null};
  const first=axes.map(()=>0n);
  const second=axes.map(()=>axes.map(()=>0n));
  for(const {sums,count} of projection.rows) {
    const x=sums.map(BigInt);
    for(let i=0;i<x.length;i++) {
      first[i]+=count*x[i];
      for(let j=0;j<x.length;j++) second[i][j]+=count*x[i]*x[j];
    }
  }
  return {status:'exact',total,
    mean:first.map(x=>fraction(x,total)),
    covariance:second.map((row,i)=>row.map((x,j)=>fraction(total*x-first[i]*first[j],total*total)))};
}
