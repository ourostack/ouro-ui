#!/usr/bin/env bash
# Force-pushes a pin's branch. GitHub refuses a push to a branch whose pull request entered the merge queue after the
# workflow looked (GH006, "queued for merging cannot be updated"): that one refusal exits green with queued=true in
# $GITHUB_OUTPUT, so the queued pin lands and the next release pins again. A push refused because
# the branch moved after the workflow looked (stale info) overwrote nothing, so it exits green with moved=true, and the
# next run pins again (#7521). Any other failure still fails.
set -uo pipefail
branch=$1
# Each pin workflow supplies the head it looked at, or an empty lease for a new branch.
force=--force
if [ "$#" -eq 2 ]; then force="--force-with-lease=refs/heads/$branch:$2"; fi
err=$(mktemp)
git push -q "$force" origin "$branch" 2>"$err"
status=$?
if [ "$status" -eq 0 ]; then
  rm -f "$err"
  exit 0
fi
cat "$err" >&2
if grep -q "queued for merging cannot be updated" "$err"; then
  rm -f "$err"
  echo "::notice::$branch is queued for merging, so GitHub refused the push; the queued pin lands and the next release pins again."
  echo "queued=true" >> "${GITHUB_OUTPUT:-/dev/null}"
  exit 0
fi
if grep -Eq '^[[:space:]]*![[:space:]]+\[rejected\].* \(stale info\)$' "$err"; then
  rm -f "$err"
  if [ -n "${2:-}" ]; then
    echo "::notice::$branch moved before the push; the next run will pin again."
  else
    echo "::notice::$branch exists, though this run could not read it, so it is not pushed over; the next run will pin again."
  fi
  echo "moved=true" >> "${GITHUB_OUTPUT:-/dev/null}"
  exit 0
fi
rm -f "$err"
exit "$status"
