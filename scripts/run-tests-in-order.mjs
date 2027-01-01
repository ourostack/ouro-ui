/* global AbortController */
// Runs the test files it is given, starting them in the order given. `node --test` sorts them by name
// first, so a long file whose name comes late starts late and ends long after the others.
//
//   node scripts/run-tests-in-order.mjs [--test-concurrency=<n>] [--test-reporter=<name or path>
//     --test-reporter-destination=<stdout, stderr or path>]... <test files>
import { createWriteStream } from "node:fs";
import { relative, resolve } from "node:path";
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
const unfinished = new Set(positionals.map((file) => resolve(file)));
const interrupted = new AbortController();
const events = run({ files: [...unfinished], concurrency: Number(values["test-concurrency"]) || true, signal: interrupted.signal });
// The reports keep the files' order, so a failure would wait there for the long files before it.
events.on("test:complete", ({ name, details }) => {
  const file = resolve(name);
  if (!unfinished.delete(file) || details.passed || interrupted.signal.aborted) return;
  console.error(`Failed: ${relative("", file)}. Its report comes after those of the files before it.`);
});
events.on("test:summary", ({ success, file }) => {
  failed ||= !success;
  if (file === undefined && !failed) process.exitCode = 0;
});
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => {
    console.error(`Interrupted before these files ended: ${[...unfinished].map((file) => relative("", file)).join(", ")}`);
    interrupted.abort();
  });
}
await Promise.all(loaded.map((reporter, i) => {
  const copy = events.pipe(new PassThrough({ objectMode: true }));
  const to = destinations[i];
  return to === "stdout" || to === "stderr" ? pipeline(copy, reporter, process[to], { end: false }) : pipeline(copy, reporter, createWriteStream(to));
}));
