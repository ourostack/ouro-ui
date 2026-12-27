#!/usr/bin/env bash
# run.sh <target> <arm> <runs>: reviews one site several times, with today's critic (its screens, as a folder) or the new one (its address).
set -uo pipefail
target=$1 arm=$2 runs=$3
expect=()
case $target in
  com) at=("https://poopalz.com/" "https://poopalz.com/p"); origin=https://poopalz.com; pages="/ /android /support /beta /p"; expect=(--expect probe/expect/expect-com.json);;
  org) at=("https://poopalz.org/"); origin=https://poopalz.org; pages="/ /checkup /45 /sources /privacy /about"; expect=(--expect probe/expect/expect-org.json);;
  both) at=("https://poopalz.com/" "https://poopalz.com/p" "https://poopalz.org/"); expect=(--expect probe/expect/expect-both.json);;
  spoonjoy) at=("https://spoonjoy.app/"); origin=https://spoonjoy.app; pages="/";;
  *) python3 -m http.server 8080 --bind 127.0.0.1 -d "probe/fixtures/$target" >/dev/null 2>&1 & sleep 2
     origin=http://127.0.0.1:8080; at=("$origin/"); pages=$(cd "probe/fixtures/$target" && find . -name index.html | sed 's#^\.##; s#index.html$##' | sort | tr '\n' ' ')
     [ -f "probe/expect/${target//\//-}.json" ] && expect=(--expect "probe/expect/${target//\//-}.json");;
esac
if [ "$arm" = today ]; then node probe/shoot.mjs shots "$origin" $pages; at=(shots/phone-light/screens shots/laptop-light/screens); fi
for i in $(seq "$runs"); do
  node feel/critic/critic.mts "${at[@]}" --out "out/$i" --model claude-opus-5.5 --timeout 600 --workers 4 "${expect[@]}"; echo "run $i exit $?"
  { echo "## $target, $arm, run $i"; cat "out/$i/critic-summary.md" 2>/dev/null || echo "no answer"; } >> "$GITHUB_STEP_SUMMARY"
done
