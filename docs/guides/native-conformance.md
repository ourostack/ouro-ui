# Shared cases across the kits

Ouro UI draws the same agent-built card on the web and on the native kits. This page says how that is checked, so you can judge whether the implementations stay the same behaviour.

## What is shared

Core holds a set of A2UI conformance cases: JSON files that say, for the messages an agent sends, what the card must become. The web, Apple, Windows and Android kits carry the same case files, pinned by checksum to a core tag, so a kit cannot edit a case to pass. The native kits record the pin in `core-provenance.json`; web records it in `test/fixtures/a2ui/core.json`.[^apple][^windows][^android][^web]

## What runs them

The kits run the cases with their own code, on their own toolchains, in their own CI: web in Vitest, Apple in Swift Testing, Windows in .NET tests and Android in JUnit.[^runners] A case is data, so a kit passes the case or it does not.

## The grid

`scripts/cross-kit/table.mjs` prints a table of kits and a table of cases.[^table] The kit table compares the case files a kit vendors with core's, byte for byte, and links the CI run that last finished them on a main commit.[^table] When web's own run on main skips tests its merge queue passed on the same commit, the grid reads the queue's run.[^tested] The case table lists the core cases down the side and the kits across the top, read from the logs of the jobs that run them: `pass`, `FAIL`, or `-` where a kit's log names no such case.[^table] When Apple's results joined it in [#2496](https://github.com/ourostack/ouro-ui/pull/2496 "verify:urlOk(https://github.com/ourostack/ouro-ui/pull/2496)"), the grid was complete and all four kits passed all 13 cases. The first row of a case table names the commit each kit's results are from.[^commit]

A last table lists the behaviour cases declared by core for Button, Switch, Select, Dialog and Sheet; a spec with no behaviour cases contributes no rows.[^behaviour] A kit joins it by printing core's line for each case, such as `behaviour dialog/tab-stays-inside: pass`, in its CI log.[^behaviour] Apple results combine its latest Mac job and the last non-skipped run of each iPhone shard; the commit row lists their commits when they differ.[^apple-behaviour] A run still waiting or in progress is passed over.[^apple-behaviour] An unread or unfinished job in a finished run makes the Apple column unread, except that an explicit failure still shows as FAIL.[^apple-behaviour]

The [Cross-kit grid issue](https://github.com/ourostack/ouro-ui/issues?q=is%3Aissue+%22Cross-kit+grid%22+in%3Atitle) holds the latest scheduled grid; the [workflow runs](https://github.com/ourostack/ouro-ui/actions/workflows/cross-kit.yml) hold their own summaries.[^monitor] The workflow keeps that issue closed, because it is a report and asks for no work.[^closed] A failure or a previously printed case that disappears gets one issue per kit, kind and case; unread logs are shown as unread, not as missing cases.[^monitor] The first run looks back through up to 50 matching runs, and later runs retain the cases they have seen.[^monitor]

Fault issues stay in this repository and name the affected kit's repository, run and commit.[^routing] The workflow's `GITHUB_TOKEN` is scoped to this repository; it lacks issue-write permission in the other kits' repositories.[^token-scope]

Run it with core's checkout first, then the web, Apple, Windows and Android checkouts, in that order: `node scripts/cross-kit/table.mjs <core> <ouro-ui> <ouro-ui-apple> <ouro-ui-windows> <ouro-ui-android>`. It needs `gh` signed in to read the kits' logs. The parsers for web, Apple and Windows have tests against sample logs; Android's has none yet.[^tests]

## What is not shared

- The cases cover the card's behaviour: its tree, its bindings, its updates, its confirmation names and the messages an agent may not send. They say nothing about how a kit draws, so a screenshot of one is not a check of another.
- The native kits' tests run in the kits' own repositories, not in this one.[^ci]
- A passing case is a claim about the core tag the kit pins. A newer core tag needs the kit to re-vendor first.
- The grid reads the kits' latest main runs, not a release.[^table]

## Where to look next

[Platforms](../platforms/README.md) says what the kits do today.

[^apple]: https://github.com/ourostack/ouro-ui-apple/blob/8a01ed114ffbd85ff8ae37e8d8c0dc8a717d5e86/core-provenance.json verify:urlOk(https://github.com/ourostack/ouro-ui-apple/blob/8a01ed114ffbd85ff8ae37e8d8c0dc8a717d5e86/core-provenance.json)
[^windows]: https://github.com/ourostack/ouro-ui-windows/blob/5adcd329bc0ed4b0cdebd1e2dc10a77404b9682f/core-provenance.json verify:urlOk(https://github.com/ourostack/ouro-ui-windows/blob/5adcd329bc0ed4b0cdebd1e2dc10a77404b9682f/core-provenance.json)
[^android]: https://github.com/ourostack/ouro-ui-android/blob/78e4e5fd72aac5235ed9bff4653a68516728a5ca/core-provenance.json verify:urlOk(https://github.com/ourostack/ouro-ui-android/blob/78e4e5fd72aac5235ed9bff4653a68516728a5ca/core-provenance.json)
[^web]: test/fixtures/a2ui/core.json verify:fileLine(test/a2ui.test.ts, /every case core pinned is here/)
[^runners]: https://github.com/ourostack/ouro-ui-apple/blob/8a01ed114ffbd85ff8ae37e8d8c0dc8a717d5e86/Tests/OuroA2UITests/ConformanceTests.swift; https://github.com/ourostack/ouro-ui-windows/blob/5adcd329bc0ed4b0cdebd1e2dc10a77404b9682f/tests/Ouro.Tests/A2UITests.cs; https://github.com/ourostack/ouro-ui-android/blob/78e4e5fd72aac5235ed9bff4653a68516728a5ca/ouro-hx/src/test/kotlin/bot/ouro/ui/hx/composed/A2UITest.kt verify:urlOk(https://github.com/ourostack/ouro-ui-apple/blob/8a01ed114ffbd85ff8ae37e8d8c0dc8a717d5e86/Tests/OuroA2UITests/ConformanceTests.swift) verify:urlOk(https://github.com/ourostack/ouro-ui-windows/blob/5adcd329bc0ed4b0cdebd1e2dc10a77404b9682f/tests/Ouro.Tests/A2UITests.cs) verify:urlOk(https://github.com/ourostack/ouro-ui-android/blob/78e4e5fd72aac5235ed9bff4653a68516728a5ca/ouro-hx/src/test/kotlin/bot/ouro/ui/hx/composed/A2UITest.kt) verify:fileLine(test/a2ui.test.ts, /A2UI conformance/)
[^ci]: https://github.com/ourostack/ouro-ui-apple/blob/8a01ed114ffbd85ff8ae37e8d8c0dc8a717d5e86/.github/workflows/ci.yml; https://github.com/ourostack/ouro-ui-windows/blob/5adcd329bc0ed4b0cdebd1e2dc10a77404b9682f/.github/workflows/ci.yml; https://github.com/ourostack/ouro-ui-android/blob/78e4e5fd72aac5235ed9bff4653a68516728a5ca/.github/workflows/ci.yml verify:urlOk(https://github.com/ourostack/ouro-ui-apple/blob/8a01ed114ffbd85ff8ae37e8d8c0dc8a717d5e86/.github/workflows/ci.yml) verify:urlOk(https://github.com/ourostack/ouro-ui-windows/blob/5adcd329bc0ed4b0cdebd1e2dc10a77404b9682f/.github/workflows/ci.yml) verify:urlOk(https://github.com/ourostack/ouro-ui-android/blob/78e4e5fd72aac5235ed9bff4653a68516728a5ca/.github/workflows/ci.yml)
[^table]: scripts/cross-kit/table.mjs verify:fileLine(scripts/cross-kit/table.mjs, /export function caseTable/) verify:fileLine(scripts/cross-kit/table.mjs, /"-"/) verify:fileLine(scripts/cross-kit/table.mjs, /-b", "main"/) verify:testExists(scripts/cross-kit/table.test.mjs::a kit's log becomes per-case results, and the table shows - where a kit names no case)
[^tested]: scripts/cross-kit/table.mjs verify:testExists(scripts/cross-kit/table.test.mjs::a commit whose main run skipped the tests is read from the merge queue's run on that commit) verify:testExists(scripts/cross-kit/table.test.mjs::a failure in main's own run shows, whatever the merge queue's run on that commit said)
[^commit]: scripts/cross-kit/table.mjs verify:testExists(scripts/cross-kit/table.test.mjs::each column says which commit its results are from)
[^behaviour]: scripts/cross-kit/table.mjs verify:fileLine(scripts/cross-kit/table.mjs, /\["button", "switch", "select", "dialog", "sheet"\]/) verify:testExists(scripts/cross-kit/table.test.mjs::a kit's behaviour lines become results keyed spec/case, and core's specs name the behaviour cases to look for) verify:testExists(scripts/cross-kit/table.test.mjs::the grid includes Sheet's core cases and only displays behaviour cases core declares)
[^apple-behaviour]: scripts/cross-kit/table.mjs verify:testExists(scripts/cross-kit/table.test.mjs::Apple behaviour keeps the last non-skipped iPhone shard with the newest Mac result) verify:testExists(scripts/cross-kit/table.test.mjs::an unread or unfinished Apple iPhone job renders unread, retaining explicit failures) verify:fileLine(scripts/cross-kit/table.mjs, /mainRuns\.filter\(\(run\) => run\.conclusion\)/)
[^tests]: scripts/cross-kit/table.test.mjs verify:testExists(scripts/cross-kit/table.test.mjs::sameCases counts the case files a kit holds byte for byte, and names the ones that differ)
[^monitor]: .github/workflows/cross-kit.yml; scripts/cross-kit/monitor.mjs verify:testExists(scripts/cross-kit/monitor.test.mjs::the grid workflow runs on a hosted Linux schedule with serialized issue writes) verify:testExists(scripts/cross-kit/monitor.test.mjs::publishing twice keeps the grid and fault in the same issues) verify:testExists(scripts/cross-kit/monitor.test.mjs::unread logs are displayed as unread and cannot turn a previous result into a fault) verify:testExists(scripts/cross-kit/monitor.test.mjs::the first run learns earlier printed cases without treating a never printed kind as a failure) verify:fileLine(scripts/cross-kit/monitor.mjs, /looked === 50/)
[^closed]: scripts/cross-kit/monitor.mjs verify:testExists(scripts/cross-kit/monitor.test.mjs::the grid's report stays closed, so nobody is offered it as work, and a failing case's issue stays open)
[^routing]: scripts/cross-kit/monitor.mjs verify:testExists(scripts/cross-kit/monitor.test.mjs::a fault from a partially unread run names its kit repository, run and commit) verify:testExists(scripts/cross-kit/monitor.test.mjs::publishing twice keeps the grid and fault in the same issues)
[^token-scope]: https://docs.github.com/en/actions/concepts/security/github_token verify:urlOk(https://docs.github.com/en/actions/concepts/security/github_token)
