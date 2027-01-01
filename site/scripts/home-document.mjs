// Fails, naming the cause, when the home page's HTML grows past what a browser receives in two round trips. A new connection
// starts at ten segments of 1,460 bytes (RFC 6928) and doubles each round trip, so two bring 30 of them: 43,800 bytes. One
// byte more costs another round trip before anything paints, 150 ms on Lighthouse's simulated phone. The page sat on that
// edge, where the names of its hashed files alone moved it by a few bytes, and pull requests that had not touched it failed
// Lighthouse's largest contentful paint (#7882). CI runs this after `pnpm site:build`, before Lighthouse.
//
//   node site/scripts/home-document.mjs
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const TWO_ROUND_TRIPS = (10 + 20) * 1460;
/** The response headers and HTTP/2 framing around the page: 316 bytes in Lighthouse's transfer size, rounded up. */
const HEADERS = 350;
/** Kept free, so a changed asset hash, or a few bytes another pull request adds, never decides. */
const SPARE = 100;

/** The most the home page's HTML may be, in gzip bytes. */
export const HOME_DOCUMENT_LIMIT = TWO_ROUND_TRIPS - HEADERS - SPARE;

/** What is wrong with the home page's size, or undefined. */
export function homeDocumentProblem(html) {
  const size = gzipSync(html).byteLength;
  if (size <= HOME_DOCUMENT_LIMIT) return undefined;
  return `The home page's HTML is ${size} bytes gzipped, ${size - HOME_DOCUMENT_LIMIT} over its limit of ${HOME_DOCUMENT_LIMIT}: past it, the page needs a third round trip before it paints, and Lighthouse's largest contentful paint fails. Fix: take bytes out of the home page's HTML (its text, attributes, SVG drawings and inline scripts). The limit comes from the network, so raising it fixes nothing.`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const html = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../dist/index.html"));
  const problem = homeDocumentProblem(html);
  if (problem) {
    console.error(`::error title=Home page past two round trips::${problem}`);
    process.exitCode = 1;
  } else console.log(`home-document ${gzipSync(html).byteLength} of ${HOME_DOCUMENT_LIMIT} bytes gzipped`);
}
