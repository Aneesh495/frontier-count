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
    // E[Xi Xj] is symmetric. Form count*Xi once and visit only the
    // upper triangle; the exact lower triangle is mirrored at output.
    for(let i=0;i<x.length;i++) {
      const weighted=count*x[i];
      first[i]+=weighted;
      for(let j=i;j<x.length;j++) second[i][j]+=weighted*x[j];
    }
  }
  const covariance=axes.map(()=>axes.map(()=>null));
  const squareTotal=total*total;
  for(let i=0;i<axes.length;i++) for(let j=i;j<axes.length;j++) {
    const entry=fraction(total*second[i][j]-first[i]*first[j],squareTotal);
    covariance[i][j]=entry;
    // Preserve separate mutable result objects for callers.
    if(i!==j) covariance[j][i]={...entry};
  }
  return {status:'exact',total,
    mean:first.map(x=>fraction(x,total)),covariance};
}
