# What the native kits cost to keep in step

A shared core feeds the web, Apple, Windows and Android kits. This page counts their pull requests and Spoonjoy's, and measures part of the work of following the core from their git history. It does not measure the total cost of maintaining native app codebases.

## What the pull requests took

**These figures don't show that agents make native apps cheap.** They show how often the code changed, how big the changes were and how much machine time their checks took. They leave out people's hours, tokens and money.

### The kits

The table covers the pull requests opened in each kit's repository from 20 November to 21 December 2026, without the ones labelled as probes.[^pulls]

```text
kit      opened  merged  median time to merge  median files  median lines  median check minutes
web      3044    2674    161 min               4             60            651
apple    67      67      1 min                 4             87            5
windows  38      37      8 min                 8             256           8
android  46      45      5 min                 11            139           8
```

[^pweb][^papple][^pwindows][^pandroid]

- **The three native kits together merged 149 pull requests while web merged 2674.**[^pweb][^papple][^pwindows][^pandroid] Web's repository also holds the site and the shared checks, so this isn't a like-for-like comparison of kits.
- **Time to merge starts when the pull request opens.** Work before that isn't in it, so a kit whose changes are finished before they are opened shows a short time.
- **Check minutes** add up the jobs that finished on a pull request's last commit, for up to 30 merged ones spread evenly over the window.[^minutes] Skipped and cancelled jobs, earlier commits and the merge queue's own runs aren't counted.

### A shipping app

[Spoonjoy](https://spoonjoy.app) has a web app and a native Apple app. This is the same count, over the same days, of the pull requests in their repositories:[^spulls]

```text
app      opened  merged  median time to merge  median files  median lines  median check minutes
web      306     299     160 min               6             193           56
apple    109     99      95 min                3             54            53
```

[^sweb][^sapple]

**Checking a typical change took about as many machine minutes in the Apple app as in the web app.**[^sweb][^sapple] The repositories have their own checks and their own lists of changes, so this isn't the cost of building one feature twice.

### What would settle it

For a real product, count the same features built both ways over the same period: people's hours, agent use and its bill, failed attempts, and the fixes afterwards. Meanwhile a team can put [Ouro AX beside the app it already has](native-apps.md) without taking the native bet.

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

The pull request tables come from GitHub, and need a signed-in `gh`:

```sh
node scripts/upkeep/pulls.mjs --from=2026-11-20 --to=2026-12-22 --out=scripts/upkeep/pulls.json
node scripts/upkeep/pulls.mjs --of=spoonjoy --from=2026-11-20 --to=2026-12-22 --out=scripts/upkeep/spoonjoy-pulls.json
```

`measure.mjs` reads the history of a kit's pin file, records each commit that changes its core tag, and measures the lag from the core tagged commit's date, the files and lines that commit touched, and the commits since the previous pin.[^method] It omits pins whose tags it cannot find in core; a missing kit release contributes zero to the maximum release lag, so check the rows before interpreting that maximum.[^method] `scripts/upkeep/results.json` holds the run these numbers come from; a later run has more tags and different numbers.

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
[^pulls]: scripts/upkeep/pulls.mjs; scripts/upkeep/pulls.json verify:equals(scripts/upkeep/pulls.json#from)=2026-11-20 verify:equals(scripts/upkeep/pulls.json#to)=2026-12-22 verify:testExists(scripts/upkeep/pulls.test.mjs::upkeep pulls: the window holds its first day, not its last, reads the pages it needs and leaves probes out)
[^minutes]: scripts/upkeep/pulls.mjs; scripts/upkeep/pulls.json verify:equals(scripts/upkeep/pulls.json#summary.0.jobsSampled)=30 verify:testExists(scripts/upkeep/pulls.test.mjs::upkeep pulls: job minutes add up the jobs that finished, over both pages, without skipped or cancelled ones, and are null with no checks)
[^pweb]: scripts/upkeep/pulls.json verify:equals(scripts/upkeep/pulls.json#summary.0.opened)=3044 verify:equals(scripts/upkeep/pulls.json#summary.0.merged)=2674 verify:equals(scripts/upkeep/pulls.json#summary.0.medianMinutesToMerge)=160.9 verify:equals(scripts/upkeep/pulls.json#summary.0.medianFiles)=4 verify:equals(scripts/upkeep/pulls.json#summary.0.medianLines)=60 verify:equals(scripts/upkeep/pulls.json#summary.0.medianJobMinutes)=650.8
[^papple]: scripts/upkeep/pulls.json verify:equals(scripts/upkeep/pulls.json#summary.1.opened)=67 verify:equals(scripts/upkeep/pulls.json#summary.1.merged)=67 verify:equals(scripts/upkeep/pulls.json#summary.1.medianMinutesToMerge)=0.7 verify:equals(scripts/upkeep/pulls.json#summary.1.medianFiles)=4 verify:equals(scripts/upkeep/pulls.json#summary.1.medianLines)=87 verify:equals(scripts/upkeep/pulls.json#summary.1.medianJobMinutes)=5.4
[^pwindows]: scripts/upkeep/pulls.json verify:equals(scripts/upkeep/pulls.json#summary.2.opened)=38 verify:equals(scripts/upkeep/pulls.json#summary.2.merged)=37 verify:equals(scripts/upkeep/pulls.json#summary.2.medianMinutesToMerge)=8.1 verify:equals(scripts/upkeep/pulls.json#summary.2.medianFiles)=8 verify:equals(scripts/upkeep/pulls.json#summary.2.medianLines)=256 verify:equals(scripts/upkeep/pulls.json#summary.2.medianJobMinutes)=8.2
[^pandroid]: scripts/upkeep/pulls.json verify:equals(scripts/upkeep/pulls.json#summary.3.opened)=46 verify:equals(scripts/upkeep/pulls.json#summary.3.merged)=45 verify:equals(scripts/upkeep/pulls.json#summary.3.medianMinutesToMerge)=5 verify:equals(scripts/upkeep/pulls.json#summary.3.medianFiles)=11 verify:equals(scripts/upkeep/pulls.json#summary.3.medianLines)=139 verify:equals(scripts/upkeep/pulls.json#summary.3.medianJobMinutes)=7.8
[^spulls]: https://github.com/spoonjoy/spoonjoy-v2; https://github.com/spoonjoy/spoonjoy-apple; scripts/upkeep/pulls.mjs; scripts/upkeep/spoonjoy-pulls.json verify:equals(scripts/upkeep/spoonjoy-pulls.json#from)=2026-11-20 verify:equals(scripts/upkeep/spoonjoy-pulls.json#to)=2026-12-22
[^sweb]: scripts/upkeep/spoonjoy-pulls.json verify:equals(scripts/upkeep/spoonjoy-pulls.json#summary.0.opened)=306 verify:equals(scripts/upkeep/spoonjoy-pulls.json#summary.0.merged)=299 verify:equals(scripts/upkeep/spoonjoy-pulls.json#summary.0.medianMinutesToMerge)=160.1 verify:equals(scripts/upkeep/spoonjoy-pulls.json#summary.0.medianFiles)=6 verify:equals(scripts/upkeep/spoonjoy-pulls.json#summary.0.medianLines)=193 verify:equals(scripts/upkeep/spoonjoy-pulls.json#summary.0.medianJobMinutes)=55.7 verify:equals(scripts/upkeep/spoonjoy-pulls.json#summary.0.jobsSampled)=29
[^sapple]: scripts/upkeep/spoonjoy-pulls.json verify:equals(scripts/upkeep/spoonjoy-pulls.json#summary.1.opened)=109 verify:equals(scripts/upkeep/spoonjoy-pulls.json#summary.1.merged)=99 verify:equals(scripts/upkeep/spoonjoy-pulls.json#summary.1.medianMinutesToMerge)=95.3 verify:equals(scripts/upkeep/spoonjoy-pulls.json#summary.1.medianFiles)=3 verify:equals(scripts/upkeep/spoonjoy-pulls.json#summary.1.medianLines)=54 verify:equals(scripts/upkeep/spoonjoy-pulls.json#summary.1.medianJobMinutes)=52.8 verify:equals(scripts/upkeep/spoonjoy-pulls.json#summary.1.jobsSampled)=30
