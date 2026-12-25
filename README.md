# Frontier Count

Frontier Count is a playable mine-deduction game, exact layout counter and policy laboratory. It supports rectangular and axial hex fields, independent axis wrap, masked slots and custom undirected graphs.

## Start

Use Node.js 22 or later and GNU Make. There are zero JavaScript packages to install.

```sh
make bootstrap
make start
```

Open [the local game](http://127.0.0.1:4173). The initial 16 × 12 example opens a protected interior cell so you can inspect a live frontier immediately. Use **New field** for a fresh game or **Wrapped demo** for the two-component counting fixture.

- Click or tap to reveal, right-click to flag, or toggle **Flag** for touch. Drag to pan. Scroll, pinch or use the zoom buttons. **Fit** restores the full field.
- Focus the field and use the arrow keys to select a cell. Enter or Space performs the active action. F toggles a flag. Plus, minus and zero control zoom.
- The inspector shows feasible layouts, component polynomials, exact numerator and denominator, and the reason behind forced moves. **Check proof** independently tests whether the opposite assignment can exist.
- **Compare** evaluates five move policies. Large analyses can exhaust the work limit. **Cancel** terminates the active worker.
- **Undo** and the timeline enable an education replay. Acting from an earlier position forks the recorded timeline. **Restart** opens the same configuration at move zero. Export a replay to retain a separate copy, including the seed and any certificate.
- A seeded custom graph with five eligible cells can be entered as `{"size":5,"edges":[[0,1],[1,2],[3,4]]}`. Cell IDs start at zero. Masked grid IDs refer to original slots. Clues, actions and sampled mine locations use compact eligible IDs.

## Commands

| Command | Result |
| --- | --- |
| `make demo OUTPUT=/tmp/frontier-demo.json` | Wrapped fixture, exact counts, independent proof check and replay record |
| `make replay INPUT=/tmp/frontier-demo.json` | Reconstruct and check the recorded position |
| `make count-check` | Exhaustive small topology checks against the independent oracle |
| `make certify-board OUTPUT=/tmp/frontier-cert.json` | Verify and export a no-guess path for the supplied graph fixture |
| `make ambiguous` | Synthesize a reachable state whose legal surviving choices all carry risk |
| `make benchmark` | Measure separate large, narrow-frontier and dense-frontier loads |
| `make build` | Check JavaScript syntax and create the static site in `dist/` |
| `make browser` | Drive local Chromium and write original screenshots and test state |
| `make acceptance PROFILE=pilot` | Headless, reduced evidence run for local changes and CI |
| `make acceptance` | Frozen campaign, real browser tests and evidence bundle |
| `make verify` | Verify an existing full bundle against the clean source and independent implementations |
| `make negative` | Mutate copies of the evidence and test that the actual verifier rejects each one |
| `make release` | Publish a verified tag and evidence on GitHub |
| `make docs` | Regenerate the architecture and decision figures with Graphviz |

Use `EVIDENCE=/path/to/bundle` to point acceptance, verification, release or negative checks at a specific bundle. Use `CERT_INPUT=/path/to/board.json` for a custom board. The same commands run in a clean Git checkout. The GitHub release source archive also runs `make start`, `make build` and `make count-check`.

## What the numbers mean

Each revealed clue constrains the sum of adjacent mine bits. The solver weights each compatible layout equally under the uniform prior, conditioning on the opening exclusion and explicit trusted premises. Flags alone leave the likelihood unchanged.

The no-guess generator tries seeded candidates and can exhaustively search small layout spaces before giving up. It accepts only boards with a fully verified safe path. Consequently the app gives logical deductions and unfiltered feasible-layout counts for these boards, with calibration marked unsupported. Fixed custom layouts use the same distinction. A state without a forced safe cell requires a risky next click if play continues. Its optimal win probability can still be positive.

The browser reports an analysis as **Unknown** at resource limits and **Contradiction** when no compatible layout exists. Sampled policy scores carry a sampled label. Rollout's percentage measures survival through its stated horizon.

## More detail

- [Domain and formats](docs/domain.md)
- [Architecture and decisions](docs/architecture.md)
- [Experiments and evidence index](docs/experiments.md)
- [Source and dependency inventory](docs/inventory.md)
- [Walkthroughs and failure recovery](docs/runbook.md)
- [Build status](docs/status.md)

### Exact pair support

Two individually ambiguous cells may nevertheless be forced to agree or
disagree. For a bounded problem, write a JSON file containing
`{"problem": {...}, "ids": [0, 1]}` (the problem is the same object used
by `count`) and run:

```sh
node tools/cli.mjs pair pair.json
```

The four exact counts are ordered 00, 01, 10, 11 and sum to the model count.
The relation is equal, opposite or mixed. Independence is checked by exact
integer cross multiplication under uniform model weighting, not inferred
from rounded marginals. An unsupported placement prior makes these logical
counts only, not calibrated probabilities. The analysis uses one base count
and at most one conditioned count, each obeying the normal limits.
Unknown or contradictory results carry no partial support table.
