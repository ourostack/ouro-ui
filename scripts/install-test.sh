#!/usr/bin/env bash
# The install test: copies test/install-fixture (a bare Vite app) to <app-dir>, runs
# `shadcn init`, installs every Ouro UI component the way an app does, and checks that the
# runtime items brought no tests, stories, specs or test tooling: `npx vitest run` finds
# no Ouro tests. Then it adds the testing setup from test/install-fixture-tests (the files
# the ouro-testing message prints) and the ouro-tests item, and runs the app's type check,
# build, the shipped Vitest browser tests and the shipped Playwright specs.
#
#   scripts/install-test.sh <shadcn|ouro|github|current|namespace|next|upgrade> <app-dir> [ref]
#
# Every variant adds ouro-base first, once, as the README says: no component installs it.
#
# shadcn: the app keeps the theme `shadcn init` wrote, without its field border color and
#         radius scale (--input, --radius and their @theme mappings are stripped before
#         ouro-base is added, to stand for a theme that has neither; ouro-base must add them,
#         and the shipped text-field spec measures the border). A stock shadcn button is added
#         beside Ouro's; both must build.
# shadcn and ouro then make the app's own setup (a rule of its own in the stylesheet, which
#         raises --ouro-layer the way the README says, and its test tools pinned to exact
#         versions in package.json), add two more items, a component again with --overwrite and
#         a tests item, and check that the stylesheet and package.json are byte for byte what
#         they were: a later add never undoes an app's setup.
# shadcn, in the check job (OURO_CHECK_ONLY), then adds ouro-check, ouro-images, the Ouro AX kit and Ouro Feel's probe
#         with its tests as the CLI installs them, and checks that a strict tsconfig with no Node
#         types passes, that each Ouro AX file installed once, and that the kit's tests and the check's help run.
# ouro:   the app installs the ouro-theme item first, from GitHub at <ref> (default HEAD,
#         which must be pushed) when <ref> commits registry.json, as a release commit does;
#         main commits none (scripts/generated-files.mjs), so elsewhere from this commit's
#         built registry.
# github: what a user runs today: `shadcn add ourostack/ouro-ui/<item>#<tag>` for every
#         component in the newest release (package.json ouro.latestRelease), each item and
#         dependency from GitHub at that tag, into the tag's own fixture app with the tag's
#         shadcn pin, then type check, build and the tag's own runtime checks, on the tag's own
#         dependencies (CI runs it on push to main). With OURO_GITHUB_REF and OURO_GITHUB_SHA it installs
#         that ref instead, a tag or a release candidate's branch (release.yml, #6855): the ref must name
#         exactly that commit before, every file read must come from it, and OURO_INSTALL_EVIDENCE gets
#         what the install shows, which scripts/release-proof.mjs judges.
# current: an app on the newest release (package.json ouro.latestRelease, or OURO_CURRENT_FROM): the tag's fixture
#         app with ouro-base and every component from GitHub at that tag, and the install record a product keeps.
#         Ouro Current then updates it to this commit as it updates a product (scripts/current/local-update.mjs runs
#         keepRepo against a GitHub in memory holding the app). The stylesheet must gain what this commit's ouro-base
#         adds, every installed file must equal this commit's source, and an app already on this commit whose
#         stylesheet is still the tag's must get the same stylesheet. Type check, build, and the shipped tests that
#         read the theme's radius steps, in Chromium.
# namespace: the @ouro namespace as Pages serves it (pages.yml): built from the newest release
#         tag (package.json ouro.latestRelease) by scripts/namespace.sh, served on localhost and
#         registered in components.json, then `shadcn add @ouro/ouro-base @ouro/dialog`. Every
#         dependency of dialog in that release (read from the built items, so the test holds
#         for a release before and after the helpers became one item each) must come through
#         @ouro, every installed file must equal the tag's source, and each item must name
#         that release. Type check and build.
# next:   a Next.js App Router app from create-next-app (TypeScript, Tailwind CSS v4, src/),
#         `shadcn init` (which writes "rsc": true), every runtime item, and test/install-fixture-next:
#         a Server Component layout with the README's providers.tsx (<OuroProvider
#         linkComponent={Link}>, next/link) and a Server Component page that renders every
#         component and the Dialog, Sheet and Field parts; `next build` must pass and prerender it, and
#         every installed file keeps its source's "use client".
# upgrade: an app on v0.1.0 (dialog from GitHub at #v0.1.0, which brought button and sheet,
#         with the v0.1.0 test setup and a test of its own, test/install-fixture-upgrade)
#         runs UPGRADING.md's commands against this commit's registry. In an app/ layout
#         (<app-dir>-app-layout): step 1 on an app with no Ouro component must stop before
#         adding anything; then steps 1 to 3. In the src/ layout: steps 1 and 2 in <app-dir>,
#         steps 1 to 3 in <app-dir>-without-tests. Each must type check, build, keep the app's
#         own test and config, add no component and keep no v0.1.0 token line.
#
# shadcn and ouro end with the shipped tests. Two settings let CI split and narrow that run
# (.github/workflows/ci.yml); the install, type check and build before it always run in full:
#   OURO_SHARD=<index>/<count>  runs only that shard of the shipped Vitest files and Playwright specs.
#   OURO_BROWSER_DEPS           a file that receives the exit status of a background install of the
#                               browsers' system packages: the shipped tests wait for it.
#   OURO_COMPONENTS             set (maybe empty) on a pull request's reduced run: the shipped tests
#                               of those components' folders and their specs, or none when it is
#                               empty (scripts/test-impact.mjs). Unset: every shipped test.
#   OURO_PREPARE_ONLY           stops after the install, type check, build and every later add, with
#                               the shipped tests installed: CI's prepare job runs this once for a
#                               variant and preset.
#   OURO_BASE_ONLY              stops after the later adds, before the shipped tests are added: the
#                               base CI caches under a key of the runtime files.
#   OURO_DELTA                  continues from a restored base in <app-dir> and adds the shipped
#                               tests (overwriting what the base holds), then stops as
#                               OURO_PREPARE_ONLY does. An app restored from an earlier run holds
#                               .ouro-added.json; then only the items whose built content changed are
#                               added again (scripts/install-delta.mjs), or exit 75 asks for a full add.
#   OURO_SKIP_CHECKS            with OURO_DELTA: stops after the add and its stylesheet and tool
#                               checks, before the type check, the build and the install check,
#                               which CI runs in parallel with the shards (OURO_CHECK_ONLY).
#   OURO_CHECK_ONLY             runs only the type check, the build and the install check of the
#                               shipped tests in <app-dir>, a tree OURO_SKIP_CHECKS left; for the shadcn
#                               variant, also adds the Node-only tools and checks them (see shadcn below).
#   OURO_AX_SHARD               <index>/<count>, with OURO_CHECK_ONLY on the shadcn variant: this job runs
#                               only its share of the Ouro AX tests (by file, and by title for X-ray); the job
#                               whose index is 1 runs every other check too, so each runs once.
#   OURO_REUSE_APP              skips all of that and runs the shipped tests in <app-dir>, which
#                               must be the tree a prepare run left, restored at the same path.
#
# Same-repo registryDependencies are written without a ref (ourostack/ouro-ui/<item>), so
# shadcn resolves them on the default branch; refs are not inherited. To install this
# commit's items with this commit's dependencies, the script builds a temporary copy of
# the registry whose dependencies point at the locally built item files, and installs
# from those (scripts/registry.mts --deps). Release tags pin them (release.yml).
set -euo pipefail

usage="usage: install-test.sh <shadcn|ouro|github|current|namespace|next|upgrade> <app-dir> [ref]"
variant=${1:?$usage}
app=${2:?$usage}
root=$(cd "$(dirname "$0")/.." && pwd)
# A registry that resets a connection mid-download (ECONNRESET) fails the one `npm install` an add runs, and with it the job
# (#487): npm retries each such fetch itself, with backoff, as scripts/retry.sh does for the browser downloads. A real
# install error (a version that doesn't exist) still fails at once: npm retries only the network.
export npm_config_fetch_retries=5 npm_config_fetch_retry_mintimeout=2000 npm_config_fetch_retry_maxtimeout=60000
# npm and npx resolve each range as the registry stood a day ago (npm's `before`), as CI's own npx steps do: a package
# published minutes ago can name a dependency version the registry doesn't serve yet (ETARGET), and the day is a minimum
# release age for what an add installs. So SHADCN_VERSION=latest is the newest shadcn published a day or more ago.
export npm_config_before="${npm_config_before:-$(date -u -d '1 day ago' +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -v-1d +%Y-%m-%dT%H:%M:%SZ)}"
# A cutoff can fall inside a family's publish window, where a parent is out and the exact version it names is not yet: every
# npm and npx, the ones the CLIs start too, runs through scripts/npm-cutoff.mjs, which steps the cutoff back past it (#5129) and
# keeps the stepped cutoff for the rest of the run.
export PATH="$root/scripts/npm-cutoff:$PATH" OURO_NPM_BEFORE_FILE="${OURO_NPM_BEFORE_FILE:-$(mktemp)}"
ref=${3:-$(git -C "$root" rev-parse HEAD)}
# The pinned CLI, or SHADCN_VERSION (CI's install-latest job sets "latest" on a release branch,
# so a release is tagged only when every item also installs with the newest shadcn).
shadcn=(npx --yes shadcn@4.21.1)
[ -z "${SHADCN_VERSION:-}" ] || shadcn=(npx --yes "shadcn@$SHADCN_VERSION")

# An npm install that shadcn runs can fail on the registry alone: the packument fetch times out or ends early and npm
# reports a version it never read (`storybook@undefined`, ERESOLVE, #5665) or the network error itself, with an exit code
# that varies (1, or 152 for a dropped connection, #7014). This reruns the command up to twice for that failure only, with
# a warning each time; any other failure stays red. An init that failed there has already written components.json, and the
# next would stop to ask about overwriting it, --yes or not, so the rerun starts without the file.
# Usage: retrying_npm <init or add> <the whole shadcn command>...
retrying_npm() {
  local kind=$1 log attempt=0 delays=(5 15)
  shift
  log=$(mktemp)
  while ! "$@" 2>&1 | tee "$log"; do
    if ! grep -Eq 'Command failed with exit code [0-9]+: npm install' "$log" ||
      ! grep -Eq 'ETIMEDOUT|ECONNRESET|EAI_AGAIN|ENOTFOUND|socket hang up|other side closed|@undefined' "$log" ||
      [ "$attempt" -ge "${#delays[@]}" ]; then rm -f "$log"; return 1; fi
    echo "::warning::npm could not read the registry during shadcn $kind (attempt $((attempt + 1)) of $((${#delays[@]} + 1)) failed); retrying the same $kind in ${delays[$attempt]}s"
    sleep "${delays[$attempt]}"
    [ "$kind" != init ] || rm -f components.json
    attempt=$((attempt + 1))
  done
  rm -f "$log"
}
# Usage: shadcn_add <shadcn add arguments>...
shadcn_add() { retrying_npm add "${shadcn[@]}" add --yes "$@"; }
# Usage: shadcn_init [shadcn package spec, or else the pinned CLI], in an app with no components.json
shadcn_init() {
  local cli=("${shadcn[@]}")
  [ -z "${1:-}" ] || cli=(npx --yes "$1")
  retrying_npm init "${cli[@]}" init --base base --preset "$preset" --yes --no-monorepo
}
# The README's init uses --preset nova. OURO_PRESET runs the same test with another of
# shadcn's presets (CI runs vega too), so the docs can say which presets are verified.
preset=${OURO_PRESET:-nova}
vitest=(npx --yes vitest@5.0.5)
create_next_app=(npx --yes create-next-app@16.3.8)
# Every component's runtime item (type registry:ui), in registry order, from this commit's registry.json. The github
# variant reads the release tag's own instead, so it needs neither this commit's generated registry.json nor the
# install that writes it (ci.yml's install-github job runs no install at the root). Nor does a shard that reuses a prepared
# app (OURO_REUSE_APP), which adds no item.
if [ "$variant" != github ] && [ -z "${OURO_REUSE_APP:-}" ]; then
  # shellcheck disable=SC2207 # item names have no spaces
  items=($(node -e 'for (const item of require(process.argv[1]).items) if (item.type === "registry:ui") console.log(item.name)' "$root/registry.json"))
  [ "${#items[@]}" -gt 0 ] || { echo "registry.json lists no component"; exit 1; }
fi

# The runtime items add components only: no test, story or spec file, no test kit, no test
# tooling in package.json, and so nothing for a plain `vitest run` to find.
runtime_only() {
  node "$root/scripts/install-check.mjs" "$app" "$1" runtime
  local found
  found=$(find src e2e \( -name '*.test.ts' -o -name '*.test.tsx' -o -name '*.test-d.ts' -o -name '*.stories.tsx' -o -name '*.spec.ts' \) 2>/dev/null || true)
  [ -z "$found" ] || { echo "the runtime items added test files:"; echo "$found"; exit 1; }
  local out
  out=$("${vitest[@]}" run --passWithNoTests 2>&1) || { echo "$out"; exit 1; }
  echo "$out"
  grep -q "No test files found" <<<"$out" || { echo "vitest run found tests after a runtime-only install"; exit 1; }
}

# Pins the test tooling that -tests items name without a version (registry.mts) to the exact versions
# this repository tests, so `shadcn add` skips unpinned npm resolution (#5220) and leaves package.json alone.
pin_test_tools() {
  node -e '
    const fs = require("node:fs");
    const ours = require(process.argv[1]).devDependencies;
    const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
    pkg.devDependencies ??= {};
    for (const name of ["@playwright/test", "@storybook/react-vite", "@vitest/browser-playwright", "axe-core", "playwright", "storybook", "vitest"]) {
      pkg.devDependencies[name] = ours[name].replace(/^[\^~]/, "");
    }
    pkg.devDependencies = Object.fromEntries(Object.entries(pkg.devDependencies).sort(([a], [b]) => a.localeCompare(b)));
    fs.writeFileSync("package.json", JSON.stringify(pkg, null, 2) + "\n");
  ' "$root/package.json"
  npm install --no-audit --no-fund
}

mkdir -p "$app"
app=$(cd "$app" && pwd)
registry=$(mktemp -d)

if [ "$variant" = next ]; then
  echo "::group::Next.js App Router app"
  # create-next-app accepts the empty folder made above.
  "${create_next_app[@]}" "$app" --ts --tailwind --app --src-dir --import-alias "@/*" --use-npm --disable-git --yes
  cd "$app"
  shadcn_init
  node -e 'if (require("./components.json").rsc !== true) throw new Error("shadcn init did not set rsc: true")'
  echo "::endgroup::"

  node "$root/scripts/registry.mts" --out "$registry/registry.json" --deps "$registry/r/{name}.json"
  "${shadcn[@]}" build "$registry/registry.json" --output "$registry/r" --cwd "$root"

  echo "::group::The README's steps for a Next.js app, exactly: ouro-base, dialog, then OuroProvider by name and its two files"
  # scripts/readme-steps.mjs reads the add commands and the two files from README.md, so this
  # builds what a reader builds. dialog brings no OuroProvider, which is why the README adds
  # lib-ouro-provider by name; without that step the build fails on the provider's import.
  while IFS= read -r names; do
    step=()
    for name in $names; do step+=("$registry/r/$name.json"); done
    shadcn_add "${step[@]}"
  done < <(node -e 'for (const names of JSON.parse(process.argv[1])) console.log(names.join(" "))' "$(node "$root/scripts/readme-steps.mjs")")
  test -f src/lib/ouro/ouro-provider.tsx || { echo "the README's steps did not install OuroProvider"; exit 1; }
  node "$root/scripts/readme-steps.mjs" write "$app"
  npx tsc --noEmit
  npx next build
  echo "::endgroup::"

  echo "::group::Every component, runtime only"
  # ouro-base is in the app already, from the README's steps above.
  items_json=()
  for item in "${items[@]}"; do items_json+=("$registry/r/$item.json"); done
  shadcn_add "${items_json[@]}"
  # Core's A2UI module arrives as one file with no relative imports (scripts/core-bundle.mts), so the
  # type check and build below prove a default create-next-app, without allowImportingTsExtensions, takes it.
  node -e 'if (require("./tsconfig.json").compilerOptions.allowImportingTsExtensions) throw new Error("create-next-app now sets allowImportingTsExtensions, so this app no longer proves the default needs none")'
  a2ui_core=$(find src -name a2ui-core.ts)
  [ -n "$a2ui_core" ] || { echo "a2ui-surface did not install a2ui-core.ts"; exit 1; }
  if grep -nE 'from "\./[^"]*\.m?tsx?"' "$a2ui_core"; then echo "$a2ui_core imports a relative .ts or .mts path"; exit 1; fi
  echo "::endgroup::"

  echo "::group::Every component from Server Components"
  # test/install-fixture-next: app/layout.tsx, app/page.tsx and the sections in
  # app/sections/<item>.tsx are Server Components (no "use client"). Each component's section
  # renders it (and its parts) with serializable props (elements, strings, a server action for
  # ConfirmDialog's onConfirm), and its `// expect: <pattern>` lines say what the prerendered
  # page must hold (grep basic regular expressions). The page renders app/sections/index.ts,
  # which this script writes from the section files. The layout wraps the app in
  # app/providers.tsx, the client file the README gives Next.js apps for
  # <OuroProvider linkComponent={Link}>, because next/link's Link can't cross from a Server
  # Component.
  cp -R "$root/test/install-fixture-next/." "$app/"
  for item in "${items[@]}"; do
    [ -f "src/app/sections/$item.tsx" ] || { echo "test/install-fixture-next/src/app/sections/$item.tsx is missing: every component renders from a Server Component section"; exit 1; }
  done
  node -e '
    const fs = require("node:fs");
    const names = fs.readdirSync("src/app/sections").filter((file) => file.endsWith(".tsx")).map((file) => file.slice(0, -4)).sort();
    const imports = names.map((name, index) => `import Section${index} from "./${name}";`);
    const list = names.map((name, index) => `  { name: "${name}", Section: Section${index} },`);
    fs.writeFileSync("src/app/sections/index.ts", `${imports.join("\n")}\n\nexport const sections = [\n${list.join("\n")}\n];\n`);
  '
  # The Composed UI guide's first A2UI card, pasted as a page and imported from a server page.
  mkdir -p src/app/a2ui-card src/app/a2ui-card-imported
  sed 's|@/registry/ouro/|@/|' "$root/test/fixtures/a2ui/first-card.tsx" > src/app/a2ui-card/page.tsx
  printf '%s\n' 'import FirstCard from "../a2ui-card/page";' '' 'export default function Page() {' '  return <FirstCard />;' '}' > src/app/a2ui-card-imported/page.tsx
  echo "::endgroup::"

  echo "::group::Type check, next build, and the install check"
  npx tsc --noEmit
  npx next build
  html=.next/server/app/index.html
  for section in src/app/sections/*.tsx; do
    patterns=$(sed -n 's|^// expect: ||p' "$section")
    [ -n "$patterns" ] || { echo "$section has no // expect: line"; exit 1; }
    while IFS= read -r pattern; do
      grep -q -- "$pattern" "$html" || { echo "the prerendered page has no \"$pattern\" ($section)"; exit 1; }
    done <<<"$patterns"
  done
  for card in a2ui-card a2ui-card-imported; do
    grep -q 'Lemon orzo' ".next/server/app/$card.html" || { echo "the prerendered /$card page does not draw the Composed UI guide's A2UI card"; exit 1; }
  done
  node "$root/scripts/install-check.mjs" "$app" next runtime
  echo "::endgroup::"
  exit 0
fi

# A dropped raw fetch as shadcn reports it: a component file it could not fetch, or the root registry.json
# whose body ended early ("TypeError: terminated"). A missing file reports a 404 instead, and fails at once.
raw_fetch_dropped() {
  if grep -q 'RegistrySourceFileError' "$1" && grep -q 'could not fetch from raw.githubusercontent.com' "$1"; then return 0; fi
  if grep -q 'Failed to read source registry file at' "$1" && grep -Eq 'TypeError: (terminated|fetch failed)|ECONNRESET|ETIMEDOUT|other side closed|socket hang up' "$1"; then return 0; fi

  # Shadcn can omit the HTTP status. A retry notice alone says nothing about the final read.
  [ -n "${OURO_ADD_SHA:-}" ] && [ -n "$2" ] && [ -s "$OURO_FETCH_LOG" ] || return 1
  grep -Fxq "RegistrySourceFileError: Failed to read GitHub source file \"$2\" from ourostack/ouro-ui#$OURO_ADD_TAG." "$1" || return 1
  local status
  status=$(awk -v url="https://raw.githubusercontent.com/ourostack/ouro-ui/$OURO_ADD_SHA/$2" '$2 == url { last = $1 } END { print last }' "$OURO_FETCH_LOG") || return 1
  [ -n "$status" ] || return 1
  echo "Final raw read of $2: $status"
  [[ "$status" == 5[0-9][0-9] ]]
}

# shadcn add fetches each file, the root registry.json included, from raw.githubusercontent.com, and a fetch
# drops now and then, sometimes after its headers, mid-body. Two layers retry it. The preload
# (scripts/raw-fetch-retry-preload.mjs) retries each such request inside the shadcn process, so one dropped
# file costs one request, and reads a file the host refuses on every try from Git. This function then reruns the whole add for a failure the preload did not absorb,
# with a warning each time; any other failure stays red.
# Every add from GitHub goes through it (scripts/raw-fetch-retry.test.mjs holds that).
# With OURO_ADD_TAG and OURO_ADD_SHA, the release the addresses name and its commit, each attempt logs its raw
# reads to its own empty file, which is how raw_fetch_dropped knows what the last read of a file returned.
# Usage: add_retrying_raw_fetch <shadcn package spec> <address>...
add_retrying_raw_fetch() {
  local pin=$1 log="$registry/add.log" attempt=0 delays=(5 15) file
  local preload="$root/scripts/raw-fetch-retry-preload.mjs"
  shift
  while :; do
    if [ -n "${OURO_ADD_SHA:-}" ]; then
      local -x OURO_FETCH_LOG="$registry/add-fetches.$attempt"
      : > "$OURO_FETCH_LOG"
    fi
    if NODE_OPTIONS="${NODE_OPTIONS:+$NODE_OPTIONS }--import=$preload" npx --yes "$pin" add --yes "$@" 2>&1 | tee "$log"; then return 0; fi
    file=$(sed -n -e 's/.*Failed to read GitHub source file "\([^"]*\)".*/\1/p' -e 's/.*Failed to read source registry file at \([^ ]*\)\..*/\1/p' "$log" | head -n 1)
    raw_fetch_dropped "$log" "$file" || return 1
    [ "$attempt" -lt "${#delays[@]}" ] || return 1
    echo "::warning::shadcn could not fetch ${file:-a file} from raw.githubusercontent.com (attempt $((attempt + 1)) of $((${#delays[@]} + 1)) failed); retrying the same add in ${delays[$attempt]}s"
    sleep "${delays[$attempt]}"
    attempt=$((attempt + 1))
  done
}

if [ "$variant" = github ]; then
  # The released components, checked by the release's own harness: its fixture app, shadcn pin and
  # install check, from the tag's tree. Main's harness can move on in ways an older release does not
  # satisfy, and release.yml needs this job to pass on main before the next release can fix that.
  evidence=
  if [ -n "${OURO_GITHUB_REF:-}" ]; then
    # A named ref, a tag (peeled) or a branch and never both, which must name OURO_GITHUB_SHA before the install and
    # after it, however it ends. Everything the run shows goes into OURO_INSTALL_EVIDENCE for release.yml's proof to
    # read (#6855): the stage reached, how it ended, what the ref named before and after, each raw read, the items,
    # the app's @base-ui/react, its files and components.json after the add, and each check's output.
    tag=$OURO_GITHUB_REF want=${OURO_GITHUB_SHA:-} evidence=${OURO_INSTALL_EVIDENCE:-}
    [[ "$want" =~ ^[0-9a-f]{40}$ ]] || { echo "OURO_GITHUB_REF $tag needs OURO_GITHUB_SHA, the full commit it must name (got '$want')."; exit 1; }
    [ -n "$evidence" ] || { echo "OURO_GITHUB_REF $tag needs OURO_INSTALL_EVIDENCE, the folder for what the install shows."; exit 1; }
    mkdir -p "$evidence"
    checkout=$root
    names() {
      local lines
      lines=$(git -C "$checkout" ls-remote origin "refs/tags/$tag" "refs/tags/$tag^{}" "refs/heads/$tag") || return 1
      if grep -q "refs/tags/$tag" <<<"$lines" && grep -q "refs/heads/$tag" <<<"$lines"; then echo "ambiguous"; return 0; fi
      awk -v peeled="refs/tags/$tag^{}" '$2 == peeled { p = $1 } { a = $1 } END { print (p != "" ? p : a) }' <<<"$lines"
    }
    record_end() {
      local code=$?
      echo "after $(names || echo unreadable)" >> "$evidence/refs"
      echo "$code" > "$evidence/exit"
    }
    trap record_end EXIT
    echo fetch > "$evidence/stage"
    named=$(names) || { echo "Could not read what $tag names."; exit 1; }
    echo "before $named" > "$evidence/refs"
    [ "$named" = "$want" ] || { echo "$tag names '${named:-nothing}', not $want: nothing is installed."; exit 1; }
    "$root/scripts/retry.sh" git -C "$root" fetch --quiet --depth=1 origin "$want"
    export OURO_EXPECT_SHA=$want OURO_FETCH_LOG=$evidence/fetches
    : > "$OURO_FETCH_LOG"
    harness="$registry/tag"
    mkdir -p "$harness"
    # Through a file, not a pipe: tar may stop at the archive's end marker while git still writes its padding, and under
    # pipefail git's SIGPIPE ended the install (status 141).
    git -C "$root" archive -o "$registry/tag.tar" "$want"
    tar -x -f "$registry/tag.tar" -C "$harness"
  else
    tag=$(node "$root/scripts/latest-release.mjs")
    git -C "$root" rev-parse -q --verify "refs/tags/$tag^{commit}" >/dev/null || "$root/scripts/retry.sh" git -C "$root" fetch --quiet --depth=1 origin "refs/tags/$tag:refs/tags/$tag"
    harness="$registry/tag"
    mkdir -p "$harness"
    # Through a file, as in ref mode: tar may stop at the archive's end marker while git still writes its padding.
    git -C "$root" archive -o "$registry/tag.tar" "$tag"
    tar -x -f "$registry/tag.tar" -C "$harness"
  fi
  # A stage's command, its output kept in the evidence folder when there is one.
  stage() {
    local name=$1
    shift
    if [ -z "$evidence" ]; then "$@"; return; fi
    echo "$name" > "$evidence/stage"
    "$@" 2>&1 | tee "$evidence/$name"
  }
  # The tag's scripts run on the tag's own dependencies (postcss, typescript), from its lockfile.
  echo "::group::$tag's dependencies, from its lockfile"
  (cd "$harness" && pnpm install --frozen-lockfile --ignore-scripts)
  echo "::endgroup::"
  tag_shadcn=$(grep -m1 -oE 'shadcn@[0-9]+\.[0-9]+\.[0-9]+' "$harness/scripts/install-test.sh")
  echo "::group::Fixture app, as $tag has it"
  cp -R "$harness/test/install-fixture/." "$app/"
  cd "$app"
  npm install --no-audit --no-fund
  shadcn_init "$tag_shadcn"
  echo "::endgroup::"
  echo "::group::Every component in $tag from GitHub at that tag"
  # shellcheck disable=SC2207 # item names have no spaces
  released=($(node -e 'for (const item of require(process.argv[1]).items) if (item.type === "registry:ui") console.log(item.name)' "$harness/registry.json"))
  [ "${#released[@]}" -gt 0 ] || { echo "$tag's registry.json lists no component"; exit 1; }
  addresses=("ourostack/ouro-ui/ouro-base#$tag")
  for item in "${released[@]}"; do addresses+=("ourostack/ouro-ui/$item#$tag"); done
  if [ -n "$evidence" ]; then printf '%s\n' ouro-base "${released[@]}" > "$evidence/items"; fi
  stage add add_retrying_raw_fetch "$tag_shadcn" "${addresses[@]}"
  if [ -n "$evidence" ]; then node -p 'require("@base-ui/react/package.json").version' > "$evidence/base-ui"; fi
  if [ -n "$evidence" ]; then
    # What the add wrote, each file's bytes and path, and the aliases it wrote them under: the proof checks that every
    # file the registry installs is there, which the downloads alone do not show.
    node -e '
      const fs = require("node:fs");
      const list = (dir) =>
        fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
          const path = dir === "." ? entry.name : `${dir}/${entry.name}`;
          if (entry.isDirectory()) return ["node_modules", ".git"].includes(entry.name) ? [] : list(path);
          return entry.isFile() ? [`${fs.statSync(path).size} ${path}`] : [];
        });
      console.log(list(".").sort().join("\n"));
    ' > "$evidence/installed"
    cp components.json "$evidence/components.json"
    # The paths its aliases resolve through (`~/*` to `./src/*` in the fixture app), from its tsconfig files.
    node -e '
      const fs = require("node:fs");
      const paths = {};
      for (const file of ["tsconfig.json", "tsconfig.app.json"]) if (fs.existsSync(file)) Object.assign(paths, JSON.parse(fs.readFileSync(file, "utf8")).compilerOptions?.paths ?? {});
      console.log(JSON.stringify(paths));
    ' > "$evidence/paths" || echo unreadable > "$evidence/paths"
  fi
  echo "::endgroup::"
  echo "::group::Type check, build and $tag's runtime checks"
  stage tsc npx tsc -b
  stage build npx vite build
  # The tag's runtime_only, as its install-test.sh defines it, with its own Vitest pin: its install
  # check, no test file added, and nothing for `vitest run` to find. root is the tag's tree from here.
  unset -f runtime_only
  # shellcheck source=/dev/null # the tag's definitions, read from its own script
  source <(sed -n -e '/^vitest=(/p' -e '/^runtime_only() {$/,/^}$/p' "$harness/scripts/install-test.sh")
  declare -F runtime_only >/dev/null || { echo "$tag's scripts/install-test.sh defines no runtime_only"; exit 1; }
  root=$harness
  stage runtime runtime_only shadcn
  echo "::endgroup::"
  if [ -n "$evidence" ]; then echo passed > "$evidence/stage"; fi
  exit 0
fi

if [ "$variant" = current ]; then
  # An app on the newest release, updated to this commit by Ouro Current exactly as a product is: keepRepo opens its
  # pull request in a GitHub in memory holding the app (scripts/current/local-update.mjs), and its change is written
  # back. Components alone are not an update: the app's stylesheet moves to an import of this commit's ouro-base file,
  # so it has what this commit's ouro-base adds (#1843's `--radius-ouro-*`, which `rounded-ouro-*` reads), and an app
  # already on this commit whose stylesheet is behind must get it too.
  from=${OURO_CURRENT_FROM:-$(node "$root/scripts/latest-release.mjs")}
  git -C "$root" rev-parse -q --verify "refs/tags/$from^{commit}" >/dev/null || "$root/scripts/retry.sh" git -C "$root" fetch --quiet --depth=1 origin "refs/tags/$from:refs/tags/$from"
  harness="$registry/tag"
  mkdir -p "$harness"
  git -C "$root" archive "$from" test/install-fixture scripts/install-test.sh registry.json | tar -x -C "$harness"
  tag_shadcn=$(grep -m1 -oE 'shadcn@[0-9]+\.[0-9]+\.[0-9]+' "$harness/scripts/install-test.sh")
  echo "::group::An app on $from: its fixture, ouro-base and every component from GitHub at that tag"
  cp -R "$harness/test/install-fixture/." "$app/"
  cd "$app"
  npm install --no-audit --no-fund
  shadcn_init "$tag_shadcn"
  # shellcheck disable=SC2207 # item names have no spaces
  released=($(node -e 'for (const item of require(process.argv[1]).items) if (item.type === "registry:ui") console.log(item.name)' "$harness/registry.json"))
  [ "${#released[@]}" -gt 0 ] || { echo "$from's registry.json lists no component"; exit 1; }
  addresses=("ourostack/ouro-ui/ouro-base#$from")
  for item in "${released[@]}"; do addresses+=("ourostack/ouro-ui/$item#$from"); done
  # Scope reuse of the tag lookup and its registry.json to this add. Every source file still comes from GitHub.
  current_git=$(command -v git)
  current_sha=$(git -C "$root" rev-parse "refs/tags/$from^{commit}")
  PATH="$root/scripts/current/registry-git:$PATH" OURO_CURRENT_GIT="$current_git" OURO_CURRENT_REFS="$registry/current-refs" \
    OURO_CURRENT_TAG="$from" OURO_CURRENT_SHA="$current_sha" OURO_ADD_TAG="$from" OURO_ADD_SHA="$current_sha" \
    add_retrying_raw_fetch "$tag_shadcn" "${addresses[@]}"
  # The install record a product keeps, as Ouro Current reads it: every file the CLI wrote, at $from.
  node "$root/scripts/current/local-update.mjs" "$app" --record "$from"
  css=$(node -e 'console.log(require("./components.json").tailwind.css)')
  cp "$css" "$registry/stylesheet.from.css"
  echo "::endgroup::"

  node "$root/scripts/registry.mts" --out "$registry/registry.json" --deps "$registry/r/{name}.json"
  "${shadcn[@]}" build "$registry/registry.json" --output "$registry/r" --cwd "$root"
  # The update's outcome, which must be a pull request: its state, title, notes and the files it changed.
  current_update() {
    node "$root/scripts/current/local-update.mjs" "$app" --to next --registry "$registry/registry.json" | tee "$registry/update.json"
    node -e 'const done = require(process.argv[1]); if (done.state !== "pr") { console.error(`Ouro Current opened no pull request: ${done.state} ${done.reason ?? ""}`); process.exit(1); }' "$registry/update.json"
  }

  echo "::group::Ouro Current updates the app from $from to this commit"
  current_update
  # The stylesheet now imports ouro-base's own file, which is this commit's, beside it.
  grep -qF '@import "./ouro/ouro-base.css";' "$css" || { echo "Ouro Current did not move the stylesheet to an import of ouro-base's own file"; exit 1; }
  cmp "$(dirname "$css")/ouro/ouro-base.css" "$root/registry/ouro/theme/ouro-base.css" || { echo "ouro-base's own file is not this commit's"; exit 1; }
  node "$root/scripts/install-check.mjs" --theme-item "$css" "$registry/registry.json" ouro-base
  node "$root/scripts/install-check.mjs" --sources "$app" "$root"
  echo "::endgroup::"

  echo "::group::An app already on this commit whose stylesheet is still $from's"
  cp "$css" "$registry/stylesheet.updated.css"
  cp "$registry/stylesheet.from.css" "$css"
  if node "$root/scripts/install-check.mjs" --theme-item "$css" "$registry/registry.json" ouro-base > /dev/null 2>&1; then
    echo "$from's stylesheet already has everything this commit's ouro-base adds, so this case has nothing to update."
    cp "$registry/stylesheet.updated.css" "$css"
  else
    current_update
    # It moves to ouro-base's own file, as the release update did, and has everything this commit's ouro-base adds.
    grep -qF '@import "./ouro/ouro-base.css";' "$css" || { echo "the stylesheet does not import ouro-base's own file"; exit 1; }
    node "$root/scripts/install-check.mjs" --theme-item "$css" "$registry/registry.json" ouro-base
  fi
  echo "::endgroup::"

  echo "::group::Type check, build, and the shipped tests that read the theme's radius steps"
  # Ouro Current moves component files, not the app's package.json, so an npm package a component gained since $from
  # (Composer's rich mode loads Lexical) is added the way the shadcn CLI adds it on an install.
  # shellcheck disable=SC2207 # package specs have no spaces
  gained=($(node -e 'const have = require("./package.json"); const want = new Set(); for (const item of require(process.argv[1]).items) for (const dep of item.dependencies ?? []) { const at = dep.lastIndexOf("@"); const name = dep.slice(0, at); if (!(have.dependencies?.[name] ?? have.devDependencies?.[name])) want.add(dep); } console.log([...want].join("\n"))' "$registry/registry.json"))
  [ "${#gained[@]}" -eq 0 ] || npm install --no-audit --no-fund "${gained[@]}"
  npx tsc -b
  npx vite build
  cp -R "$root/test/install-fixture-tests/." "$app/"
  # Pin the test tooling to this repository's tested versions before adding -tests items, as shadcn and ouro do (#5220).
  pin_test_tools
  cp package.json "$registry/package.before.json"
  # The -tests items whose tests compare a component's corners with Ouro's radius steps, through a probe that
  # wears a `rounded-ouro-*` class or reads `--radius-ouro-*`; the components are left as Ouro Current wrote them.
  # shellcheck disable=SC2207 # item names have no spaces
  # Each file's item is its component's (its folder's) -tests item: lightbox.fit.test.tsx ships in lightbox-tests.
  radius_tests=($( (grep -rlE --include='*.test.tsx' -e '--radius-ouro|className = "absolute rounded-ouro-' "$root/registry/ouro/components" || true) | sort -u))
  [ "${#radius_tests[@]}" -gt 0 ] || { echo "no shipped test compares a component's corners with Ouro's radius steps"; exit 1; }
  test_files=()
  for file in "${radius_tests[@]}"; do test_files+=("${file##*/}"); done
  # shellcheck disable=SC2207 # item names have no spaces
  test_items=($(for file in "${radius_tests[@]}"; do dir="${file%/*}"; echo "$registry/r/${dir##*/}-tests.json"; done | sort -u))
  shadcn_add "${test_items[@]}"
  cmp package.json "$registry/package.before.json" || { echo "adding -tests items changed package.json"; diff "$registry/package.before.json" package.json || true; exit 1; }
  node "$root/scripts/install-check.mjs" --sources "$app" "$root"
  # In Playwright's image (OURO_SYSTEM_PACKAGES=image) the browser system packages are already there, so never run apt.
  current_deps=(${CI:+--with-deps})
  if [ "${OURO_SYSTEM_PACKAGES:-}" = image ]; then
    current_deps=()
  fi
  npx playwright install ${current_deps[@]+"${current_deps[@]}"} chromium
  npx vitest run --project ouro-chromium "${test_files[@]}"
  echo "::endgroup::"
  exit 0
fi

if [ -n "${OURO_REUSE_APP:-}" ] || [ -n "${OURO_CHECK_ONLY:-}" ]; then
  # The app a prepare job installed and checked (OURO_PREPARE_ONLY), restored at this same path.
  cd "$app"
elif [ -n "${OURO_DELTA:-}" ]; then
  # A base (OURO_BASE_ONLY) restored at this same path: its stylesheet and package.json are what
  # the later-adds check proved unchanged, so they are the "before" copies the tests' add is held to.
  cd "$app"
  cp src/index.css "$registry/index.before.css"
  cp package.json "$registry/package.before.json"
  node "$root/scripts/registry.mts" --out "$registry/registry.json" --deps "$registry/r/{name}.json"
  "${shadcn[@]}" build "$registry/registry.json" --output "$registry/r" --cwd "$root"
else
echo "::group::Fixture app"
cp -R "$root/test/install-fixture/." "$app/"
cd "$app"
npm install --no-audit --no-fund
shadcn_init
echo "::endgroup::"


if [ "$variant" = namespace ]; then
  echo "::group::@ouro/dialog from the namespace, served locally"
  tag=$(node "$root/scripts/latest-release.mjs")
  "$root/scripts/namespace.sh" "$registry/r" "$tag" "$registry/tag"
  # ouro-base and everything dialog installs in this release, from the built items.
  # shellcheck disable=SC2207 # item names have no spaces
  closure=($(node -e '
    const dir = process.argv[1];
    const seen = new Set();
    const visit = (name) => {
      if (seen.has(name)) return;
      seen.add(name);
      for (const dep of require(dir + "/" + name + ".json").registryDependencies ?? []) {
        if (!dep.startsWith("@ouro/")) throw new Error(name + " depends on " + dep + ", outside the namespace");
        visit(dep.slice(6));
      }
    };
    visit("ouro-base");
    visit("dialog");
    console.log([...seen].join("\n"));
  ' "$registry/r"))
  for item in "${closure[@]}"; do
    # An item with a message names the release it came from (a helper has no message).
    node -e 'const i = require(process.argv[1]); if (i.docs && !i.docs.endsWith(` Ouro UI ${process.argv[2]}.`)) throw new Error(`${i.name} does not name ${process.argv[2]}: ${i.docs.slice(-40)}`)' "$registry/r/$item.json" "$tag"
  done
  python3 -m http.server 8765 --bind 127.0.0.1 --directory "$registry" 2>"$registry/served.log" &
  server=$!
  trap 'kill $server' EXIT
  for _ in $(seq 50); do curl -sf http://127.0.0.1:8765/r/registry.json >/dev/null && break; sleep 0.2; done
  node -e 'const f = "components.json"; const c = JSON.parse(require("fs").readFileSync(f, "utf8"));
    c.registries = { "@ouro": "http://127.0.0.1:8765/r/{name}.json" };
    require("fs").writeFileSync(f, JSON.stringify(c, null, 2) + "\n");'
  shadcn_add @ouro/ouro-base @ouro/dialog
  for item in "${closure[@]}"; do
    grep -q "GET /r/$item.json" "$registry/served.log" || { echo "$item did not resolve through @ouro"; exit 1; }
  done
  if grep -E "GET /r/(ouro-testing|[a-z0-9-]+-tests)\.json" "$registry/served.log"; then echo "@ouro/dialog pulled in a tests item"; exit 1; fi
  for path in components/ouro/dialog/dialog.tsx components/ouro/sheet/sheet.tsx lib/ouro/cn.ts; do
    test -f "src/$path" || { echo "missing src/$path"; exit 1; }
  done
  for path in lib/ouro/testing components/ouro/dialog/dialog.test.tsx components/ouro/dialog/dialog.stories.tsx; do
    if test -e "src/$path"; then echo "@ouro/dialog added src/$path"; exit 1; fi
  done
  grep -q -- "--ouro-spring-duration" src/index.css || { echo "ouro-base did not reach src/index.css"; exit 1; }
  # What @ouro served is the release: every installed file equals the tag's source.
  node "$root/scripts/install-check.mjs" --sources "$app" "$registry/tag"
  cat > src/App.tsx <<'EOF'
import { Dialog } from "~/components/ouro/dialog/dialog";

export function App() {
  return <Dialog title="Namespace" open onOpenChange={() => {}}>Installed from @ouro.</Dialog>;
}
EOF
  echo "::endgroup::"
  echo "::group::Type check and build"
  npx tsc -b
  npx vite build
  echo "::endgroup::"
  exit 0
fi

echo "::group::Registry copy with local dependencies"
node "$root/scripts/registry.mts" --out "$registry/registry.json" --deps "$registry/r/{name}.json"
"${shadcn[@]}" build "$registry/registry.json" --output "$registry/r" --cwd "$root"
echo "::endgroup::"

if [ "$variant" = upgrade ]; then
  # Runs step <n> of UPGRADING.md, the note README.md, the site and the release notes show,
  # exactly as written, except that each ourostack/ouro-ui/<item>#v0.2.0 address is this
  # commit's built item file and the CLI is pinned and non-interactive.
  note_step() {
    node "$root/scripts/upgrade-note.mjs" commands "$1" --shadcn "${shadcn[*]}" --address "$registry/r/{name}.json" >"$registry/step-$1.sh"
    bash -ex "$registry/step-$1.sh"
  }
  # Moves the app in the current folder from src/ to app/, the layout Spoonjoy uses: the
  # folder and every config path, so the ~/* alias points at ./app/*.
  to_app_layout() {
    if [ -d src ]; then
      mkdir -p app
      cp -R src/. app/
      mv src "$(mktemp -d)/"
    fi
    local file
    for file in tsconfig.json tsconfig.app.json vite.config.ts index.html vitest.config.ts .storybook/main.ts components.json; do
      if [ -f "$file" ]; then perl -pi -e 's{(["/.])src/}{$1app/}g; s{"src"}{"app"}g; s{"\./src"}{"./app"}g' "$file"; fi
    done
  }
  # Makes the app in the current folder a v0.1.0 app: dialog from GitHub at #v0.1.0 (which
  # brings button and sheet), the v0.1.0 test setup, and a test and Vitest project of its own.
  # <base> is the layout's folder (src or app).
  v010_app() {
    local upgrade_git started=$SECONDS
    upgrade_git=$(command -v git)
    echo "Starting $1/ v0.1.0 add"
    if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then echo "### $1/ v0.1.0 add" >> "$GITHUB_STEP_SUMMARY"; fi
    # Bound only the public ref lookup. A nonzero exit still selects shadcn's own fallback.
    PATH="$root/scripts/upgrade-git:$PATH" OURO_UPGRADE_GIT="$upgrade_git" \
      OURO_ADD_TAG=v0.1.0 OURO_ADD_SHA=6a5b2b8e6799774683ce90d854e9fc7b9e008b3d \
      add_retrying_raw_fetch "${shadcn[2]}" "ourostack/ouro-ui/dialog#v0.1.0"
    echo "Finished $1/ v0.1.0 add in $((SECONDS - started))s"
    cp -R "$root/test/install-fixture-tests/." .
    cp -R "$root/test/install-fixture-upgrade/." .
    if [ "$1" = app ]; then to_app_layout; fi
    npx tsc -b
    npx vite build
    npx vitest run --project app
    local found
    found=$(ls "$1/components/ouro" | tr '\n' ' ')
    [ "$found" = "button dialog sheet " ] || { echo "v0.1.0 dialog installed: $found"; exit 1; }
  }
  # After an upgrade: the app type checks, builds and runs its own test with its own config;
  # it has the same Ouro components as before; no v0.1.0 @theme inline token line
  # (`--ouro-x: var(--ouro-x);`, `--color-ouro-backdrop-color: var(--ouro-backdrop-color);`)
  # is left in the CSS file components.json names. <base> is the layout's folder.
  upgraded() {
    npx tsc -b
    npx vite build
    grep -q 'name: "app"' vitest.config.ts || { echo "the upgrade removed the app's Vitest project"; exit 1; }
    npx vitest run --project app
    local now css
    # Folders only: the index of the parts, README.md, sits beside them.
    now=$(cd "$1/components/ouro" && ls -d */ | tr -d '/' | sort | tr '\n' ' ')
    # Button shows a disabled reason in a tooltip, so button-tests brings tooltip-tests, whose stories install the components they show.
    [ "$now" = "button dialog field form kbd menu popover radio-group select sheet text text-field tooltip " ] || { echo "the upgrade changed the component folders: $now"; exit 1; }
    css=$(node -p 'require("./components.json").tailwind.css')
    if grep -En -- '^[[:space:]]*--(color-)?ouro-[a-z-]+:[[:space:]]*var\(--ouro-[a-z-]+\);' "$css"; then
      echo "$css still maps an Ouro token through @theme inline"; exit 1
    fi
  }
  # After step 3: no Ouro test, story or spec file and no test kit is left.
  no_ouro_tests() {
    local left
    left=$(find "$1/components/ouro" "$1/lib/ouro" e2e \( -name '*.test.ts' -o -name '*.test.tsx' -o -name '*.test-d.ts' -o -name '*.stories.tsx' -o -name '*.spec.ts' \) 2>/dev/null || true)
    [ -z "$left" ] || { echo "step 3 left Ouro test files:"; echo "$left"; exit 1; }
    test ! -e "$1/lib/ouro/testing" || { echo "step 3 left $1/lib/ouro/testing"; exit 1; }
  }
  # Step 3's prose: remove the ouroTestProjects import and call from the Vitest config.
  drop_ouro_projects() {
    grep -v ouroTestProjects vitest.config.ts >vitest.config.next.ts
    mv vitest.config.next.ts vitest.config.ts
  }

  echo "::group::app/ layout: a fresh app with ~/* aliases on ./app/*"
  layout="$app-app-layout"
  mkdir -p "$layout"
  cp -R "$root/test/install-fixture/." "$layout/"
  cd "$layout"
  to_app_layout
  npm install --no-audit --no-fund
  shadcn_init
  node -e 'const c = require("./components.json"); if (!c.tailwind.css.startsWith("app/")) throw new Error(`components.json css is ${c.tailwind.css}`)'
  echo "::endgroup::"

  echo "::group::Step 1 stops when it finds no Ouro component"
  cp package.json "$registry/package.before.json"
  if note_step 1 >"$registry/empty.log" 2>&1; then cat "$registry/empty.log"; echo "step 1 ran in an app with no Ouro components"; exit 1; fi
  cat "$registry/empty.log"
  grep -q "No Ouro components in .*/app/components/ouro" "$registry/empty.log" || { echo "step 1 did not say why it stopped"; exit 1; }
  if grep -q " add " "$registry/empty.log"; then echo "step 1 called shadcn add"; exit 1; fi
  test ! -e app/components/ouro && test ! -e app/lib/ouro || { echo "step 1 changed the app"; exit 1; }
  cmp -s package.json "$registry/package.before.json" || { echo "step 1 changed package.json"; exit 1; }
  echo "::endgroup::"

  echo "::group::app/ layout: v0.1.0, then steps 1 to 3"
  v010_app app
  note_step 1
  note_step 2
  note_step 3
  drop_ouro_projects
  upgraded app
  no_ouro_tests app
  echo "::endgroup::"

  echo "::group::src/ layout: v0.1.0"
  cd "$app"
  v010_app src
  bare="$app-without-tests"
  mkdir -p "$bare"
  cp -R "$app/." "$bare/"
  echo "::endgroup::"

  echo "::group::src/ layout: steps 1 and 2, keeping the tests"
  note_step 1
  note_step 2
  upgraded src
  for path in components/ouro/dialog/dialog.test.tsx components/ouro/sheet/sheet.stories.tsx lib/ouro/testing/vitest.ts; do
    test -f "src/$path" || { echo "the upgrade did not keep src/$path"; exit 1; }
  done
  echo "::endgroup::"

  echo "::group::src/ layout: steps 1 to 3, without Ouro's tests"
  cd "$bare"
  note_step 1
  note_step 2
  note_step 3
  drop_ouro_projects
  upgraded src
  no_ouro_tests src
  echo "::endgroup::"
  exit 0
fi

if [ "$variant" = ouro ]; then
  if git -C "$root" cat-file -e "$ref:registry.json" 2>/dev/null; then
    echo "::group::ouro-theme from GitHub at $ref"
    add_retrying_raw_fetch "${shadcn[2]}" "ourostack/ouro-ui/ouro-theme#$ref"
  else
    echo "::group::ouro-theme from this commit's registry ($ref commits no registry.json, as main does not)"
    shadcn_add "$registry/r/ouro-theme.json"
  fi
  echo "::endgroup::"
fi

echo "::group::ouro-base, once"
if [ "$variant" = shadcn ]; then
  # A theme with no field border color and no radius scale: ouro-base must add them.
  node "$root/scripts/install-check.mjs" --strip-field-tokens src/index.css
fi
shadcn_add "$registry/r/ouro-base.json"
echo "::endgroup::"

echo "::group::Every component, runtime only"
# No component depends on ouro-base, so this add must leave the stylesheet as it is.
cp src/index.css "$registry/index.after-base.css"
items_json=()
for item in "${items[@]}"; do items_json+=("$registry/r/$item.json"); done
shadcn_add "${items_json[@]}"
cmp src/index.css "$registry/index.after-base.css" || { echo "adding the components changed src/index.css"; diff "$registry/index.after-base.css" src/index.css || true; exit 1; }
echo "::endgroup::"

if [ "$variant" = shadcn ]; then
  echo "::group::Stock shadcn button beside Ouro's"
  # With the stock dialog, which the checks below read.
  shadcn_add button dialog
  cat > src/App.tsx <<'EOF'
import { Button as OuroButton } from "~/components/ouro/button/button";
import { Button } from "~/components/ui/button";

export function App() {
  return (
    <main>
      <Button>shadcn</Button>
      <OuroButton>Ouro</OuroButton>
    </main>
  );
}
EOF
  echo "::endgroup::"

  # What the docs say of this CLI, checked where it runs (docs/guides/installing.md, the
  # switching page and AGENTS.md cite these lines).
  echo "::group::What the docs say of shadcn's own files"
  # --ouro-layer's 50 is the z-index of shadcn's own overlay and popup.
  [ "$(grep -c 'z-50' src/components/ui/dialog.tsx)" -ge 2 ] || { echo "shadcn's stock dialog no longer puts its overlay and popup at z-50"; exit 1; }
  # With "rsc": false, transform-rsc is meant to drop "use client", but its pattern never matches
  # a directive followed by a semicolon: each Ouro file that starts with "use client"; keeps it.
  node -e 'if (require("./components.json").rsc !== false) throw new Error("components.json has no \"rsc\": false")'
  kept=0
  for source in "$root"/registry/ouro/components/ouro/*/*.tsx; do
    head -n 1 "$source" | grep -qx '"use client";' || continue
    installed="src/components/ouro/${source#"$root/registry/ouro/components/ouro/"}"
    [ -f "$installed" ] || continue
    head -n 1 "$installed" | grep -qx '"use client";' || { echo "$installed lost \"use client\"; under \"rsc\": false"; exit 1; }
    kept=$((kept + 1))
  done
  [ "$kept" -gt 0 ] || { echo "no installed Ouro file starts with \"use client\";"; exit 1; }
  echo "$kept files kept \"use client\"; under \"rsc\": false"
  echo "::endgroup::"
fi

echo "::group::Type check, build, and no tests from the runtime items"
npx tsc -b
npx vite build
runtime_only "$variant"
echo "::endgroup::"

if [ "$variant" = shadcn ]; then
  # The React Router adapter the OuroProvider page prints, as an app copies it (with its own
  # alias for "@/"), type checked against React Router itself. --no-save leaves package.json
  # alone for the byte comparison below.
  echo "::group::The OuroProvider page's React Router adapter"
  npm install --no-save --no-audit --no-fund react-router@7.9.4
  node "$root/scripts/readme-steps.mjs" write-router "$app" "~/"
  npx tsc -b
  mv src/root.tsx src/components/ouro-router-link.tsx "$registry/"
  echo "::endgroup::"
fi

# The app's own setup, made after the first install: a rule of its own in the stylesheet (the
# README's way to raise --ouro-layer: a :root rule after the Ouro tokens, outside any @layer)
# and its test tools pinned to exact versions in package.json (axe-core among them, for the
# testing kit's audit), here the versions this repository runs. Then two more items: a component again with --overwrite (how an app
# updates one) and a tests item. Neither file may change by a byte: no item but ouro-base
# carries CSS, and a tests item names its tools without a version, so the CLI leaves a tool
# the app already has alone. The shipped tests below then run with this setup.
echo "::group::Later adds leave the app's stylesheet and package.json alone"
printf '\n:root {\n  --ouro-layer: 60;\n}\n\n/* The app'"'"'s own rule. */\n.app-own {\n  color: rebeccapurple;\n}\n' >>src/index.css
pin_test_tools
cp src/index.css "$registry/index.before.css"
cp package.json "$registry/package.before.json"
shadcn_add --overwrite "$registry/r/sheet.json" "$registry/r/button-tests.json"
cmp src/index.css "$registry/index.before.css" || { echo "a later add changed src/index.css"; diff "$registry/index.before.css" src/index.css || true; exit 1; }
cmp package.json "$registry/package.before.json" || { echo "a later add changed package.json"; diff "$registry/package.before.json" package.json || true; exit 1; }
test -f src/components/ouro/button/button.test.tsx || { echo "button-tests was not installed"; exit 1; }
node "$root/scripts/install-check.mjs" --layer-override src/index.css 60
npx vite build
grep -q -- "--ouro-layer:60" dist/assets/*.css || { echo "the built CSS lost the --ouro-layer override"; exit 1; }
echo "::endgroup::"
fi

[ -z "${OURO_BASE_ONLY:-}" ] || { echo "Prepared the base of the $variant app."; exit 0; }

if [ -z "${OURO_REUSE_APP:-}" ] && [ -z "${OURO_CHECK_ONLY:-}" ]; then
echo "::group::The testing setup and ouro-tests"
cp -R "$root/test/install-fixture-tests/." "$app/"
# The CLI writes the ~640 files one at a time in one process, about three minutes on a runner, so the
# items ouro-tests lists are added by two or four processes at once (add_part_count); the checks below judge the whole result,
# package.json's tools included.
mapfile -t test_items < <(node -e 'for (const item of require(process.argv[1]).registryDependencies) console.log(item)' "$registry/r/ouro-tests.json")
# Each add installs its devDependencies with npm, and npm installs running at once in one app race on
# package.json (#964: one read it empty and failed with EJSONPARSE; others can drop each other's additions). The stand-in npm first on PATH runs the real
# npm one at a time; the CLI's file writes stay parallel. An npm that a package's script starts while
# the lock is held sees OURO_SERIAL_NPM_HELD and runs at once, so it cannot wait on its own parent.
# An app restored from an earlier run records the built items it holds (.ouro-added.json); then only the
# items whose built content changed are added again, files of removed or moved items are deleted, and anything the plan cannot prove safe adds them all.
delta_mode=full
if [ -n "${OURO_DELTA:-}" ] && [ -f "$app/.ouro-added.json" ]; then
  delta_plan=$(node "$root/scripts/install-delta.mjs" plan "$registry/r" "$app/.ouro-added.json")
  delta_mode=$(node -e 'console.log(JSON.parse(process.argv[1]).mode)' "$delta_plan")
  if [ "$delta_mode" = incremental ]; then
    # Each item is added from a copy that depends only on the other items added again (install-delta.mjs prune).
    mapfile -t test_items < <(node -e 'for (const item of JSON.parse(process.argv[1]).items) console.log(item)' "$delta_plan" | node "$root/scripts/install-delta.mjs" prune "$registry/r" "$registry/delta")
    # Files an item stopped writing (a removed or moved item) go before the add, as a full add would not have them, and so do
    # the files of each item added again, so the add creates them: shadcn resolves an import wrongly when it updates a file (#2757).
    if ! node -e 'console.log(JSON.stringify(JSON.parse(process.argv[1]).remove))' "$delta_plan" | node "$root/scripts/install-delta.mjs" remove "$registry/r" "$app"; then
      echo "Install delta: a removed file does not map to the app; adding everything"
      delta_mode=full
    fi
  fi
  echo "Install delta: $delta_mode (${#test_items[@]} items to add) $(node -e 'console.log(JSON.parse(process.argv[1]).reason ?? "")' "$delta_plan")"
  if [ "$delta_mode" = full ]; then
    echo "the restored app does not match the built registry; start from the base"
    exit 75
  fi
fi
real_npm=$(command -v npm)
mkdir -p "$registry/serial-npm"
cat > "$registry/serial-npm/npm" <<EOF
#!/usr/bin/env bash
real_npm=$(printf '%q' "$real_npm")
lock=$(printf '%q' "$registry/serial-npm.lock")
if [ -n "\${OURO_SERIAL_NPM_HELD:-}" ]; then
  exec "\$real_npm" "\$@"
fi
until mkdir "\$lock" 2>/dev/null; do sleep 0.2; done
trap 'rmdir "\$lock" 2>/dev/null' EXIT
trap 'exit 130' INT TERM
status=0
OURO_SERIAL_NPM_HELD=1 "\$real_npm" "\$@" || status=\$?
exit "\$status"
EOF
chmod +x "$registry/serial-npm/npm"
# A full add of the shadcn variant with the nova preset runs in two processes; every other add runs in four. A hosted 4-core
# comparison of the full nova add measured two parts faster than four, with the same files. A part holds at least one item.
add_part_count() {
  local parts=4
  [ "$variant" != shadcn ] || [ "$preset" != nova ] || [ "$delta_mode" != full ] || parts=2
  [ "${#test_items[@]}" -ge "$parts" ] || parts=${#test_items[@]}
  echo "$parts"
}
# Adds test_items in add_part_count parts at once. Fails when a part cannot be split, comes out empty, fails, or has an unreadable log,
# after starting and reaping every part it could and printing every log it could read.
add_test_items() {
  local add_parts part add_failed=0 split_out
  local add_pids=()
  add_parts=$(add_part_count)
  for part in $(seq 0 $((add_parts - 1))); do
    if ! split_out=$(printf '%s\n' "${test_items[@]}" | node "$root/scripts/split-items.mjs" "$registry/r" "$add_parts" "$part") || [ -z "$split_out" ]; then
      echo "splitting the ouro-tests items for part $part failed"
      add_failed=1
      add_pids+=("")
      continue
    fi
    local part_items=()
    mapfile -t part_items <<< "$split_out"
    # Always --overwrite: parts that share the ax items skip a file another part wrote, and a part that skips one leaves the imports of
    # its tests unmapped (~/components/ax/* instead of ~/lib/ouro/ax/*; #4762).
    PATH="$registry/serial-npm:$PATH" "${shadcn[@]}" add --yes --overwrite "${part_items[@]}" > "$registry/add-$part.log" 2>&1 &
    add_pids+=($!)
  done
  for part in $(seq 0 $((add_parts - 1))); do
    [ -z "${add_pids[$part]}" ] || wait "${add_pids[$part]}" || add_failed=1
    [ -z "${add_pids[$part]}" ] || cat "$registry/add-$part.log" || add_failed=1
  done
  [ "$add_failed" -eq 0 ] || { echo "adding the ouro-tests items failed"; return 1; }
}
add_test_items
[ -z "${OURO_DELTA:-}" ] || node "$root/scripts/install-delta.mjs" write "$registry/r" "$app/.ouro-added.json"
cmp src/index.css "$registry/index.before.css" || { echo "ouro-tests changed src/index.css"; diff "$registry/index.before.css" src/index.css || true; exit 1; }
# The pinned tools keep their versions; ouro-tests may add only tools the app lacked.
node -e '
  const before = require(process.argv[1]).devDependencies;
  const after = require("./package.json").devDependencies;
  const changed = Object.keys(before).filter((name) => after[name] !== before[name]);
  if (changed.length > 0) throw new Error("ouro-tests changed the version of " + changed.map((name) => name + " (" + before[name] + " to " + after[name] + ")").join(", "));
' "$registry/package.before.json"
echo "::endgroup::"
fi

ax_shard="${OURO_AX_SHARD:-1/1}"
ax_first=1
[ "${ax_shard%%/*}" = 1 ] || ax_first=0
if [ -z "${OURO_REUSE_APP:-}" ] && [ -z "${OURO_SKIP_CHECKS:-}" ] && { [ -z "${OURO_CHECK_ONLY:-}" ] || [ "$ax_first" = 1 ]; }; then
echo "::group::Check the app with the shipped tests"
# The type check and the build read the same files and write nothing the other reads, so they run at once.
npx tsc -b &
tsc_pid=$!
build_status=0
npx vite build || build_status=$?
wait "$tsc_pid" || { echo "the type check of the app with the shipped tests failed"; exit 1; }
[ "$build_status" -eq 0 ] || { echo "the build of the app with the shipped tests failed"; exit "$build_status"; }
node "$root/scripts/install-check.mjs" "$app" "$variant" tests
echo "::endgroup::"
fi

# The Node-only tools, added by the CLI where it puts them. A strict app tsconfig with no Node types must
# pass with them installed beside the app's own files, each Ouro AX file must install once, the kit's
# tests must run in Node through the imports entry alone, the check's help must run, and Ouro Feel's probe
# must arrive unchanged. Only the shadcn/nova check job runs this (OURO_CHECK_ONLY, on an app it restored
# and may change: it saves nothing); vega does not change the Node-only tools and checks tsc, vite build
# and install-check above.
if [ -n "${OURO_CHECK_ONLY:-}" ] && [ "$variant" = shadcn ] && [ "${OURO_PRESET:-nova}" = nova ]; then
echo "::group::The Node-only tools where the CLI puts them: a strict type check, the kit's tests, the check's help"
# The check job restores the app without building a registry, so this builds this commit's, as the delta path does.
node "$root/scripts/registry.mts" --out "$registry/registry.json" --deps "$registry/r/{name}.json"
"${shadcn[@]}" build "$registry/registry.json" --output "$registry/r" --cwd "$root"
shadcn_add "$registry/r/ouro-check.json" "$registry/r/ouro-images.json" "$registry/r/ouro-ax.json" "$registry/r/ouro-ax-tests.json" "$registry/r/ouro-feel-probe.json"
npm pkg set "imports.#ouro-ax/*=./src/lib/ouro/ax/*"
if [ "$ax_first" = 1 ]; then
node "$root/scripts/install-check.mjs" --node-tools "$app"
npx tsc -b
fi
if [ "$ax_shard" = 1/2 ] || [ "$ax_shard" = 2/2 ]; then
  # Node shards whole files. X-ray alone takes most of the time, so share it by title instead.
  xray=scripts/ouro/ax/xray.test.mts
  ax_files=()
  for file in scripts/ouro/ax/*.test.mts; do
    if [ "$file" != "$xray" ]; then ax_files+=("$file"); fi
  done
  node --test --test-shard="$ax_shard" "${ax_files[@]}"
  # The first job also checks the app. Its share of X-ray is the shorter one; new cases default to the other.
  calls="^(the calling components' twins conform:|a call tool that breaks the component claims |a listening read's follow, fields and cursor:)"
  if [ "$ax_first" = 1 ]; then
    node --test --test-name-pattern="$calls" "$xray"
  else
    node --test --test-skip-pattern="$calls" "$xray"
  fi
else
  node --test --test-shard="$ax_shard" scripts/ouro/ax/*.test.mts
fi
if [ "$ax_first" = 1 ]; then
node scripts/ouro/check/check.ts --help
# Ouro Feel's probe arrives as the registry built it, a plain script the CLI leaves unchanged.
cmp scripts/ouro/feel/ouro-feel-probe.js "$root/registry/ouro/feel/ouro-feel-probe.js"
node --check scripts/ouro/feel/ouro-feel-probe.js
fi
echo "::endgroup::"
fi

[ -z "${OURO_CHECK_ONLY:-}" ] || { echo "Checked the $variant app with the shipped tests."; exit 0; }
[ -z "${OURO_PREPARE_ONLY:-}" ] || { echo "Prepared the $variant app; the shards run the shipped tests."; exit 0; }

# The shipped tests to run: every one, or a reduced run's (OURO_COMPONENTS), in one shard (OURO_SHARD).
# This stage's own start, in whole seconds (bash's own clock): read against OURO_CI_JOB_BUDGET_MS
# (ci.yml, the install-shard job's own timeout-minutes) so a stall below, in whichever of the shipped
# Vitest run or the shipped Playwright run reaches it, gets only what is actually left of the job's
# budget rather than assuming the whole of it is still there: install (ouro, nova, 3/3) ran its
# "Install test" step from 01:54:51Z to past the job's 30-minute limit with no test named, because the
# shipped Vitest run's stall reporter had no budget to tighten its five-minute fail threshold against
# (run 45307477177). Outside CI, OURO_CI_JOB_BUDGET_MS is unset and remaining_job_budget_ms prints
# nothing, so neither stage's timeout changes for a contributor's own run.
stage_started_at=$SECONDS
remaining_job_budget_ms() {
  [ -n "${OURO_CI_JOB_BUDGET_MS:-}" ] || return 0
  echo $(( OURO_CI_JOB_BUDGET_MS - (SECONDS - stage_started_at) * 1000 ))
}
vitest_filters=()
spec_filters=(e2e/ouro)
# A full run fails when it finds no test; a reduced run's filters may match none in a shard.
lenient_vitest=()
lenient_playwright=()
if [ -n "${OURO_COMPONENTS+set}" ]; then
  if [ -z "$OURO_COMPONENTS" ]; then
    echo "Reduced run with no component selected: this change cannot affect a shipped test, so none runs here."
    exit 0
  fi
  # Vitest and Playwright take path filters: each selected folder's tests and each selected stem's spec.
  # shellcheck disable=SC2207 # folder and spec names have no spaces
  vitest_filters=($(node "$root/scripts/test-impact.mjs" stories "$OURO_COMPONENTS" | tr ',' '\n' | sed 's|^\(.*\)$|components/ouro/\1/|'))
  # shellcheck disable=SC2207
  spec_filters=($(node "$root/scripts/test-impact.mjs" e2e "$OURO_COMPONENTS" | tr ' ' '\n' | sed -n 's|^registry/ouro/\(e2e/ouro/.*\.spec\.ts\)$|\1|p'))
  lenient_vitest=(--passWithNoTests)
  lenient_playwright=(--pass-with-no-tests)
  echo "Reduced run: the shipped tests of ${vitest_filters[*]:-no folder} and the specs ${spec_filters[*]:-(none)}."
fi
shard=()
[ -z "${OURO_SHARD:-}" ] || shard=(--shard="$OURO_SHARD")
# A sharded run (full or reduced) takes the shipped Vitest files and specs whose times here add up to
# its share (scripts/shard.mjs install and install-e2e): Vitest's own --shard counts files
# alphabetically, and Playwright's gave one shard the Chromium tests and the other the slower WebKit
# ones. Playwright runs a shard's tests one by one across its workers (--fully-parallel).
vitest_shard=(${shard[@]+"${shard[@]}"})
spec_shard=(${shard[@]+"${shard[@]}"})
if [ -n "${OURO_SHARD:-}" ]; then
  if [ -z "${OURO_COMPONENTS+set}" ]; then
    # shellcheck disable=SC2207 # the app's test paths have no spaces
    vitest_filters=($(node "$root/scripts/shard.mjs" install "$OURO_SHARD" .))
    # shellcheck disable=SC2207
    spec_filters=($(node "$root/scripts/shard.mjs" install-e2e "$OURO_SHARD" .))
    [ "${#vitest_filters[@]}" -gt 0 ] || { echo "Shard $OURO_SHARD has no shipped test file to run."; exit 1; }
    [ "${#spec_filters[@]}" -gt 0 ] || { echo "Shard $OURO_SHARD has no shipped spec to run."; exit 1; }
  else
    selected_vitest=(${vitest_filters[@]+"${vitest_filters[@]}"})
    selected_specs=(${spec_filters[@]+"${spec_filters[@]}"})
    filter_args=(--files ${selected_vitest[@]+"${selected_vitest[@]}"} --specs ${selected_specs[@]+"${selected_specs[@]}"})
    # shellcheck disable=SC2207 # the app's test paths have no spaces
    vitest_filters=($(node "$root/scripts/shard.mjs" install "$OURO_SHARD" . "${filter_args[@]}"))
    # shellcheck disable=SC2207
    spec_filters=($(node "$root/scripts/shard.mjs" install-e2e "$OURO_SHARD" . "${filter_args[@]}"))
  fi
  vitest_shard=()
  spec_shard=()
  echo "Shard $OURO_SHARD: ${#vitest_filters[@]} shipped Vitest files and ${#spec_filters[@]} specs, balanced by their measured times."
fi
if [ -n "${OURO_COMPONENTS+set}" ] && [ "${#vitest_filters[@]}" -eq 0 ] && [ "${#spec_filters[@]}" -eq 0 ]; then
  echo "Shard ${OURO_SHARD:-1/1} has no selected test or spec to run."
  exit 0
fi

# CI installs the browsers' system packages in the background while it builds the app
# (OURO_BROWSER_DEPS names the file their exit status lands in): wait for them, however long they
# take (the job's timeout bounds it), and install them here only after that install failed. A
# second apt beside one still running races it for dpkg's and the package lists' locks (#169's run
# 39759795561, #161's queue run 39764170430), so the browsers then install without --with-deps.
deps=(${CI:+--with-deps})
# In Playwright's image (OURO_SYSTEM_PACKAGES=image, as CI's jobs run) the browsers and their
# system packages are already there, and there is no apt to run.
if [ "${OURO_SYSTEM_PACKAGES:-}" = image ]; then
  deps=()
elif [ -n "${OURO_BROWSER_DEPS:-}" ]; then
  deps=()
  waited=0
  until [ -s "$OURO_BROWSER_DEPS" ]; do
    sleep 2
    waited=$((waited + 2))
    [ $((waited % 60)) -ne 0 ] || echo "Waiting for the background install of the browsers' system packages (${waited}s)."
  done
  if [ "$(cat "$OURO_BROWSER_DEPS")" != 0 ]; then
    echo "The background install of the browsers' system packages did not install them; installing them here."
    while [ -n "${CI:-}" ] && pgrep -x 'apt-get|apt|dpkg' > /dev/null; do sleep 2; done
    npx playwright install-deps chromium webkit
  fi
fi
# Any other apt on the runner is waited out before an install that may run apt itself.
while [ -n "${CI:-}" ] && pgrep -x 'apt-get|apt|dpkg' > /dev/null; do sleep 2; done

echo "::group::Shipped Vitest browser tests"
npx playwright install ${deps[@]+"${deps[@]}"} chromium webkit
# The shipped app's three browser projects (ouro-chromium, ouro-webkit, ouro-touch) run side by side and share these workers
# (since Vitest 5.0.5; before, each project had that many to itself). Three tabs stay within the runner's four vCPUs, with
# one left for this process: six hung screenshots (#3314), and one made the shards run past their limit.
workers=()
[ -z "${OURO_SHARD:-}" ] || workers=(--maxWorkers=3)
# In CI a shard's run also fails a stall in minutes, naming the tests in flight, as the repository's own shards do: a hang
# outside a test body otherwise runs silently to the job's limit (#671). Only where this tree has the reporter.
stall=()
if [ -n "${CI:-}" ] && [ -n "${OURO_SHARD:-}" ] && [ -f "$root/scripts/stall-reporter-default.mts" ]; then
  stall=(--reporter=default "--reporter=$root/scripts/stall-reporter-default.mts")
  # Tightens the stall reporter's own thresholds to what is actually left of the job's budget here,
  # not the whole of it again, so a stall that begins late in the step still fails before the job's
  # own hard timeout does, with nothing named.
  vitest_budget_ms=$(remaining_job_budget_ms)
  if [ -n "$vitest_budget_ms" ]; then
    export OURO_CI_STEP_BUDGET_MS="$vitest_budget_ms"
    echo "Shipped Vitest browser tests: a stall fails within ${vitest_budget_ms}ms (this job's own remaining budget), naming what is in flight."
  fi
fi
# A sharded run in CI also writes how long each shipped file took in this app, which `node scripts/shard.mjs refresh`
# reads (the install times), so the next split is balanced by the app's own times.
timings=()
if [ -n "${OURO_TIMINGS_DIR:-}" ] && [ -n "${OURO_SHARD:-}" ]; then
  mkdir -p "$OURO_TIMINGS_DIR"
  [ "${#stall[@]}" -gt 0 ] || timings=(--reporter=default)
  timings+=(--reporter=json "--outputFile.json=$OURO_TIMINGS_DIR/install-vitest.json")
  export PLAYWRIGHT_JSON_OUTPUT_FILE="$OURO_TIMINGS_DIR/install-playwright.json"
fi
# A shard whose run failed only on quarantined tests passes, as a browser shard does (scripts/quarantine.mjs shard): the
# reporter writes the run's failures under this app's .tmp/quarantine, and the judge maps the installed copy's path
# (src/<path>) back to the registry path an entry names. Anything that failed unnamed, or unquarantined, still fails.
judge=()
if [ -n "${CI:-}" ] && [ -n "${OURO_SHARD:-}" ] && [ -f "$root/scripts/quarantine-reporter.mts" ]; then
  [ "${#stall[@]}" -gt 0 ] || [ "${#timings[@]}" -gt 0 ] || judge+=(--reporter=default)
  judge+=("--reporter=$root/scripts/quarantine-reporter.mts")
fi
if [ "${#vitest_filters[@]}" -gt 0 ] || [ -z "${OURO_COMPONENTS+set}" ]; then
  vitest_status=0
  npx vitest run ${workers[@]+"${workers[@]}"} ${stall[@]+"${stall[@]}"} ${timings[@]+"${timings[@]}"} ${judge[@]+"${judge[@]}"} ${lenient_vitest[@]+"${lenient_vitest[@]}"} ${vitest_shard[@]+"${vitest_shard[@]}"} ${vitest_filters[@]+"${vitest_filters[@]}"} || vitest_status=$?
  if [ "$vitest_status" -ne 0 ]; then
    [ "${#judge[@]}" -gt 0 ] || exit "$vitest_status"
    node "$root/scripts/quarantine.mjs" shard || exit "$vitest_status"
  fi
else
  echo "No selected Vitest file in this shard."
fi
echo "::endgroup::"

echo "::group::Shipped Playwright specs"
if [ "${#spec_filters[@]}" -gt 0 ]; then
  # A sharded run lists each test with its time, so the log shows which specs the installed app runs slowly.
  reporter=()
  [ -z "${OURO_SHARD:-}" ] || reporter=(--reporter=list)
  [ -z "${PLAYWRIGHT_JSON_OUTPUT_FILE:-}" ] || reporter=(--reporter=list,json)
  # Playwright has no reporter of its own that names a hang outside a test body (worker launch, teardown,
  # between specs): a globalTimeout bounds the whole run instead, to what is actually left of the job's
  # budget here, with margin for Playwright's own report to flush and the process to exit before the job's
  # own hard timeout does, with nothing named.
  global_timeout=()
  if [ -n "${CI:-}" ] && [ -n "${OURO_SHARD:-}" ] && [ -n "${OURO_CI_JOB_BUDGET_MS:-}" ]; then
    playwright_budget_ms=$(remaining_job_budget_ms)
    margin_ms=20000
    bounded_ms=$(( playwright_budget_ms > margin_ms ? playwright_budget_ms - margin_ms : 1 ))
    global_timeout=(--global-timeout="$bounded_ms")
    echo "Shipped Playwright specs: a hang anywhere in the run fails within ${bounded_ms}ms (this job's own remaining budget)."
  fi
  npx playwright test --fully-parallel ${reporter[@]+"${reporter[@]}"} ${global_timeout[@]+"${global_timeout[@]}"} ${lenient_playwright[@]+"${lenient_playwright[@]}"} ${spec_shard[@]+"${spec_shard[@]}"} "${spec_filters[@]}"
else
  echo "No selected component has a spec."
fi
echo "::endgroup::"
