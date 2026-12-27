# Reducing the cost of changing Bramblewatch

Status — Batches 1–5 implemented ([tools result](01-tools-result.md), [tests result](02-tests-result.md), [lifecycle result](03-lifecycle-result.md), [world integration result](04-worlds-result.md), [features result](05-features-result.md)); Batch 6 is proposed. Keep every reachable feature. The goal is for an agent to find, edit and verify one feature or world without loading unrelated implementation details.

## Execution order

Read [workflow](../../AGENTS.md), the relevant [development index](../development.md) row and just the selected plan. Paths in the plans are relative to the repository root. Proposed filenames and commands are examples until implemented.

| Order | Plan | What the next batch can rely on |
|---|---|---|
| 1 | [Compact verification and navigation](01-tools.md) ([result](01-tools-result.md)) | Reproducible measurements, small successful logs and targeted reads |
| 2 | [Tests and fixtures](02-tests.md) ([result](02-tests-result.md)) | Independently runnable behavior tests, including forest lifecycle coverage |
| 3 | [World state and persistence](03-lifecycle.md) | Explicit ownership of checkpoints, restoration and branch transitions |
| 4 | [World integration](04-worlds.md) ([result](04-worlds-result.md)) | One path to find world rules, tick order and presentation |
| 5 | [Controls, commands and presentation](05-features.md) ([result](05-features-result.md)) | Feature edits can stay within the relevant role or command family |
| 6 | [Measure again and evaluate optional tools](06-evaluation.md) | Evidence for adopting or declining additional tooling |

Work in order. Within a batch, publish small verified changes separately. In particular, land the tests before moving state, and separate mechanical moves from shared logic. Coordinate edits to shared files. At each handoff record the commit, checks, before/after evidence and any remaining exceptions in the selected plan or its linked result. Update the ownership index immediately when a pointer changes. Keep historical detail out of routine instructions.

## Comparable measurements

The review at `4538f46` counted approximately 27,189 tokens for all of `state.js` and 861 for a function outline. One successful 768-test run emitted 16,117 tokens with spec and 78 with dot, using o200k_base. These illustrate potential savings. They do not measure actual agent sessions.

Run the following read-only exercises before Batch 1 changes and again after relevant batches. Start each in a fresh context with the same instructions, model, tools and output limits. Allow targeted searches on both revisions. Stop once the agent names the owning symbols, edit sites, invariants and focused checks. Verify those answers against the checkout.

| Task | Required evidence |
|---|---|
| Change one tower cost | Catalog field, validation, affected balance checks |
| Change a German world hint | Displayed key, fallback and coverage |
| Adjust a hero cast shortcut | Binding, input precedence, command and control tests |
| Change a placement restriction | Preview, server execution, both builder roles and slot checks |
| Adjust a forest wave | Tuning, clock, victory and balance coverage |
| Plan a sibling Camp road using existing mechanics | Entry, save, return, terrain, simulation, presentation, AI and tests |

Record revision, task, files opened, tool output bytes, token count when available, follow-up reads, time and missed requirements. Separate discovery from verification and implementation. Use the same tokenizer when reporting tokens. Report bytes as bytes if unavailable. Keep raw logs local. For the next actual world, also count existing production files edited separately from new modules, configuration and tests.

Aim for 40–60% less investigation context on typical features and under 200 tokens for successful verification. Treat these as hypotheses. A wrong answer, missing failure or lost behavior invalidates a saving.

## Release and stopping rules

- Follow the checkout-specific workflow in AGENTS.md for every publication, including the full suite. Focused commands supplement it. Use [balance simulation](../balance-simulation.md) when applicable and [desktop checks](../development.md#browser-checks) for UI and multiplayer.
- Preserve the simulation order, public game facade, saved games, supported routes, network commands and desktop interactions. No tuning, feature retirement or new playable world is part of this work.
- Prefer the smallest extraction supported by actual callers. Require two examples before sharing behavior. If a split increases the number of unrelated files needed, revise or abandon that split.
- Revert a failing extraction independently. Do not repair a refactor by regenerating baselines or weakening assertions. When complete, keep active guidance in the development index and retire completed handoffs from the daily reading path.
