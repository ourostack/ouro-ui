#!/usr/bin/env bash
# Runs Ouro check on a site with no Node project of its own:
#
#   curl -fsSL https://ui.ouroboros.bot/check.sh | bash -s -- public
#   curl -fsSL https://ui.ouroboros.bot/check.sh | bash -s -- public --pages "/45/"
#   curl -fsSL https://ui.ouroboros.bot/check.sh | bash -s -- http://localhost:3000/
#
# The arguments are check.ts's own: built folders or URLs, then options (--help lists them). The
# release is OURO_TAG, else the one .github/ouro-hx-installed.json records here, else the newest.
# With --path it runs nothing and prints where check.ts is, which the GitHub action uses.
# Each release is kept in ~/.cache/ouro-check/<tag>. Needs git and Node 22.18 or later.
set -euo pipefail

record=.github/ouro-hx-installed.json
tag=${OURO_TAG:-}
[ -n "$tag" ] || [ ! -f "$record" ] || tag=$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).tag' "$record")
[ -n "$tag" ] || tag=$(curl -fsS -o /dev/null -w '%{redirect_url}' https://github.com/ourostack/ouro-ui/releases/latest | sed 's|.*/||')
[[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "check.sh: \"$tag\" is not an Ouro UI release tag. Set OURO_TAG, such as OURO_TAG=v1.3.1304." >&2; exit 1; }

kept=${XDG_CACHE_HOME:-$HOME/.cache}/ouro-check/$tag
if [ ! -d "$kept" ]; then
  echo "check.sh: fetching Ouro check $tag" >&2
  mkdir -p "$(dirname "$kept")"
  new=$(mktemp -d "$kept.XXXXXX")
  trap 'rm -rf "$new"' EXIT
  {
    git -c advice.detachedHead=false clone -q --depth 1 --filter=blob:none --sparse --branch "$tag" "${OURO_REPO:-https://github.com/ourostack/ouro-ui.git}" "$new/ouro-ui"
    git -C "$new/ouro-ui" sparse-checkout set registry/ouro/check registry/ouro/ax
    # Beside the clone, at the versions the release tests with, where check.ts finds them.
    versions=$(node -p 'const all = require(process.argv[1]).devDependencies; ["playwright", "axe-core"].map((name) => name + "@" + all[name]).join(" ")' "$new/ouro-ui/package.json")
    # shellcheck disable=SC2086 # two packages, separated by a space
    npm install --prefix "$new" --no-audit --no-fund --no-package-lock $versions
  } >&2
  # Another run may have put the release there meanwhile; either copy will do.
  [ -d "$kept" ] || mv "$new" "$kept"
fi
node "$kept/node_modules/playwright/cli.js" install ${CI:+--with-deps} chromium >&2

check=$kept/ouro-ui/registry/ouro/check/check.ts
if [ "${1:-}" = --path ]; then echo "$check"; else node "$check" "$@"; fi
