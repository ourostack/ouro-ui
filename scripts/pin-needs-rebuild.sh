#!/usr/bin/env bash
# Whether a pin branch that already holds the release must still be rebuilt from main: exits 0 for yes, 1 to leave it.
# Core pin and Kit pin ask before they leave such a branch alone (#4116), since a branch that can't land never moves again
# by itself (#7212). Yes when its open pull request conflicts with main, or when it has none and main already has every
# commit on it (a merged pin's branch, left behind). Anything GitHub does not say plainly is no, so the next run asks again.
#
#   bash scripts/pin-needs-rebuild.sh <branch> <head>
#     in GitHub Actions: GH_TOKEN and GITHUB_REPOSITORY; run from a checkout of main, before or after the pin's own commit
set -uo pipefail
branch=$1
head=$2
number=$(gh pr list --head "$branch" --base main --state open --json number --jq '.[0].number // empty') || exit 1
if [ -z "$number" ]; then
  ahead=$(gh api "repos/$GITHUB_REPOSITORY/compare/main...$head" --jq .ahead_by) || exit 1
  [ "$ahead" = 0 ] || exit 1
  echo "::notice::main already has every commit on $branch, so it is pinned again from main."
  exit 0
fi
# GitHub works out whether a pull request can merge only once somebody asks, and forgets when main moves. Without asking
# again here, each run could be the first to ask, and never hear the answer.
for try in 1 2 3 4 5; do
  mergeable=$(gh pr view "$number" --json mergeable --jq .mergeable) || mergeable=UNKNOWN
  case "$mergeable" in
    CONFLICTING)
      echo "::notice::#$number conflicts with main, so $branch is rebuilt from main."
      exit 0 ;;
    MERGEABLE) exit 1 ;;
  esac
  if [ "$try" -lt 5 ]; then sleep "${MERGEABLE_RETRY_SECONDS:-5}"; fi
done
echo "::notice::GitHub has not said whether #$number can merge, so $branch is left for the next run."
exit 1
