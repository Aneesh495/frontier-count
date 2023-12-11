# Domain specification

## Topology and state

An eligible cell has a compact integer ID and an ordered set of neighbors. Square grids use the eight offsets in a 3 × 3 neighborhood with the center removed. Hex grids use axial coordinates `q = x, r = y` with the six offsets `(±1,0),(0,±1),(1,-1),(-1,1)`. Wrapping takes each enabled coordinate modulo that axis length before checking the mask. Removing masked endpoints, self references and duplicate endpoints preserves a simple symmetric graph even on one- and two-cell axes. A graph topology uses simple undirected edges and may be disconnected.

Grid dimensions are 1 through 256 per axis, with at most 40,000 grid slots. A mask contains unique row-major slots. Graphs allow 1 through 40,000 cells, at most 320,000 edges and degree at most 48. Grid display slots and compact action IDs differ after a mask. Graph cells are drawn in row-major ID order with their actual edges. Keyboard arrows use the display layout. Adjacency controls reveals and clues.

The mine count is any integer from zero through the eligible cell count. All-mine fields with an unprotected opening satisfy the terminal win criterion immediately. Zero-mine fields clear with one click per connected region. A halo opening can be impossible globally or only at selected cells. The setup form or reveal action explains which constraint failed.

A click on a mine ends the game. A safe reveal outputs each newly exposed cell and clue from flood expansion through zeros. The player wins upon revealing every safe cell. Flags affect individual input and drawing. A zero flood may clear a flag on a safe cell as it exposes it. Declaring a premise conditions the solver and leaves the board unchanged. The same preset seed and opening reproduce placement on the same engine version.

## Inputs and observation

The core `Game` handles the hidden placement. A solver problem contains `adjacency`, `visible` (each entry is a nonnegative integer or null), `total`, `excluded`, `trusted` as pairs `[cell,bit]`, and `prior`. It excludes the seed, flags, unrevealed clues, hidden layout, certificate and prospective action outcome. Revealed cells are known safe. The budget is the total count, including any mines assigned by explicit trusted premises. A reveal can disprove a premise. Clearing that premise or returning to the timeline prefix recovers a consistent state.

The first-click rule is `none`, `cell`, or `halo`. The latter protects the cell and its actual neighbors. The uniform prior uses partial Fisher-Yates on eligible cells with rejection for bounded draws. Exact weights use the model of independent uniform draws and uniform fixed-size subsets. The seeded 32-bit stream provides reproducibility. The distribution across all possible seed strings is not a proof of perfect physical randomness or exhaustive support for every large board.

`custom` uses supplied distinct mine IDs. `certified` runs bounded rejection over seeded candidates. If the board has at most 24 cells and the conditioned placement space contains at most 2,048 layouts, it can check the complete space in deterministic seeded order within the remaining time budget. Both passes require a verified protected-opening path. Both expose structural counts under the unfiltered constraint system. No calibrated marginal probabilities are supplied for either selection rule. A logical certificate over the broader unfiltered support also applies to every surviving filtered candidate.

## Counting

At a state with remaining budget `R`, group unknown frontier variables by shared clue rows. For component `i`, `F_i[k]` counts assignments to that component with exactly `k` mines. For one cell `x` in the component, `F_i,x[k]` counts the subset in which `x` is mined. If `U` cells are free of clue rows, the model count is:

```text
M = Σ_k [z^k] (∏ F_i(z)) · choose(U, R - k)
```

A frontier cell's mine numerator replaces its own factor with the pinned factor. An untouched cell's numerator changes the binomial term to `choose(U - 1, R - k - 1)`. Prefix and suffix products avoid multiplying the target component twice. Degrees above the remaining budget can be safely dropped because the future factors only contribute nonnegative degrees. Coincident equations and subset consequences filter the same assignments once, regardless of how many rows support those assignments.

When `M > 0`, zero numerator proves safety and a numerator equal to `M` proves a mine. The sum over covered-cell numerators equals `M × total` because every feasible layout satisfies the global budget. Counts and products use BigInt. Browser display can truncate very long integer strings and report their digit count. The count export stores complete decimal strings in an indexed marginal table.

Enumeration branches on the most constrained available cell and propagates clue residuals. Worst-case work is exponential in component size. The alternative min-degree elimination estimates induced width, caps it at eight and contracts Boolean factor tables using exact polynomial arithmetic. Width limits factor assignments exponentially, while polynomial convolution also depends on the surviving mine-degree range. Pinned marginals repeat the same elimination with one bit set. Contradiction and resource exhaustion are distinct return types. The logical proof checker uses independent row-scan feasibility and tests the opposite assignment. It rejects the vacuous case when the evidence itself is inconsistent.

## Decisions

- Local logic selects a forced safe variable established by a clue, subset, premise or budget rule. It may abstain.
- Minimum risk minimizes an exact mine numerator where weighted counts exist. Under an unsupported prior it can use a logical safety proof.
- Information gain maximizes survival-weighted Shannon entropy of visible safe outcomes, including flood. Losing ends play.
- Rollout estimates survival through a bounded horizon. Its continuation minimizes empirical risk on training samples that produce the same new observation. The chosen policy is scored against the full tiny support or a disjoint sample for larger fields. An observation missing from the training support contributes zero to the conservative survival estimate.
- Bounded optimal search computes exact win counts over small complete supports. It branches on observable flood outcomes, then maximizes over future actions. The immediate survival count bounds the best possible value of an action. It reports a result only after a completed search.

A large-board sampling pass draws from the unfiltered uniform support conditioned on known fixed cells and rejects incompatible worlds. The accepted count and draw count accompany its output. Sampled minimum risk selects on one half of the accepted draws and reports a Wilson interval from the other half. Sampled information gain is exploratory and uses joint selection and scoring on the accepted draws. If sampling finds no compatible layout, returns too few for useful inference, or runs out of its work budget, **Compare** can retain earlier completed results and show the reason.

## Durable formats

- Replay v1 has `config`, a sequence of `reveal`, `flag` and `premise` actions, optional certificate, and a final fingerprint. Fingerprints support accidental mismatch detection. SHA-256 evidence manifests bind replay bytes to a run.
- Certificate v1 has `opening`, `mines` and a path of `{id,added,reason}`. `added` is the actual flood delta. The independent check reconstructs each evidence state, checks the opposite bit, reapplies the move and requires a final win. The count commitment in a reason is a diagnostic summary. The proof check rebuilds its own satisfiability claim from the input.
- The browser stores one versioned snapshot in `localStorage` and caps import at four megabytes. Invalid saves fall back to the example. Exporting replays preserves an externally recoverable copy.
- Evidence v1 uses manifest SHA-256 files, a frozen workload plan, raw JSONL, observed browser data and PNG, platform versions, commit and Git tree. Decisive verification requires the original clean source checkout.
