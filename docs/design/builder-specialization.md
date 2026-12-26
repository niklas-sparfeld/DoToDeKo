# Foreman and Engineer

Design record for the two builder styles. The Foreman selects towers and gives
orders: focus fire, rush construction and tower relocation. The Engineer equips
tools and applies them to the map: painting, layouts, robot dispatch, ghost
removal, upgrade and sale planners, and read-only tower inspection. Both keep
every ordinary plan, upgrade, repair, cost, slot rule and sale rule; neither
receives a passive bonus, and a solo player can finish the same lands with
either choice. Both deployed builders walk toward sites within their personal
build range.

Current commands, limits and costs live in the game code, German in-game help
and tests (`builder-input`, `blueprint`, `foreman`, `engineer`, `groups`,
`selection`, `towerInfo`, `journey-orders`, `journey-checkpoints`, `server`).
The [building-slots contract](building-slots.md) owns shared reservations and
the gold panel. Foreman and Engineer previews use the same placement,
validation and accounting path as ordinary builders.

## Deferred work

Keep today's in-run clipboard and history. Named, persistent blueprints across
runs remain deferred until both playstyles work well in actual waves; if
revisited, validate saved patterns against current unlocks, terrain, budgets and
available slots on every use. Automatic upgrade queues that wait for gold and
funding priorities for pending sites are deferred until there is evidence that
manual priorities are insufficient. Revisit the Foreman's rally horn only after
testing the three orders together; avoid adding another damage bonus while
measuring focus fire.
