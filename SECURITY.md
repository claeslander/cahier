# Security

Cahier keeps people's private writing, so security problems get priority.

## Reporting

Report a vulnerability privately through GitHub:
<https://github.com/claeslander/debian-notes/security/advisories/new> (the repository's **Security**
tab, **Report a vulnerability**). Please don't open a public issue. Include what an attacker can do, how to reproduce it,
and the version you tested.

You get an answer within a week. Once a fix is released, the report is published with credit to you,
unless you prefer otherwise.

## In scope

- Getting around the plugin sandbox or a plugin's permissions.
- Reading locked notes without the password, or plaintext of locked notes left on disk.
- Code or content in a note, an import or a plugin that runs with the app's rights.
- The iCloud session or other credentials leaking.

## Supported versions

Only the newest release gets security fixes.
