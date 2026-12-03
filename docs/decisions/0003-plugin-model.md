# 0003: Sandboxed web plugins, trusted native plugins

**Situation.** The app should stay small, with everything else as plugins that anyone can write and a
marketplace makes easy to install. A notes app holds people's most private writing.

**Decision.** Two kinds of plugin, one manifest. **Web plugins** (JavaScript) run in a sandboxed frame
with an opaque origin and no network, and reach the app only through a message API that checks declared
permissions. **Native plugins** (Python) run in the app with full access, are labelled as such, and run
only from distribution packages, developer folders, or after the user trusts that exact version.
What a plugin adds is declared in `plugin.json`, so it appears without running code; code starts on first
use.

**Consequences.** The plugin API, not the app's internals, is the contract: new capabilities are new API
calls with permissions. Notes never depend on a plugin: blocks keep a readable fallback. libpeas was not
used: most plugins are web plugins, which it doesn't cover.
