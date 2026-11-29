#!/bin/bash
set -euo pipefail

node node_modules/vite/bin/vite.js preview --config .tmp/agent-change-fixture/vite.config.ts \
  --host 127.0.0.1 --port 46175 --strictPort > .tmp/agent-change-hosted-preview.log 2>&1 &
preview=$!
node site/scripts/serve-pages.mjs 46174 > .tmp/agent-change-hosted-site.log 2>&1 &
site=$!
trap 'kill "$preview" "$site" 2>/dev/null || true' EXIT

curl -fsS --retry 30 --retry-delay 1 --retry-connrefused \
  'http://127.0.0.1:46175/?story=changed' > /dev/null
curl -kfsS --retry 30 --retry-delay 1 --retry-connrefused \
  'https://127.0.0.1:46174/docs/agent-change/' > /dev/null
node .tmp/agent-change-capture.mjs
node .tmp/agent-change-record.mjs
node .tmp/agent-change-record.mjs --docs
node .tmp/agent-change-motion.mjs
node .tmp/agent-change-reduced.mjs
node .tmp/agent-change-reduced.mjs --docs
node .tmp/agent-change-short-viewport.mjs
node .tmp/agent-change-keyboard.mjs
node .tmp/agent-change-cross-renderer.mjs
