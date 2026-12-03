# 0002: The page loads from its own scheme; the bridge needs a token

**Situation.** The page was a `file://` page with universal file access, and every public method of the
Python `Api` was callable from it. Any script that got into the page (through an import, a paste or a
plugin) could read any file and call every method.

**Decision.** The page loads from `cahier://app/`, with file access off and a Content-Security-Policy
(no inline or remote scripts). Attachments are served by the app's own schemes. The bridge only accepts
messages carrying a token injected into the top frame, because WebKit offers the message handler to every
frame, plugin frames included.

**Consequences.** Anything the page loads must come through `scheme.py`. Notes refer to stored files by
name (`notes-file://attachment/<name>`), never by path.
