#!/usr/bin/env bash
# Whether a pin branch's open pull request has commits its workflow didn't make, such as a fix somebody pushed to turn it
# green. Core pin leaves such a branch alone
# (its pages job, whose files nobody edits by hand, doesn't ask), since its force-push or its cleanup would drop them (#7265).
#
#   bash scripts/pin-has-other-work.sh <branch> <start of the workflow's own commit subjects> [strict]
#
# Exits 0 when it has any, or when GitHub can't say, and 1 when it has none or no pull request is open. A merge of main
# counts as none unless strict is set, since it can contain conflict resolutions.
set -uo pipefail
other=$(OWN="$2" STRICT="${3:-}" gh pr list --head "$1" --base main --state open --json commits --jq '[.[].commits[].messageHeadline | select((startswith(env.OWN) or (env.STRICT != "strict" and startswith("Merge branch '"'main'"' into "))) | not)] | length') || exit 0
[ "${other:-0}" != 0 ]
