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
# With one it reads the commits that head has and main lacks, whether or not a pull request is open (#7350), and any commit
# past the number GitHub lists counts. A merge counts there when it holds more than git's own merge of its two parents: a
# conflict somebody settled, or a change made in it. A merge that's exactly git's holds nobody's work, whoever's name is on it.
# The merge keeper's is known by GitHub's signature, since GitHub refuses that merge on a conflict (#7563). Queue
# unmergeable's is unsigned and in the author's name, so it's compared with git's, and counting it left a pin in conflict (#7637).
set -uo pipefail
head=${3:-}

# Whether commit $1 holds exactly what git makes of merging its parents $2 and $3 with no conflict.
automatic_merge() {
  local tree
  [[ "$1$2$3" =~ ^[0-9a-f]{120}$ ]] || return 1
  # The pin workflows check out one commit, and a merge needs the history. The caller still reads its own FETCH_HEAD.
  if [ "$(git rev-parse --is-shallow-repository)" = true ]; then
    git fetch -q --no-write-fetch-head --unshallow --filter=blob:none origin main "$head" < /dev/null || return 1
  else
    git fetch -q --no-write-fetch-head origin main "$head" < /dev/null || return 1
  fi
  tree=$(git merge-tree --write-tree "$2" "$3" < /dev/null) || return 1
  [ "$tree" = "$(git rev-parse "$1^{tree}")" ]
}

if [ -n "$head" ]; then
  left=$(OWN="$2" gh api "repos/$GITHUB_REPOSITORY/compare/main...$head" --jq '"unlisted \(.ahead_by - (.commits | length))", (.commits[] | select(((.commit.message | startswith(env.OWN)) or (.author.login == "ouro-merge-keeper[bot]" and .committer.login == "web-flow" and .commit.verification.verified and (.parents | length) == 2)) | not) | if (.parents | length) == 2 then "merge \(.sha) \(.parents[0].sha) \(.parents[1].sha)" else "other" end)') || exit 0
  while read -r kind first second third; do
    case "$kind" in
      unlisted) [ "$first" = 0 ] || exit 0 ;;
      merge) automatic_merge "$first" "$second" "$third" || exit 0 ;;
      *) exit 0 ;;
    esac
  done <<< "$left"
  exit 1
fi
other=$(OWN="$2" gh pr list --head "$1" --base main --state open --json commits --jq '[.[].commits[].messageHeadline | select((startswith(env.OWN) or startswith("Merge branch '"'main'"' into ")) | not)] | length') || exit 0
[ "${other:-0}" != 0 ]
