# 5. Separate controls, commands and presentation

Use [Batch 4](04-worlds.md) world queries and [Batch 2](02-tests.md) behavior tests. Follow the existing `public/blueprint-ui.js` extraction pattern. Publish each numbered slice separately so a regression can be isolated.

## Steps

1. **Input.** Trace one hero cast and one Foreman order from `createInput` to dispatch. Keep event registration, precedence, shared modifiers and cancellation in `input.js`. Extract role-specific targeting and orders, then pointer-lock and synthetic-event handling. Reuse existing bindings, groups, selection and Blueprint owners. Pass small explicit dependencies. Preserve free builder camera, Foreman selection and commands, Engineer area tools and hero targeting.
2. **Commands.** Keep `act` in `actions.js` as the public entry. Inventory aliases, defaults, seat checks, permissions, phase gates, sequencing and receipts. Move one family at a time, starting with Camp and world commands. Continue with construction, Blueprint, hero and inventory where ownership is clear. Handlers should read their own payload fields. Preserve exact success and error behavior, including the distinction between an unhandled command and successful undefined return.
3. **HUD.** Extract resource and slot rendering, then hero equipment, construction panels and world status as independent changes. Leave update order and shared visibility in `createHud`. Preserve the [building slot contract](../design/building-slots.md), seat dots, hover details and both gold-panel counters in every building world.
4. **Client.** Keep app creation, networking and orchestration in `client.js`. Move settings and binding rendering, camera persistence and run or deployment transitions to focused owners where useful. Check listener teardown, preview invalidation, reconnect and remembered seats.
5. **German text.** Group `public/locales/de.js` by existing key families such as world content, commands and notices. Retain the central export and i18n API. Check duplicate keys before combining dictionaries. Compare sorted keys and deep values before and after, including plurals, placeholders and fallbacks. Preserve authored copy and stable content IDs.

## Acceptance

- For each slice run the relevant input, bindings, camera, cursor, selection, hero, Blueprint, construction, inventory, roster, i18n, server and network tests from the live index. Pair valid commands with rejected ones and compare resulting state, queue and receipt.
- Check desktop pointer lock, right-click targeting, Shift queues, hotkey conflicts, cancellation and Engineer undo limits. Verify return from menus and reconnect do not duplicate events.
- Follow the [two-tab checks](../development.md#browser-checks). Inspect personal and team counters beside gold in Journey and Endless, including a party handoff. Preserve roster coverage. Check German text and visual layout in affected panels.
- Repeat hero shortcut, placement and German hint exercises. Keep an extraction only if the feature can be understood locally without reconstructing a broad dependency object. Update index rows for [Batch 6](06-evaluation.md).
