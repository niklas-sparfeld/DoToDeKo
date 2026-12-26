# Batch 1 result — compact verification and navigation

Date: 2026-12-26. Base revision: `99783a6`. Result commit: `8d196bd`. No
installation or new runtime dependency was added; Node 24 and the host/VM split
stay unchanged.

## What landed

- `tools/check.mjs` runs Node tests with a quiet success summary, bounded
  failure details, a local full-log path, the child's exit status/signals and
  stderr. Focused selections accept files, index features, worlds and changed
  paths; unknown or empty selections fail instead of passing. `catalog` and
  `balance` modes summarize verbose output while retaining regression status
  and diagnostics. Raw Node commands remain available.
- `tools/context.mjs` provides read-only `outline`, `symbol`, `refs`, `world`,
  `feature` and `tests` lookups. `tools/lib.mjs` holds the shared index,
  import/reference and JavaScript-outline helpers.
- `docs/development.md` now maps forest, hero-shortcut, Foreman, Engineer,
  pointer-lock and placement rows and documents the tools and examples.
  `AGENTS.md`, `README.md`, `config/README.md`, `docs/contributing.md`,
  `infra/README.md` and both `infra/bramble-deploy` test checks use the quiet
  wrapper without changing deploy sequencing.
- `agent-tools.test.mjs` covers nested/multiline/uncertain symbol lookup, both
  forest test families, truncation/ambiguity/unknown names and check wrapper
  success, assertion failure, syntax/child error, invalid and empty selection.

## Measurements

All sizes below are raw bytes; tokens were not re-tokenized in this VM.

| Check | Before (`99783a6`) | After |
|---|---:|---:|
| Full suite, direct `node --test` spec log | 70,038 bytes (768 tests) | 70,355 bytes (771 tests) |
| Full suite, direct dot reporter log | 807 bytes | unchanged direct invocation |
| Full suite through `node tools/check.mjs` | — | 83 bytes stdout for 771 tests in 76.9s |
| Deliberate assertion failure, direct spec log | 835 bytes | — |
| Deliberate assertion failure, direct dot log | 649 bytes (no totals) | — |
| Deliberate assertion failure through `check.mjs` | — | 898 bytes including 6000-char/80-line bound and log path |
| Syntax/child failure through `check.mjs` | — | 1,183 bytes including `SyntaxError` diagnostics and log path |

`node tools/check.mjs` full-suite totals (`771 total, 771 passed, 0 failed`)
matched a direct `node --test` run after the changes (771 tests, 771 passed,
83.3s direct versus 76.9s through the wrapper). The deliberate failure
kept exit status 1 and exposed a readable full log; invalid options, unknown
paths, unmapped files, unknown worlds/features and an empty focused selection
all returned nonzero outcomes with an explanation. The wrapper strips Node's
test-worker marker from the child environment so it also works when invoked
from inside another test runner.

Placement and world exercises repeated after the changes:

- `node tools/check.mjs --feature placement`: 7 selected tests, 95/95 passed in
  1.1s (243 bytes stdout plus 48 bytes selection note).
- `node tools/check.mjs --world timberwatch`: 4 selected tests, 40/40 passed in
  1.5s (174 bytes stdout plus 46 bytes selection note).
- `node tools/context.mjs feature placement`: 527 bytes returned sources,
  related files and focused tests for preview/server execution, both builder
  roles and slot checks.
- `node tools/context.mjs world timberwatch --limit 5`: 909 bytes laid out
  config, the Timberwatch/Rifleman row, focused tests, inferred source refs
  and inferred tests for the Camp-road exercise.

Context output sizes against full source reads:

| Lookup | Direct read equivalent | Tool output |
|---|---:|---:|
| `outline public/state.js` | 97,207 bytes | 2,932 bytes (90 declarations) |
| `symbol enterGreatwood` | in `public/state.js` | 5,246 bytes (`1313-1470`) |
| `symbol beginHeroCast` | in `public/input.js` (90,413 bytes) | 886 bytes (`575-593`, nested) |
| `refs beginHeroCast --file public/input.js` | — | 377 bytes |
| `tests public/greatwood.js` | — | 375 bytes; direct Greatwood family plus inferred import |
| `tests public/three-watches.js` | — | 344 bytes; direct Three Watches family |
| `world greatwood --limit 5` | — | 952 bytes (truncation explicit) |
| `outline public/state.js --limit 3` | — | 194 bytes (explicit 3-of-90 truncation) |
| `symbol stand --limit 3` | — | 312 bytes, ambiguous 5 matches, exit 1 |

Acceptance lookups checked against source: `enterGreatwood` resolves to
`public/state.js:1313-1470`; nested `beginHeroCast` resolves to
`public/input.js:575-593`; `tests public/greatwood.js` and
`tests public/three-watches.js` select both forest test families; an unknown
name exits 1. Synthetic and live checks covered multiline declarations,
moved declarations (live analysis, no index cache), a deliberately broken
function body reported as an uncertain boundary with numbered context, and
truncation at `--limit`/`--lines` with explicit guidance. Shell edits were
checked with `bash -n` and isolated stubs; both pre-commit and post-rebase
deploy checks remain in place.

## Known limitations and handoff

- The JavaScript scanner is intentionally a small lexical heuristic, not a full
  parser. It handles comments, strings, templates, regex bodies and balanced
  delimiters in project code; unsupported syntax or unbalanced input reports an
  uncertain boundary and falls back to numbered context instead of silently
  cutting a function. Destructuring declarations and class methods are not
  outlined as named symbols.
- `refs` searches tracked project sources, tests, configuration and relevant
  docs/tools; it skips vendor, audio, secrets, generated baselines/reports and
  runtime data. Default limits are explicit and expandable with `--limit`,
  `--lines` and `--full`.
- `world`, `feature` and `tests` reuse `docs/development.md` rows plus live
  source/import references. Inferred relationships are labelled; inferred
  tests are fallbacks for worlds without index rows, while focused world runs
  prefer the row's reported tests. Row/test tokens remain hand-maintained.
- Optional import summaries and `impact` were not added: the measured placement
  and world tasks already fit in the targeted lookups above, and an extra
  changed-path graph did not reduce the read set.
- The running VM's `/usr/local/bin/bramble-deploy` is a root-installed copy
  from `infra/provision.sh`; the repository script is aligned, and a VM that
  still has the earlier copy needs re-provisioning to print the quiet deploy
  check output. Deploy sequencing is unchanged either way.

Batch 2 receives the measurement procedure, command examples and these
limitations in [02-tests.md](02-tests.md#inputs-from-batch-1).
