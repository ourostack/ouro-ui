#!/bin/bash
set -euo pipefail

node node_modules/vite/bin/vite.js preview --config .tmp/agent-change-fixture/vite.config.ts \
  --host 127.0.0.1 --port 46175 --strictPort > .tmp/agent-change-hosted-preview.log 2>&1 &
preview=$!
trap 'kill "$preview" 2>/dev/null || true' EXIT
curl -fsS --retry 30 --retry-delay 1 --retry-connrefused \
  'http://127.0.0.1:46175/?story=changed' > /dev/null

targets=(
  site/dist
  'http://127.0.0.1:46175/?story=changed'
  'http://127.0.0.1:46175/?story=journey&auto=1'
)
outputs=()
for ((i = 1; i <= 9; i++)); do
  out=".tmp/hosted-agent-change-$i"
  outputs+=("$out")
  node registry/ouro/check/check.ts "${targets[@]}" \
    --pages '/docs/agent-change/' --sizes 390x844,1280x800 --themes light,dark \
    --config .tmp/agent-change-fixture-states.json --shard "$i/9" --out "$out"
done

node registry/ouro/check/check.ts merge "${outputs[@]}" \
  --config .tmp/agent-change-fixture-states.json --out .tmp/hosted-agent-change-merged
node <<'NODE'
const report = require("./.tmp/hosted-agent-change-merged/report.json");
if (report.scanned.pages !== 10 || report.scanned.visits !== 40 || report.scanned.ready !== 40) {
  throw new Error(`Incomplete state sweep: ${JSON.stringify(report.scanned)}`);
}
if (report.findings.length > 0) {
  throw new Error(`State sweep still has ${report.findings.length} findings: ${JSON.stringify(report.findings)}`);
}
console.log(`Complete state sweep: ${report.scanned.pages} states, ${report.scanned.visits} visits, ${report.scanned.rules} rules.`);
NODE
