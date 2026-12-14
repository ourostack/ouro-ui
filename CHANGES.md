# Changes in this release

- Fixed: [`ouro-check` and `ouro-testing` pass `--use-mock-keychain` and `--password-store=basic` on every Chromium launch](scripts/source-rules.test.mjs "verify:testExists(scripts/source-rules.test.mjs::every Chromium or Chrome launch in the repository and in ouro-check passes --use-mock-keychain and --password-store=basic)") so unattended macOS runs never trigger a Keychain dialog for `Chromium Safe Storage`.
- MessageList: preserve the longest gap across coalesced wheel events, reuse mounted message queries and window geometry between scroll frames, and batch viewport and slot ResizeObserver subscriptions without reobserving unchanged children.
