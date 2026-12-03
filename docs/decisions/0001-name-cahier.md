# 0001: The app is called Cahier

**Situation.** The app was "Notes for Debian" (`debian-notes`). In the Debian archive that reads as an
official Debian project, package names starting with `debian-` look like Debian's own tooling, and the
name makes no sense on Ubuntu or elsewhere.

**Decision.** The app is **Cahier** (French for exercise book, also used in Dutch): command and package
`cahier`, App ID `io.github.claeslander.Cahier`, data in `~/.local/share/cahier`.

**Consequences.** The locked-note format markers in `crypto.py` keep their old names: they are part of
stored data. Everything that only exists to move the one installation of the old name over is removed
before the first release (ROADMAP.md).
