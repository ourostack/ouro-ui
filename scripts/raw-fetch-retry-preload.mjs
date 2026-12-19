// Loaded with NODE_OPTIONS=--import for the shadcn adds from GitHub in install-test.sh (add_retrying_raw_fetch).
import { withRetry, withTagFallback } from "./raw-fetch-retry.mjs";

const log = (line) => process.stderr.write(`${line}\n`);

globalThis.fetch = withRetry(withTagFallback(globalThis.fetch, { log }), { log, currentSha: process.env.OURO_CURRENT_SHA });
