# Batch 6 result — measure results and optional tools

Date: 2026-12-27. Original baseline: `4538f46` (before the plan; production
same as the Batch 1 base). Current native baseline: `d04b7d1`, after Batches
1–5. Batches 4 and 5 landed concurrently during this evaluation; their final
guides and tests are included in `d04b7d1`. No production behavior, tuning,
saves, routes, network commands or dependencies changed in Batch 6.

## Procedure

- Each task ran in a fresh archived OpenCode session in an isolated detached
  worktree: model `deepseek/deepseek-flash` (provider `deepseek`), Node
  `v24.24.0`, default tools and the same 400-word read-only prompt and stopping
  rule. Baseline sessions started without `tools/`; current sessions had the
  repository tools and documentation. Three trials per task and revision
  (36 sessions), all exited 0 and left their worktrees clean.
- `Investigation` is median tool-result text bytes over three trials, with
  range, plus total provider session tokens (`input + output + reasoning +
  cache read/write`). No local `o200k_base` tokenizer was installed, so tool
  output is reported in bytes as required; provider tokens use the same model
  contract for both revisions.
- `Verification` is one focused run of the same test files on each revision:
  raw `node --test --test-reporter=spec` on the baseline and
  `node tools/check.mjs` on current. Bytes include stdout and the current
  selection note on stderr.
- `Files read` counts distinct project files named in tool inputs; repo-wide
  grep searches are not counted as opened files. `Extra reads` counts repeated
  file references (mentions beyond the first). `Time` is median wall-clock
  session time. Correctness was checked against each checkout; all 36 answers
  named the owning symbols, edit sites, invariants and focused checks.

## Measurements

| Task and revision | Variant | Files read | Investigation tokens or bytes | Verification tokens or bytes | Extra reads | Time | Correctness |
|---|---|---:|---:|---:|---:|---:|---|
| 1 Tower cost, `4538f46` | Original | 15 [11–27] | 130.1 KB / 328k tok [117.8–311.3 KB; 272–1,311k] | 9.4 KB (1.0 s) | 17 [3–39] | 25.9 s [22.2–55.8] | Correct 3/3 |
| 1 Tower cost, `d04b7d1` | Native | 37 [15–42] | 258.4 KB / 722k tok [97.1–282.7 KB; 226–809k] | 358 B (1.0 s) | 44 [4–51] | 48.0 s [25.0–49.3] | Correct 3/3 |
| 2 German hint, `4538f46` | Original | 1 [0–9] | 95.2 KB / 217k tok [87.1–95.8 KB; 167–274k] | 3.5 KB (0.4 s) | 0 [0–5] | 22.1 s [18.1–24.0] | Correct 3/3 |
| 2 German hint, `d04b7d1` | Native | 11 [9–11] | 93.8 KB / 182k tok [82.3–115.7 KB; 158–248k] | 250 B (0.4 s) | 6 [1–6] | 20.1 s [17.3–23.6] | Correct 3/3 |
| 3 Hero shortcut, `4538f46` | Original | 7 [0–17] | 218.8 KB / 980k tok [115.1–227.3 KB; 268–1,074k] | 2.8 KB (0.2 s) | 5 [0–45] | 54.0 s [28.3–58.8] | Correct 3/3 |
| 3 Hero shortcut, `d04b7d1` | Native | 23 [3–26] | 205.8 KB / 736k tok [105.5–212.5 KB; 556–928k] | 304 B (0.2 s) | 23 [1–27] | 47.0 s [36.9–62.8] | Correct 3/3 |
| 4 Placement rule, `4538f46` | Original | 0 [0–6] | 56.7 KB / 131k tok [47.2–89.0 KB; 108–166k] | 5.5 KB (0.5 s) | 0 [0–1] | 17.3 s [14.2–19.0] | Correct 3/3 |
| 4 Placement rule, `d04b7d1` | Native | 8 [6–31] | 89.0 KB / 159k tok [82.6–142.7 KB; 107–393k] | 324 B (0.4 s) | 6 [0–23] | 23.0 s [15.4–29.8] | Correct 3/3 |
| 5 Forest wave, `4538f46` | Original | 0 [0–13] | 218.7 KB / 486k tok [143.8–218.9 KB; 339–719k] | 4.1 KB (78.9 s) | 0 [0–15] | 34.3 s [22.3–38.9] | Correct 3/3 |
| 5 Forest wave, `d04b7d1` | Native | 23 [15–23] | 275.7 KB / 699k tok [172.1–276.9 KB; 599–827k] | 301 B (76.3 s) | 28 [14–35] | 41.0 s [40.0–43.4] | Correct 3/3 |
| 6 Sibling Camp road, `4538f46` | Original | 69 [48–78] | 422.2 KB / 1,862k tok [411.7–546.9 KB; 1,703–2,038k] | 3.5 KB (1.6 s) | 64 [52–106] | 75.2 s [61.0–77.1] | Correct 3/3 |
| 6 Sibling Camp road, `d04b7d1` | Native | 44 [42–53] | 202.6 KB / 503k tok [182.2–203.5 KB; 411–717k] | 308 B (1.7 s) | 32 [16–62] | 41.9 s [37.5–52.0] | Correct 3/3 |

Totals of task medians: investigation bytes **1,141.7 KB → 1,125.3 KB**
(−1.4%; means −13.3%), provider tokens **4,003.6k → 3,001.6k** (−25.0%;
means −27.8%), and time **228.8 s → 220.8 s** (−3.5%; means −2.2%).
Focused verification output fell **28,882 B → 1,845 B** (−93.6%), with every
focused run passing. Baseline Task 1 trial 1 omitted two secondary hard-coded
test fixtures but still met the required evidence; no answer failed or missed a
required heading. Task 6 improved most strongly (−52% bytes, −73% tokens, −44%
time), aided by `docs/add-world.md` and the lifecycle owners. Tasks 5, 4 and 1
regressed on median investigation bytes and time; their ranges overlap and the
final tree is larger and more split than the baseline. Tasks 2 and 3 improved
modestly. The 40–60% investigation target was not reached across typical tasks;
the large verification savings are separate from end-to-end session savings.
Missing measurements: local `o200k_base` token counts, long-run host timing
outside this VM, and observed edit counts for an implemented sibling road (the
exercise was planning only).

## Optional tools

**RTK 1.4.0** was trialled as an isolated downloaded binary in
`/tmp/opencode/rtk-trial` with a temporary `HOME`; no `rtk init`, hook, user
configuration, deployment or VM change was made.

| Check | Raw | RTK | Observation |
|---|---:|---:|---|
| `git status` / `git log -8` | 96 B / 444 B | 127 B / 742 B | Larger |
| `git diff --stat` | 2,986 B | 2,986 B | No change |
| Large `public/state.js` diff | 82,463 B | 19,088 B | −77%, but hides the final `return freshBase(...)` addition behind a truncation note; needs `--no-compact` |
| `rg constructionCellError public` | 642 B | 620 B | −3% |
| `rg noSuchSymbolName public` | 0 B, exit 1 | 0 B, exit 1 | Exit preserved |
| Failing Node assertion | 848 B, exit 1 | `test`: 160 B; `err`: 698 B | `rtk test` omits the test name and needs `rtk recall` for the full 848 B log; exit 1 preserved |
| `rtk read` JS files / `rtk json --keys-only` | 23.7 KB / 16.4 KB | same / 1.8 KB | JS read unchanged; keys-only drops values |
| `rtk run` with stub `mise` prefix | — | argv and exit 7 forwarded | No filtering; RTK has no mise subcommand, and actual `rtk run mise ...` exits 127 here because mise is absent from the VM |

Decision: **decline RTK.** It needs an installation for ordinary contributors,
provides no mise-aware filtering for the host command shape, gives no repeatable
gain on status/log/rg/read, and hides a meaningful diff line and failing test
name behind recall/follow-up commands. The repository-native `tools/check.mjs`
and `tools/context.mjs` already keep failures and logs accessible.

**Bounded dependency map or AST lookup.** No trial was warranted: in the final
sessions, context-tool calls were 18 of 1,224 tool calls (1.5%) in 6 of 18
sessions and 51.5 KB of 3.08 MB tool-result bytes (1.7%). File reads and
targeted searches dominate. Decision: **decline for now**; keep the native,
zero-install `tools/context.mjs` and revisit only if symbol discovery becomes
material.

## Rerunning

The raw comparison is intentionally short:

1. Create detached worktrees at `4538f46` and the current revision.
2. In each worktree run fresh read-only sessions with the six task prompts:
   Watchtower cost 10→12; change German `content.progression.ravine.hint`;
   change hero `cast0` from `Q` to `Z`; allow building on unexplored Greatwood
   ground; change Greatwood `first-banner` interval 48→40; plan a sibling Camp
   road. Sum tool-result text bytes and `session_v2` token columns; use three
   trials and medians/ranges.
3. Verify the same focused files with raw
   `node --test --test-reporter=spec ...` on the baseline and
   `node tools/check.mjs ...` on current. The six focused suites are recorded
   above. Keep raw logs local; remove the temporary worktrees afterwards.
