# Architecture and decisions

The game engine owns placement and observation. The solver consumes a copy of observation state. An independent verifier consumes the same observations directly and can check a proposed forced cell without receiving an answer from the production counting engine.

[System flow](diagrams/system.svg)

## Decision records

| ID | Decision | Rationale and consequence |
| --- | --- | --- |
| 01 | [Normalize a simple graph before gameplay](diagrams/topology.svg) | Rectangles, hex axes and custom edges use one clue implementation. IDs and slots need separate fields because masks compact the eligible cells. |
| 02 | [Freeze exclusion at the first successful reveal](diagrams/opening.svg) | A protected first click chooses the conditioning set before placement. Impossible site-specific openings fail before mutating state. |
| 03 | [Carry only observation and premises into the solver](diagrams/observation.svg) | Hidden deals and flags cannot influence counts. Probability comparison starts from exactly the same evidence on indistinguishable boards. |
| 04 | [Propagate local bounds and strict subsets before splitting](diagrams/reduction.svg) | This reduces search while preserving the layout set. Row provenance contributes readable proof reasons. An independent feasibility check handles final proof trust. |
| 05 | [Choose bounded enumeration or width-capped elimination](diagrams/engines.svg) | Propagation handles tight dense rows. Elimination handles narrow interaction graphs. Bounding both prevents treating an unfinished count as complete. |
| 06 | [Convolve component polynomials at the global mine total](diagrams/coupling.svg) | Counting factors independently cannot establish marginal risk until the budget and the binomial weight of untouched cells are applied. |
| 07 | [Check proofs with a separately implemented feasibility search](diagrams/proof.svg) | The checker takes original evidence, checks feasible support and tests the opposite value. The exhaustive tiny oracle also checks whole exact counts. |
| 08 | [Split policy branches by visible flood outcomes](diagrams/policy.svg) | A click can reveal multiple clues. Observationally identical worlds stay in the same chance branch and are weighted by layout multiplicity. |
| 09 | [Both generation passes require a path witness](diagrams/certificate.svg) | Seeded retries use a bounded exhaustive fallback on small supports. Every accepted path finds only forced safe moves after a protected first click. The accepted layout distribution changes, so calibration is withheld. |
| 10 | [Use a single canvas and terminate workers to cancel](diagrams/browser.svg) | Draw effort scales with visible slots at readable zoom. A full-view overview can inspect all cells. Worker termination cancels count, certification and search even during synchronous arithmetic. |
| 11 | [Store playback as deterministic actions and a final fingerprint](diagrams/replay.svg) | It keeps saves portable and supports branching. A loaded record is reconstructed and checked. Version changes use a distinct key and parser. |
| 12 | [Bind workloads and traces to the clean source](diagrams/evidence.svg) | Evidence generation and verification are separate commands. Mutation cases recompute transport hashes and test whether the verifier independently rejects incorrect claims. |

Each diagram has an editable `.dot` source next to its rendered SVG. Run `make docs` with Graphviz installed after changing a diagram.
