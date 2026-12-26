# Ship German only

Start after story removal so the remaining unlock prompts and Help are settled. Follow AGENTS.md and the desktop checks in docs/development.md. Keep code, comments and developer docs in English. Preserve gameplay, player text, names, stable IDs, actions and saved data.

1. Trace public/i18n.js, language-ui.js, locales/de.js and en.js, messages.js, index.html and client.js. Inventory English fallback hits before deleting the fallback. Check catalog names, placeholders, HTML attributes, errors, notices and accessible labels.
2. Use German from first paint. Remove the chooser, switching and refresh hooks, locale storage and English bundle. Ignore old preferences without clearing identity, bindings or remembered seats. Keep nickname and room entry usable with blocked storage.
3. Put simple labels beside their UI. Keep shared German formatting for repeated text, dynamic messages and numbers. Preserve identifiers used for message dispatch, bot decisions and historical notices. Translate at the display boundary where strings double as protocol values. Leave chat untouched.
4. Replace bilingual parity and chooser assertions in i18n, settings, notices and server tests with coverage for German rendering, substitutions, catalog coverage and old preferences. Update development and design indexes to retire obsolete language instructions.

Run catalog validation, focused tests and the full suite per AGENTS.md. In two desktop tabs verify first visit, reconnect with an old English preference, errors, deployment, discovery, Help, compact HUD counters, overview labels and a shared notice. Check for clipping, missing keys and stale asset requests. A new static button should require one German label and no translation registration.
