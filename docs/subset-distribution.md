# Exact finite subset-sum distributions

This standalone mathematical module counts all labelled assignments of a finite set
of Boolean variables, partitioned by the sums on one to six labelled subsets.
It is independent of the playable board and its simulation.

The generating function is the product, over all variables, of
\(1 + \prod_{i : v\in S_i} x_i\). The coefficient at a vector of exponents is
the exact number of assignments yielding that vector. Grouping identical
membership masks replaces repeated factors by their binomial expansion. A
variable outside every subset contributes a factor of two. Empty and repeated
subsets remain distinct axes; their correlations are not erased.

`subsetDistribution(n, subsets, options)` returns canonical lexicographically
ordered vectors with arbitrary-precision counts and an exact total of 2^n on
success. Inputs are bounded to 1024 variables and six axes. The work and state
limits return an explicit unknown result with no partial table. Tests compare
all 256 ordered pairs of subsets over four variables and 128 seeded
three-subset systems against independent labelled enumeration.

## Detached conditional certificates

For a certificate of the sum over the second labelled subset conditioned on
the sum of the first, make a regular JSON file containing:

```json
{"n":8,"subsets":[[0,2,3],[1,3,4]],"condition":[[0,1]],"axes":[1]}
```

```sh
node tools/subset-study.mjs make input.json > certificate.json
node tools/subset-study.mjs verify certificate.json
```

The projected table conserves exactly the conditioned assignment count.
A verified zero total is a legitimate empty conditional support. Bounds are
reported as unknown, not contradiction or success. Exit statuses: 0 exact
or verified, 1 invalid or rejected, 2 bounded unknown. The independent
replay uses an ungrouped per-labelled-variable recurrence; it checks every
detached coefficient rather than relying on a total or the producer.
The verifier can reach its bound even if grouped production succeeded.
All counts use canonical decimal strings, preserving precision during JSON
round trips. The tool analyzes synthetic Boolean sets, never game state.

## Hard finite acceptance and source package

The hard acceptance case uses 1024 labelled variables: 64 exclusive to each
of two subsets, 32 shared and 864 outside both. All 8353 feasible joint
coefficients and the 97-value conditional slice are checked against a third
closed-form binomial sum. The independent ungrouped verifier executes
674656 exact recurrence transitions; a budget one smaller returns unknown.

On Linux with GNU tar, create and replay a deterministic source-only archive:

```sh
node tools/subset-package.mjs study.tar
mkdir study && tar -xf study.tar -C study
cd study
node --test test/*.test.mjs
node tools/subset-package.mjs ../repacked.tar
```

The standard source gate checks every manifest byte/hash, runs native tests
from the relocated archive, and compares the repack byte-for-byte.
No original application runtime or third-party dependencies are included.
This is a finite study, not a claim of arbitrary-size tractability.

## Exact conditioned moments

The standalone `finiteProjectionMoments` module computes exact mean vectors
and covariance matrices from projected finite coefficient tables, returning
reduced BigInt fractions. No moments are reported for an empty support or a
bounded calculation. Under a fixed total, projected sums can be negatively
correlated even when subsets overlap; the native tests compare 1,280 ordered
four-label cases against the closed finite-population expression. The module
and its tests are part of the reproducible source-only archive.
