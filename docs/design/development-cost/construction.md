# Share construction rules across two builders

Follow AGENTS.md and [the slot contract](../building-slots.md). Preserve distinct Foreman commands, selection, rush and relocation, Engineer painting, layouts, robots and undo, and existing camera behavior. Keep the simulation deterministic. Coordinate public/actions.js and sim.js edits with combat work.

1. Compare ordinary placement, queued orders, evaluateBlueprint and relocation in public/actions.js. Trace preview and execution through public/blueprint.js, builders.js, building-slots.js, act1.js, pathing.js and sim.js. First lock down accepted cells, rejection reasons, costs and reservation counts.
2. Share repeated cell checks for bounds, terrain, visibility and land restrictions. Reuse existing tower availability and accounting helpers. Preserve error priority. Keep execution authoritative and previews free of state changes. Extract only rules with two real consumers.
3. Preserve command differences. A waiting ghost can reserve a slot before funding. A batch must account for other cells and combined route blockage. Relocation must account for its source. Revalidate on execution without charging or reserving twice. Keep moving destinations connected and preserve g.next. Leave trade locks, cancellation and ownership intact.
4. Prove that a single terrain restriction reaches both previews and execution. Check a multi-cell path closure, duplicate cells, occupied sites, insufficient funds, cancellation after partial construction, a seat change and retry.

Run blueprint, journey-orders, traversal, act1, three-watches and roster tests. Follow AGENTS.md for simulation and full checks. In two desktop tabs use both styles together, verify shared gold, personal and team counters, seat dots and hover totals in Journey and Endless. Confirm undo never removes started towers. A shared placement change should need one rule and tests for both callers.
