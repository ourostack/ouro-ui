#!/usr/bin/env bash
# Whether a pin branch has commits its workflow didn't make, such as a fix somebody pushed to turn it green. A pin workflow
# leaves such a branch alone, since its force-push or its cleanup would drop them (#7265).
#
#   bash scripts/pin-has-other-work.sh <branch> <start of the workflow's own commit subjects> [head]
#     in GitHub Actions: GH_TOKEN, and GITHUB_REPOSITORY when a head is given
#
# Exits 0 when it has any, or when GitHub can't say, and 1 when it has none.
# Without a head it reads the branch's open pull request, and a merge of main counts as none. (Core pin's pages job, whose
# files nobody edits by hand, doesn't ask.)
# With one it reads the commits that head has and main lacks, whether or not a pull request is open (#7350). A merge of main
# counts there, since it can hold conflict resolutions, and so does any commit past the number GitHub lists. The merge keeper's
# merge of main doesn't: GitHub makes it, and refuses when there is a conflict. Counting it left a pin in conflict for good (#7563).
set -uo pipefail
if [ -n "${3:-}" ]; then
  other=$(OWN="$2" gh api "repos/$GITHUB_REPOSITORY/compare/main...$3" --jq '.ahead_by - ([.commits[] | select((.commit.message | startswith(env.OWN)) or (.author.login == "ouro-merge-keeper[bot]" and .committer.login == "web-flow" and .commit.verification.verified and (.parents | length) == 2))] | length)') || exit 0
else
  other=$(OWN="$2" gh pr list --head "$1" --base main --state open --json commits --jq '[.[].commits[].messageHeadline | select((startswith(env.OWN) or startswith("Merge branch '"'main'"' into ")) | not)] | length') || exit 0
fi
[ "${other:-0}" != 0 ]
