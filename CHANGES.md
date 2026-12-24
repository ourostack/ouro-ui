# Changes in this release

- Fixed: Ouro check no longer reports `squircle-paint` for a box whose neighbour's text only changed its smoothing on Linux or Windows: [its Chromium smooths text in grey alone](scripts/check/check-command.test.mts "verify:testExists(scripts/check/check-command.test.mts::Ouro check's command > passes --use-mock-keychain, --password-store=basic and --disable-lcd-text to Chromium via both the CLI and programmatic check(), and leaves WebKit without Chromium flags)").
