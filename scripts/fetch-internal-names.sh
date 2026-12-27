#!/usr/bin/env bash
# Downloads ourostack/.github's internal-names guard (check.mjs and its list, hashes.txt) from its main
# branch into a folder. Each try asks raw.githubusercontent.com, then GitHub's API, then git, because one of
# GitHub's hosts can be down while the others answer (#7225). It fails when no route works after three tries, so
# the check that needs these files never passes without them.
#
#   GH_TOKEN=... scripts/fetch-internal-names.sh <folder>
set -uo pipefail

out=${1:?usage: fetch-internal-names.sh <folder>}
repo=ourostack/.github
path=tools/internal-names
files=(check.mjs hashes.txt)
next=$(cd "$(mktemp -d)" && pwd -P)

from_raw() {
  local file
  for file in "${files[@]}"; do
    curl -fsSL --max-time 15 -o "$next/$file" "https://raw.githubusercontent.com/$repo/main/$path/$file" || return 1
  done
}

from_api() {
  local file
  for file in "${files[@]}"; do
    timeout 15 gh api -H "Accept: application/vnd.github.raw+json" "repos/$repo/contents/$path/$file?ref=main" > "$next/$file" || return 1
  done
}

from_git() {
  local file clone
  clone=$(mktemp -d)
  GIT_TERMINAL_PROMPT=0 timeout 30 git clone --quiet --depth 1 --branch main --filter=blob:none --no-checkout "https://github.com/$repo" "$clone" || return 1
  for file in "${files[@]}"; do
    GIT_TERMINAL_PROMPT=0 timeout 15 git -C "$clone" show "HEAD:$path/$file" > "$next/$file" || return 1
  done
}

# A guard cut short, or a list with no hash on it, passes any text, so neither counts as the files: the guard must hash
# a word ("x") as SHA-256 does, which its last line runs.
whole() {
  [ "$(node "$1/check.mjs" --hash x)" = 2d711642b726b04401627ca9fbac32f5c8530fb1903cc4db02258717921a4881 ] && grep -Eq '^[0-9a-f]{64}([[:space:]]|#|$)' "$1/hashes.txt"
}

for wait in 10 30 0; do
  for route in raw api git; do
    if "from_$route" && whole "$next"; then
      mkdir -p "$out" && cp "$next/check.mjs" "$next/hashes.txt" "$out/" || exit 1
      # The guard does nothing, and passes, when it is run through a symbolic link.
      whole "$out" || { echo "::error title=Internal names::The internal-names guard does not run from $out, so nothing was checked."; exit 1; }
      echo "Read the internal-names guard from $repo's main ($route)."
      exit 0
    fi
    echo "::warning title=Internal names::Could not read the internal-names guard ($route)."
  done
  [ "$wait" = 0 ] || sleep "$wait"
done
echo "::error title=Internal names::Could not read ourostack/.github's internal-names guard from raw.githubusercontent.com, GitHub's API or git after three tries, so nothing was checked. Run this job again."
exit 1
