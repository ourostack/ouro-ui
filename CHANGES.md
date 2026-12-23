# Changes in this release

- Fix: a layout finding `ouro-check.json` lists as known fails once it is [worse than recorded at the same width](scripts/check/check-rules.test.mts "verify:testExists(scripts/check/check-rules.test.mts::Ouro check's known findings > fails a known finding that gets worse at a width it was recorded at, and passes it unchanged, better or at a new width)"); entries recorded before this still pass.
