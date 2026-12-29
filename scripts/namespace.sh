#!/usr/bin/env bash
# Builds the @ouro namespace, the registry Pages serves at /r/, from a release tag: by default
# the newest release, package.json's ouro.latestRelease (scripts/latest-release.mjs). The
# namespace serves released code only; the site and docs build from main.
#
#   scripts/namespace.sh <out-dir> [tag] [src-dir]
#
# On the release branch, before the tag exists, this checkout's registry.json already is that
# release (release.yml sets the version and ouro.latestRelease first), so the namespace is
# built from this commit. The tag's files land in <src-dir> (default: a temporary folder), for
# the install test to compare with.
#
# It takes the tag's own registry.json (pinned to the tag by release.yml), points every
# same-repo dependency at @ouro/<item> (scripts/registry.mts --from), and runs `shadcn build`
# over the tag's files, so each /r/<item>.json carries that release's code, version and docs.
# Pages runs it (pages.yml), and so does the install test (scripts/install-test.sh namespace).
set -euo pipefail

out=${1:?usage: namespace.sh <out-dir> [tag] [src-dir]}
root=$(cd "$(dirname "$0")/.." && pwd)
tag=${2:-$(node "$root/scripts/latest-release.mjs")}
mkdir -p "$out"
out=$(cd "$out" && pwd)

if [ "v$(node -p 'require(process.argv[1]).version ?? ""' "$root/registry.json")" = "$tag" ]; then
  ref=HEAD # the release commit, which becomes $tag
else
  ref=$tag
  if ! git -C "$root" rev-parse -q --verify "refs/tags/$tag^{commit}" >/dev/null; then
    "$root/scripts/retry.sh" git -C "$root" fetch --quiet --depth=1 origin "refs/tags/$tag:refs/tags/$tag"
  fi
fi
src=${3:-$(mktemp -d)}
mkdir -p "$src"
git -C "$root" archive "$ref" | tar -x -C "$src"
node -e 'const r = require(process.argv[1]); if (`v${r.version}` !== process.argv[2]) throw new Error(`${process.argv[2]}: registry.json has version ${r.version}, not a release registry`)' "$src/registry.json" "$tag"
node "$root/scripts/registry.mts" --from "$src/registry.json" --out "$src/namespace.json" --deps "@ouro/{name}"
# Resolve npx shadcn's dependencies as the registry stood a day ago through scripts/npm-cutoff, with
# fetch retries, so a live npm split-publish (such as @babel/* 7.29.20 on Release v1.3.1138) cannot
# break Release, Pages or local namespace builds (#6403).
export npm_config_fetch_retries=5 npm_config_fetch_retry_mintimeout=2000 npm_config_fetch_retry_maxtimeout=60000
export npm_config_before="${npm_config_before:-$(date -u -d '1 day ago' +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -v-1d +%Y-%m-%dT%H:%M:%SZ)}"
case ":$PATH:" in
  *":$root/scripts/npm-cutoff:"*) ;;
  *) export PATH="$root/scripts/npm-cutoff:$PATH" ;;
esac
export OURO_NPM_BEFORE_FILE="${OURO_NPM_BEFORE_FILE:-$src/npm-before}"
npx --yes shadcn@4.21.1 build "$src/namespace.json" --output "$out" --cwd "$src"
echo "Built the @ouro namespace for $tag from $ref in $out ($src holds its files)."
