// Runs the test files it is given, starting them in the order given. `node --test` sorts them by name
// first, so a long file whose name comes late starts late and ends long after the others.
//
//   node scripts/run-tests-in-order.mjs [--test-concurrency=<n>] [--test-reporter=<name or path>
//     --test-reporter-destination=<stdout, stderr or path>]... <test files>
import { createWriteStream } from "node:fs";
import { resolve } from "node:path";
import { PassThrough } from "node:stream";
import { pipeline } from "node:stream/promises";
import { run } from "node:test";
import * as builtIn from "node:test/reporters";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    "test-concurrency": { type: "string" },
    "test-reporter": { type: "string", multiple: true, default: ["spec"] },
    "test-reporter-destination": { type: "string", multiple: true, default: ["stdout"] },
  },
});
const reporters = values["test-reporter"];
const destinations = values["test-reporter-destination"];
if (reporters.length !== destinations.length) throw new Error("Give each --test-reporter its own --test-reporter-destination.");

async function load(name) {
  const reporter = builtIn[name] ?? (await import(pathToFileURL(resolve(name)).href)).default;
  return name === "spec" || name === "lcov" ? new reporter() : reporter;
}
const loaded = await Promise.all(reporters.map(load));

// A run that ends before its summary has failed.
process.exitCode = 1;
let failed = false;
const events = run({ files: positionals.map((file) => resolve(file)), concurrency: Number(values["test-concurrency"]) || true });
events.on("test:summary", ({ success, file }) => {
  failed ||= !success;
  if (file === undefined && !failed) process.exitCode = 0;
});
await Promise.all(loaded.map((reporter, i) => {
  const copy = events.pipe(new PassThrough({ objectMode: true }));
  const to = destinations[i];
  return to === "stdout" || to === "stderr" ? pipeline(copy, reporter, process[to], { end: false }) : pipeline(copy, reporter, createWriteStream(to));
}));
