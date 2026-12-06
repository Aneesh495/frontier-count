# Walkthroughs and recovery

## 1. Inspect a coupled wrapped field

Run `make demo OUTPUT=/tmp/frontier-demo.json`. [The demo driver](../tools/demo.mjs) replays the seeded reveals and reads the result of [the exact counter](../src/count.mjs). Its two component polynomials are `8z³ + 6z⁴` and `z + z²`. Visible deductions leave four residual mines. The only compatible product term has degree four and weight eight, so covered off-frontier cell #1 contributes zero mines. The independent oracle confirms its safety. In the app, select **Wrapped demo**, expand **Component polynomials**, and check the selected proof. **Reveal forced safe** exposes the cell. Verify the stored resulting fingerprint with `make replay INPUT=/tmp/frontier-demo.json`.

## 2. Audit a custom no-guess certificate

Run `make certify-board OUTPUT=/tmp/frontier-cert.json`, then `node tools/cli.mjs verify-certificate /tmp/frontier-cert.json`. [The custom graph](../fixtures/graph-no-guess.json) is a seven-node path with a protected opening and a single mine. The [certificate checker](../src/certify.mjs) verifies each safe click and its flood delta. The human can load the same graph through New field using the explicit-mine generator and select the protected opening. Game data exports its independently checked path.

## 3. Compare a state that requires risk

Run `make ambiguous`. The [three-cell graph](../fixtures/ambiguous.json) yields two layouts with exactly the same visible clue. Either safe attempt has a 50 percent posterior chance. Deterministic optimal continuation wins on one layout. The [policy implementation](../src/policy.mjs) treats the two layouts as two chance outcomes. The negative case in [the tests](../test/core.test.mjs) rejects calling either covered cell forced safe even when the player flagged the other.

## 4. Recover from contradictory premises or a slow count

Load **Wrapped demo**. Expand **Trusted premises**, select the forced-safe cell #1 and assume it is mined. The inspector changes to **Contradiction**. **Clear** removes the assumption and restores eight layouts. The [app](../web/app.mjs) sends each observed state to [the worker](../web/worker.mjs). Use **Cancel** to terminate a pending request. If a count reaches **Unknown**, the inspector displays the solver limit. Changing evidence or reloading the stored replay permits another count. You can export the replay before branching or restarting. On rejected replay imports, the active board stays in place.

## Adversarial cases

| Case | Observable response |
| --- | --- |
| Tiny wrapped axis reaches itself or the same neighbor twice | Normalization excludes self and deduplicates endpoints. |
| Graph includes an out-of-range endpoint, repeated edge or self-loop | Setup rejects the graph before replacing the active board. |
| Halo leaves too few cells | The reveal fails before committing the opening or dealing mines. |
| All slots masked or zero eligible cells | Setup requires at least one eligible node. |
| Zero or all mines | Global budget handles extreme assignments. Terminal all-mine boards explain their vacuous win. |
| Opposite worlds give the same evidence | Counts match exactly and the oracle rejects a falsely asserted forced move. |
| Trusted premise conflicts with a proved safe cell | Result is a contradiction. Remove the assumption or undo the move. |
| Dense frontier exhausts the budget | Solver returns unknown with no exact marginals. |
| Evidence rehashes an inflated model count or altered marginal | Independent enumeration rejects the semantic change. |
| Certificate keeps the same mine list but changes a flood delta | Independent replay rejects the recorded observation. |
| Outcome rollup drops a loss | Recalculation from complete raw rows detects the mismatch. |
| Stored replay applies to a different seed or fingerprint | Replay and fixture identity checks reject it. |

## Operational recovery

Use Node.js 22 or later. If port 4173 is occupied, run `FRONTIER_PORT=4174 make start`. Chromium may be installed outside the default locations, in which case set `FRONTIER_CHROME` to an absolute executable path. The full profile keeps browser failures in the evidence bundle. Rerun into a fresh evidence destination after diagnosing the reported phase. The verifier never repairs presented evidence.

Decisive profiles use no network during solver experiments. Browser profiles use an isolated loopback server and a disposable Chrome profile. An evidence bundle is staged in a sibling directory and renamed after its manifest and logs are written. SHA-256 protects byte identity within a bundle. Keep a separate verified source archive and evidence bundle for transfer.
