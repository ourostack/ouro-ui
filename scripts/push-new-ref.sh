#!/usr/bin/env bash
# Creates a ref on origin at a commit, only when origin has no ref of that name, and succeeds only when git reports
# the ref as created (#6855). git also exits 0, reporting "up to date", when the ref already names that very commit:
# such a ref is someone else's, so it fails here and is left as it is. A ref this succeeds for is this run's own.
# GitHub now and then fails while it reads its own branch rules ("fatal error in commit_refs_rules", #4408) and takes
# the same push moments later, so that failure alone is tried again, twice. The lease holds on every try.
#
#   scripts/push-new-ref.sh <commit> <refs/heads/name | refs/tags/name>
set -euo pipefail
ref=${2:-}
[[ "$ref" =~ ^refs/(heads|tags)/[^[:space:]]+$ ]] || { echo "::error::push-new-ref: '$ref' is no branch or tag ref."; exit 1; }
sha=$(git rev-parse --verify -q "${1:-}^{commit}") || { echo "::error::push-new-ref: '${1:-}' is no commit."; exit 1; }
pushed=
for try in 1 2 3; do
  if out=$(git push --porcelain --force-with-lease="$ref:" origin "$sha:$ref" 2>&1); then pushed=1; break; fi
  if [ "$try" = 3 ] || ! grep -q "fatal error in commit_refs_rules" <<<"$out"; then break; fi
  echo "::notice::GitHub failed while checking its rules for $ref (try $try of 3). Trying again."
  sleep "${PUSH_NEW_REF_PAUSE:-10}"
done
if [ -z "$pushed" ]; then
  printf '%s\n' "$out"
  echo "::error::$ref was not created at $sha: origin already has it, or the push failed. It is not this run's, so it is left as it is."
  exit 1
fi
if ! grep -q "^\*"$'\t'"$sha:$ref"$'\t' <<<"$out"; then
  printf '%s\n' "$out"
  echo "::error::$ref already names $sha on origin, so this run did not create it, and it is left as it is."
  exit 1
fi
