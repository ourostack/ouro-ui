#!/usr/bin/env bash
# Waits for workflow runs (CI, and the other workflows that report main's required checks,
# scripts/required-producers.mjs), then passes when each check main's rules require except Feel corners, and each
# check named with --also, passed in at least one of them: a job of that name that succeeded, one
# of the jobs that skip by design (install-latest, install-github), or one of ci.yml's six
# plan-scoped optional checks (install-current, install-upgrade, latency, lighthouse,
# theme-install, visual) when it skipped in a clean CI run where `ci` succeeded and no non-budget
# job failed or cancelled. The runs' other jobs, ci-budget among them, do not decide: GitHub's own
# run conclusion, which they do, stopped Release for v1.2.0 when only ci-budget had failed. Given
# several runs of one commit (main's merge queue run and the push run after it, which skips the
# jobs the queue ran), a check passes when any of them passed it.
#
#   scripts/required-ci.sh [--also <check>]... <run id>...
#       needs gh with GH_TOKEN, and GITHUB_REPOSITORY; --also names a gate the rules do not
#       require that must pass too (the release commit's install (shadcn@latest, nova)).
set -uo pipefail

also=
while [ "${1:-}" = --also ]; do
  [ -n "${2:-}" ] || { echo "usage: required-ci.sh [--also <check>]... <run id>..."; exit 2; }
  also+="$2"$'\n'
  shift 2
done
[ "$#" -gt 0 ] || { echo "usage: required-ci.sh [--also <check>]... <run id>..."; exit 2; }
for run in "$@"; do
  # Until the run has finished; a read that fails ten times in a row stops the wait.
  errors=0
  until status=$(gh run view "$run" --json status --jq .status) && [ "$status" = completed ]; do
    if [ -z "${status:-}" ]; then
      errors=$((errors + 1))
      [ "$errors" -lt 10 ] || { echo "::error::Could not read the status of run $run."; exit 1; }
    else
      errors=0
    fi
    status=
    sleep "${POLL_SECONDS:-30}"
  done
done
required=$(gh api "repos/$GITHUB_REPOSITORY/rules/branches/main" --jq '[.[] | select(.type == "required_status_checks") | .parameters.required_status_checks[].context] | unique | .[]') || { echo "::error::Could not read main's rules."; exit 1; }
[ -n "$required" ] || { echo "::error::Main's rules require no check."; exit 1; }
jobs=
clean_ci_runs=" "
for run in "$@"; do
  run_jobs=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$run/jobs?per_page=30" --paginate --jq '.jobs[] | [.name, .conclusion] | @tsv') || { echo "::error::Could not read the jobs of run $run."; exit 1; }
  if awk -F '\t' '
    $1 == "ci" && $2 == "success" { ci = 1 }
    $1 != "" && $1 != "ci-budget" && $2 != "success" && $2 != "skipped" && $2 != "neutral" { bad = 1 }
    END { exit !(ci && !bad) }
  ' <<<"$run_jobs"; then
    clean_ci_runs+="$run "
  fi
  jobs+=$(awk -F '\t' -v r="$run" '$1 != "" { print r "\t" $1 "\t" $2 }' <<<"$run_jobs")$'\n'
done
failed=()
check_context() {
  local context=$1 allow_plan_skip=$2
  [ -n "$context" ] || return 0
  local conclusions
  conclusions=$(awk -F '\t' -v name="$context" '$2 == name { print $1 "\t" $3 }' <<<"$jobs")
  if [ -z "$conclusions" ]; then
    failed+=("$context: not in the run")
    return 0
  fi
  local passed=false run_id conclusion
  local seen=()
  while IFS=$'\t' read -r run_id conclusion; do
    case "$conclusion" in
      success) passed=true ;;
      skipped)
        case "$context" in
          install-latest | install-github) passed=true ;;
          install-current | install-upgrade | latency | lighthouse | theme-install | visual)
            if [ "$allow_plan_skip" = 1 ] && [[ "$clean_ci_runs" == *" $run_id "* ]]; then
              passed=true
            else
              seen+=(skipped)
            fi
            ;;
          *) seen+=(skipped) ;;
        esac
        ;;
      *) seen+=("${conclusion:-not finished}") ;;
    esac
  done <<<"$conclusions"
  [ "$passed" = true ] || failed+=("$context: $(IFS=/; echo "${seen[*]}")")
}
while IFS= read -r context; do
  # Needed to merge, not to release (mergeOnly in scripts/required-producers.mjs).
  [ "$context" != "Feel corners" ] || continue
  check_context "$context" 1
done <<<"$required"
while IFS= read -r context; do
  check_context "$context" 0
done <<<"$also"
if [ "${#failed[@]}" -gt 0 ]; then
  echo "::error::Runs $* did not pass the checks main's rules require: $(IFS=';'; echo "${failed[*]}" | sed 's/;/; /g')."
  exit 1
fi
echo "Runs $* passed the checks main's rules require."
