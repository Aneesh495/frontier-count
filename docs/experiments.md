# Experiments and evidence index

The campaign input is versioned as `PLAN` in [workloads.mjs](../tools/workloads.mjs).

- Uniform campaign. Five geometries and four target densities, with 500 seeded inputs per stratum. Opening profiles cycle across cell protection, halo protection and none. If a stratum has no legal halo opening the corresponding inputs use cell protection. The exact minimum-risk policy chooses the lowest eligible ID on ties. If the count returns unknown, the game remains unresolved and the row records it. The raw trace records the input seed and exact risk fraction for each action, including opening, plus the actual mine outcome. Calibration bins cover all decisions in the recorded profiles. Wilson win intervals and Brier scores describe this campaign. Actions within the same game are dependent.
- Certified campaign. Each geometry has a quota of 200 completed boards, at most 480 scheduled inputs and up to 64 candidate draws per input, followed by an exhaustive fallback for bounded small supports. Candidate failures and unresolved inputs remain in the trace and summary. The independent verifier checks every accepted path and checks that the stored board is the seeded candidate at its recorded index. Calibration is unsupported for the filtered prior.
- Policy campaign. 320 held-out seeds provide tiny protected-opening observations. For every nonterminal state, a separate exhaustive Bellman implementation runs over all complete layouts and reimplements zero-flood. Each heuristic's chosen first move is scored when followed by the reference optimal strategy. Regret measures the cost of that choice. The standard error summarizes variation across frozen states. Abstentions are counted separately.
- Performance. Five trials for each of a 40,000-cell uninformative board, a long width-one component, and a dense connected synthetic frontier. Each trial preserves work, time, method and discrete outcome. A timed-out trial remains in the evidence. Chromium measures viewport culling on the 40,000-cell board separately.
- Browser. A local Chrome binary and temporary profile drive the real UI. The CDP run records actual controls, field states, browser version, frame timings and unmodified PNG screenshots. Chrome logs are retained. Set `FRONTIER_CHROME` and `FRONTIER_SCRATCH` to override tool and scratch paths.

## Reproduce

```sh
make acceptance EVIDENCE=/tmp/frontier-full
make verify EVIDENCE=/tmp/frontier-full
make negative EVIDENCE=/tmp/frontier-full NEGATIVE_OUTPUT=/tmp/frontier-negative.json
```

Use a clean clone and an unused output path for acceptance. The default `evidence/` path is ignored by Git. Verification compares source commit and tree, validates each file digest, reconstructs seeded positions, independently checks each random risk fraction and certifies each accepted safe path. It recomputes tiny policy optima, sums outcome metrics and reruns separate counting performance cases to check their discrete results. Browser verification checks recorded scenario values and capture metadata. The browser subprocess itself produces the interactive evidence.

## Evidence index

| Gate | Implementation and independent check | Raw result inside the full bundle |
| --- | --- | --- |
| G1 Small and adversarial topologies | [Core tests](../test/core.test.mjs) cover all small layout/observation subsets, bad graphs, symmetry, all mine totals, conditioning and identical observations | `test.log` |
| G2 Exact model counts and probabilities | [Counter](../src/count.mjs), [Independent oracle](../src/oracle.mjs), [Evidence verifier](../tools/verify.mjs) | `test.log`, `demo.json`, `graph.json`, `random.jsonl` |
| G3 Random and certified game campaigns | [Frozen workload](../tools/workloads.mjs), [Certificate replay](../src/certify.mjs) | `random.jsonl`, `random-summary.json`, `certified.jsonl`, `certified-summary.json` |
| G4 Policy and hard frontier comparison | [Policy solver](../src/policy.mjs), [Reference Bellman](../tools/reference.mjs) | `policy.jsonl`, `policy-summary.json`, `performance.json` |
| G5 UI, controls, replay and rendering | [Chromium driver](../tools/browser.mjs) | `browser/browser.json`, `browser/browser.log`, `browser/*.png` |
| G6 Assumptions and semantic evidence mutation | [Domain](domain.md), [Adversarial cases](runbook.md), [Verifier mutations](../tools/negative.mjs) | `manifest.json`, `run.json`, separate `negative.json` |
| Release | [GitHub release tool](../tools/release.mjs) and exact-tag hosted acceptance | Hosted run and release artifact |

The full GitHub workflow runs on version tags and attaches evidence to its workflow run. After the tagged workflow succeeds, publish with `make release RELEASE_RUN=<run-id> RELEASE_NOTES=<file> RELEASE_ASSET=<hosted-evidence.tar.gz>`. The command verifies the tag, commit and hosted run before creating the GitHub release.

The status and measurements of a specific run are recorded in that run's evidence bundle and the accompanying release report. A pilot bundle is explicitly identified by its reduced coverage.
