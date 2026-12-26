// Independent replay uses a separate, per-labelled-variable recurrence.
// It does not import the grouped producer or its projection machinery.
const LIMIT = 2_000_000;
const STATE_LIMIT = 100_000;
function requireValid(ok) {
  if (!ok) throw new TypeError('invalid finite subset certificate');
}
function integer(x, min, max) { return Number.isInteger(x) && x >= min && x <= max; }
function countString(x) {
  return typeof x === 'string' && x.length <= 309 && /^(0|[1-9][0-9]*)$/.test(x);
}
function exactFields(x, fields) {
  return x && typeof x === 'object' && !Array.isArray(x) &&
    Object.keys(x).length === fields.length && fields.every(k => Object.hasOwn(x, k));
}
function order(a, b) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

export function verifySubsetCertificate(c, { maxWork = LIMIT } = {}) {
  requireValid(integer(maxWork, 0, LIMIT));
  requireValid(exactFields(c, ['version','n','subsets','condition','axes','total','rows']));
  requireValid(c.version === 1 && integer(c.n, 0, 1024) &&
    Array.isArray(c.subsets) && integer(c.subsets.length, 1, 6));
  const dimensions = c.subsets.length;
  const memberships = c.subsets.map(ids => {
    requireValid(Array.isArray(ids) && ids.length <= c.n &&
      ids.every((v,i) => integer(v,0,c.n-1) && (i === 0 || v > ids[i-1])));
    return new Set(ids);
  });
  requireValid(Array.isArray(c.condition) && c.condition.length <= dimensions &&
    c.condition.every((pair,i) => Array.isArray(pair) && pair.length === 2 &&
      integer(pair[0],0,dimensions-1) && (i === 0 || pair[0] > c.condition[i-1][0]) &&
      integer(pair[1],0,c.subsets[pair[0]].length)));
  requireValid(Array.isArray(c.axes) && c.axes.length <= dimensions &&
    c.axes.every(i => integer(i,0,dimensions-1)) && new Set(c.axes).size === c.axes.length);
  requireValid(countString(c.total) && Array.isArray(c.rows) && c.rows.length <= STATE_LIMIT);
  let prior = null;
  for (const row of c.rows) {
    requireValid(Array.isArray(row) && row.length === 2 && Array.isArray(row[0]) &&
      row[0].length === c.axes.length &&
      row[0].every((v,i) => integer(v,0,c.subsets[c.axes[i]].length)) &&
      countString(row[1]) && row[1] !== '0' && (prior === null || order(prior,row[0]) < 0));
    prior = row[0];
  }
  const blank = Array(dimensions).fill(0);
  let polynomial = new Map([[blank.join(':'), 1n]]);
  let work = 0;
  for (let id = 0; id < c.n; id++) {
    const next = new Map();
    for (const [key, coefficient] of polynomial) {
      const degree = key.split(':').map(Number);
      for (let bit = 0; bit <= 1; bit++) {
        if (work >= maxWork) return { status:'unknown', reason:'work', work };
        work++;
        const k = degree.map((v,i) => v + (memberships[i].has(id) ? bit : 0)).join(':');
        if (!next.has(k) && next.size >= STATE_LIMIT)
          return { status:'unknown', reason:'states', work };
        next.set(k, (next.get(k) ?? 0n) + coefficient);
      }
    }
    polynomial = next;
  }
  const projected = new Map();
  let total = 0n;
  for (const [key, value] of polynomial) {
    const sums = key.split(':').map(Number);
    if (!c.condition.every(([i,v]) => sums[i] === v)) continue;
    const row = c.axes.map(i => sums[i]).join(':');
    projected.set(row, (projected.get(row) ?? 0n) + value);
    total += value;
  }
  if (String(total) !== c.total || projected.size !== c.rows.length ||
      c.rows.some(([s,v]) => projected.get(s.join(':')) !== BigInt(v)))
    return { status:'rejected', work };
  return { status:'verified', total: String(total), rows: projected.size, work };
}
