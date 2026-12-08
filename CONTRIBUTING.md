# Contributing to Cahier

Thank you for helping. Bug reports, ideas, translations, plugins and code are all welcome.

## Reporting a bug or asking for a feature

Open an issue with the matching template. For a bug, the steps to make it happen, what you expected,
what happened instead, and your distribution and version are what lets someone fix it. Security
problems go through [SECURITY.md](SECURITY.md), never a public issue.

## Writing a plugin

Most new features belong in a plugin, not in the app: see [docs/plugins](docs/plugins/README.md).

## Changing the code

Start with [docs/DEVELOPING.md](docs/DEVELOPING.md): running Cahier from the source tree, the checks, the
rules that always hold and how to do the usual jobs (a database change, a plugin API call, the look, a
release). [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains how the code fits together, and
[docs/ROADMAP.md](docs/ROADMAP.md) what is planned, a good place to find something to work on.

1. Set up once: `tools/setup-dev` and `git config core.hooksPath .githooks`.
2. Make the change on a branch, with tests: unit tests in `tests/`, page tests in `tests/page/` for
   anything in the interface.
3. `tools/check` must pass. Open a pull request; CI runs the same checks on Debian and Ubuntu.
4. A maintainer reviews every change before it is merged.

`main` is the only long-lived branch: it accepts a commit only once CI has passed on it, and never a force
push. A branch lives as long as its pull request and is deleted once merged.

Commit messages describe the change in plain sentences: what changed for the user, or for the code if
nothing visible changed.

## Your responsibility

You are responsible for what you submit, whatever tools you used: you have read it, you understand it,
you have tested it, and you can answer questions about it in review. Changes made without that care
are closed.

## Licence

Cahier is MIT-licensed. By contributing you agree that your contribution is released under the same
licence.
