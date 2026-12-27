git checkout -q "$CODE" -- registry/ouro/components/ouro/select/select.tsx registry/ouro/components/ouro/select/select-styles.ts
pnpm i --frozen-lockfile >/dev/null
pnpm exec playwright install --with-deps chromium >/dev/null 2>&1
echo "CODE $CODE"
for n in 1 2; do pnpm test:latency --project site-latency chapter-one chapter-two -g "^.*(trade|filter) answers" 2>&1 | grep -E "latency-runner|latency-probe|^latency |passed|failed|Error:" | sed "s/^/OUT $n /"; done
[ "$CODE" = 922248d0d ] && { pnpm exec playwright test --project site-chromium latency-rules 2>&1 | tail -30 | sed "s/^/RULES /"; }
true
