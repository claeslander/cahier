# Contributing to Cahier

Thank you for helping. Bug reports, ideas, translations, plugins and code are all welcome.

## Reporting a bug or asking for a feature

Open an issue with the matching template. For a bug, the steps to make it happen, what you expected,
what happened instead, and your distribution and version are what lets someone fix it. Security
problems go through [SECURITY.md](SECURITY.md), never a public issue.

## Writing a plugin

Most new features belong in a plugin, not in the app: see [docs/plugins](docs/plugins/README.md).

## Changing the code

1. Set up once: `tools/setup-dev` and `git config core.hooksPath .githooks`.
2. Make the change on a branch, with tests: unit tests in `tests/`, page tests in `tests/page/` for
   anything in the interface. [AGENTS.md](AGENTS.md) has the rules and procedures (database changes,
   plugin API calls, the look).
3. `tools/check` must pass. Open a pull request; CI runs the same checks on Debian and Ubuntu.
4. A maintainer reviews every change before it is merged.

Commit messages describe the change in plain sentences: what changed for the user, or for the code if
nothing visible changed.

## Tools and AI assistants

You may use any tools, AI assistants included. You are responsible for what you submit: you have read
it, you understand it, you have tested it, and you can answer questions about it in review. Changes
that look generated without that care are closed. This follows the Debian project's 2026 resolution on
the use of generative AI: contributors stay accountable for their contributions.

## Licence

Cahier is MIT-licensed. By contributing you agree that your contribution is released under the same
licence.
