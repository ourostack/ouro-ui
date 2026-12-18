#!/usr/bin/env bash
# Reports a failed scheduled run in one issue: "Scheduled install failed" (scheduled-install.yml)
# by default, or the title given. It opens the issue, or comments on it when it is already open, so
# the failure shows where the team looks and repeats don't pile up as new issues.
#
#   scripts/scheduled-failure.sh <run-url> [<title> <what failed> [<comment>]]
#
# The comment, when given, replaces "Failed again: <run-url>" on an open issue.
# Needs gh with GH_TOKEN and GH_REPO set; the job that runs it has `issues: write`. With
# QUIET_HOURS set, an open issue opened or commented on within that many hours gets no comment, so
# an hourly check does not comment hourly. With QUIET_UNLESS_NEW (lines of text) as well, the quiet
# hours hold only while the latest comment already has every one of those lines, so a new breach
# is still reported at once.
# GitHub refuses comments on an issue past 2500. At COMMENT_CAP comments (default 2400), or when a
# comment is refused, the issue is closed with a note naming a fresh one, and the fresh one opens.
set -euo pipefail

url=${1:?usage: scheduled-failure.sh <run-url> [<title> <what failed> [<comment>]]}
title=${2:-Scheduled install failed}
if [ -n "${3:-}" ]; then
  body="$3: $url

Open the run, fix the cause on main, and close this issue once a run passes."
else
  body="The weekly install of main and the newest release failed: $url

A dependency release may have changed what an Ouro install gets (item ranges float), or main's newest release no longer matches GitHub's. Open the run, fix the cause on main, and close this issue once a run passes."
fi
number=$(gh issue list --state open --search "in:title \"$title\"" --json number,title --jq "map(select(.title == \"$title\")) | .[0].number // empty")
open_fresh() {
  local fresh
  fresh=$(gh issue create --title "$title" --body "$body

Continues #$number, closed because GitHub stops comments on an issue past 2500.")
  echo "$fresh"
  gh issue close "$number" --comment "Closed so comments keep working: continued in $fresh" || gh issue close "$number"
}

if [ -n "$number" ]; then
  if [ -n "${QUIET_HOURS:-}" ]; then
    last=$(gh issue view "$number" --json createdAt,comments --jq '[.createdAt] + [.comments[].createdAt] | max | fromdateiso8601')
    if [ $(($(date +%s) - last)) -lt $((QUIET_HOURS * 3600)) ]; then
      seen=1
      if [ -n "${QUIET_UNLESS_NEW:-}" ]; then
        latest=$(gh issue view "$number" --json body,comments --jq '[.body] + [.comments[].body] | last')
        while IFS= read -r line; do
          [ -z "$line" ] || [[ $latest == *"$line"* ]] || seen=0
        done <<<"$QUIET_UNLESS_NEW"
      fi
      if [ "$seen" = 1 ]; then
        echo "Issue #$number was opened or commented on within $QUIET_HOURS hours; no comment."
        exit 0
      fi
    fi
  fi
  count=$(gh api "repos/${GH_REPO:-}/issues/$number" --jq .comments 2>/dev/null || true)
  if [ "${count:-0}" -ge "${COMMENT_CAP:-2400}" ] 2>/dev/null; then
    open_fresh
  elif ! gh issue comment "$number" --body "${4:-Failed again: $url}"; then
    open_fresh
  fi
else
  gh issue create --title "$title" --body "$body"
fi
