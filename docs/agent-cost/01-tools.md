# 1. Compact verification and navigation

Implemented result: [01-tools-result.md](01-tools-result.md).

Start from the [umbrella measurements](README.md#comparable-measurements). Capture the baseline before changing instructions or command output. Keep Node 24, zero installation and the current host and VM split.

## Steps

1. Inspect the test loop in `docs/development.md`, `AGENTS.md` and both validation calls in `infra/bramble-deploy`. Compare spec and dot from the same run using separate reporter destinations in a temporary directory. Capture a deliberate fixture failure outside the normal suite.
2. Adopt the smallest quiet path that retains useful failures. Prefer the native dot reporter. If needed, add `tools/check.mjs` to print totals, elapsed time and bounded failure details with a local full-log path. Preserve the child exit status, signals and stderr. Never use a successful pipeline tail as the test result. Keep raw Node invocation available. Align instructions and both VM checks without changing deploy sequencing or invoking deployment for a test.
3. Add a read-only `tools/context.mjs`. Start with `outline <file>`, `symbol <name> [file]` and `refs <name>`. Show file and line ranges, including nested functions and exported constants. Report duplicate matches and uncertain boundaries. Fall back to numbered context instead of silently cutting a function. No full JS parser project.
4. Add `world <id>`, `feature <name>` and `tests <path>` lookups from the existing development index and live source references. First improve the index with forest, hero, Foreman, Engineer and pointer-lock rows. Reuse those rows for focused checks. Add import summaries and `impact` for changed paths only if they improve a measured task. Label inferred relationships.
5. Support focused file, feature, world and changed-file runs where mappings are reliable. Print selected tests and explain unknown paths. Never mark an empty selection as passing. Keep the full suite as the release check. Summarize catalog and balance results only where verbose output occurs, retaining diagnostics and regression status.
6. Limit searches to project sources, tests, configuration and relevant docs. Skip vendor, generated reports, secrets and runtime data. Make truncation explicit with a way to narrow or expand. Document a few examples in the development index. Keep AGENTS.md to a pointer and essential commands.

## Acceptance

- Exercise success, a failing assertion, invalid arguments, no matching tests and a child process error. The quiet path returns the correct outcome and exposes enough information to rerun a failure. Compare full test totals with direct Node.
- Test lookup of `enterGreatwood`, nested `beginHeroCast`, both forest test families and an unknown name. Verify results against source, including a moved symbol and multiline declaration. Test output limits and ambiguous names.
- Check any shell edits with `bash -n` and isolated stubs. Preserve both pre- and post-rebase checks. Record successful output size and repeat the placement and world exercises.
- Hand off the measurement procedure, command examples and known lookup limitations to [Batch 2](02-tests.md).
