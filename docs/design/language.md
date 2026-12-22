# English and German text in Bramblewatch

Implementation plan · implemented · desktop

Let two friends share a run while each reads the game in their own language.
Offer **English** and **Deutsch**. Translate visible game text and accessible
labels, including story captions. Keep sound, narration, timing, input bindings
and game rules unchanged. Leave player names, custom run names and typed chat
exactly as entered.

## Player experience

1. Before the profile, lobby or automatic return to a run, show a small modal
   headed **Language / Sprache** with two buttons, **English** and **Deutsch**.
   Use native language names throughout, with matching HTML lang attributes.
   A browser language match may focus a button. Only a click or keyboard
   activation chooses it. Keep focus inside and prevent Escape from silently
   choosing a language. Hide the underlying UI until ready.
2. Save `en` or `de` under a separate `bramblewatch.language` localStorage key.
   This preference belongs to the browser profile. Existing players without
   the key choose once too. Missing or invalid values prompt again. If storage
   is blocked, honor the choice in memory for this page and allow play.
3. Put **Language / Sprache** first in Settings for every role. Open Settings
   directly from the lobby’s Settings button to change language before joining.
   Apply immediately, retaining focus, current dialog, unsent input, seat,
   selection and camera. Keep the current language in other open tabs until
   reload. A change must never trigger a reconnect or a shared pause.

## Implementation order

### 1. Establish the vocabulary and inventory

Walk a fresh start, a resumed Journey and an Endless run. Track strings by
owning view, including tooltips, placeholders, ARIA labels, SVG map names,
canvas overlays, CSS-generated text, empty states and failures. Separate
authored text from identifiers used for actions, comparisons or persistence.
Flag English strings serving both purposes before replacing any.

Agree on a short glossary with German players. Start with informal **du**,
**Einstellungen** for Settings, **Welle** for Wave and **Turm** for Tower.
Keep Bramblewatch and character names consistent. Decide place names once for
the intro map, objectives and journal. Review compact button wording in context.

### 2. Build one complete path through startup and Settings

- Add a small browser module and two bundled dictionaries under `public/`.
  Use stable semantic keys such as `settings.title`. Resolve missing German
  entries to English and report the key in development. Keep English defaults
  for static markup and authored catalog fields where already present.
- Use named substitutions and whole sentences. For example, render
  `{count} tower` / `{count} towers` and `{count} Turm` / `{count} Türme`
  with Intl.PluralRules. Use Intl.NumberFormat for displayed quantities
  such as 1.5 / 1,5. Keep wire values and key codes stable. Insert plain text
  safely and preserve nested icons, shortcuts and event listeners.
- In `public/client.js`, gate the existing boot sequence on language readiness.
  Continue once through profile setup if needed, then `net.resume()` with
  lobby fallback. Account for the render loop starting before boot. Block
  gameplay shortcuts and pointer capture while choosing. Set document language
  and title before revealing the UI.
- Mark static text nodes and attributes in `public/index.html`. On change,
  refresh them and invalidate cached dynamic labels even when game state is
  unchanged. Prove this with the profile, lobby and Settings round trip before
  migrating the rest. Keep the chooser out of releases until coverage passes.

### 3. Translate gameplay and authored content

Work view by view, delivering both languages together. Cover menus, bindings,
deployment and roster first, then HUD, build and upgrade previews, hints,
objectives, pings, results and reconnect states. Exercise Builder, hero and
Rifleman views. Keep actual shortcut labels supplied by the binding system.

For towers, loadouts, worlds and journal entries in `config/`, look up German
display fields by stable content ID and field at render time. Add explicit IDs
where needed. Avoid array positions and English prose as keys. Preserve the
canonical catalog and save identifiers. Include intro and ending captions
and `public/intro.js` map labels in the same review. Fit captions within the
existing scene time. Leave the narration pipeline alone.

### 4. Handle shared messages at the receiving client

Trace server rejections, game events and generated chat callouts separately
from typed chat. For example, `public/net.js` currently passes rejection text
to both a toast and an action report. Preserve the report and add a stable
error code for display. Send IDs and parameters for generated events so each
client can format the same event locally. Retain legacy English text as a
fallback for older clients and saved history. Never guess message types from
player prose. Keep locale out of simulation, snapshots and shared run state.

## Release checks

- Add Node tests for matching key sets, placeholder names, plural forms at
  0/1/2, catalog coverage, fallback behavior and preference read/write failures.
  Require both translations for new labels. Run the full Node 24 suite.
- Check fresh and existing profiles, invalid storage, keyboard-only selection,
  reload, remembered seats and reconnect. Verify the prompt appears only when
  needed and resume runs once. Switch twice while playing and check for stale
  labels, lost focus, reset controls or repeated story playback.
- Review both languages at 1280×720 and 1920×1080 with a German speaker.
  Check umlauts and ß, wrapping, clipped tooltips, HUD counters, map labels,
  captions and accessible names. Shorten copy before shrinking type.
- Run the [two-tab checks](../development.md#browser-checks) with independent
  browser profiles, one per language. Verify identical gold, tower actions
  and outcomes, localized callouts and errors, and unchanged typed chat.
  Replay a pre-translation save and confirm old messages remain readable.
