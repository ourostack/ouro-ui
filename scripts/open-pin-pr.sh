#!/usr/bin/env bash
# Opens a pin's pull request into main, in the name of the token it is given. That token is the maintainer's, whose hourly
# GraphQL quota every job under his account shares, and `gh pr create` spends GraphQL. When GitHub refuses it for that
# quota, the pull request is opened through REST, which has a quota of its own (#7248). When both are spent, FALLBACK_TOKEN
# opens it through REST, in its own name: a pin that waited for the next hour's quota missed Apple release's two hours (#7414). Docs pin
# passes none, because it works only on a pull request the maintainer opened.
# A secondary limit ("was submitted too quickly") is GitHub pausing every write in the opener's name for a while: asking again
# at once only extends it, so it goes straight to FALLBACK_TOKEN, and otherwise to a later run. On 2026-12-31 it turned
# Kit pin's main red although the next hourly run opened the pull request.
# Exits 0 once it is open, 75 when every quota it tries is spent, 76 when a secondary limit paused it and no other token got
# through, so a scheduled caller can leave either to a later run (Docs pin, which runs on a push only, retries 76), and 1 on any other error.
#
#   GH_TOKEN=<the opener's> [FALLBACK_TOKEN=<an app's>] bash scripts/open-pin-pr.sh <branch> <title> <body>
#     in GitHub Actions: GITHUB_REPOSITORY
set -uo pipefail
branch=$1
title=$2
body=$3
error=$(mktemp)
trap 'rm -f "$error"' EXIT
# Only a spent hourly quota, a user's or an app's, or a secondary limit's pause: a missing right or a server error is a failure.
spent() { grep -Eq 'API rate limit (already )?exceeded for (user|installation) ID ' "$error"; }
paused() { grep -Eq 'was submitted too quickly|exceeded a secondary rate limit' "$error"; }
through_rest() {
  gh api -X POST "repos/$GITHUB_REPOSITORY/pulls" -f base=main -f head="$branch" -f title="$title" -f body="$body" --jq .html_url 2>"$error"
  code=$?
  cat "$error" >&2
  [ "$code" != 0 ] || exit 0
  spent || paused || exit 1
}
gh pr create --base main --head "$branch" --title "$title" --body "$body" 2>"$error"
code=$?
cat "$error" >&2
[ "$code" != 0 ] || exit 0
if paused; then
  opener_paused=1
  echo "::notice::GitHub paused pull request creation in the opener's name (a secondary limit), so it isn't asked again now."
else
  spent || exit 1
  echo "::notice::The opener's GraphQL quota is spent, so the pull request for $branch is opened through REST."
  through_rest
fi
if [ -n "${FALLBACK_TOKEN:-}" ]; then
  echo "::notice::The opener's REST quota is spent too, so the fallback token opens the pull request for $branch, in its own name."
  export GH_TOKEN="$FALLBACK_TOKEN"
  through_rest
fi
message="The pull request for $branch is not open yet: the API quotas tried are spent or paused. A later run opens it."
echo "::notice::$message"
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then echo "$message" >> "$GITHUB_STEP_SUMMARY"; fi
[ -z "${opener_paused:-}" ] || exit 76
exit 75
