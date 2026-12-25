import { count } from './count.mjs';

// Each report uses one base count and at most one conditioned count.
// Counts describe logical support, not a probabilistic prior unless uniform.
export function pairSupport(problem, ids, options={}) {
  if (!Array.isArray(ids) || ids.length!==2 || ids[0]===ids[1] ||
      ids.some(id=>!Number.isInteger(id)||id<0||id>=problem.visible?.length||problem.visible[id]!==null)) {
    throw new Error('Choose two distinct hidden cell IDs.');
  }
  const base=count(problem,options);
  if(base.status!=='exact') return {status:base.status,reason:base.reason};
  const [a,b]=ids, total=BigInt(base.models);
  const na=BigInt(base.marginals[a].numerator), nb=BigInt(base.marginals[b].numerator);
  let n11;
  if (na===0n||nb===0n) n11=0n;
  else if (na===total) n11=nb;
  else if (nb===total) n11=na;
  else {
    // A genuinely ambiguous first cell has no fixed premise. Redundant
    // identical pins are collapsed after the base problem is validated.
    const pins=new Map(problem.trusted??[]);
    pins.set(a,1);
    const conditional=count({...problem,trusted:[...pins]},options);
    if(conditional.status==='unknown') return {status:'unknown',reason:conditional.reason};
    if(conditional.status!=='exact'||BigInt(conditional.models)!==na)
      throw new Error('Conditional support disagrees with the base marginal.');
    n11=BigInt(conditional.marginals[b].numerator);
  }
  const values=[total-na-nb+n11,nb-n11,na-n11,n11];
  if(values.some(v=>v<0n)||values.reduce((x,y)=>x+y,0n)!==total)
    throw new Error('Joint support does not conserve model count.');
  const [z0,z1,z2,z3]=values;
  return {status:'exact',prior:base.prior,ids:[a,b],models:String(total),
    counts:values.map(String),relation:z1===0n&&z2===0n?'equal':z0===0n&&z3===0n?'opposite':'mixed',
    independent:z0*z3===z1*z2};
}
