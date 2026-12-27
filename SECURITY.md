# Security Policy

## Supported versions

Ceralo ships fixes only on the latest release. Please make sure you are on the
most recent version before reporting.

| Version | Supported |
| ------- | --------- |
| 1.0.x   | ✅        |
| < 1.0   | ❌        |

## Reporting a vulnerability

Please report security issues **privately** — do not open a public issue.

Use GitHub's private reporting: go to the repository's **Security** tab and
choose **Report a vulnerability**. Include reproduction steps, affected version
and platform, and the impact you observed. We aim to acknowledge a report within
a few days and will coordinate a fix and disclosure with you.

## Scope and context

Ceralo is a local desktop app — no accounts, no servers, no telemetry. Some
properties worth knowing when assessing a report:

- File I/O is performed in the Rust backend behind a small set of Tauri
  commands. Writes are restricted to paths the user granted via a native dialog,
  and saved-signature ids are validated before any filesystem access.
- Reusable signatures are stored locally (owner-only on macOS/Linux); they never
  leave the device. See [KNOWN_ISSUES.md](KNOWN_ISSUES.md).
- macOS releases are signed and notarized. Windows installers are currently
  **unsigned**. This is a known gap, documented in
  [KNOWN_ISSUES.md](KNOWN_ISSUES.md), not a vulnerability.

Reports that depend only on bypassing the SmartScreen warning on unsigned Windows
builds are out of scope until Windows code-signing lands.
