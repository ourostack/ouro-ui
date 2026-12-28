# What the native kits cost to keep in step

A shared core feeds the web, Apple, Windows and Android kits. This page measures part of the work of following the core, from their git history. It does not measure the total cost of maintaining native app codebases.

## An agent-work snapshot

**The claim that agents make native apps cheaper remains unproven.** The public records below show elapsed time and change size, not engineering hours or money. The kits are products in their own right, not a customer's shipping app. The examples are deliberately small, not a representative sample or a comparison with a shared implementation.

On 28 December 2026, we inspected one closed pull request in each public kit repository with a Copilot assignment and an original agent prompt.[^pr-sample] We chose the examples to include both delivered work and work closed without a fix, not by drawing a random sample. They share a single day and author and use the same prompt template; the requests concern different tasks. The elapsed column is from PR creation to closure or merge; it includes waiting and review and excludes work before the PR. Diff lines are additions and deletions, not effort.

| Kit and PR | Outcome | Elapsed | Files; lines +/− |
| --- | --- | --- | --- |
| [Web #7476](https://github.com/ourostack/ouro-ui/pull/7476) | Draft closed, no fix[^p0] | 1038s[^p0] | 0; +0/−0[^p0] |
| [Apple #693](https://github.com/ourostack/ouro-ui-apple/pull/693) | Draft closed, no fix[^p1] | 7593s[^p1] | 0; +0/−0[^p1] |
| [Windows #147](https://github.com/ourostack/ouro-ui-windows/pull/147) | Draft closed, blocked[^p2] | 15290s[^p2] | 0; +0/−0[^p2] |
| [Android #158](https://github.com/ourostack/ouro-ui-android/pull/158) | Merged, Sheet fix | 8891s[^p3] | 5; +288/−5[^p3] |

One successful CI job on each PR took the time below, from job start to completion, excluding queue time.[^pr-sample] These are individual jobs, not totals for a PR, and their work differs. Other jobs, attempts and parallel runs are not counted.

| Kit | Job | Duration |
| --- | --- | --- |
| Web | [mutation](https://github.com/ourostack/ouro-ui/actions/runs/52291084329/job/161718328098) | 3s[^p0] |
| Apple | [core provenance](https://github.com/ourostack/ouro-ui-apple/actions/runs/52262404565/job/161619271095) | 212s[^p1] |
| Windows | [windows](https://github.com/ourostack/ouro-ui-windows/actions/runs/52258080418/job/161604946262) | 1173s[^p2] |
| Android | [emulator](https://github.com/ourostack/ouro-ui-android/actions/runs/52280786970/job/161680334744) | 351s[^p3] |

The web job skipped its checkout and shard-result steps, so its successful result is not evidence that mutation tests ran.[^web-job] A green job does not mean a fix shipped: the Apple and Windows examples closed without one.[^pr-sample]

The snapshot records the timestamps, diff counts and job links in `scripts/upkeep/pr-sample.json`. To check an example again, open its PR, inspect its files and checks, and subtract `created_at` from `closed_at` or `merged_at`; for the linked job subtract `started_at` from `completed_at`. The snapshot is fixed at 13:06 UTC; later changes do not update it.[^pr-sample] Assignment and an agent prompt show agent involvement, not the share of work done by the agent. This omits other agent tools, failed and abandoned work without PRs, human review time, tokens, billing, maintenance after merge, and a matched human or Flutter/React Native baseline. These records alone cannot establish cost or savings.

### A change in an app

[Ouroboros #3904](https://github.com/ourostack/ouroboros/pull/3904) removed the same obsolete notice from its Apple and Windows companions: three deleted lines in Apple files and two in Windows files, plus a one-line change note.[^app-example] Creation to merge took 17989s.[^app-example] Its [CI run](https://github.com/ourostack/ouroboros/actions/runs/52082306052) included a 100s Apple test job, a 45s Windows core test job and a 75s Windows build job; these are job durations, not total CI use.[^app-example] The PR reports a separate agent review, but does not quantify the work split. It also says neither companion was carried in a release, so this is not evidence from a shipping cross-platform app.[^app-example]

For a decision, collect complete tasks across the same features and release period for a shipping product, including failed attempts, person-hours, agent usage and billing, CI usage and subsequent fixes, then compare against a shared-code alternative with equivalent quality and scope. Until then, a team can use [Ouro AX beside an existing app](native-apps.md) without treating the native-cost bet as established.

## Historical core-pin measurement

Core cut 39 releases between 3 and 19 November 2026; the 38 diffs between consecutive releases changed a median of 18.5 files and 286 lines.[^core] A kit records the core release it follows in a pin file. The first pin of a kit is its adoption of the pin file and is left out of the files and lines columns; the pin counts and lag columns include it.

```text
kit      pins  median lag  longest lag  median files  median lines  largest pin (lines)  median commits between
web      9     0.1 d       0.4 d        15.5          363           1474                 42
apple    9     0 d         0.4 d        7             92.5          4310                 9.5
windows  8     0 d         0.4 d        13            164           7376                 3
android  8     0 d         0.4 d        16            179           5330                 2
```

[^web][^apple][^windows][^android]

What the table says:

- When a kit follows a release it does so within hours of the release (the longest lag is under half a day), and its own tagged release follows within a few days.[^release]
- Median pin diffs are a few hundred lines; the largest are a few thousand.[^web][^largest] A pin can cover several core releases, so these diffs are not per-release costs.
- In this historical sample, the kits skipped releases: they took a handful of pins from the releases core made.[^skip] Other upkeep is not counted by those pins.
- At the time of this measurement, the kits followed core v0.21.0, two releases behind the latest sampled core tag.[^current]

## What this does not show

- Lag is measured only for the releases a kit chose to follow, so a short lag is nearly guaranteed. It describes how quickly a kit follows, and says nothing about which releases it skips.
- A kit's release is the first tag without a pre-release suffix that contains the pin commit, so a later release that carries the pin counts. Core dates use the tagged commit's committer date; kit release dates use the tag's creator date.
- A pin commit's diff is the upkeep this counts. Work a kit does between pins to use what a release brought shows only as commits between pins, not as lines, and a pin commit can carry other changes, so its lines are an upper bound.
- The kits were built beside the core. A separately managed kit might behave differently; that is not measured here.
- It is one project, not a controlled comparison with a single shared implementation. It measures pin diffs and lag, not the full cost side of such a comparison.

## Rerun it

Clone core and the kits next to the web checkout, then run this from it:

```sh
node scripts/upkeep/measure.mjs --core=../core --web=. --apple=../apple \
  --windows=../windows --android=../android --out=scripts/upkeep/results.json
```

The script reads the history of a kit's pin file, records each commit that changes its core tag, and measures the lag from the core tagged commit's date, the files and lines that commit touched, and the commits since the previous pin.[^method] It omits pins whose tags it cannot find in core; a missing kit release contributes zero to the maximum release lag, so check the rows before interpreting that maximum.[^method] `scripts/upkeep/results.json` holds the run these numbers come from; a later run has more tags and different numbers.

[^core]: scripts/upkeep/results.json verify:count(scripts/upkeep/results.json#releases)=39
[^web]: scripts/upkeep/results.json verify:equals(scripts/upkeep/results.json#summary.0.medianBumpLines)=363
[^apple]: scripts/upkeep/results.json verify:equals(scripts/upkeep/results.json#summary.1.medianBumpLines)=92.5
[^windows]: scripts/upkeep/results.json verify:equals(scripts/upkeep/results.json#summary.2.medianBumpLines)=164
[^android]: scripts/upkeep/results.json verify:equals(scripts/upkeep/results.json#summary.3.medianBumpLines)=179
[^release]: scripts/upkeep/results.json verify:equals(scripts/upkeep/results.json#summary.0.maxLagDays)=0.4 verify:equals(scripts/upkeep/results.json#summary.1.maxLagDays)=0.4 verify:equals(scripts/upkeep/results.json#summary.2.maxLagDays)=0.4 verify:equals(scripts/upkeep/results.json#summary.3.maxLagDays)=0.4 verify:equals(scripts/upkeep/results.json#summary.1.maxReleaseLagDays)=2.5
[^largest]: scripts/upkeep/results.json verify:equals(scripts/upkeep/results.json#summary.2.maxBumpLines)=7376
[^skip]: scripts/upkeep/results.json verify:equals(scripts/upkeep/results.json#summary.2.pins)=8
[^current]: scripts/upkeep/results.json verify:equals(scripts/upkeep/results.json#latestCoreTag)=v1.1.0 verify:equals(scripts/upkeep/results.json#summary.0.currentPin)=v0.21.0 verify:equals(scripts/upkeep/results.json#summary.1.currentPin)=v0.21.0 verify:equals(scripts/upkeep/results.json#summary.2.currentPin)=v0.21.0 verify:equals(scripts/upkeep/results.json#summary.3.currentPin)=v0.21.0
[^method]: scripts/upkeep/measure.mjs verify:testExists(scripts/upkeep/measure.test.mjs::upkeep: a kit's pins are the commits that change the core tag, with the files and lines each touched) verify:fileLine(scripts/upkeep/measure.mjs, /if \(!coreDate\) return;/) verify:fileLine(scripts/upkeep/measure.mjs, /r\.releaseLagDays \?\? 0/)
[^pr-sample]: https://github.com/ourostack/ouro-ui/pull/7476; https://github.com/ourostack/ouro-ui-apple/pull/693; https://github.com/ourostack/ouro-ui-windows/pull/147; https://github.com/ourostack/ouro-ui-android/pull/158; scripts/upkeep/pr-sample.json verify:testExists(scripts/upkeep/measure.test.mjs::upkeep: public PR and job intervals match their recorded timestamps) verify:count(scripts/upkeep/pr-sample.json#samples)=4 verify:fileLine(scripts/upkeep/pr-sample.json, /2026-12-28T13:06:00Z/)
[^p0]: https://github.com/ourostack/ouro-ui/pull/7476; https://github.com/ourostack/ouro-ui/actions/runs/52291084329/job/161718328098; scripts/upkeep/pr-sample.json verify:equals(scripts/upkeep/pr-sample.json#samples.0.draft)=true verify:equals(scripts/upkeep/pr-sample.json#samples.0.merged)=false verify:equals(scripts/upkeep/pr-sample.json#samples.0.elapsedSeconds)=1038 verify:equals(scripts/upkeep/pr-sample.json#samples.0.files)=0 verify:equals(scripts/upkeep/pr-sample.json#samples.0.jobSeconds)=3 verify:testExists(scripts/upkeep/measure.test.mjs::upkeep: public PR and job intervals match their recorded timestamps)
[^p1]: https://github.com/ourostack/ouro-ui-apple/pull/693; https://github.com/ourostack/ouro-ui-apple/actions/runs/52262404565/job/161619271095; scripts/upkeep/pr-sample.json verify:equals(scripts/upkeep/pr-sample.json#samples.1.draft)=true verify:equals(scripts/upkeep/pr-sample.json#samples.1.merged)=false verify:equals(scripts/upkeep/pr-sample.json#samples.1.elapsedSeconds)=7593 verify:equals(scripts/upkeep/pr-sample.json#samples.1.files)=0 verify:equals(scripts/upkeep/pr-sample.json#samples.1.jobSeconds)=212 verify:testExists(scripts/upkeep/measure.test.mjs::upkeep: public PR and job intervals match their recorded timestamps)
[^p2]: https://github.com/ourostack/ouro-ui-windows/pull/147; https://github.com/ourostack/ouro-ui-windows/actions/runs/52258080418/job/161604946262; scripts/upkeep/pr-sample.json verify:equals(scripts/upkeep/pr-sample.json#samples.2.draft)=true verify:equals(scripts/upkeep/pr-sample.json#samples.2.merged)=false verify:equals(scripts/upkeep/pr-sample.json#samples.2.elapsedSeconds)=15290 verify:equals(scripts/upkeep/pr-sample.json#samples.2.files)=0 verify:equals(scripts/upkeep/pr-sample.json#samples.2.jobSeconds)=1173 verify:testExists(scripts/upkeep/measure.test.mjs::upkeep: public PR and job intervals match their recorded timestamps)
[^p3]: https://github.com/ourostack/ouro-ui-android/pull/158; https://github.com/ourostack/ouro-ui-android/actions/runs/52280786970/job/161680334744; scripts/upkeep/pr-sample.json verify:equals(scripts/upkeep/pr-sample.json#samples.3.elapsedSeconds)=8891 verify:equals(scripts/upkeep/pr-sample.json#samples.3.files)=5 verify:equals(scripts/upkeep/pr-sample.json#samples.3.additions)=288 verify:equals(scripts/upkeep/pr-sample.json#samples.3.deletions)=5 verify:equals(scripts/upkeep/pr-sample.json#samples.3.jobSeconds)=351 verify:testExists(scripts/upkeep/measure.test.mjs::upkeep: public PR and job intervals match their recorded timestamps)
[^web-job]: https://github.com/ourostack/ouro-ui/actions/runs/52291084329/job/161718328098 verify:equals(scripts/upkeep/pr-sample.json#samples.0.jobSeconds)=3
[^app-example]: https://github.com/ourostack/ouroboros/pull/3904; https://github.com/ourostack/ouroboros/actions/runs/52082306052; scripts/upkeep/pr-sample.json verify:equals(scripts/upkeep/pr-sample.json#app.elapsedSeconds)=17989 verify:equals(scripts/upkeep/pr-sample.json#app.appleDeleted)=3 verify:equals(scripts/upkeep/pr-sample.json#app.windowsDeleted)=2 verify:equals(scripts/upkeep/pr-sample.json#app.noteAdded)=1 verify:equals(scripts/upkeep/pr-sample.json#app.appleJobSeconds)=100 verify:equals(scripts/upkeep/pr-sample.json#app.windowsTestSeconds)=45 verify:equals(scripts/upkeep/pr-sample.json#app.windowsBuildSeconds)=75 verify:testExists(scripts/upkeep/measure.test.mjs::upkeep: public PR and job intervals match their recorded timestamps)
