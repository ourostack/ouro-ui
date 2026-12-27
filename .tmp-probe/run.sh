#!/bin/bash
# Builds main's site and one whose Combobox keeps its list built, then measures classify in each, in turn.
git worktree add ../kept HEAD >/dev/null
sed -i 's/<BaseCombobox.Portal {...portal} data-ouro="combobox-portal"/<BaseCombobox.Portal keepMounted {...portal} data-ouro="combobox-portal"/' ../kept/registry/ouro/components/ouro/combobox/combobox.tsx
git -C ../kept diff --stat
here=$PWD
for d in "$here" "$here/../kept"; do
  cd "$d" && pnpm i --frozen-lockfile >/dev/null && pnpm site:build >/tmp/build.log 2>&1 || { echo "BUILD FAILED $d"; tail -30 /tmp/build.log; exit 0; }
done
cd "$here"
pnpm exec playwright install --with-deps chromium >/dev/null 2>&1
for round in 1 2 3 4; do
  for build in main kept; do
    if [ "$build" = main ]; then cd "$here"; else cd "$here/../kept"; fi
    pnpm site:preview --host 127.0.0.1 --port 4179 --strictPort >/tmp/preview.log 2>&1 &
    curl -sf --retry 40 --retry-connrefused --retry-delay 1 -o /dev/null http://127.0.0.1:4179/nautilus/
    cd "$here"
    CI="" pnpm exec playwright test -c playwright.latency.config.ts --project site-latency --reporter list site/e2e/chapter-two.latency.spec.ts --grep "classify answers" >/tmp/out.log 2>&1
    grep -E "^latency(-probe|-slow)? classify" /tmp/out.log | cut -c1-600 | sed "s/^/$build round $round: /" | tee -a /tmp/all.log
    grep -qE "^latency classify" /tmp/out.log || tail -40 /tmp/out.log
    fuser -k 4179/tcp >/dev/null 2>&1; sleep 2
  done
done
{ echo '```'; grep -E ": latency classify" /tmp/all.log; echo '```'; } >> "$GITHUB_STEP_SUMMARY"
exit 0
