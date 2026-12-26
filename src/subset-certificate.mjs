import { finiteProjection } from './subset-projection.mjs';

// Certificate is canonical JSON-compatible data with decimal exact counts.
// Input order of indices in each labelled subset is immaterial.
export function makeSubsetCertificate(n, subsets, condition, axes, options) {
  const result = finiteProjection(n, subsets, condition, axes, options);
  if (result.status !== 'exact') return result;
  return { status: 'exact', certificate: {
    version: 1, n,
    subsets: subsets.map(s => [...s].sort((a, b) => a - b)),
    condition: [...condition].sort((a, b) => a[0] - b[0]),
    axes: [...axes],
    total: String(result.total),
    rows: result.rows.map(({ sums, count }) => [sums, String(count)])
  }};
}
