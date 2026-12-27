# 6. Measure results and decide on optional tools

Implemented result: [06-evaluation-result.md](06-evaluation-result.md).

Use the [original exercises and measurement rules](README.md#comparable-measurements) and Batch 1 records. A decision to keep the repository-native workflow is a valid outcome.

## Steps

1. Check what actually shipped in Batches 1–5. Record the baseline and current revisions, agent and tokenizer versions, enabled tools and output limits. If records are missing, reconstruct comparable runs from ordinary development revisions in isolated worktrees. Exclude archived material.
2. Repeat each exercise with fresh context and the same stopping rule. Compare the original workflow with the current native workflow. Separate verification output, investigation context, repeated reads and elapsed time. Count failed or incomplete answers. For noisy results repeat at least three times and report medians and ranges. Avoid attributing model changes to repository changes.
3. Inspect remaining expensive operations. If repeated Git, search or log output is still material, trial RTK with explicit invocations in isolation. Verify current support for the actual host commands including the mise prefix. Keep global hooks, user configuration, deployment and the VM unchanged. If symbol discovery still dominates, compare a bounded dependency map or AST lookup on those same tasks. Trial one change at a time.
4. Compare optional tools to the improved native workflow. Include tool descriptions, setup, follow-up reads to recover omitted details and maintenance burden. Exercise a failing Node assertion, a large diff with a meaningful change near the end, duplicate symbols, no matches and nonzero exits. Confirm the full raw output remains accessible.
5. Recommend adoption only for repeatable additional savings on real tasks with equivalent correctness, diagnostics and no required installation for ordinary contributors. Reject tools that conceal errors or lose needed context. If there is no material remaining opportunity, document why the trial was skipped. Keep any future installation decision separate from this evaluation.

## Result and acceptance

Write a short dated result linked here. Use one row per task and variant.

| Task and revision | Variant | Files read | Investigation tokens or bytes | Verification tokens or bytes | Extra reads | Time | Correctness |
|---|---|---:|---:|---:|---:|---:|---|
| Fill from measurements | Original / native / optional | | | | | | |

Report the per-task change against the matching baseline, any regressions, missing measurements and a clear adopt, defer or decline decision for each candidate. Include only observed implementation edit counts. Do not equate smaller test logs with end-to-end session savings.

Update the development index with proven commands and current owners. Mark the [umbrella plan](README.md) with results, outstanding exceptions and completion status. Remove obsolete instructions and temporary artifacts. Retain a short way to rerun the comparison without loading all six plans.
