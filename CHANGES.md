# Changes in this release

- New: [AX X-ray can check how write tools handle a missing argument on a file-backed stdio MCP server](registry/ouro/ax/xray.test.mts "verify:testExists(registry/ouro/ax/xray.test.mts::a guarded file-backed MCP exercises the write tool only when the guard confirms the same fixture)"). Use `--mock-file NAME` with `--env`, an isolated `--home` and a `--guard` that verifies the synthetic database and prints its real path.
