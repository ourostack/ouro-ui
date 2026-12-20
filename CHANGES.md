# Changes in this release

- Fixed: [AX X-ray no longer reads a CLI `--state` command that exited nonzero or timed out as unchanged state](registry/ouro/ax/xray.test.mts "verify:testExists(registry/ouro/ax/xray.test.mts::a single failed read before a refusal, then recovery, skips only that observation)"); the refusal, preview, person-only, self-scope and whole-run checks skip with their own reason instead of passing, and X-ray 1.8.1 does not conform without that evidence (#6884).
