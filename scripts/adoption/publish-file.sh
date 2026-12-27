#!/usr/bin/env bash
# Writes one file to the adoption-data branch, for adoption-ledger.yml and ouro-current.yml.
#
#   REPO=owner/name scripts/adoption/publish-file.sh <name on the branch> <local file> <commit message>
#
# GitHub replaces a file only when it is told that file's sha, and creates one only when it is told none. Only a 404 means
# the file or the branch is not there yet: `gh` prints the 404's body where the sha would be, so its output is used only
# when the lookup succeeds. Another job may write to the branch in between, so it looks up the sha again and tries up to
# three times.
set -euo pipefail

usage="usage: publish-file.sh <name on the branch> <local file> <commit message>"
name=${1:?$usage}
file=${2:?$usage}
message=${3:?$usage}
: "${REPO:?publish-file.sh needs REPO, as owner/name}"
branch=adoption-data
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

[ -s "$file" ] || { echo "::error::$file is missing or empty, so $name is not published."; exit 1; }

# look_up <api path> <jq filter>: prints the value, prints nothing on a 404, and fails on any other error or no value.
look_up() {
  local value
  if value=$(gh api "$1" --jq "$2" 2> "$work/err"); then
    [ -n "$value" ] && [ "$value" != null ] || { echo "GitHub answered $1 without a $2." >&2; return 1; }
    printf '%s' "$value"
  elif ! grep -q "HTTP 404" "$work/err"; then
    cat "$work/err" >&2
    return 1
  fi
}

publish() {
  local head main current
  head=$(look_up "repos/$REPO/branches/$branch" .commit.sha) || return 1
  if [ -z "$head" ]; then
    main=$(look_up "repos/$REPO/git/ref/heads/main" .object.sha) || return 1
    [ -n "$main" ] || { echo "$REPO has no main branch to start $branch from." >&2; return 1; }
    gh api "repos/$REPO/git/refs" -f "ref=refs/heads/$branch" -f sha="$main" >/dev/null || return 1
  fi
  current=$(look_up "repos/$REPO/contents/$name?ref=$branch" .sha) || return 1
  # The file can be too big for a command-line argument (ARG_MAX), so the request body goes in a file.
  jq -n --rawfile content "$work/content.b64" --arg message "$message" --arg branch "$branch" --arg sha "$current" \
    '{message: $message, branch: $branch, content: $content} + (if $sha == "" then {} else {sha: $sha} end)' > "$work/body.json" || return 1
  gh api -X PUT "repos/$REPO/contents/$name" --input "$work/body.json" >/dev/null
}

base64 < "$file" | tr -d '\n' > "$work/content.b64"
for attempt in 1 2 3; do
  if publish; then echo "Published $name to $branch."; exit 0; fi
  [ "$attempt" = 3 ] || sleep $((attempt * ${RETRY_SECONDS:-5}))
done
echo "::error::$name could not be published to $branch."
exit 1
