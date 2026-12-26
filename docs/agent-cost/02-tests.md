# 2. Organize tests around observable behavior

Use [Batch 1](01-tools.md) to inventory tests and their callers. Establish regression coverage before moving production code. Keep the existing root test naming convention.

## Inputs from Batch 1

The [Batch 1 result](01-tools-result.md) records baseline and after output
bytes. Measure verification with the same command in a temporary log:
`node tools/check.mjs` (full suite) or a focused selection, and compare its
printed totals with the raw `node --test` summary. Use
`node tools/context.mjs tests <path>` and `testsReferencingPath` in
`tools/lib.mjs` to inventory callers; update `docs/development.md` test tokens
when files move and `node tools/check.mjs --changed` will follow them. Known
limitations: the context scanner is a lexical heuristic (unusual syntax falls
back to numbered context with an explicit uncertain marker), index rows are
hand-maintained, and live inferred tests/references can be broader than a
feature's direct row.

## Steps

1. Capture the full test name list with multiplicities, outcomes and focused commands. Find references to filenames in docs, tooling and test scripts. Identify shared mutable catalog state, timers, environment variables, ports and temporary directories before moving tests across Node processes.
2. Start with `server.test.mjs`. Extract shared launch, shutdown and request helpers under `tests/`. Separate persistence, runs and sessions, event streams and catalog reloads in small moves. Preserve independent temporary state, cleanup on failure and isolated loopback servers. Keep each moved test body unchanged in the move commit.
3. Follow the precedent of `tests/journey.mjs` and `tests/helpers.mjs`. Split Greatwood and Three Watches by map, lifecycle and encounter rules. Split Blueprint planner and placement from UI checks, and hero movement from combat and skills where focused reads benefit. Leave balance suites independently selectable. Update index rows, globs and lookup tests with each move.
4. Extract fixtures from repeated arrangements. Distinguish legal Camp departure from a direct fresh encounter. Keep explicit player seats, seed, difficulty and unlock state. Use real progression for unlock assertions. A shortcut such as `reach` cannot prove the gate works.
5. Exercise both forest lifecycles with the same small set of checks where behavior matches. Cover deterministic creation, saved-state round trips, checkpoint retry, parking and resuming, retained Camp and sibling data, available roles, building shares, connected routes and coordinate continuity. Exercise Endless only for supported cases. Keep Greatwood securing and the Three Watches approach and trade rules in separate cases.
6. In a separate change, inspect source-text assertions in `builder-input.test.mjs`, `blueprint.test.mjs` and `roster.test.mjs`. Replace brittle implementation matching only where an equivalent behavior check can detect the same regression. Preserve meaningful HTML and architectural checks and the gold-panel regression in roster.

## Acceptance

- Compare test names before and after each pure move, allowing only path changes. Account for new tests separately. Run each new file alone and together, then the full suite. Check for missing cleanup, test-order dependence and excessive concurrent simulation work.
- Demonstrate that a deliberately broken checkpoint or sibling restoration is caught in an isolated worktree. Remove the mutation before publication.
- Verify old focused commands still select the intended cases or update all callers. Record which fixture proves genuine progression and which skips it for [Batch 3](03-lifecycle.md).
