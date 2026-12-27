# Runs the trade and filter latency specs on each version of Select in turn, twice, on one machine; then the rules test.
pnpm i --frozen-lockfile >/dev/null
pnpm exec playwright install --with-deps chromium webkit >/dev/null 2>&1
while read -r n; do
while read -r name sha; do
  git checkout -q "$sha" -- registry/ouro/components/ouro/select/select.tsx registry/ouro/components/ouro/select/select-styles.ts
  echo "CODE $name $n"
  pnpm test:latency --project=site-latency chapter-one chapter-two -g "(trade|filter) answers" </dev/null 2>&1 | grep -E "latency-runner|latency-probe|^latency |passed|failed|Error:" | sed "s/^/OUT $n /"
done < .tmp-probe/codes
done < .tmp-probe/rounds
true
