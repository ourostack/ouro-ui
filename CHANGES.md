# Changes in this release

- Ouro AX CLI and MCP help explain `why` as an audit reason, not a request for permission.
- Ouro AX gates that stop the agent (a switch, a person-only word, a self scope) take a `source` link to who asked for them; `help --json` carries it, and the X-ray's new must claim `cli.gate-source` ([claim set 1.13.0](registry/ouro/ax/ax-claims.ts "verify:fileLine(registry/ouro/ax/ax-claims.ts, /CLAIM_SET_VERSION = .1\.13\.0./)"), with `tools.approval-source`) fails a gate without one.
