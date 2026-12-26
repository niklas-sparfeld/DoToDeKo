# Reduce development cost

Give an implementer **one linked plan** and the repository instructions. Each plan defines its own scope and checks. The numbers are the recommended landing order. The dependency column identifies work that should actually wait.

| Order | Plan | Start when | What gets cheaper |
| --- | --- | --- | --- |
| 1 | [Remove story](../remove-story.md) | Already assigned | World changes need no narrative work. |
| 2 | [Ship German only](german.md) | Story changes land | A UI change needs one language. |
| 3 | [Trim developer documentation](docs.md) | German UI lands | A routine change needs fewer files read and edited. |
| 4 | [Keep one save migration](saves.md) | Can start independently | A breaking change handles one predecessor. |
| 5 | [Share construction rules](construction.md) | Can start independently | A new placement rule applies to both builders. |
| 6 | [Reuse Journey in Endless](endless.md) | Save and construction changes land | A playable world needs one implementation. |
| 7 | [Share friendly-fire calculations](friendly-fire.md) | Coordinate edits to actions and simulation with construction | A damage change needs one calculation. |
| 8 | [Isolate controls and HUD](controls.md) | Next relevant feature after German UI lands | A role change stays local. |

Keep both builders, first-person Rifleman, cursor confinement and edge scrolling, friendly fire, exploration, items, multiplayer, the continuous world and Endless playtesting. Keep difficulty and balance unchanged. No general engine rewrite.

Land and verify each change separately. When a handoff retires, replace its row link with the outcome or remove the row, including when retiring the separately owned story plan. Keep pending plans reachable. Once finished, remove this index and its parent link.

Judge progress by tracing a concrete edit before and after each change. Report which files or decisions the next agent can skip and any exceptions that remain. Use the implementation summary for this evidence. No recurring report or token estimate is needed.
