# The Ouro AX X-ray

`ax-xray` checks an interface an agent uses against the Ouro AX claims ([the claims](ax-standard.md)). It calls the interface the way an agent would, a CLI by running it, an HTTP API by requesting it, an MCP server or a harness's in-turn tools over stdio, and never imports its code, so it checks an interface whether or not the kit built it.[^outside] It reports which claims hold on which command, route and tool, and the fix where one does not.

```sh
npx shadcn@latest add ourostack/ouro-ui/ax-xray#v1.3.1505
node scripts/ouro/ax/xray.ts --cli "node bin/tool.mjs" --home .xray-home --mock "http://127.0.0.1:5999/api/state mock=true"
```

## What it checks

- **A CLI** (`--cli "<command>"`): it reads `help --json` for the commands and who sees each, then calls every command's `--help`, every read with `--json`, an unknown command and flag, a misspelt flag, the ambiguous verbs, the wait command on a reference a read gave, and each command other people see with a made-up target and with `--dry-run` on a real one.[^cli] It also runs the overview into a pipe that is already closed, runs each read that lists refs again as text, and checks every call for the voice lines `help --json` lists: none may reach a pipe or `--json`.[^v13]
- **An HTTP API** (`--http <url> --routes <manifest.json>`): it requests the base path's index, an unknown route and every read route, and sends the refused probes the manifest names.[^http] The manifest is `{ "base": "/api", "routes": ["GET /api/x", ...], "state": ["GET /api/log"], "others": [{ "route": "POST /api/send", "why": "why", "body": { "to": "{ref}" } }] }`.
- **An MCP server** (`--mcp "<command>"`): it initializes, lists the tools, calls a tool that has required arguments with none, and calls a tool that does not exist.[^mcp]
- **In-turn tools** (`--tools "<command>"`): the tools a harness gives a model inside a turn, served by a command over stdio as JSON-RPC, one message a line. `tools/list` answers the tools as function definitions with their Ouro AX cards, `{ type: "function", function: { name, description, parameters }, ax: { effect, when, errors: [{ code, means, fix }], confirm? } }`, with the dispatcher's shared codes once beside them (`{ tools, errors }`), and `tools/call` (`{ name, arguments }`) answers the call's typed outcome, `{ state, text, code? }`: an ax-outcome state, the text the model reads, and the card's error code when it was not done. The X-ray lists the tools, checks the cards' effect and `when` lines and the consequential tools' confirm questions, then calls the tools that have required arguments with none (the others only on a proven mock) and a tool that does not exist.[^tools]
- **Components** (the inventory's `ui` list, from `bindAx`, beside `--cli`): it looks each twin up in `help --json` and compares its effect with the action's, runs each person-only action's words, which must refuse, and runs each read's twin for its declared fields.[^ui] A read of what people say, and its stream, whole or with its trigger, must answer `needs-human` until the person asks the agent to follow the meeting; on a proven mock, the X-ray then runs the follow the read named, the one write it makes on purpose and reports as an effect, and reads again from the cursor it got ([ax-component](../ax/ax-component.md)).[^ui]

`--state "<args>"` names the commands (or, in the manifest, the routes) whose output is the state that must not change. The X-ray reads it twice before it starts, around each refused call and preview, and at the end, and it reports any change that is not a record of a refusal as an unplanned write.[^effects]

## It calls what other people see only on a proven mock

Before it calls anything other people see, even a call that must be refused, the X-ray needs proof that the target is a mock, and it fails closed:[^safety]

- every address it can see (`--http`, the `--mock` address, an HTTP or HTTPS URL in `--env`) is loopback;[^safety]
- `--home <dir>` is an isolated home: not your account's own home, the one `HOME` or `USERPROFILE` names, or a folder that holds either, under any other name for it;[^home]
- the target says it is a mock: `--mock "<loopback url> <key>=<value>"` (the mock of the first adopter, the app Ouro AX was first measured on, answers `GET /api/state` with `"mock": true`), or your own `--guard "<command>"`, which must exit 0 before anything runs;[^safety]
- no credential reaches it: it builds the checked program's environment from `PATH`, `LANG`, `TERM`, `TZ` and `TMPDIR`, the isolated `HOME`, and the `--env` values, and refuses an `--env` whose name looks like a token, secret, password or key.[^safety] An `--env` that names a home, such as `HOME`, `XDG_CONFIG_HOME` or `APPDATA`, has to lead inside `--home`; any other is refused and never passed on.[^env-home]

By default, without that proof it runs the reads and skips every call other people would see, and the report says which proof was missing.[^conformance]

### Check a file-backed MCP server

For a stdio server that uses a local test database, name the file variable with `--mock-file`. Give `--mcp` just the executable, or an interpreter and a script, without extra arguments. Pass the database through `--env` so the guard and server receive the same setting.[^mock-file]

```sh
node scripts/ouro/ax/xray.ts --mcp "node server.mjs" \
  --home "$PWD/.xray-home" --mock-file DATABASE_URL \
  --env "DATABASE_URL=file:$PWD/.xray-home/test.db" \
  --guard "node scripts/check-test-db.mjs"
```

Create a fresh home and seed the database with synthetic data first. In your guard, use the server's own configuration to open the database read-only. Check a marker unique to the fixture and reject any live backend. Print only the real absolute path of the file the database opened. Don't just echo the environment variable.

The X-ray compares that answer with the file in `--env`. Use an absolute path or local `file:` URL, not `file:./test.db`. The file must exist inside the isolated home or the working repository. A missing file, a link outside those folders, a path where `..` after a link could mean another file, a `file:` URL with `..` in it, or a different guard answer stops the check before the server starts. Use this option with `--mcp` alone, without `--mock` or another target.[^mock-file]

## The inventory: coverage you can trust

A report only proves the surfaces it covered. `--inventory <file>` names the surfaces your interface registers, generated from its own registration rather than written by hand:

```json
{ "cli": ["look", "send", "watch"], "http": ["GET /api/state", "POST /api/agent-actions"], "mcp": ["look"], "tools": ["read_note"], "ui": [/* bindAx(...) entries */] }
```

The X-ray compares the inventory with what it covered, the commands in `help --json`, the routes in the manifest and the tools in each tools/list, and fails `cli.inventory`, `http.inventory`, `mcp.inventory` or `tools.inventory` on a surface missing from either side or listed twice.[^inventory] If a server never answers, its inventory entries are marked unverified, not covered.[^conformance] If the CLI never starts, so are its own entries and the `ui` ones, and a `ui` entry is judged only on what it shows by itself.[^never-starts]

## Conformance

With `--conformance` (which needs `--inventory`), the X-ray exits 0 only when every attempted surface answers, each has at least one checked `must` claim, every applicable `must` claim holds without a skip, and the inventory comparison ran for every attempted surface.[^conformance] A server that does not answer and a run with no checked `must` claims do not conform; the report names the unanswered request and any inventory entries it could not verify.[^conformance] Without `--conformance`, the existing exit rule remains: 1 when a `must` claim fails, 0 otherwise.[^exit] A usage error or a guard that refuses exits 2.[^exit]

## The report

The report pins what it checked: the claim set's version and SHA-256 hash, the X-ray's version, and `--commit <sha>`.[^pin] It lists the safety proof, the effects it caused, and every claim with how many surfaces hold it, then the failures with the fix.[^report] `--json` prints it as data; `--md <file>` and `--html <file>` also write it as a page, with a grid of every surface against every claim.[^report]

## Flows check what a task needs

The X-ray checks the rules a command must keep. It can't tell that a task's next call needs a ref the text left out, or that the fix for `--week` drops the week. On the first adopter's main branch, the same commit the X-ray called conformant failed 30 of 593 scripted flow checks.[^flows] Run your own flows beside it with `ax-flows`, and attach the X-ray's report to theirs (`--xray xray.json`), so one `report.json` covers both ([the guide](ax.md#agent-flows-in-ci)).

## In CI

Run it against your mock, with the inventory your build generates, and keep the report:

```yaml
- name: Ouro AX X-ray
  run: |
    node scripts/inventory.mjs > inventory.json   # from your command table and router
    node scripts/ouro/ax/xray.ts --cli "node bin/tool.mjs" --http "$MOCK_URL" --routes routes.json \
      --inventory inventory.json --conformance --home "$RUNNER_TEMP/xray-home" --guard "node scripts/assert-mock.mjs" \
      --env "TOOL_URL=$MOCK_URL" --state "log --json" --commit "$GITHUB_SHA" --json --md xray.md > xray.json
- uses: actions/upload-artifact@v4
  if: always()
  with:
    name: ax-xray
    path: |
      xray.json
      xray.md
      inventory.json
```

## Reading a failure

Each failing check names the call it made and what came back, then the claim's fix:[^effects]

```text
✗ cli.unknown-flag [must] An unknown flag fails before anything runs, and the error names the flag. (0 of 2)
    rooms: `bad rooms --ax-xray-no-such-flag --json` → exit 0; stdout: {"rooms":[{"ref":"r1"}]}: the flag was ignored
    Fix: Check every flag against the command's declared flags before acting; refuse an unknown one with the usage exit code.
```

[^cli]: test:registry/ouro/ax/xray.test.mts::the kit's example tool conforms, and the X-ray acts on nothing; test:registry/ouro/ax/xray.test.mts::a CLI that breaks the claims fails them, each with what it saw verify:testExists(registry/ouro/ax/xray.test.mts::the kit's example tool conforms, and the X-ray acts on nothing) verify:testExists(registry/ouro/ax/xray.test.mts::a CLI that breaks the claims fails them, each with what it saw)
[^http]: test:registry/ouro/ax/xray.test.mts::an HTTP API: JSON, one error shape, an index, errors that teach, refusals that change nothing, its inventory verify:testExists(registry/ouro/ax/xray.test.mts::an HTTP API: JSON, one error shape, an index, errors that teach, refusals that change nothing, its inventory)
[^mcp]: test:registry/ouro/ax/xray.test.mts::an MCP server: listed tools, annotations, a bad call refused naming the argument, an unknown tool, its inventory verify:testExists(registry/ouro/ax/xray.test.mts::an MCP server: listed tools, annotations, a bad call refused naming the argument, an unknown tool, its inventory)
[^mock-file]: registry/ouro/ax/xray.ts verify:testExists(registry/ouro/ax/xray.test.mts::a guarded file-backed MCP exercises the write tool only when the guard confirms the same fixture) verify:testExists(registry/ouro/ax/xray.test.mts::file-backed MCP proof refuses ambiguous targets, unsafe homes and files outside the fixture roots)
[^tools]: test:registry/ouro/ax/xray.test.mts::in-turn tools: function definitions, a declared effect, a when line, a confirm question, bad calls refused with a typed outcome, an unknown tool, the inventory verify:testExists(registry/ouro/ax/xray.test.mts::in-turn tools: function definitions, a declared effect, a when line, a confirm question, bad calls refused with a typed outcome, an unknown tool, the inventory)
[^never-starts]: test:registry/ouro/ax/xray.test.mts::a component the inventory binds is still named, and judged on what it shows by itself, when the tool never starts verify:testExists(registry/ouro/ax/xray.test.mts::a component the inventory binds is still named, and judged on what it shows by itself, when the tool never starts)
[^exit]: test:registry/ouro/ax/xray.test.mts::the command: claims, help, usage errors with the fix, exit codes, written reports verify:testExists(registry/ouro/ax/xray.test.mts::the command: claims, help, usage errors with the fix, exit codes, written reports)
[^report]: test:registry/ouro/ax/xray.test.mts::the reports: Markdown and HTML list every claim and surface verify:testExists(registry/ouro/ax/xray.test.mts::the reports: Markdown and HTML list every claim and surface)
[^outside]: test:registry/ouro/ax/xray.test.mts::the kit's example tool conforms, and the X-ray acts on nothing verify:testExists(registry/ouro/ax/xray.test.mts::the kit's example tool conforms, and the X-ray acts on nothing)
[^effects]: test:registry/ouro/ax/xray.test.mts::a CLI that breaks the claims fails them, each with what it saw verify:testExists(registry/ouro/ax/xray.test.mts::a CLI that breaks the claims fails them, each with what it saw)
[^safety]: test:registry/ouro/ax/xray.test.mts::checkSafety fails closed: a remote address, the real home, a credential, a wrong or missing mock; test:registry/ouro/ax/xray.test.mts::without proof of a mock, nothing other people see is called, and it does not conform verify:testExists(registry/ouro/ax/xray.test.mts::checkSafety fails closed: a remote address, the real home, a credential, a wrong or missing mock) verify:testExists(registry/ouro/ax/xray.test.mts::without proof of a mock, nothing other people see is called, and it does not conform)
[^home]: test:registry/ouro/ax/xray.test.mts::the account's own home is refused whatever the environment says, and so is the home the environment names verify:testExists(registry/ouro/ax/xray.test.mts::the account's own home is refused whatever the environment says, and so is the home the environment names) verify:testExists(registry/ouro/ax/xray.test.mts::a link to the real home, or to a folder that holds it, is not an isolated home)
[^env-home]: test:registry/ouro/ax/xray.test.mts::an --env home that leads out of the isolated home is refused and never reaches the program verify:testExists(registry/ouro/ax/xray.test.mts::an --env home that leads out of the isolated home is refused and never reaches the program)
[^ui]: test:registry/ouro/ax/xray.test.mts::the calling components' twins conform: each twin is listed with its effect, person-only words refuse, and listening reads wait for a follow; test:registry/ouro/ax/xray.test.mts::a call tool that breaks the component claims fails each, with what it saw verify:testExists(registry/ouro/ax/xray.test.mts::the calling components' twins conform: each twin is listed with its effect, person-only words refuse, and listening reads wait for a follow) verify:testExists(registry/ouro/ax/xray.test.mts::a call tool that breaks the component claims fails each, with what it saw)
[^inventory]: test:registry/ouro/ax/xray.test.mts::compareInventory names what is missing, unknown or listed twice; test:registry/ouro/ax/xray.test.mts::an HTTP API: JSON, one error shape, an index, errors that teach, refusals that change nothing, its inventory verify:testExists(registry/ouro/ax/xray.test.mts::compareInventory names what is missing, unknown or listed twice) verify:testExists(registry/ouro/ax/xray.test.mts::an HTTP API: JSON, one error shape, an index, errors that teach, refusals that change nothing, its inventory)
[^conformance]: test:registry/ouro/ax/xray.test.mts::the kit's example tool conforms, and the X-ray acts on nothing; test:registry/ouro/ax/xray.test.mts::conformance requires a responding MCP server and does not count an unlisted inventory as covered; test:registry/ouro/ax/xray.test.mts::a passing CLI cannot hide an MCP server that never answers; test:registry/ouro/ax/xray.test.mts::coverage says how many checks ran, derived once from the checks, and the score stays the share of those that passed verify:testExists(registry/ouro/ax/xray.test.mts::the kit's example tool conforms, and the X-ray acts on nothing) verify:testExists(registry/ouro/ax/xray.test.mts::conformance requires a responding MCP server and does not count an unlisted inventory as covered) verify:testExists(registry/ouro/ax/xray.test.mts::a passing CLI cannot hide an MCP server that never answers) verify:testExists(registry/ouro/ax/xray.test.mts::coverage says how many checks ran, derived once from the checks, and the score stays the share of those that passed)
[^v13]: test:registry/ouro/ax/xray.test.mts::a voice in a pipe or --json, text without its refs, an unlisted command, long help, an unnamed audience, a closed pipe verify:testExists(registry/ouro/ax/xray.test.mts::a voice in a pipe or --json, text without its refs, an unlisted command, long help, an unnamed audience, a closed pipe)
[^flows]: evidence:docs/decisions/2026-10-30-ouro-ax/evidence/agent-flow-review.md verify:fileLine(docs/decisions/2026-10-30-ouro-ax/evidence/agent-flow-review.md, /593 checks, 30 failing/)
[^pin]: test:registry/ouro/ax/xray.test.mts::the kit's example tool conforms, and the X-ray acts on nothing verify:testExists(registry/ouro/ax/xray.test.mts::the kit's example tool conforms, and the X-ray acts on nothing)
