#!/bin/bash
# Can an installation token move a branch with updateRefs, and is a stale beforeOid refused?
R="$GITHUB_REPOSITORY"; B="refs/heads/probe/updaterefs-scratch-7525"
ID=$(gh api "repos/$R" --jq .node_id)
OLD=$(gh api "repos/$R/commits/main~1" --jq .sha)
NEW=$(gh api "repos/$R/commits/main" --jq .sha)
move() {
  gh api graphql --input - <<JSON
{"query":"mutation(\$r:ID!,\$u:[RefUpdate!]!){updateRefs(input:{repositoryId:\$r,refUpdates:\$u}){clientMutationId}}","variables":{"r":"$ID","u":[{"name":"$B","beforeOid":"$1","afterOid":"$2","force":$3}]}}
JSON
}
echo "--- make"; gh api "repos/$R/git/refs" -f ref="$B" -f sha="$OLD" --jq .object.sha
echo "--- move $OLD to $NEW"; move "$OLD" "$NEW" false
gh api "repos/$R/git/ref/${B#refs/}" --jq .object.sha
echo "--- stale beforeOid, should be refused"; move "$OLD" "$OLD" true
gh api "repos/$R/git/ref/${B#refs/}" --jq .object.sha
echo "--- force back"; move "$NEW" "$OLD" true
gh api "repos/$R/git/ref/${B#refs/}" --jq .object.sha
echo "--- remove"; gh api -X DELETE "repos/$R/git/${B}"
exit 0
