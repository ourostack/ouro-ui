// Loaded with NODE_OPTIONS=--import for the shadcn adds from GitHub in install-test.sh (add_retrying_raw_fetch).
// A file the raw host refuses on every try is read from this checkout's Git (withSecondRoute). Not with OURO_EXPECT_SHA:
// a release's proof records what the raw host itself served.
// With OURO_EXPECT_SHA, every read from this repository must come from that commit (withPinnedCommit), retries included;
// with OURO_FETCH_LOG, every raw read and its final status is appended to that file (withFetchLog).
import { appendFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import { gitFiles, withFetchLog, withPinnedCommit, withRetry, withSecondRoute, withTagFallback } from "./raw-fetch-retry.mjs";

const log = (line) => process.stderr.write(`${line}\n`);

const retried = withRetry(withTagFallback(globalThis.fetch, { log }), { log, currentSha: process.env.OURO_CURRENT_SHA });
const pinned = process.env.OURO_EXPECT_SHA ? withPinnedCommit(retried, process.env.OURO_EXPECT_SHA) : withSecondRoute(retried, { readFile: gitFiles(fileURLToPath(new URL("..", import.meta.url))), log });
const logPath = process.env.OURO_FETCH_LOG;
globalThis.fetch = logPath ? withFetchLog(pinned, (line) => appendFileSync(logPath, line)) : pinned;
