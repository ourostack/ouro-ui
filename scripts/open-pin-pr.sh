#!/usr/bin/env bash
# Opens a pin's pull request into main, in the name of the token it is given. That token is the maintainer's, whose hourly
# GraphQL quota every job under his account shares, and `gh pr create` spends GraphQL. When GitHub refuses it for that
# quota, the pull request is opened through REST, which has a quota of its own (#7248).
# Exits 0 once it is open, 75 when both quotas are spent, so the caller can leave it to a later run, and 1 on any other error.
#
#   GH_TOKEN=<the opener's> bash scripts/open-pin-pr.sh <branch> <title> <body>
#     in GitHub Actions: GITHUB_REPOSITORY
set -uo pipefail
branch=$1
title=$2
body=$3
error=$(mktemp)
trap 'rm -f "$error"' EXIT
# Only a spent user quota: a secondary limit, a missing right or a server error is a failure.
spent() { grep -Eq 'API rate limit (already )?exceeded for user ID ' "$error"; }
gh pr create --base main --head "$branch" --title "$title" --body "$body" 2>"$error"
code=$?
cat "$error" >&2
[ "$code" != 0 ] || exit 0
spent || exit 1
echo "::notice::The opener's GraphQL quota is spent, so the pull request for $branch is opened through REST."
gh api -X POST "repos/$GITHUB_REPOSITORY/pulls" -f base=main -f head="$branch" -f title="$title" -f body="$body" --jq .html_url 2>"$error"
code=$?
cat "$error" >&2
[ "$code" != 0 ] || exit 0
spent || exit 1
message="The pull request for $branch is not open yet: the opener's GraphQL and REST quotas are both spent. A later run opens it."
echo "::notice::$message"
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then echo "$message" >> "$GITHUB_STEP_SUMMARY"; fi
exit 75
