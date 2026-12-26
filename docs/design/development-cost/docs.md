# Minimize developer reading and upkeep

After story removal and German conversion, follow AGENTS.md. Limit this task to documentation and contributor instructions. Keep developer prose in English. Preserve publishing, desktop scope, simulation invariants and required checks.

1. Trace three tasks from AGENTS.md through docs/development.md to source and tests. Use a tower cost edit, a world objective and a HUD fix. Identify duplicate reading or writing required for each.
2. Keep the root README focused on setup, running and orientation. Keep AGENTS.md focused on workflow and constraints. Use docs/development.md as the task index. Link to the owning config, operations and balance guides for details. Keep docs/contributing.md only for unique guidance.
3. Remove copied tuning tables, exhaustive controls, obsolete requirements and completed handoffs whose useful content already lives elsewhere. Before removing a file, check inbound links and preserve unique constraints in their owner. Keep research, future ideas, pending plans, credits, recovery references, balance evidence used for comparisons and the building slot contract discoverable. Respect the story archive access rule.
4. Require doc edits when a command, ownership pointer or durable constraint changes. Let tests and configuration describe ordinary behavior. Do not add a per-change reporting template.

Verify changed relative links and anchors, search for references to retired paths, and repeat the three task traces. A numeric tuning change should require no prose edits. Report the shorter paths in the handback. Run the full suite and publish per AGENTS.md.
