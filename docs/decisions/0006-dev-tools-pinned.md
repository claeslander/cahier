# 0006: Development tools are pinned, outside the distribution

**Situation.** The app itself must depend only on distribution packages. Debian's ESLint (version 6)
can't parse the JavaScript the page uses, and Ruff and Hypothesis aren't in every supported release.

**Decision.** Development tools are pinned in `tools/dev` and installed by `tools/setup-dev` into `.venv`
and `tools/dev/node_modules`. The app never needs them. Dependabot and deliberate updates move the pins.

**Consequences.** `tools/check` fails with a clear message when a tool is missing, rather than skipping
the step. CI installs the same pinned versions.
