#!/usr/bin/env bash
# Creates a ref on origin at a commit, only when origin has no ref of that name, and succeeds only when git reports
# the ref as created (#6855). git also exits 0, reporting "up to date", when the ref already names that very commit:
# such a ref is someone else's, so it fails here and is left as it is. A ref this prints nothing for is this run's own.
#
#   scripts/push-new-ref.sh <commit> <refs/heads/name | refs/tags/name>
set -euo pipefail
ref=${2:-}
[[ "$ref" =~ ^refs/(heads|tags)/[^[:space:]]+$ ]] || { echo "::error::push-new-ref: '$ref' is no branch or tag ref."; exit 1; }
sha=$(git rev-parse --verify -q "${1:-}^{commit}") || { echo "::error::push-new-ref: '${1:-}' is no commit."; exit 1; }
if ! out=$(git push --porcelain --force-with-lease="$ref:" origin "$sha:$ref" 2>&1); then
  printf '%s\n' "$out"
  echo "::error::$ref was not created at $sha: origin already has it, or the push failed. It is not this run's, so it is left as it is."
  exit 1
fi
if ! grep -q "^\*"$'\t'"$sha:$ref"$'\t' <<<"$out"; then
  printf '%s\n' "$out"
  echo "::error::$ref already names $sha on origin, so this run did not create it, and it is left as it is."
  exit 1
fi
