# Reducing the cost of changing Bramblewatch

Status — Batches 1–6 implemented ([tools result](01-tools-result.md), [tests result](02-tests-result.md), [lifecycle result](03-lifecycle-result.md), [world integration result](04-worlds-result.md), [features result](05-features-result.md), [evaluation result](06-evaluation-result.md)). Keep every reachable feature. The goal is for an agent to find, edit and verify one feature or world without loading unrelated implementation details.

## Batch results

All batches are complete. Each plan retains its design notes; its result records
commits, checks, before/after evidence and remaining exceptions. The short
comparison procedure is in
[06-evaluation-result.md](06-evaluation-result.md#rerunning).

| Order | Plan | Outcome |
|---|---|---|
| 1 | [Compact verification and navigation](01-tools.md) ([result](01-tools-result.md)) | Reproducible measurements, small successful logs and targeted reads |
| 2 | [Tests and fixtures](02-tests.md) ([result](02-tests-result.md)) | Independently runnable behavior tests, including forest lifecycle coverage |
| 3 | [World state and persistence](03-lifecycle.md) ([result](03-lifecycle-result.md)) | Explicit ownership of checkpoints, restoration and branch transitions |
| 4 | [World integration](04-worlds.md) ([result](04-worlds-result.md)) | One path to find world rules, tick order and presentation |
| 5 | [Controls, commands and presentation](05-features.md) ([result](05-features-result.md)) | Feature edits can stay within the relevant role or command family |
| 6 | [Measure again and evaluate optional tools](06-evaluation.md) ([result](06-evaluation-result.md)) | Evidence for adopting or declining additional tooling |

## Comparable measurements

The review at `4538f46` counted approximately 27,189 tokens for all of `state.js` and 861 for a function outline. One successful 768-test run emitted 16,117 tokens with spec and 78 with dot, using o200k_base. These illustrate potential savings. They do not measure actual agent sessions.

The comparison used these read-only exercises (baseline and final measurements
are in the [evaluation result](06-evaluation-result.md)). Start each in a fresh
context with the same instructions, model, tools and output limits. Allow
targeted searches on both revisions. Stop once the agent names the owning
symbols, edit sites, invariants and focused checks. Verify those answers against
the checkout.

| Task | Required evidence |
|---|---|
| Change one tower cost | Catalog field, validation, affected balance checks |
| Change a German world hint | Displayed key, fallback and coverage |
| Adjust a hero cast shortcut | Binding, input precedence, command and control tests |
| Change a placement restriction | Preview, server execution, both builder roles and slot checks |
| Adjust a forest wave | Tuning, clock, victory and balance coverage |
| Plan a sibling Camp road using existing mechanics | Entry, save, return, terrain, simulation, presentation, AI and tests |

Record revision, task, files opened, tool output bytes, token count when
available, follow-up reads, time and missed requirements. Separate discovery
from verification and implementation. Use the same tokenizer when reporting
tokens. Report bytes as bytes if unavailable. Keep raw logs local. For a new
world, also count existing production files edited separately from new modules,
configuration and tests. A wrong answer, missing failure or lost behavior
invalidates a saving.

## Standing constraints

- Follow the checkout-specific workflow in AGENTS.md for every publication, including the full suite. Focused commands supplement it. Use [balance simulation](../balance-simulation.md) when applicable and [desktop checks](../development.md#browser-checks) for UI and multiplayer.
- Preserve the simulation order, public game facade, saved games, supported routes, network commands and desktop interactions. No tuning, feature retirement or new playable world is part of this work.
- Prefer the smallest extraction supported by actual callers. Require two examples before sharing behavior. If a split increases the number of unrelated files needed, revise or abandon that split.
- Revert a failing extraction independently. Do not repair a refactor by regenerating baselines or weakening assertions. When complete, keep active guidance in the development index and retire completed handoffs from the daily reading path.
