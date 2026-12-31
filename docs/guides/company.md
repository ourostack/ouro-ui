# Ouro UI at a company

Ouro HX is copy-in source: a component is yours to change, which is why an agent can fix what it ships. That suits one team. For a company of many teams it raises questions about ownership: who owns the version the teams get, and who decides when it moves. This guide covers what Ouro ships for them: answers for a procurement review, a registry your company owns, updates that wait for a person, and a report of which apps are behind or have edited what. An npm package isn't offered, because it would take away the edit-in-place model that the checks rely on.

## What a procurement review asks

- **Which releases work together?** A release set: web, Apple, Windows and Android releases that record the same minor version of [Ouro UI core](https://github.com/ourostack/ouro-ui-core).[^terms] Core writes it to [`release-sets.json`](https://github.com/ourostack/ouro-ui-core/blob/main/release-sets.json) when core releases, so a kit may have a newer release than the file shows. The file compares the versions the kits record; the tests run in the kits' own repositories. When the kits have moved apart, `set` is null and `behind` says why.[^set-fields]
- **Can an update break us?** Yes, so pin the release you reviewed and update on your own schedule.
  - **Web:** the source is copied into your app, so it changes only when an update is merged. If you use Ouro Current, [make its updates wait for a person](#updates-that-wait-for-a-person). Read [what changed, by version](../../UPGRADING.md) first.
  - **Apple:** a change that breaks a caller's source waits for the next major version.[^apple-stable]
  - **Windows and Android:** before their 1.0, a minor release may break an app.[^native-versions]
  - **Core:** the policy is a new major version for a breaking change to its public surface, and a deprecation of at least one minor release and 60 days before a removal.[^terms] A minor release can still refuse a composed screen that an earlier one accepted.[^core-lines]
- **How do we report a vulnerability?** Privately, from the repository's **Security** tab. The [security policy](https://github.com/ourostack/.github/blob/main/SECURITY.md) promises an acknowledgement within three working days.[^security] It sets no deadline for a fix.[^security]
- **Which versions get security fixes?** The newest release of each package, so a fix means updating.[^security] Core's previous minor version also gets them, for 90 days after the next one ships.[^security]
- **Is there a software bill of materials?** GitHub exports one for the web, core, Apple, Windows and Android repositories, from **Insights**, then **Dependency graph**. It covers the whole repository, build and test tools included, so it isn't a list of what your app ships.
- **Where do the packages come from?** Windows comes from [nuget.org](https://www.nuget.org/packages/Ouro.UI.Windows), Android from [Maven Central](https://central.sonatype.com/namespace/bot.ouro.ui) and Apple from its Git tag. Web comes from Ouro's own registry, or from [your mirror of it](#a-registry-your-company-owns).
- **What is the license?** MIT, in all five repositories.[^license]
- **Who stands behind it?** Ouro UI has a single maintainer.[^terms] The license and the source let you carry on without us.

The [decision behind release sets and support](https://github.com/ourostack/ouro-ui-core/blob/main/docs/decisions/2026-11-19-release-sets-support-company-registry.md) has the reasoning.[^terms]

### Check where a build came from

Web, core, Windows and Android attach files to their GitHub releases with a build attestation, which `gh` can check.[^attested][^attested-kits] For web:

```sh
TAG=vX.Y.Z   # the release you reviewed
gh release download "$TAG" --repo ourostack/ouro-ui --pattern registry.json
gh attestation verify registry.json --repo ourostack/ouro-ui
```

What a pass tells you differs by kit:

- **Web:** the index of components came from Ouro's release workflow. The index holds no hashes, so a pass doesn't cover the component files it names.[^index-paths] To pin those files, mirror the release: `mirror.json` records the sha256 of each source file.[^mirror-record]
- **Windows:** check the `.nupkg` attached to the GitHub release. nuget.org adds its own signature to its copy, so that copy has a different hash and fails this check.[^nuget-signature]
- **Android:** the `.aar` files from Maven Central pass too.
- **Apple:** there is nothing to check this way. It is a Swift package that your build compiles from its tag.

## A registry your company owns

Mirror Ouro's registry at a release you have reviewed into a shadcn registry under your own namespace, such as `@acme/button`. Teams install from the mirror, and one reviewed pull request on the mirror moves the teams that install from it.

```sh
git clone --depth 1 https://github.com/ourostack/ouro-ui
TAG=vX.Y.Z   # the release you reviewed, from https://github.com/ourostack/ouro-ui/releases
node ouro-ui/scripts/mirror/mirror.mjs --tag "$TAG" --namespace @acme --out ./acme-registry
```

The script reads the tag's `registry.json`, which only a release tag has, and the files it lists, from GitHub at that tag.[^mirror-read] Pass `--source <folder>` to read them from a checkout of the release instead. It writes:

- `r/<item>.json`, one per item, with the contents of its files inside and its dependencies on other Ouro items pointed at your namespace (`@acme/lib-cn`), in the shape the public `@ouro` namespace has.[^mirror-shape]
- `r/registry.json`, the index.
- `mirror.json`, which records the source tag of the items, the sha256 of each source file, and the sha256 of the item's own JSON.[^mirror-record] The file hash is the one an install record holds, so a team's record and the mirror agree on what a file was.

Host the `r/` folder anywhere that serves files, and point teams at it once in their `components.json`:

```json
{ "registries": { "@acme": "https://registry.acme.example/r/{name}.json" } }
```

Then `npx shadcn@latest add @acme/ouro-base` once per app and `npx shadcn@latest add @acme/dialog` for a component, as the [installing guide](installing.md) does for `@ouro`.

To move to a new release, run the script again with its tag and review the pull request: an item whose source changed has a different hash in `mirror.json`, and one that did not has the same. `--check` builds the mirror in memory and lists each item whose file under `--out` is missing, changed or extra, for the mirror repository's own CI.[^mirror-check] The script stops on a registry that is not a release's, on the public `@ouro` namespace and on an `--out` folder that is not a mirror.[^mirror-refuses]

An app that installs from your mirror should not also let Ouro Current move it to a release your company has not reviewed. Leave its install record out of Current's reach in the app's `.github/ouro-current.json`:

```json
{ "ignore": [".github/ouro-hx-installed.json"] }
```

A pin file named there stays where it is.[^ignore]

## Updates that wait for a person

Ouro Current merges its update pull request once its checks pass.[^lands] For a repository whose governance wants a person to approve a change, name a review team in `.github/ouro-current.json`:

```json
{ "review": { "team": "design-system" } }
```

Current then opens the update with auto-merge off and asks that team to review it, when the pull request opens and after a push.[^review] The team is a slug in the organisation that owns the repository, or `"acme/design-system"`; one outside it fails that repository's run with the fix.[^review-bad] Current's [README](https://github.com/ourostack/ouro-ui/blob/main/scripts/current/README.md) lists the rest of what it reads from that file.

## Who is behind, and who has edited what

The drift report reads an app's Ouro HX install record, `.github/ouro-hx-installed.json`: the tag the app installed from, and the sha256 of the source of the files it installed. For the apps you give it, it lists the Ouro items the app has, the release it is on, and which of their files differ from that release's source.[^drift-states]

```sh
node ouro-ui/scripts/drift/drift.mjs ../spoonjoy ../recipes --latest "$TAG"
```

The report takes the registry source at the record's tag, rewrites it as the shadcn CLI does for the app's `components.json` aliases, and compares it with the file in the checkout. A file is `released` when they are the same, `edited` when they differ, `missing` when the app no longer has it, and `unlisted` when that release's registry no longer lists it.[^drift-states] An app whose record names an older release than `--latest` (or, without it, GitHub's newest release) is behind.[^drift-behind] `--json` prints the report as JSON, and `--strict` exits 1 when an app is behind, has a file that is not as released, or has no install record, so a company's CI can fail on drift.[^drift-cli]

The report uses what an install leaves in an app: the install record, which Ouro Current also reads, and `components.json`. An app without a record can write one from a checkout of Ouro UI that has the tag, with `node scripts/current/local-update.mjs <app> --record <tag>`.[^record] The report covers Ouro HX items; Ouro Current's `--dry-run --only <owner/repo>` also reports a repository's pins of the core and Apple releases.[^dry-run]

[^mirror-read]: test:scripts/mirror/mirror.test.mjs::without a checkout it reads the tag's registry.json and the files it lists from raw.githubusercontent.com verify:testExists(scripts/mirror/mirror.test.mjs::without a checkout it reads the tag's registry.json and the files it lists from raw.githubusercontent.com) verify:testExists(scripts/mirror/mirror.test.mjs::a registry that is not a release's, a missing file, a path outside registry/, a bad tag and a bad namespace each fail with the fix)
[^mirror-shape]: test:scripts/mirror/mirror.test.mjs::a mirror carries each file's contents and is what the public namespace build is, byte for byte, under another name verify:testExists(scripts/mirror/mirror.test.mjs::a mirror carries each file's contents and is what the public namespace build is, byte for byte, under another name) verify:testExists(scripts/mirror/mirror.test.mjs::a mirror points every dependency on an item of this repository at the company's namespace, and keeps any other)
[^mirror-record]: test:scripts/mirror/mirror.test.mjs::mirror.json records each item's source tag, the sha256 of each source file and of the item's own JSON verify:testExists(scripts/mirror/mirror.test.mjs::mirror.json records each item's source tag, the sha256 of each source file and of the item's own JSON)
[^mirror-check]: test:scripts/mirror/mirror.test.mjs::the command writes the mirror from a checkout of the tag, and --check says whether a folder still is it verify:testExists(scripts/mirror/mirror.test.mjs::the command writes the mirror from a checkout of the tag, and --check says whether a folder still is it)
[^mirror-refuses]: test:scripts/mirror/mirror.test.mjs::the command will not write into a folder that has an r/ folder and no mirror.json verify:testExists(scripts/mirror/mirror.test.mjs::the command will not write into a folder that has an r/ folder and no mirror.json) verify:testExists(scripts/mirror/mirror.test.mjs::a registry that is not a release's, a missing file, a path outside registry/, a bad tag and a bad namespace each fail with the fix)
[^ignore]: test:scripts/current/current.test.mjs::a core manifest a lock vendors is the lock's, a repository never follows itself, and its rules can leave a pin alone verify:testExists(scripts/current/current.test.mjs::a core manifest a lock vendors is the lock's, a repository never follows itself, and its rules can leave a pin alone)
[^lands]: test:scripts/current/land.test.mjs::an update lands at the first look after its last check passes, once verify:testExists(scripts/current/land.test.mjs::an update lands at the first look after its last check passes, once) verify:testExists(scripts/current/land.test.mjs::an update whose own check failed stays open though nothing requires that check, and one still running holds it (#7772))
[^review]: test:scripts/current/current.test.mjs::a repository that names a review team gets its update with auto-merge off and that team asked to review (#2296) verify:testExists(scripts/current/current.test.mjs::a repository that names a review team gets its update with auto-merge off and that team asked to review (#2296))
[^review-bad]: test:scripts/current/current.test.mjs::a review setting that is not a team in the repository's own organisation fails the repository with the fix (#2296) verify:testExists(scripts/current/current.test.mjs::a review setting that is not a team in the repository's own organisation fails the repository with the fix (#2296))
[^drift-states]: test:scripts/drift/drift.test.mjs::a file the app changed is edited, a file it deleted is missing, and each is named under its item verify:testExists(scripts/drift/drift.test.mjs::a file the app changed is edited, a file it deleted is missing, and each is named under its item) verify:testExists(scripts/drift/drift.test.mjs::a file the release's registry no longer lists is unlisted, since there is nothing to compare it with)
[^drift-behind]: test:scripts/drift/drift.test.mjs::an app on an older release is behind the newest, and with no newest release behind is unknown verify:testExists(scripts/drift/drift.test.mjs::an app on an older release is behind the newest, and with no newest release behind is unknown)
[^drift-cli]: test:scripts/drift/drift.test.mjs::the command prints text or JSON, and --strict exits 1 for an app that drifted verify:testExists(scripts/drift/drift.test.mjs::the command prints text or JSON, and --strict exits 1 for an app that drifted)
[^dry-run]: test:scripts/current/current.test.mjs::a dry run reports a repository that fails and goes on to the next, then exits nonzero verify:testExists(scripts/current/current.test.mjs::a dry run reports a repository that fails and goes on to the next, then exits nonzero)
[^record]: scripts/current/local-update.mjs verify:fileLine(scripts/current/local-update.mjs, /node scripts\/current\/local-update\.mjs <app> --record <tag>/)
[^attested]: .github/workflows/release.yml verify:fileLine(.github/workflows/release.yml, /actions\/attest-build-provenance@/) verify:testExists(scripts/workflows.test.mjs::a release gives each job its own permissions, and none may write commit statuses or pull requests)
[^terms]: https://github.com/ourostack/ouro-ui-core/blob/86774a9fb980c62b751969417f3a3d5145ad2c26/docs/decisions/2026-11-19-release-sets-support-company-registry.md verify:urlOk(https://github.com/ourostack/ouro-ui-core/blob/86774a9fb980c62b751969417f3a3d5145ad2c26/docs/decisions/2026-11-19-release-sets-support-company-registry.md)
[^set-fields]: https://github.com/ourostack/ouro-ui-core/blob/86774a9fb980c62b751969417f3a3d5145ad2c26/release-sets.json verify:urlOk(https://github.com/ourostack/ouro-ui-core/blob/86774a9fb980c62b751969417f3a3d5145ad2c26/release-sets.json)
[^core-lines]: https://github.com/ourostack/ouro-ui-core/blob/86774a9fb980c62b751969417f3a3d5145ad2c26/scripts/release-sets.mts#L36 verify:urlOk(https://github.com/ourostack/ouro-ui-core/blob/86774a9fb980c62b751969417f3a3d5145ad2c26/scripts/release-sets.mts#L36)
[^apple-stable]: https://github.com/ourostack/ouro-ui-apple/blob/88c366dd5b849bbc5d493da3eecced7a9dc15c86/README.md#source-stability verify:urlOk(https://github.com/ourostack/ouro-ui-apple/blob/88c366dd5b849bbc5d493da3eecced7a9dc15c86/README.md#source-stability)
[^native-versions]: https://github.com/ourostack/ouro-ui-windows/blob/112365f807dd3a446343a16dc8e4edd7c072d17a/RELEASING.md; https://github.com/ourostack/ouro-ui-android/blob/040ec32d8d6839bce751395420704f55b2f47b88/RELEASING.md verify:urlOk(https://github.com/ourostack/ouro-ui-windows/blob/112365f807dd3a446343a16dc8e4edd7c072d17a/RELEASING.md) verify:urlOk(https://github.com/ourostack/ouro-ui-android/blob/040ec32d8d6839bce751395420704f55b2f47b88/RELEASING.md)
[^security]: https://github.com/ourostack/.github/blob/53b1bef86b6cec95b8887bfd05ad1f4a22257201/SECURITY.md verify:urlOk(https://github.com/ourostack/.github/blob/53b1bef86b6cec95b8887bfd05ad1f4a22257201/SECURITY.md)
[^license]: https://github.com/ourostack/ouro-ui-core/blob/86774a9fb980c62b751969417f3a3d5145ad2c26/LICENSE; https://github.com/ourostack/ouro-ui-apple/blob/88c366dd5b849bbc5d493da3eecced7a9dc15c86/LICENSE; https://github.com/ourostack/ouro-ui-windows/blob/112365f807dd3a446343a16dc8e4edd7c072d17a/LICENSE; https://github.com/ourostack/ouro-ui-android/blob/040ec32d8d6839bce751395420704f55b2f47b88/LICENSE verify:urlOk(https://github.com/ourostack/ouro-ui-core/blob/86774a9fb980c62b751969417f3a3d5145ad2c26/LICENSE) verify:urlOk(https://github.com/ourostack/ouro-ui-apple/blob/88c366dd5b849bbc5d493da3eecced7a9dc15c86/LICENSE) verify:urlOk(https://github.com/ourostack/ouro-ui-windows/blob/112365f807dd3a446343a16dc8e4edd7c072d17a/LICENSE) verify:urlOk(https://github.com/ourostack/ouro-ui-android/blob/040ec32d8d6839bce751395420704f55b2f47b88/LICENSE) verify:equals(package.json#license)=MIT
[^attested-kits]: https://github.com/ourostack/ouro-ui-core/blob/86774a9fb980c62b751969417f3a3d5145ad2c26/README.md; https://github.com/ourostack/ouro-ui-windows/blob/112365f807dd3a446343a16dc8e4edd7c072d17a/README.md; https://github.com/ourostack/ouro-ui-android/blob/040ec32d8d6839bce751395420704f55b2f47b88/README.md verify:urlOk(https://github.com/ourostack/ouro-ui-core/blob/86774a9fb980c62b751969417f3a3d5145ad2c26/README.md) verify:urlOk(https://github.com/ourostack/ouro-ui-windows/blob/112365f807dd3a446343a16dc8e4edd7c072d17a/README.md) verify:urlOk(https://github.com/ourostack/ouro-ui-android/blob/040ec32d8d6839bce751395420704f55b2f47b88/README.md)
[^nuget-signature]: https://learn.microsoft.com/en-us/nuget/reference/signed-packages-reference verify:urlOk(https://learn.microsoft.com/en-us/nuget/reference/signed-packages-reference)
[^index-paths]: scripts/registry.mts verify:fileLine(scripts/registry.mts, /return \{ path, type: "registry:file", target:/)
