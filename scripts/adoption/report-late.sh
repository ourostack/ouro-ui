#!/usr/bin/env bash
# The "Report products more than a day behind" step of adoption-ledger.yml.
#
#   scripts/adoption/report-late.sh <run-url> <ledger.json>
#
# Asks for a bump of each late product in the one daily issue, except a product held on purpose (bump-request.mjs), which is
# only named. When nothing is left to ask for, it writes nothing. The issue is usually already open, where scheduled-failure.sh
# comments only its fourth argument, so the whole report goes there as well as in the body of a new issue.
set -euo pipefail

run=${1:?usage: report-late.sh <run-url> <ledger.json>}
ledger=${2:?usage: report-late.sh <run-url> <ledger.json>}
here=$(cd "$(dirname "$0")" && pwd)

result=$(node "$here/bump-request.mjs" "$ledger")
field() { node -e 'const r=JSON.parse(process.argv[1]);const v=r[process.argv[2]];console.log(Array.isArray(v)?v.join("\n"):v)' "$result" "$1"; }
late=$(field actionable)
held=$(field held)
while IFS= read -r line; do [ -z "$line" ] || echo "::notice::$line"; done <<<"$(field diagnostics)"

if [ -z "$late" ] && [ -z "$held" ]; then echo "No counted product is more than a day behind."; exit 0; fi
if [ -z "$late" ]; then echo "Only products held on purpose are more than a day behind, so nothing is asked for: $held."; exit 0; fi

note=""
if [ -n "$held" ]; then note=". Held on purpose, so not asked to bump (the ledger still measures them): $held"; fi
what="These products have lacked an Ouro UI release for more than a day: $late. Bump each to the newest release in a small pull request$note"
"$here/../scheduled-failure.sh" "$run" "Products are more than a day behind Ouro UI" "$what" "$what: $run"
