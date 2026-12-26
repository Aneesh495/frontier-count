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

Future milestones: conditioned projection witnesses, detached independent
coefficient certificates, and a portable offline CLI with acceptance evidence.
