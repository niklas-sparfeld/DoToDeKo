# In-game menu restructuring

Implementation handoff · Desktop · English and German · Proposed UI only

## First screen

Replace the list of up to twelve equally styled choices with two destinations and a small set of commands. Keep the existing visual language, button icons and keyboard focus treatment. Example for an active patrol, with English working copy:

```
                                              ×
  Story & Help                                ›
  Settings                                    ›

  ─────────────────────────────────────────────
  [ Ⅱ  Pause for everyone                     ]
  [ ↩  Return party to Camp                   ]
  [ ⇥  Leave / switch run                     ]

  [ ⟳  Restart run for everyone               ]
```

- Remove the visible Main menu heading and run summary entirely. Give the dialog a localized accessible name using the HUD Menu string. One top-right Close control replaces the footer. Preserve HUD Menu and defeat-screen entry points.
- Use flat, left-aligned rows with trailing chevrons for navigation. Use filled buttons with leading icons and verbs for commands, no chevrons. Emphasize Pause / Resume. Separate Restart with space and a warning treatment. Use text as well as color. Drop the repeated helper paragraphs from the first screen.
- Opening a menu never pauses play. Pause / Resume reflects live shared state. Leave / switch run immediately takes this player to the lobby, so keep it among commands. Return to Camp saves the party patrol and only appears for eligible Journey outings (Greatwood and Three Watches). Hide absent rows without gaps.
- Proposed safeguard for an active restart: inline “Restart this run for everyone?” with Cancel focused and an explicit Restart button. Escape cancels first. Send once on confirmation. Cancel if run or end state changes. Keep the existing ended-run retry label, contextual recovery hint and direct reset behavior. Preserve offline and ended guards and existing world selection.

## Story & Help

One compact chooser. Use Journal (including its existing Plans tab), How to play, Opening story and the unlocked Act I epilogue as destinations. Put **Replay guided tips** below a divider with a short explanation that it resets early hints. It changes state, so use a command button. Reuse the current readers, playback and coach. Preserve availability rules. Replay tips exits to play. Keep HUD journal and ? as direct shortcuts, with no intermediate chooser. Leave automatic story playback and lobby entry points alone.

## Settings

One dialog with persistent tabs. Open on Mouse & Camera so the missing controls are immediately discoverable. Keep tabs visible while the active panel scrolls. Allow a second row for longer German labels on desktop.

| Tab | Contents and behavior |
| --- | --- |
| Mouse & Camera | Cursor sensitivity, edge scroll speed, cursor release key. Keep live values, defaults and storage. |
| General | Language, mute, effects and ambience. Keep the lobby language selector, HUD mute and story sound controls in sync with their existing preferences. |
| Hero controls | Attack-move targeting and skill cast modes. Only show for eligible overhead heroes. |
| Keybindings | Existing role-aware editor, capture, conflict feedback and resets. Preserve overhead-only availability. |
| Player profile | Nickname and skin with explicit Save and Cancel. Reuse profile validation and skin notification. Cancel or leaving the tab discards unsaved edits. Keep mandatory first-use and lobby profile flows independent. |

**Mouse diagnosis.** In public/client.js, openSettings hides pointerSettings for the internal ranger role (Rifleman). The sliders still exist in public/index.html. public/input.js scales the confined overhead cursor, while public/camp-client.js look uses aimScale() × 0.003. Keep the mouse tab visible for Rifleman and let players edit overhead preferences with a clear “Applies to overhead play only” note. Do not imply these change first-person aim. A separate aim slider would be a new input feature outside this restructuring.

Limit immediate-save copy to preferences that actually auto-save. Changing language updates the open panel, accessible names and live command text without resetting tab, focus or edits. Recheck role eligibility on change and fall back to Mouse & Camera if necessary.

## Implementation order

1. Update public/index.html and public/styles/overlays.css. Remove #runInfo, its CSS and the write in public/hud.js together. Remove unused locale keys after checking references. Keep dynamic pause and retry rendering working when adding icons by targeting explicit text spans instead of firstChild. Preserve button IDs used by HUD state updates and shortcuts.
2. Wire Story & Help and commands in public/client.js. Track where a view opened. Escape or Back returns one level and restores launcher focus, direct HUD launches return to play. Preserve story skip and binding capture precedence. Close exits the menu stack. Keep one modal active, clear held inputs, release pointer lock and suppress gameplay shortcuts throughout transitions.
3. Move existing settings, bindings and optional profile UI into panels without duplicate IDs, listeners or nested forms. Audit dialog-open checks and close handlers. Use tablist, associated tabs and panels, arrow keys, Home/End and a single tab stop for the selected tab. Keep hidden panels out of focus order. Update public/locales/en.js and de.js together, including old help paths to tips and keybindings.
4. Keep simulation, networking, save format and preference keys unchanged. Update settings.test.mjs structural assertions for intentional moves and add regression coverage for role visibility, localized labels, cancel versus confirm, retry and back navigation.

## Acceptance checks

- Run settings, controls, lol-controls and i18n tests, then the full Node 24 suite per AGENTS.md.
- At 1280×720 and 1920×1080 in both languages verify no clipping, clear focus, keyboard-only navigation, correct scroll containment and no visible heading or summary. Check builder, hero and Rifleman, including changing roles, reopening after reload, slider effects, profile Save/Cancel and key capture without firing gameplay commands.
- Check locked/unlocked journal and epilogue, Plans, HUD shortcuts, tip reset, story exit and pointer recapture. Verify an ordinary run, both patrols, offline state and defeat/retry.
- Follow docs/development.md two-tab checks. Verify time advances while browsing, shared pause updates the other open menu, leaving affects only one player, and canceling restart sends nothing. Confirm restart and patrol return only in disposable runs.
