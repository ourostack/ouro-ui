// Loaded with NODE_OPTIONS=--import for the shadcn adds from GitHub in install-test.sh (add_retrying_raw_fetch).
// With OURO_EXPECT_SHA, every read from this repository must come from that commit (withPinnedCommit), retries included.
import { withPinnedCommit, withRetry, withTagFallback } from "./raw-fetch-retry.mjs";

const log = (line) => process.stderr.write(`${line}\n`);

const retried = withRetry(withTagFallback(globalThis.fetch, { log }), { log, currentSha: process.env.OURO_CURRENT_SHA });
globalThis.fetch = process.env.OURO_EXPECT_SHA ? withPinnedCommit(retried, process.env.OURO_EXPECT_SHA) : retried;
