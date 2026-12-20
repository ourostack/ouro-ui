import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { scratchDir } from "../scratch.mjs";
import { bumpRequest, readOptOut } from "./bump-request.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(readFileSync(join(here, "ledger.config.json"), "utf8"));
const lockSource = "https://github.com/ourostack/m365crawl/blob/HEAD/upstream-sources.lock.json";
const crawlPin = { label: "vendored AX kit files", source: lockSource, late: 3, behind: 5 };
const crawl = { id: "m365crawl", name: "m365crawl", late: 3, behind: 5 };
const web = { id: "web", name: "A web app", late: 1, behind: 2 };
const surface = (item, pins) => ({ id: item.id, cells: { pins: { value: pins } } });
const ledgerOf = (late, surfaces) => ({ summary: { late }, surfaces });
const crawlLedger = (pins = [crawlPin], late = [crawl]) => ledgerOf(late, [surface(crawl, pins)]);
const excluded = () => ({ status: "ok", ignore: ["upstream-sources.lock.json", "AGENTS.md"] });

test("the daily bump request keeps m365crawl, held while its own opt-out still excludes the lock file, out of the asks but names its lag", () => {
  const request = bumpRequest(ledgerOf([web, crawl], [surface(web, [{ label: "x", late: 1 }]), surface(crawl, [crawlPin])]), config, excluded);
  assert.equal(request.actionable, "A web app (1 of 2 releases)");
  assert.equal(request.held, "m365crawl (3 of 5 releases)");
  assert.deepEqual(request.diagnostics, []);
  assert.equal(bumpRequest(crawlLedger(), config, excluded).actionable, "", "held alone leaves nothing to ask for");
  assert.equal(bumpRequest(ledgerOf([web], [surface(web, [{ label: "x", late: 1 }])]), config, () => assert.fail("no read for an ordinary product")).actionable, "A web app (1 of 2 releases)");
});

test("the daily bump request keeps m365crawl actionable when the opt-out is removed, no longer lists the lock file, is invalid or can't be read, and says which", () => {
  const cases = [
    [() => ({ status: "ok", ignore: ["AGENTS.md"] }), /no longer excludes upstream-sources.lock.json/],
    [() => ({ status: "absent" }), /has no \.github\/ouro-current\.json/],
    [() => ({ status: "error", message: "HTTP 502" }), /Could not read .*HTTP 502/],
  ];
  for (const [read, message] of cases) {
    const request = bumpRequest(crawlLedger(), config, read);
    assert.equal(request.actionable, "m365crawl (3 of 5 releases)");
    assert.equal(request.held, "");
    assert.match(request.diagnostics[0], message);
  }
});

test("the daily bump request holds only the exact m365crawl lock pin: another product ignoring the same file, a second late pin, or another source stays actionable", () => {
  const other = { id: "friends", name: "Friends", late: 1, behind: 1 };
  assert.equal(bumpRequest(ledgerOf([other], [surface(other, [{ label: "vendored AX kit files", source: "https://github.com/ourostack/friends/blob/HEAD/upstream-sources.lock.json", late: 1 }])]), config, excluded).held, "");
  const mixed = bumpRequest(crawlLedger([crawlPin, { label: "another pin", source: "https://github.com/ourostack/m365crawl/blob/HEAD/go.mod", late: 1 }]), config, excluded);
  assert.equal(mixed.held, "");
  assert.equal(mixed.actionable, "m365crawl (3 of 5 releases)");
  assert.equal(bumpRequest(crawlLedger([{ ...crawlPin, source: "https://github.com/ourostack/m365crawl/blob/HEAD/other.lock.json" }]), config, excluded).held, "");
  const changed = { ...config, surfaces: config.surfaces.map((item) => (item.id === "m365crawl" ? { ...item, pins: item.pins.map((pin) => ({ ...pin, source: "another-source" })) } : item)) };
  assert.equal(bumpRequest(crawlLedger(), changed, excluded).held, "");
  assert.equal(bumpRequest(crawlLedger([]), config, excluded).held, "", "no late pin recorded: never held");
});

test("the opt-out read tells a missing file from a failed read and from an invalid one", () => {
  const failing = (stderr) => () => {
    throw Object.assign(new Error("Command failed"), { stderr });
  };
  assert.deepEqual(readOptOut("ourostack/m365crawl", () => '{"ignore":["a"]}'), { status: "ok", ignore: ["a"] });
  assert.deepEqual(readOptOut("ourostack/m365crawl", failing("gh: Not Found (HTTP 404)")), { status: "absent" });
  assert.equal(readOptOut("ourostack/m365crawl", failing("gh: Bad gateway (HTTP 502)")).status, "error");
  assert.equal(readOptOut("ourostack/m365crawl", failing("gh: Not Found")).status, "error", "only an actual HTTP 404 is a missing file");
  assert.equal(readOptOut("ourostack/m365crawl", () => "not json").status, "error");
  assert.equal(readOptOut("ourostack/m365crawl", () => '{"ignore":"a"}').status, "error");
  assert.equal(readOptOut("ourostack/m365crawl", () => "null").status, "error");
  assert.equal(readOptOut("ourostack/m365crawl", () => '{"ignore":["upstream-sources.lock.json",null]}').status, "error", "a list holding a non-string is invalid, so nothing is held");
});

// The workflow step end to end with the real QUIET_HOURS=24, and a stand-in `gh` on an isolated PATH: an open issue #7 whose last
// activity was `hoursAgo` hours ago, so only the fourth argument of scheduled-failure.sh is posted, and only once it is past due.
function runStep(late, surfaces, optOut, hoursAgo = 30) {
  const dir = scratchDir("report-late-");
  const log = join(dir, "gh.log");
  writeFileSync(join(dir, "ledger.json"), JSON.stringify(ledgerOf(late, surfaces)));
  writeFileSync(join(dir, "opt-out"), optOut);
  writeFileSync(
    join(dir, "gh"),
    `#!/usr/bin/env bash
echo "$*" >> "${log}"
case "$1 $2" in
  "api -H") if [ "$(cat "${join(dir, "opt-out")}")" = 404 ]; then echo "gh: Not Found (HTTP 404)" >&2; exit 1; fi; cat "${join(dir, "opt-out")}" ;;
  "issue list") echo 7 ;;
  "issue view") echo $(($(date +%s) - ${hoursAgo} * 3600)) ;;
  "api repos/o/r/issues/7") echo 3 ;;
  "issue comment") ;;
  *) echo "unexpected gh $*" >&2; exit 1 ;;
esac
`,
  );
  chmodSync(join(dir, "gh"), 0o755);
  const env = { PATH: `${dir}:${dirname(process.execPath)}:/usr/bin:/bin`, HOME: dir, GH_REPO: "o/r", GH_TOKEN: "x", QUIET_HOURS: "24" };
  const out = execFileSync(resolve(here, "report-late.sh"), ["https://example.test/run/1", join(dir, "ledger.json")], { encoding: "utf8", env });
  return { out, calls: existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : [] };
}

test("the report step comments the full mixed report with the run link on the open issue once it is past due, and writes nothing when only the held product is late or the issue is recent", () => {
  const crawlSurface = surface(crawl, [crawlPin]);
  const webSurface = surface(web, [{ label: "x", late: 1 }]);
  const held = '{"ignore":["upstream-sources.lock.json"]}';
  const mixed = runStep([web, crawl], [webSurface, crawlSurface], held);
  const comment = mixed.calls.find((call) => call.startsWith("issue comment 7"));
  assert.match(comment, /A web app \(1 of 2 releases\)\. Bump each to the newest release in a small pull request\. Held on purpose, so not asked to bump \(the ledger still measures them\): m365crawl \(3 of 5 releases\): https:\/\/example\.test\/run\/1$/);
  assert.doesNotMatch(comment, /Failed again/);
  const recent = runStep([web, crawl], [webSurface, crawlSurface], held, 1);
  assert.match(recent.out, /within 24 hours; no comment/);
  assert.deepEqual(recent.calls.filter((call) => call.startsWith("issue comment")), []);
  const only = runStep([crawl], [crawlSurface], held);
  assert.match(only.out, /Only products held on purpose/);
  assert.deepEqual(only.calls.filter((call) => call.startsWith("issue")), [], "no issue is listed, commented on or opened");
  const removed = runStep([crawl], [crawlSurface], '{"ignore":[]}');
  assert.match(removed.calls.find((call) => call.startsWith("issue comment 7")), /m365crawl \(3 of 5 releases\)\. Bump each/);
  assert.match(removed.out, /no longer excludes/);
  const missing = runStep([crawl], [crawlSurface], "404");
  assert.match(missing.out, /has no \.github\/ouro-current\.json/);
  assert.ok(missing.calls.some((call) => call.startsWith("issue comment 7")));
});
