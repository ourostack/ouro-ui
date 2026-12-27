#!/usr/bin/env bash
# Whether a pin branch that already holds the release must still be rebuilt from main: exits 0 for yes, 1 to leave it, and 3
# to leave it and keep its pull request out of the merge queue too.
# The pin workflows ask before they leave such a branch alone (#4116), since a branch that can't land never moves again
# by itself (#7212). Yes when its open pull request conflicts with main, or when it has none and main already has every
# commit on it (a merged pin's branch, left behind). Anything else GitHub does not say plainly is no, so the next run asks again.
#
# A commit the merge queue dropped for failed checks must not be queued again as it is (#7330): the branch is rebuilt once
# main has moved, and until then stays out, as it does when GitHub can't say whether it was dropped. With the start of the
# workflow's own commit subjects given, a dropped branch with anybody else's commits stays out too, since a rebuild would
# lose them.
#
#   bash scripts/pin-needs-rebuild.sh <branch> <head> [start of the workflow's own commit subjects]
#     in GitHub Actions: GH_TOKEN and GITHUB_REPOSITORY; run from a checkout of main, before or after the pin's own commit
set -uo pipefail
branch=$1
head=$2
own=${3-}
keep_out() {
  echo "::notice::$1"
  echo "$1" >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
  exit 3
}
number=$(gh pr list --head "$branch" --base main --state open --json number --jq '.[0].number // empty') ||
  keep_out "GitHub couldn't say whether $branch has a pull request the merge queue dropped, so it stays out of the queue. The next run asks again."
if [ -z "$number" ]; then
  ahead=$(gh api "repos/$GITHUB_REPOSITORY/compare/main...$head" --jq .ahead_by) || exit 1
  [ "$ahead" = 0 ] || exit 1
  echo "::notice::main already has every commit on $branch, so it is pinned again from main."
  exit 0
fi
# The newest of the pull request's queue events and pushes: a failed check that took it out means nothing was pushed since.
last=$(gh api graphql -f query='query($o:String!,$r:String!,$n:Int!){repository(owner:$o,name:$r){pullRequest(number:$n){timelineItems(last:1,itemTypes:[ADDED_TO_MERGE_QUEUE_EVENT,REMOVED_FROM_MERGE_QUEUE_EVENT,PULL_REQUEST_COMMIT,HEAD_REF_FORCE_PUSHED_EVENT]){nodes{... on RemovedFromMergeQueueEvent{reason}}}}}}' -f o="${GITHUB_REPOSITORY%/*}" -f r="${GITHUB_REPOSITORY#*/}" -F n="$number" --jq '.data.repository.pullRequest.timelineItems.nodes[0].reason // empty') ||
  keep_out "GitHub couldn't say whether the merge queue dropped #$number at this commit, so it stays out of the queue. The next run asks again."
if [ "$last" = failed_checks ]; then
  if [ -n "$own" ] && bash scripts/pin-has-other-work.sh "$branch" "$own"; then
    why="$branch has commits this workflow didn't make, or GitHub couldn't say. Push a fix to it"
  elif ! behind=$(gh api "repos/$GITHUB_REPOSITORY/compare/main...$head" --jq .behind_by); then
    why="GitHub couldn't say whether main has moved. The next run asks again"
  elif [ "$behind" = 0 ]; then
    why="main hasn't moved since it was built. A run after main moves rebuilds it"
  else
    echo "::notice::The merge queue dropped #$number at this commit, so $branch is rebuilt from main and checked again."
    exit 0
  fi
  keep_out "The merge queue dropped #$number at this commit, so it stays out of the queue: $why."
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
